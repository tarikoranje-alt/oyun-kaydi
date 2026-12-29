#!/bin/bash
# Oyun Kaydı eklentisini kurar / günceller.
set -e
D=$(cd "$(dirname "$0")" && pwd); U=oyun-kaydi@tarik
H=$HOME/.local/share/gnome-shell/extensions/$U
mkdir -p "$(dirname "$H")"
glib-compile-schemas "$D/$U/schemas" 2>/dev/null || [ -f "$D/$U/schemas/gschemas.compiled" ]
rm -rf "$H.yeni"; cp -r "$D/$U" "$H.yeni"; rm -rf "$H"; mv "$H.yeni" "$H"
mkdir -p "$(xdg-user-dir VIDEOS)/Oyun Kayıtları"
mkdir -p "$HOME/.local/share/applications"
cat > "$HOME/.local/share/applications/oyun-kaydi.desktop" <<D
[Desktop Entry]
Type=Application
Name=Oyun Kaydı
Comment=Kısayol tuşuyla ekran kaydı: tuşlar, kalite, kayıt klasörü
Exec=gnome-extensions prefs $U
Icon=media-record
Keywords=kayıt;ekran;video;record;oyun;
Categories=AudioVideo;Recorder;
D
python3 - "$U" <<'P'
import ast, subprocess, sys
u = sys.argv[1]
cur = ast.literal_eval(subprocess.check_output(['gsettings', 'get', 'org.gnome.shell', 'enabled-extensions'], text=True).replace('@as ', ''))
if u not in cur:
    cur.append(u)
    subprocess.check_call(['gsettings', 'set', 'org.gnome.shell', 'enabled-extensions', str(cur)])
P
echo "Kuruldu. Yeni eklenti: oturumu bir kez kapatıp açınca çalışır."
