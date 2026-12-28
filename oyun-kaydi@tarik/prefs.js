// Oyun Kaydı — ayarlar penceresi (tuş atama, kalite, ses, klasör).
import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

function klasorYolu(settings) {
    const k = settings.get_string('klasor').trim();
    if (k)
        return k.startsWith('~/') ? GLib.build_filenamev([GLib.get_home_dir(), k.slice(2)]) : k;
    const v = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_VIDEOS) ||
        GLib.build_filenamev([GLib.get_home_dir(), 'Videos']);
    return GLib.build_filenamev([v, 'Oyun Kayıtları']);
}

function evDeKisalt(yol) {
    const ev = GLib.get_home_dir();
    return yol.startsWith(`${ev}/`) ? `~${yol.slice(ev.length)}` : yol;
}

// Harf/rakam tek başına atanırsa oyunda o tuş çalışmaz: değiştirici iste.
function tekBasinaOlmaz(keyval) {
    const u = Gdk.keyval_to_unicode(keyval);
    return u > 32 && u !== 127 || keyval === Gdk.KEY_space || keyval === Gdk.KEY_Return ||
        keyval === Gdk.KEY_Tab || keyval === Gdk.KEY_BackSpace;
}

function tusSatiri(window, settings, anahtar, baslik, aciklama) {
    const satir = new Adw.ActionRow({title: baslik, subtitle: aciklama, activatable: true});
    const etiket = new Gtk.ShortcutLabel({disabled_text: 'Atanmadı', valign: Gtk.Align.CENTER});
    const degistir = new Gtk.Button({icon_name: 'document-edit-symbolic', valign: Gtk.Align.CENTER,
        tooltip_text: 'Tuşu değiştir', css_classes: ['flat']});
    satir.add_suffix(etiket);
    satir.add_suffix(degistir);
    const guncelle = () => (etiket.accelerator = settings.get_strv(anahtar)[0] ?? '');
    settings.connect(`changed::${anahtar}`, guncelle);
    guncelle();

    const yakala = () => {
        const durum = new Adw.StatusPage({
            icon_name: 'input-keyboard-symbolic',
            css_classes: ['compact'],
            title: 'Yeni tuşa bas',
            description: `“${baslik}” için kullanmak istediğin tuşa ya da tuş birleşimine bas.\n` +
                'Esc: vazgeç · Geri silme: tuşu kaldır',
        });
        const dlg = new Adw.Dialog({title: baslik, content_width: 460, content_height: 360, child: durum});
        const ek = new Gtk.EventControllerKey();
        ek.connect('key-pressed', (_c, keyval, keycode, state) => {
            let mods = state & Gtk.accelerator_get_default_mod_mask();
            mods &= ~Gdk.ModifierType.LOCK_MASK;
            const k = Gdk.keyval_to_lower(keyval);
            if ([Gdk.KEY_Shift_L, Gdk.KEY_Shift_R, Gdk.KEY_Control_L, Gdk.KEY_Control_R,
                Gdk.KEY_Alt_L, Gdk.KEY_Alt_R, Gdk.KEY_Super_L, Gdk.KEY_Super_R, Gdk.KEY_Meta_L,
                Gdk.KEY_Meta_R, Gdk.KEY_ISO_Level3_Shift, Gdk.KEY_Caps_Lock].includes(k))
                return Gdk.EVENT_STOP;
            if (!mods && k === Gdk.KEY_Escape) {
                dlg.close();
                return Gdk.EVENT_STOP;
            }
            if (!mods && k === Gdk.KEY_BackSpace) {
                settings.set_strv(anahtar, []);
                dlg.close();
                return Gdk.EVENT_STOP;
            }
            if (!mods && tekBasinaOlmaz(k)) {
                durum.description = 'Bu tuş tek başına olmaz: oyunda ve yazarken çalışmaz hale gelir.\n' +
                    'Super (⌘), Ctrl ya da Alt ile birlikte bas. (F tuşları tek başına olur.)';
                return Gdk.EVENT_STOP;
            }
            const ad = Gtk.accelerator_name_with_keycode(null, k, keycode, mods);
            const diger = anahtar === 'kayit-tusu' ? 'duraklat-tusu' : 'kayit-tusu';
            if (settings.get_strv(diger)[0] === ad) {
                durum.description = 'Bu tuş zaten öbür işe atanmış. Başka bir tuşa bas.';
                return Gdk.EVENT_STOP;
            }
            settings.set_strv(anahtar, [ad]);
            dlg.close();
            return Gdk.EVENT_STOP;
        });
        dlg.add_controller(ek);
        dlg.present(window);
    };
    satir.connect('activated', yakala);
    degistir.connect('clicked', yakala);
    return satir;
}

export default class OyunKaydiAyar extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const s = this.getSettings();
        window.set_default_size(620, 760);
        window.set_title('Oyun Kaydı');
        const sayfa = new Adw.PreferencesPage({title: 'Oyun Kaydı', icon_name: 'media-record-symbolic'});
        window.add(sayfa);

        const tuslar = new Adw.PreferencesGroup({title: 'Tuşlar',
            description: 'Kayıt sırasında ekranın sol üstünde minik REC (duraklatınca PAUSE) yazar. ' +
                'Pencere kaydında bu işaret videoya girmez.'});
        tuslar.add(tusSatiri(window, s, 'kayit-tusu', 'Kaydı başlat / durdur',
            'Bir kez bas: başlar. Yine bas: durur ve kaydedilir.'));
        tuslar.add(tusSatiri(window, s, 'duraklat-tusu', 'Duraklat / devam ettir',
            'Duraklatılan kısım videoya girmez.'));
        sayfa.add(tuslar);

        const kayit = new Adw.PreferencesGroup({title: 'Kayıt'});
        const secim = (baslik, alt, anahtar, secenekler) => {
            const r = new Adw.ComboRow({title: baslik, subtitle: alt,
                model: Gtk.StringList.new(secenekler.map(x => x[1]))});
            const sync = () => (r.selected = Math.max(0, secenekler.findIndex(x => x[0] === s.get_string(anahtar))));
            sync();
            s.connect(`changed::${anahtar}`, sync);
            r.connect('notify::selected', () => {
                const d = secenekler[r.selected]?.[0];
                if (d && d !== s.get_string(anahtar))
                    s.set_string(anahtar, d);
            });
            return r;
        };
        kayit.add(secim('Neyi kaydetsin', 'Tuşa bastığın anda önündeki pencere ya da bütün ekran', 'kaynak', [
            ['pencere', 'Öndeki pencere (oyun)'], ['ekran', 'Bütün ekran'],
        ]));
        kayit.add(secim('Kalite', 'Hafif oyunu en az yavaşlatır · Akıcı: saniyede 60 kare, daha ağır', 'kalite', [
            ['hafif', 'Hafif · 720p'], ['normal', 'Normal · 1080p'],
            ['akici', 'Akıcı · 1080p 60'],
        ]));
        const ses = new Adw.ActionRow({title: 'Oyunun sesi',
            subtitle: 'Bilgisayardan çıkan ses her zaman kaydedilir'});
        ses.add_suffix(new Gtk.Image({icon_name: 'audio-volume-high-symbolic', valign: Gtk.Align.CENTER}));
        kayit.add(ses);
        const mik = new Adw.SwitchRow({title: 'Mikrofonu da kaydet', subtitle: 'Konuşmanı da videoya ekler'});
        s.bind('mikrofon', mik, 'active', Gio.SettingsBindFlags.DEFAULT);
        kayit.add(mik);
        sayfa.add(kayit);

        const kl = new Adw.PreferencesGroup({title: 'Kayıtlar klasörü'});
        const klSatir = new Adw.ActionRow({title: 'Klasör', activatable: true});
        const yaz = () => (klSatir.subtitle = evDeKisalt(klasorYolu(s)));
        yaz();
        s.connect('changed::klasor', yaz);
        const ac = new Gtk.Button({label: 'Aç', valign: Gtk.Align.CENTER});
        const degis = new Gtk.Button({icon_name: 'folder-open-symbolic', valign: Gtk.Align.CENTER,
            tooltip_text: 'Başka klasör seç', css_classes: ['flat']});
        const klasoruAc = () => {
            const yol = klasorYolu(s);
            GLib.mkdir_with_parents(yol, 0o755);
            Gtk.FileLauncher.new(Gio.File.new_for_path(yol)).launch(window, null, null);
        };
        ac.connect('clicked', klasoruAc);
        klSatir.connect('activated', klasoruAc);
        degis.connect('clicked', () => {
            const d = new Gtk.FileDialog({title: 'Kayıtlar nereye kaydedilsin?',
                initial_folder: Gio.File.new_for_path(GLib.get_home_dir())});
            d.select_folder(window, null, (dd, res) => {
                try {
                    const f = dd.select_folder_finish(res);
                    if (f?.get_path())
                        s.set_string('klasor', f.get_path());
                } catch {}
            });
        });
        klSatir.add_suffix(degis);
        klSatir.add_suffix(ac);
        kl.add(klSatir);
        sayfa.add(kl);
        return Promise.resolve();
    }
}
