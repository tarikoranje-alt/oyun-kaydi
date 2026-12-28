// Oyun Kaydı — kısayol tuşuyla hafif ekran kaydı.
// Tuş 1: başlat / durdur.  Tuş 2: duraklat / devam.
// Kayıt sırasında kaydedilen ekranın sol üstünde minik "● REC" / "❚❚ PAUSE".
// Asıl kaydı kaydedici.py yapar (yalnızca kayıt sürerken çalışır).
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import Pango from 'gi://Pango';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {QuickMenuToggle, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const AD = 'Oyun Kaydı';
const IKON = 'media-record-symbolic';

export function kayitKlasoru(settings) {
    const k = settings.get_string('klasor').trim();
    if (k)
        return k.startsWith('~/') ? GLib.build_filenamev([GLib.get_home_dir(), k.slice(2)]) : k;
    const v = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_VIDEOS) ||
        GLib.build_filenamev([GLib.get_home_dir(), 'Videos']);
    return GLib.build_filenamev([v, 'Oyun Kayıtları']);
}

function tusYazisi(settings, anahtar) {
    const t = settings.get_strv(anahtar)[0];
    if (!t)
        return 'atanmadı';
    return t.replace(/<Super>/g, 'Super+').replace(/<Control>|<Primary>/g, 'Ctrl+')
        .replace(/<Shift>/g, 'Shift+').replace(/<Alt>/g, 'Alt+')
        .replace(/\+([a-z])$/, (_, c) => `+${c.toUpperCase()}`)
        .replace(/^([a-z])$/, c => c.toUpperCase());
}

// ------------------------------------------------------------ köşe işareti
const Isaret = GObject.registerClass(
class Isaret extends St.BoxLayout {
    _init() {
        super._init({style_class: 'oyun-kaydi-isaret', reactive: false, can_focus: false,
            track_hover: false, y_align: Clutter.ActorAlign.START});
        this._nokta = new St.Widget({style_class: 'oyun-kaydi-nokta', y_align: Clutter.ActorAlign.CENTER});
        this._durak = new St.BoxLayout({style_class: 'oyun-kaydi-durak', y_align: Clutter.ActorAlign.CENTER});
        this._durak.add_child(new St.Widget({style_class: 'oyun-kaydi-cubuk'}));
        this._durak.add_child(new St.Widget({style_class: 'oyun-kaydi-cubuk'}));
        this._yazi = new St.Label({style_class: 'oyun-kaydi-yazi', y_align: Clutter.ActorAlign.CENTER});
        this._yazi.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        this.add_child(this._nokta);
        this.add_child(this._durak);
        this.add_child(this._yazi);
    }

    goster(durum) {
        this._nokta.visible = durum === 'kayit';
        this._durak.visible = durum === 'duraklatildi';
        this._yazi.text = {kayit: 'REC', duraklatildi: 'PAUSE', kaydedildi: 'KAYDEDİLDİ',
            hata: 'KAYIT OLMADI'}[durum] ?? '';
        for (const d of ['kayit', 'duraklatildi', 'kaydedildi', 'hata'])
            this[d === durum ? 'add_style_pseudo_class' : 'remove_style_pseudo_class'](d);
    }
});

// ------------------------------------------------------------ çekirdek
class Kayit {
    constructor(ext) {
        this._ext = ext;
        this.settings = ext.getSettings();
        this.durum = 'bos'; // bos | basliyor | kayit | duraklatildi | bitiyor
        this._dinleyiciler = new Set();
        this._isaret = null;
        this._redirectKapali = false;

        const bayrak = Meta.KeyBindingFlags.IGNORE_AUTOREPEAT;
        const mod = Shell.ActionMode.ALL;
        Main.wm.addKeybinding('kayit-tusu', this.settings, bayrak, mod, () => this.basDur());
        Main.wm.addKeybinding('duraklat-tusu', this.settings, bayrak, mod, () => this.duraklatDevam());
    }

    onChange(f) {
        this._dinleyiciler.add(f);
        return () => this._dinleyiciler.delete(f);
    }

    _degisti(durum) {
        this.durum = durum;
        for (const f of this._dinleyiciler)
            f();
    }

    get kayitta() {
        return this.durum === 'kayit' || this.durum === 'duraklatildi';
    }

    basDur() {
        if (this.durum === 'bos')
            this.baslat();
        else if (this.durum !== 'bitiyor')
            this.dur();
    }

    duraklatDevam() {
        if (this.durum === 'kayit')
            this._yaz('duraklat');
        else if (this.durum === 'duraklatildi')
            this._yaz('devam');
    }

    _hedef() {
        const display = global.display;
        let win = this.settings.get_string('kaynak') === 'pencere' ? display.get_focus_window() : null;
        if (win && (win.get_window_type() === Meta.WindowType.DESKTOP || win.minimized))
            win = null;
        if (win) {
            const r = win.get_frame_rect();
            const s = display.get_monitor_scale(win.get_monitor());
            const app = Shell.WindowTracker.get_default().get_window_app(win);
            return {pencere: win.get_id(), monitorNo: win.get_monitor(), oran: r.width / r.height,
                yukseklik: Math.round(r.height * s), ad: (app?.get_app_info() ? app.get_name() : '') || win.get_title() || AD};
        }
        const no = display.get_current_monitor();
        const g = display.get_monitor_geometry(no);
        const s = display.get_monitor_scale(no);
        let baglanti = '';
        try {
            const mm = global.backend.get_monitor_manager();
            const lm = mm.get_logical_monitors().find(l => l.get_number() === no);
            baglanti = lm?.get_monitors()[0]?.get_connector() ?? '';
        } catch (e) {
            console.log(`${AD}: monitör adı alınamadı: ${e}`);
        }
        return {pencere: 0, monitor: baglanti, monitorNo: no, oran: g.width / g.height,
            yukseklik: Math.round(g.height * s), ad: 'Ekran'};
    }

    baslat() {
        let h;
        try {
            h = this._hedef();
        } catch (e) {
            logError(e, AD);
            return;
        }
        const klasor = kayitKlasoru(this.settings);
        const arg = ['python3', '-I', GLib.build_filenamev([this._ext.path, 'kaydedici.py']),
            '--klasor', klasor, '--pencere', String(h.pencere), '--monitor', h.monitor ?? '',
            '--ad', h.ad, '--kalite', this.settings.get_string('kalite'),
            '--yukseklik', String(h.yukseklik), '--oran', h.oran.toFixed(5),
            '--mikrofon', this.settings.get_boolean('mikrofon') ? '1' : '0'];
        try {
            this._surec = Gio.Subprocess.new(arg,
                Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE);
        } catch (e) {
            logError(e, AD);
            this._bildir('Kayıt başlatılamadı', String(e.message ?? e));
            return;
        }
        this._monitorNo = h.monitorNo;
        const surec = this._surec;
        this._girdi = surec.get_stdin_pipe();
        this._oku(surec, new Gio.DataInputStream({base_stream: surec.get_stdout_pipe()}));
        surec.wait_async(null, () => {
            if (this._surec !== surec)
                return;
            this._surec = null;
            this._girdi = null;
            if (this.durum !== 'bos') {
                // Süreç "bitti" demeden gitti.
                this._isaretiGoster(this.durum === 'basliyor' ? 'hata' : null);
                this._degisti('bos');
            }
        });
        this._degisti('basliyor');
    }

    dur() {
        if (this.durum === 'basliyor' || this.kayitta) {
            this._yaz('dur');
            this._degisti('bitiyor');
            this._isaretiGoster(null);
        }
    }

    _yaz(komut) {
        try {
            this._girdi?.write_all(`${komut}\n`, null);
            this._girdi?.flush(null);
        } catch (e) {
            logError(e, AD);
        }
    }

    _oku(surec, akis) {
        akis.read_line_async(GLib.PRIORITY_DEFAULT, null, (a, res) => {
            let satir;
            try {
                [satir] = a.read_line_finish_utf8(res);
            } catch (e) {
                return;
            }
            if (satir === null)
                return;
            try {
                this._olay(surec, JSON.parse(satir));
            } catch (e) {
                logError(e, AD);
            }
            this._oku(surec, akis);
        });
    }

    _olay(surec, o) {
        if (surec !== this._surec)
            return;
        switch (o.olay) {
        case 'basladi':
            if (this.durum === 'basliyor') {
                this._degisti('kayit');
                this._isaretiGoster('kayit');
            }
            break;
        case 'duraklatildi':
            if (this.durum === 'kayit') {
                this._degisti('duraklatildi');
                this._isaretiGoster('duraklatildi');
            }
            break;
        case 'devam':
            if (this.durum === 'duraklatildi') {
                this._degisti('kayit');
                this._isaretiGoster('kayit');
            }
            break;
        case 'bitti':
            this._degisti('bos');
            this._isaretiGoster('kaydedildi');
            this._kaydedildi(o.dosya);
            break;
        case 'hata':
            this._degisti('bos');
            this._isaretiGoster('hata');
            this._bildir('Kayıt olmadı', o.mesaj ?? '');
            break;
        }
    }

    // ---------------------------------------------------- işaret
    _isaretiGoster(durum) {
        if (this._gecici) {
            GLib.source_remove(this._gecici);
            this._gecici = 0;
        }
        if (!durum) {
            this._isaretiKaldir();
            return;
        }
        if (!this._isaret) {
            this._isaret = new Isaret();
            Main.layoutManager.addTopChrome(this._isaret, {trackFullscreen: false});
        }
        const mons = Main.layoutManager.monitors;
        const m = mons[this._monitorNo] ?? Main.layoutManager.primaryMonitor;
        if (m) {
            // Tam ekranda en köşe; masaüstündeyse üst çubuğun hemen altı.
            const no = mons.indexOf(m);
            const cubuk = m === Main.layoutManager.primaryMonitor && Main.panel.visible &&
                !global.display.get_monitor_in_fullscreen(no) ? Main.panel.height : 0;
            this._isaret.set_position(m.x + 6, m.y + cubuk + 6);
        }
        this._isaret.goster(durum);
        this._isaret.show();
        // Tam ekran oyunun üstünde de çizilsin (doğrudan tarama kapanır).
        if (!this._redirectKapali) {
            global.compositor.disable_unredirect();
            this._redirectKapali = true;
        }
        if (durum === 'kaydedildi' || durum === 'hata') {
            this._gecici = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1800, () => {
                this._gecici = 0;
                this._isaretiKaldir();
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _isaretiKaldir() {
        this._isaret?.destroy();
        this._isaret = null;
        if (this._redirectKapali) {
            global.compositor.enable_unredirect();
            this._redirectKapali = false;
        }
    }

    // ---------------------------------------------------- bildirim
    _kaynak() {
        if (!this._src) {
            this._src = new MessageTray.Source({title: AD, iconName: IKON});
            this._src.connect('destroy', () => (this._src = null));
            Main.messageTray.add(this._src);
        }
        return this._src;
    }

    _bildir(baslik, govde, eylemler = []) {
        const n = new MessageTray.Notification({source: this._kaynak(), title: baslik, body: govde});
        for (const [ad, f] of eylemler)
            n.addAction(ad, f);
        this._kaynak().addNotification(n);
        return n;
    }

    _kaydedildi(dosya) {
        const ad = GLib.path_get_basename(dosya);
        const n = this._bildir('Kayıt kaydedildi', ad, [
            ['Oynat', () => this._ac(dosya)],
            ['Klasörü aç', () => this.klasoruAc(dosya)],
        ]);
        n.connect('activated', () => this._ac(dosya));
    }

    _ac(yol) {
        try {
            Gio.AppInfo.launch_default_for_uri(Gio.File.new_for_path(yol).get_uri(),
                global.create_app_launch_context(0, -1));
        } catch (e) {
            logError(e, AD);
        }
    }

    klasoruAc(dosya) {
        const k = kayitKlasoru(this.settings);
        GLib.mkdir_with_parents(k, 0o755);
        if (dosya) {
            // Dosya yöneticisinde dosyayı seçili göster.
            Gio.DBus.session.call('org.freedesktop.FileManager1', '/org/freedesktop/FileManager1',
                'org.freedesktop.FileManager1', 'ShowItems',
                new GLib.Variant('(ass)', [[Gio.File.new_for_path(dosya).get_uri()], '']),
                null, Gio.DBusCallFlags.NONE, -1, null, (c, r) => {
                    try {
                        c.call_finish(r);
                    } catch {
                        this._ac(k);
                    }
                });
            return;
        }
        this._ac(k);
    }

    ayarlar() {
        this._ext.openPreferences();
    }

    destroy() {
        Main.wm.removeKeybinding('kayit-tusu');
        Main.wm.removeKeybinding('duraklat-tusu');
        // Kayıt sürüyorsa düzgünce bitsin (süreç kendi başına tamamlar).
        if (this._surec && this.durum !== 'bos')
            this._yaz('dur');
        try {
            this._girdi?.close(null);
        } catch {}
        this._surec = null;
        this._girdi = null;
        if (this._gecici)
            GLib.source_remove(this._gecici);
        this._isaretiKaldir();
        this._src?.destroy();
        this._dinleyiciler.clear();
    }
}

// ------------------------------------------------------------ Hızlı Ayarlar
const KayitToggle = GObject.registerClass(
class KayitToggle extends QuickMenuToggle {
    _init(core) {
        super._init({title: 'Oyun Kaydı', iconName: IKON, toggleMode: false});
        this._core = core;
        this.menu.setHeader(IKON, 'Oyun Kaydı', '');

        this._durakItem = new PopupMenu.PopupImageMenuItem('Duraklat', 'media-playback-pause-symbolic');
        this._durakItem.connect('activate', () => core.duraklatDevam());
        this.menu.addMenuItem(this._durakItem);
        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const klasor = new PopupMenu.PopupImageMenuItem('Kayıtlar klasörünü aç', 'folder-videos-symbolic');
        klasor.connect('activate', () => {
            Main.panel.closeQuickSettings();
            core.klasoruAc();
        });
        this.menu.addMenuItem(klasor);
        const ayar = new PopupMenu.PopupImageMenuItem('Tuşlar ve ayarlar', 'preferences-system-symbolic');
        ayar.connect('activate', () => {
            Main.panel.closeQuickSettings();
            core.ayarlar();
        });
        this.menu.addMenuItem(ayar);

        this.connect('clicked', () => {
            const baslayacak = core.durum === 'bos';
            Main.panel.closeQuickSettings();
            // Menü kapanınca odak eski pencereye dönsün, sonra başlat.
            if (baslayacak)
                GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => (core.basDur(), GLib.SOURCE_REMOVE));
            else
                core.basDur();
        });
        this._kapat = core.onChange(() => this._sync());
        this._ayarId = core.settings.connect('changed', () => this._sync());
        this._sync();
    }

    _sync() {
        const c = this._core;
        const kayit = tusYazisi(c.settings, 'kayit-tusu');
        const durak = tusYazisi(c.settings, 'duraklat-tusu');
        this.checked = c.durum !== 'bos';
        this.subtitle = {bos: kayit, basliyor: 'Başlıyor…', kayit: 'Kaydediliyor',
            duraklatildi: 'Duraklatıldı', bitiyor: 'Kaydediliyor…'}[c.durum];
        this.menu.setHeader(IKON, 'Oyun Kaydı', `${kayit}: başlat / durdur · ${durak}: duraklat`);
        this._durakItem.visible = c.kayitta;
        this._durakItem.label.text = c.durum === 'duraklatildi' ? 'Devam ettir' : 'Duraklat';
        this._durakItem.setIcon(c.durum === 'duraklatildi' ? 'media-playback-start-symbolic'
            : 'media-playback-pause-symbolic');
    }

    destroy() {
        this._kapat?.();
        this._core.settings.disconnect(this._ayarId);
        super.destroy();
    }
});

const KayitGostergesi = GObject.registerClass(
class KayitGostergesi extends SystemIndicator {
    _init(core) {
        super._init();
        this.quickSettingsItems.push(new KayitToggle(core));
    }

    destroy() {
        this.quickSettingsItems.forEach(i => i.destroy());
        super.destroy();
    }
});

// ------------------------------------------------------------ test kancası
const DEV_IFACE = `<node><interface name="dev.tarik.OyunKaydi">
  <method name="Js"><arg type="s" direction="in"/><arg type="s" direction="out"/></method>
  <method name="Screenshot"><arg type="s" direction="in"/><arg type="b" direction="out"/></method>
</interface></node>`;

export default class OyunKaydi extends Extension {
    enable() {
        this._core = new Kayit(this);
        this._gosterge = new KayitGostergesi(this._core);
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._gosterge);
        if (GLib.getenv('OYUN_KAYDI_DEV') === '1') {
            this._dev = Gio.DBusExportedObject.wrapJSObject(DEV_IFACE, {
                Js: code => {
                    try {
                        // eslint-disable-next-line no-new-func
                        return String(JSON.stringify(new Function('core', 'Main', 'Meta', code)(this._core, Main, Meta)));
                    } catch (e) {
                        return `HATA: ${e}`;
                    }
                },
                ScreenshotAsync: ([path], inv) => {
                    const stream = Gio.File.new_for_path(path).replace(null, false, Gio.FileCreateFlags.NONE, null);
                    new Shell.Screenshot().screenshot(false, stream, (s, res) => {
                        let ok = true;
                        try {
                            s.screenshot_finish(res);
                        } catch (e) {
                            logError(e);
                            ok = false;
                        }
                        stream.close(null);
                        inv.return_value(new GLib.Variant('(b)', [ok]));
                    });
                },
            });
            this._dev.export(Gio.DBus.session, '/dev/tarik/OyunKaydi');
        }
    }

    disable() {
        this._dev?.unexport();
        this._dev = null;
        this._gosterge?.destroy();
        this._gosterge = null;
        this._core?.destroy();
        this._core = null;
    }
}
