#!/bin/bash
# Oyun Kaydı için ekransız test kabuğu (oturumu kapatmadan).
# Kullanım: hl.sh restart | stop | js 'return ...' | shot DOSYA.png | log
D=$(cd "$(dirname "$0")" && pwd); EXT=$(dirname "$D")/oyun-kaydi@tarik; T=$HOME/.cache/oyun-kaydi-hl
bus() { cat "$T/bus" 2>/dev/null; }
call() { DBUS_SESSION_BUS_ADDRESS=$(bus) gdbus call --session --dest org.gnome.Shell --object-path /dev/tarik/OyunKaydi --method "dev.tarik.OyunKaydi.$1" "$2"; }
case "$1" in
stop) pkill -f "[g]nome-shell --headless --virtual-monitor (1280x800|2560x1600)"; sleep 1 ;;
restart)
  "$0" stop
  mkdir -p "$T/config/glib-2.0/settings" "$T/data/gnome-shell/extensions" "$T/cache"
  cat > "$T/bus.xml" <<B
<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><type>session</type><listen>unix:dir=$T</listen><auth>EXTERNAL</auth>
<policy context="default"><allow send_destination="*" eavesdrop="true"/><allow eavesdrop="true"/><allow own="*"/></policy></busconfig>
B
  printf "[org/gnome/shell]\nenabled-extensions=['oyun-kaydi@tarik']\nwelcome-dialog-last-shown-version='999'\n\n[org/gnome/desktop/interface]\nenable-hot-corners=false\nenable-animations=false\n\n[org/gnome/shell/extensions/oyun-kaydi]\nklasor='$T/kayitlar'\n" > "$T/config/glib-2.0/settings/keyfile"
  cat > "$T/start.sh" <<B
#!/bin/bash
export OYUN_KAYDI_DEV=1 XDG_CONFIG_HOME=$T/config XDG_DATA_HOME=$T/data XDG_CACHE_HOME=$T/cache GSETTINGS_BACKEND=keyfile
export OYUN_KAYDI_SES=\${OYUN_KAYDI_SES:-kayit-test.monitor}
export OYUN_KAYDI_MIK=\${OYUN_KAYDI_MIK:-kayit-test.monitor}
unset WAYLAND_DISPLAY DISPLAY
echo "\$DBUS_SESSION_BUS_ADDRESS" > $T/bus
exec gnome-shell --headless --virtual-monitor ${BOYUT:-1280x800} > $T/shell.log 2>&1
B
  chmod +x "$T/start.sh"
  rm -rf "$T/data/gnome-shell/extensions/oyun-kaydi@tarik"
  cp -r "$EXT" "$T/data/gnome-shell/extensions/"
  setsid /usr/bin/dbus-run-session --dbus-daemon=/usr/bin/dbus-daemon --config-file="$T/bus.xml" -- "$T/start.sh" > "$T/drs.log" 2>&1 < /dev/null &
  sleep 8
  for i in $(seq 1 10); do call Js 'Main.overview.hide(); return Main.overview.visible' >/dev/null 2>&1; sleep 1; done ;;
js) call Js "$2" ;;
shot) call Screenshot "$2" ;;
log) grep -n "JS ERROR\|Oyun Kayd\|Error\|GStreamer" "$T/shell.log" | tail -${2:-20} ;;
esac
