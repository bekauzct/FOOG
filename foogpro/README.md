# foogpro

Mahalla futboli haqidagi o'yin: mahalla xaritasi, mashqlar, ko'cha o'yinlari, "har kim o'z darvozasi", battle arena (juggling), mahallalar (tasodifiy mahalla, takliflar, ko'chish, sotib olish; har mahallada 3–10 kishi, kam bo'lsa botlar to'ldiradi).

```
foogpro/
  game/     o'yin (index.html + shriftlar + foogpro.apk) — serverda https://foog.uz/foogpro/
  server/   server.js — Node 18+, tashqi paketlarsiz: o'yinni beradi, saqlaydi, mahallalarni boshqaradi
  deploy/   install.sh — serverga bitta buyruq bilan o'rnatish/yangilash
  android/  WebView APK manbasi (build.sh)
```

## Serverga o'rnatish / yangilash

```bash
curl -fsSL https://raw.githubusercontent.com/bekauzct/foog/main/foogpro/deploy/install.sh | sudo bash
```

Skript: kodni GitHub'dan oladi → `/opt/foogpro` ga qo'yadi → `foogpro` systemd xizmatini 4100-portda ishga tushiradi → nginx'dagi `foog.uz` server blokiga `include snippets/foogpro.conf;` qo'shadi (zaxira nusxa bilan, `nginx -t` o'tmasa qaytaradi). Mavjud foog sayti, API va PM2 jarayonlariga tegmaydi.

O'yinchilar ma'lumoti: `/var/lib/foogpro` (`world.json` + `players/*.json`), kunlik zaxira `/var/backups/foogpro` (14 kun).
Sozlamalar: `DOMAIN=foog.uz PORT=4100 BRANCH=main` (skriptdan oldin yozib o'zgartirish mumkin).

## API (`/foogpro/api/...`)

| So'rov | Vazifasi |
|---|---|
| `POST join {look}` | yangi o'yinchi → tasodifiy mahalla, `pid` + `token` |
| `GET/PUT save` | o'yinni serverda saqlash / yuklash |
| `POST me`, `GET world` | mahallalar va takliflar |
| `POST move {to}` | ko'chish (mahallada eng ko'pi 10 kishi) |
| `POST buy {m}` | mahallani sotib olish (bitta egasi bo'ladi) |
| `POST invite {to}`, `POST invite-reject {m}` | real o'yinchiga taklif |
