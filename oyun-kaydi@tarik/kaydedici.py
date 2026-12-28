#!/usr/bin/python3 -I
"""Oyun Kaydı yardımcı süreci.

Eklenti bunu yalnızca kayıt sırasında başlatır. Mutter'ın ekran yayını
arayüzünden (org.gnome.Mutter.ScreenCast) tek bir pencereyi ya da bir
monitörü alır, GStreamer ile H.264 + AAC olarak .mkv'ye yazar; durunca
ffmpeg ile kopyalayarak (yeniden kodlamadan) .mp4'e çevirir.

stdin komutları (satır satır): duraklat | devam | dur
stdout olayları (JSON satırı): basladi, duraklatildi, devam, bitti, hata
"""
import argparse
import json
import os
import signal
import subprocess
import sys
import time

import gi
gi.require_version('Gst', '1.0')
from gi.repository import Gio, GLib, Gst  # noqa: E402

KALITE = {
    # ad: (yükseklik, fps, video bit hızı)
    'hafif': (720, 30, 4_000_000),
    'normal': (1080, 30, 8_000_000),
    'akici': (1080, 60, 12_000_000),
}
SC = 'org.gnome.Mutter.ScreenCast'
SC_YOL = '/org/gnome/Mutter/ScreenCast'


def olay(ad, **veri):
    veri['olay'] = ad
    sys.stdout.write(json.dumps(veri, ensure_ascii=False) + '\n')
    sys.stdout.flush()


class Kaydedici:
    def __init__(self, a):
        self.a = a
        self.dongu = GLib.MainLoop()
        self.bus = Gio.bus_get_sync(Gio.BusType.SESSION)
        self.oturum = None
        self.boru = None
        self.duraklatildi = False
        self.durak_basi = 0
        self.kaydirma = 0
        self.bitiyor = False
        self.bitti = False
        self.sinyaller = []
        os.makedirs(a.klasor, exist_ok=True)
        zaman = time.strftime('%Y-%m-%d %H.%M.%S')
        ad = ''.join(c for c in (a.ad or 'Kayıt') if c not in '/\\:*?"<>|\n').strip()[:60] or 'Kayıt'
        self.hedef = self._bos_ad(os.path.join(a.klasor, f'{ad} {zaman}.mp4'))
        self.gecici = os.path.join(a.klasor, '.' + os.path.basename(self.hedef)[:-4] + '.mkv')

    @staticmethod
    def _bos_ad(yol):
        if not os.path.exists(yol):
            return yol
        kok, uz = os.path.splitext(yol)
        i = 2
        while os.path.exists(f'{kok} ({i}){uz}'):
            i += 1
        return f'{kok} ({i}){uz}'

    # ---- Mutter ekran yayını ----
    def _cagir(self, yol, arayuz, yontem, params, donus='()'):
        return self.bus.call_sync(SC, yol, arayuz, yontem, params,
                                  GLib.VariantType(donus), Gio.DBusCallFlags.NONE, 5000, None)

    def baslat(self):
        oturum, = self._cagir(SC_YOL, SC, 'CreateSession',
                              GLib.Variant('(a{sv})', ({},)), '(o)').unpack()
        self.oturum = oturum
        ozellik = {'cursor-mode': GLib.Variant('u', 1),
                   'is-recording': GLib.Variant('b', True)}
        if self.a.pencere:
            ozellik['window-id'] = GLib.Variant('t', self.a.pencere)
            akis, = self._cagir(oturum, SC + '.Session', 'RecordWindow',
                                GLib.Variant('(a{sv})', (ozellik,)), '(o)').unpack()
        else:
            akis, = self._cagir(oturum, SC + '.Session', 'RecordMonitor',
                                GLib.Variant('(sa{sv})', (self.a.monitor or '', ozellik)),
                                '(o)').unpack()
        self.sinyaller.append(self.bus.signal_subscribe(
            SC, SC + '.Stream', 'PipeWireStreamAdded', akis, None,
            Gio.DBusSignalFlags.NONE, self._akis_geldi))
        self.sinyaller.append(self.bus.signal_subscribe(
            SC, SC + '.Session', 'Closed', oturum, None,
            Gio.DBusSignalFlags.NONE, self._oturum_kapandi))
        self._cagir(oturum, SC + '.Session', 'Start', None)
        GLib.timeout_add_seconds(8, self._zaman_asimi)

    def _zaman_asimi(self):
        if self.boru is None and not self.bitti:
            self._hata('Ekran yayını başlamadı')
        return False

    def _oturum_kapandi(self, *_):
        # Kaydedilen pencere kapandı ya da Mutter oturumu bitirdi.
        self.oturum = None
        self.dur()

    # ---- GStreamer ----
    def _akis_geldi(self, _b, _g, _y, _a, _s, params):
        if self.boru is not None:
            return
        dugum, = params.unpack()
        yuk, fps, bit = KALITE.get(self.a.kalite, KALITE['hafif'])
        h = min(yuk, self.a.yukseklik or yuk)
        h -= h % 2
        w = int(round(h * self.a.oran / 2)) * 2 if self.a.oran else 0
        boyut = f',width={w},height={h}' if w else f',height={h}'
        ses = self.a.ses or '@DEFAULT_MONITOR@'
        tanim = (
            f'pipewiresrc path={dugum} do-timestamp=true keepalive-time=1000 resend-last=true '
            f'! video/x-raw,max-framerate={fps}/1 '
            '! identity name=vkapi '
            '! queue max-size-buffers=2 max-size-time=0 max-size-bytes=0 leaky=downstream '
            '! videoconvert n-threads=2 chroma-mode=none dither=none '
            '! videoscale n-threads=2 add-borders=true method=bilinear '
            f'! video/x-raw,format=I420,pixel-aspect-ratio=1/1{boyut} '
            '! queue max-size-buffers=3 max-size-time=0 max-size-bytes=0 '
            f'! openh264enc complexity=low rate-control=bitrate bitrate={bit} '
            f'max-bitrate={bit * 3 // 2} multi-thread=2 slice-mode=auto gop-size={fps * 2} '
            '! h264parse ! queue max-size-time=3000000000 max-size-bytes=0 max-size-buffers=0 '
            '! mux. '
            f'pulsesrc device="{ses}" client-name="Oyun Kaydı" provide-clock=false '
            '! audio/x-raw,rate=48000,channels=2 '
            '! identity name=akapi '
            '! queue max-size-time=1000000000 max-size-bytes=0 max-size-buffers=0 leaky=downstream '
            '! audioconvert ! audioresample '
        )
        if self.a.mikrofon:
            tanim += ('! audiomixer name=karis latency=50000000 '
                      '! audioconvert ')
        tanim += (
            '! fdkaacenc bitrate=160000 ! aacparse '
            '! queue max-size-time=3000000000 max-size-bytes=0 max-size-buffers=0 '
            f'! matroskamux name=mux writing-app="Oyun Kaydı" ! filesink location="{self.gecici}" '
        )
        if self.a.mikrofon:
            mik = f'device="{self.a.mik_cihaz}" ' if self.a.mik_cihaz else ''
            tanim += (f'pulsesrc {mik}client-name="Oyun Kaydı mikrofon" provide-clock=false '
                      '! audio/x-raw,rate=48000,channels=2 ! identity name=mkapi '
                      '! queue max-size-time=1000000000 max-size-bytes=0 max-size-buffers=0 '
                      'leaky=downstream ! audioconvert ! audioresample ! karis. ')
        try:
            self.boru = Gst.parse_launch(tanim)
        except GLib.Error as e:
            self._hata(f'Kayıt hattı kurulamadı: {e.message}')
            return
        self.kapilar = []
        for ad in ('vkapi', 'akapi', 'mkapi'):
            el = self.boru.get_by_name(ad)
            if el is None:
                continue
            el.get_static_pad('sink').add_probe(Gst.PadProbeType.BUFFER, self._kapi)
            self.kapilar.append(el.get_static_pad('src'))
        b = self.boru.get_bus()
        b.add_signal_watch()
        b.connect('message', self._mesaj)
        if self.boru.set_state(Gst.State.PLAYING) == Gst.StateChangeReturn.FAILURE:
            self._hata('Kayıt başlatılamadı')
            return
        olay('basladi', dosya=self.hedef, genislik=w, yukseklik=h, fps=fps)

    def _kapi(self, _pad, _bilgi):
        return Gst.PadProbeReturn.DROP if self.duraklatildi else Gst.PadProbeReturn.OK

    def _simdi(self):
        saat = self.boru.get_clock() if self.boru else None
        return saat.get_time() - self.boru.get_base_time() if saat else 0

    def duraklat(self):
        if self.boru is None or self.duraklatildi or self.bitiyor:
            return
        self.durak_basi = self._simdi()
        self.duraklatildi = True
        olay('duraklatildi')

    def devam(self):
        if self.boru is None or not self.duraklatildi or self.bitiyor:
            return
        # Duraklatılan süreyi zaman damgalarından düş: video kesintisiz akar.
        self.kaydirma += max(0, self._simdi() - self.durak_basi)
        for pad in self.kapilar:
            pad.set_offset(-self.kaydirma)
        self.duraklatildi = False
        olay('devam')

    def dur(self):
        if self.bitiyor:
            return
        self.bitiyor = True
        if self.boru is None:
            self._kapat_oturum()
            self._hata('Kayıt başlamadan durdu')
            return
        self.boru.send_event(Gst.Event.new_eos())
        GLib.timeout_add_seconds(6, self._zorla_bitir)

    def _zorla_bitir(self):
        if not self.bitti:
            self._bitir()
        return False

    def _mesaj(self, _b, m):
        if m.type == Gst.MessageType.EOS:
            self._bitir()
        elif m.type == Gst.MessageType.ERROR:
            hata, ayrinti = m.parse_error()
            sys.stderr.write(f'GStreamer: {hata.message} | {ayrinti}\n')
            if not self.bitiyor:
                # Kaynak koptu (pencere kapandı vb.): elde olanı kurtar.
                self.bitiyor = True
            self._bitir()

    def _kapat_oturum(self):
        if self.oturum:
            try:
                self._cagir(self.oturum, SC + '.Session', 'Stop', None)
            except GLib.Error:
                pass
            self.oturum = None

    def _bitir(self):
        if self.bitti:
            return
        self.bitti = True
        if self.boru is not None:
            self.boru.set_state(Gst.State.NULL)
        self._kapat_oturum()
        if not os.path.exists(self.gecici) or os.path.getsize(self.gecici) < 1024:
            self._sil(self.gecici)
            olay('hata', mesaj='Kayıt boş kaldı')
            self.dongu.quit()
            return
        r = subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-y', '-i', self.gecici,
                            '-map', '0', '-c', 'copy', '-movflags', '+faststart', self.hedef],
                           stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        if r.returncode == 0 and os.path.getsize(self.hedef) > 0:
            self._sil(self.gecici)
            dosya = self.hedef
        else:
            # mp4'e çevrilemedi: mkv'yi görünür adla bırak, kayıt kaybolmasın.
            self._sil(self.hedef)
            dosya = self.hedef[:-4] + '.mkv'
            os.replace(self.gecici, dosya)
        olay('bitti', dosya=dosya)
        self.dongu.quit()

    @staticmethod
    def _sil(yol):
        try:
            os.remove(yol)
        except OSError:
            pass

    def _hata(self, mesaj):
        olay('hata', mesaj=mesaj)
        if self.boru is not None and not self.bitti:
            self.bitiyor = True
            self._bitir()
            return
        self.bitti = True
        self._kapat_oturum()
        self.dongu.quit()

    def _komut(self, kanal, _kosul):
        satir = kanal.readline()
        if not satir:  # eklenti gitti: kaydı düzgün kapat
            self.dur()
            return False
        k = satir.strip()
        if k == 'duraklat':
            self.duraklat()
        elif k == 'devam':
            self.devam()
        elif k == 'dur':
            self.dur()
        return True

    def calis(self):
        GLib.io_add_watch(GLib.IOChannel.unix_new(sys.stdin.fileno()),
                          GLib.PRIORITY_DEFAULT, GLib.IO_IN | GLib.IO_HUP, self._komut)
        for s in (signal.SIGTERM, signal.SIGINT):
            GLib.unix_signal_add(GLib.PRIORITY_HIGH, s, lambda *_: (self.dur(), True)[1])
        try:
            self.baslat()
        except GLib.Error as e:
            self._hata(f'Ekran yayını açılamadı: {e.message}')
            return
        self.dongu.run()


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--klasor', required=True)
    p.add_argument('--pencere', type=int, default=0)
    p.add_argument('--monitor', default='')
    p.add_argument('--ad', default='')
    p.add_argument('--kalite', default='hafif')
    p.add_argument('--yukseklik', type=int, default=0, help='kaynağın fiziksel yüksekliği')
    p.add_argument('--oran', type=float, default=0, help='en/boy oranı')
    p.add_argument('--mikrofon', type=int, default=0)
    p.add_argument('--ses', default=os.environ.get('OYUN_KAYDI_SES', ''))
    p.add_argument('--mik-cihaz', default=os.environ.get('OYUN_KAYDI_MIK', ''))
    a = p.parse_args()
    Gst.init(None)
    Kaydedici(a).calis()


if __name__ == '__main__':
    main()
