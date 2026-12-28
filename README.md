# Oyun Kaydı

Oyun oynarken kısayol tuşuyla ekran kaydı alan hafif bir GNOME eklentisi.

- `Super + R` kaydı başlatır ve durdurur, `Super + T` duraklatır; tuşlar değiştirilebilir
- Kayıt sırasında sol üstte minik bir REC ya da PAUSE işareti görünür, pencere kaydında videoya girmez
- Yalnızca öndeki pencereyi ya da bütün ekranı, bilgisayarın sesiyle birlikte kaydeder; istersen mikrofonu da ekler
- Üç kalite: 720p, 1080p ve saniyede 60 kare 1080p
- Kayıt yokken arka planda çalışan bir program yoktur

## Kurulum

Gerekenler: GNOME 50, Python 3, PyGObject, GStreamer (pipewire, openh264, fdkaac eklentileri) ve ffmpeg.

```
./install.sh
```

Eklenti ilk kurulumdan sonra oturumu bir kez kapatıp açınca çalışır. Videolar `Videolar/Oyun Kayıtları` klasörüne gider.

## Dosyalar

- `oyun-kaydi@tarik/extension.js`: kısayollar, işaret ve hızlı ayarlar düğmesi
- `oyun-kaydi@tarik/kaydedici.py`: kaydı yapan bölüm
- `oyun-kaydi@tarik/prefs.js`: ayar penceresi
- `dev/`: ayrı bir ekranda deneme araçları
