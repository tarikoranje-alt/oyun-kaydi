# Test penceresi: sürekli hareket eden kutu + saniye sayacı (kayıt/duraklat denemesi için)
import sys, time, gi
gi.require_version('Gtk', '4.0')
from gi.repository import Gtk, GLib
t0 = time.monotonic()
def ciz(_a, cr, w, h):
    t = time.monotonic() - t0
    cr.set_source_rgb(0.1, 0.15, 0.3); cr.paint()
    x = (t * 200) % (w - 80)
    cr.set_source_rgb(1, 0.6, 0.1); cr.rectangle(x, h / 2 - 40, 80, 80); cr.fill()
    cr.set_source_rgb(1, 1, 1); cr.set_font_size(48); cr.move_to(20, 60); cr.show_text(f'{t:5.1f} s')
def akt(app):
    w = Gtk.ApplicationWindow(application=app, title='Test Oyunu', default_width=900, default_height=560)
    d = Gtk.DrawingArea(); d.set_draw_func(ciz); w.set_child(d)
    d.add_tick_callback(lambda *_: (d.queue_draw(), True)[1])
    if '--tam' in sys.argv: w.fullscreen()
    w.present()
GLib.set_prgname('testoyunu')
a = Gtk.Application(application_id='dev.tarik.TestOyunu'); a.connect('activate', akt); a.run([])
