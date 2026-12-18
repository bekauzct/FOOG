# foogpro

Mahalla futboli haqidagi o'yin: mahalla xaritasi, mashqlar, ko'cha o'yinlari, "har kim o'z darvozasi", battle arena (juggling), mahallalar (tasodifiy mahalla, takliflar, ko'chish, sotib olish; har mahallada 3–10 kishi, kam bo'lsa botlar to'ldiradi).

```
foogpro/
  game/     o'yin (index.html + shriftlar + foogpro.apk) — serverda https://foog.uz/foogpro/
  server/   server.js — Node 18+, tashqi paketlarsiz: o'yinni beradi, saqlaydi, mahallalarni boshqaradi
  deploy/   install.sh — serverga bitta buyruq bilan o'rnatish/yangilash
  android/  Android ilova (APK) manbasi: build.sh, assets/ (migrate.html, offline.html)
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
| `POST join {look, ref, src}` | `ref` — taklif qilgan o'yinchi ID'si (havoladagi `?ref=`), `src` — qayerdan keldi (`?utm_source=`) |
| `GET stats?key=...` | kunlik statistika (faqat `STATS_KEY` o'rnatilgan bo'lsa ochiq) |
| `POST visit {v, src}` | kunlik tashrif hisobi (tasodifiy qurilma belgisi, serverda faqat xeshi) |
| `GET push-key`, `POST push-sub`, `POST push-unsub` | telefonga push-bildirishnoma obunasi |

## O'sish: mahallalar, taklif havolasi, statistika

- **Mahallalar to'lmaydi:** barcha mahallalar 10/10 bo'lsa, server avtomatik yangi mahalla ochadi (Chilonzor, Yunusobod, ... ro'yxat tugasa "Mahalla N").
- **Taklif havolasi:** o'yinda ☰ menyusi yoki "Mahallalar" oynasida "Do'st taklif qilish" tugmasi bor. Havola `.../foogpro/?ref=<ID>` ko'rinishida. Shu havola bilan kirgan yangi o'yinchi (joy bo'lsa) taklif qilganning mahallasiga tushadi, ikkalasi ham +5 000 so'm oladi. Bitta o'yinchi kuniga eng ko'pi 10 ta taklif uchun bonus oladi.
- **Kanal havolalari:** reklama havolasiga `?utm_source=telegram`, `?utm_source=tiktok`, `?utm_source=insta` kabi qo'shing, statistika har bir manbadan nechta yangi o'yinchi kelganini ko'rsatadi.
- **Kunlik statistika:** serverda (faqat o'qiydi). "Kirdi" ustuni o'yinni ochgan qurilmalar soni (ro'yxatdan o'tmaganlar ham, APK ham), kuniga bir marta:

```bash
sudo node /opt/foogpro/server/stats.js      # oxirgi 14 kun
sudo node /opt/foogpro/server/stats.js 30   # oxirgi 30 kun
```

Ko'rsatadi: jami o'yinchilar, har kuni yangi, faol, taklif orqali kelganlar, kecha kelganlardan nechtasi qaytdi va manbalar. Ma'lumot `/var/lib/foogpro/stats.json` da (Toshkent vaqti bo'yicha kunlar).

Brauzerdan ko'rish uchun xizmatga `STATS_KEY=<maxfiy-so'z>` muhit o'zgaruvchisini qo'shsangiz, `https://foog.uz/foogpro/api/stats?key=<maxfiy-so'z>` ochiladi. Kalit qo'yilmasa bu manzil yopiq.

Eski APK'da (v1.1) "Telegramda yuborish" tugmasi ko'rinmaydi, chunki u tashqi havolalarni o'zida ochib yuboradi. Yangi APK'da (v1.2+) havolalar telefonning o'z ilovasida (Telegram, brauzer) ochiladi, tugma bor.

## Takliflar: xabar va qabul/rad javobi

- Taklif yuborganda u "Mahallalar" oynasidagi **"Yuborgan takliflaringiz"** ro'yxatiga tushadi: ⏳ javob kutilmoqda, ✅ qabul qildi, ❌ rad etdi yoki eskirdi.
- Taklif qilingan o'yinchi Qabul yoki Rad bossa, taklif qilganga o'yin ichida xabar chiqadi ("Vali taklifingizni qabul qildi...").
- Yangi taklif kelganda o'yinchiga ham xabar chiqadi, faqat ✉ soni emas.
- Xabarlar o'yin ochiq bo'lganda keladi (xaritada har 30 soniyada yoki "Yangilash" bosilganda). O'yin yopiq bo'lsa telefonga push-bildirishnoma keladi (pastda).

## Telefonga push-bildirishnoma

O'yin yopiq bo'lsa ham telefonga xabar keladi: yangi taklif, taklifingiz qabul yoki rad qilindi, havolangiz orqali do'stingiz keldi.

- **Qanday ishlaydi:** brauzerning Web Push xizmati (Android Chrome'da Google FCM orqali). Tashqi paket yo'q: shifrlash (RFC 8291) va VAPID imzosi (RFC 8292) `server/push.js` da Node'ning o'z `crypto` moduli bilan.
- **Kalitlar:** server birinchi ishga tushganda `/var/lib/foogpro/vapid.json` faylini o'zi yaratadi (faqat `foogpro` foydalanuvchisi o'qiy oladi). Repoga tushmaydi. Bu faylni o'chirsangiz, hamma obunalar bekor bo'ladi va o'yinchilar o'yinga qayta kirganda obuna yangilanadi.
- **Ruxsat:** sahifa ochilganda so'ralmaydi. Birinchi taklif yuborilganda yoki kelganda o'yin bir marta "Telefonga xabar kelsinmi?" deb so'raydi. "Pauza" menyusida "🔔 Bildirishnoma" tugmasi bilan yoqish/o'chirish mumkin.
- **Qayerda ishlaydi:** Android Chrome (sayt yoki "Bosh ekranga qo'shish" bilan o'rnatilgan ilova), kompyuterda Chrome, Edge, Firefox. iPhone'da faqat Safari'da "Bosh ekranga qo'shish" qilib, o'sha belgidan ochilganda (iOS 16.4+).
- **APK'da ishlamaydi:** APK ichidagi WebView brauzer push'ini qo'llamaydi. Buning uchun Firebase loyihasi, undan `google-services.json`, APK'ga Firebase Messaging qo'shib qayta yig'ish va serverga FCM orqali yuborish kerak bo'ladi.
- **Server talabi:** serverdan tashqariga HTTPS (443) chiqishi ochiq bo'lishi kerak (`fcm.googleapis.com`, Mozilla, Apple, Microsoft push xizmatlari). Server faqat shu xizmatlarga yuboradi, boshqa manzilni obuna qilib bo'lmaydi.
- **Yangi API:** `GET push-key`, `POST push-sub {pid, token, sub}`, `POST push-unsub {pid, token, endpoint}`. Bir o'yinchiga 3 tagacha qurilma.

## Android ilova (APK) va telefon holati

- **Yuklab olish:** o'yinning bosh menyusida va ☰ menyusida "📲 Android ilova vX" tugmasi bor (iPhone'da ko'rinmaydi). U `https://foog.uz/foogpro/foogpro.apk` ni yuklaydi. Versiya `game/apk.json` da (`versionCode`, `versionName`, hajm, sha256). Server `.apk` va `apk.json` ni keshlamasdan beradi, shuning uchun yangilangandan keyin darrov eng yangisi tushadi.
- **Ilova doim eng yangi o'yin:** v1.2 dan boshlab APK o'yinni ichiga olmaydi, `https://foog.uz/foogpro/` ni ochadi. O'yin serverda yangilansa, ilova ham yangi bo'ladi, APK'ni qayta o'rnatish shart emas. Internet bo'lmasa "Qayta urinish" sahifasi chiqadi.
- **Yangi APK chiqsa:** ilova o'zini `foogproAPK/<versionCode>` deb tanitadi. `apk.json` dagi versiya kattaroq bo'lsa, o'yinda "⬆ Yangi versiya" tugmasi chiqadi.
- **Eski APK'dan o'tish:** v1.2 birinchi ochilganda eski APK (v1.1) shu telefonda saqlagan o'yinni bir marta ko'chiradi (`assets/migrate.html`). Bu faqat yangi APK eski kalit bilan imzolangan bo'lsa ishlaydi; boshqa kalit bilan bo'lsa telefon eskisini o'chirib o'rnatishni so'raydi, unda o'yinchi ☰ menyusidagi hisob kodi bilan kiradi.
- **Tik va yotiq:** o'yin ikkala holatda ishlaydi. Tik turganda yuqori panel ikki qatorga tushadi, maydon (o'yin, mashqlar, arena) tepada, joystik va tugmalar pastda. APK'da `screenOrientation="fullUser"` (telefonning avto-burish sozlamasiga bo'ysunadi), sayt manifestida `orientation: any`.
- **APK yig'ish:** GitHub Actions (`.github/workflows/foogpro-apk.yml`). `foogpro` branchiga `android/` o'zgarishi tushganda yoki Actions'da "Run workflow" bosilganda APK yig'iladi, imzolanadi va `game/foogpro.apk` + `game/apk.json` shu branchga commit qilinadi. Buning uchun repo sozlamalarida (Settings → Secrets and variables → Actions) ikkita sir kerak: `FOOGPRO_KEYSTORE_B64` va `FOOGPRO_KS_PASS`. Kalit yo'q bo'lsa, uni `KS_PASS='parol' sh android/new-key.sh` bilan bir marta yarating: u `foogpro.keystore` (xavfsiz saqlang) va sirga qo'yiladigan `foogpro.keystore.b64` ni beradi. 10-dekabrdagi v1.1 boshqa kalit bilan imzolangan, shuning uchun uni o'rnatganlar eski ilovani o'chirib, v1.2 ni o'rnatadi va ☰ dagi hisob kodi bilan kiradi. Keyin serverda `install.sh` ni qayta ishga tushiring. Qo'lda yig'ish: `android/build.sh` dagi izohga qarang.
