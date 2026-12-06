# Choʻpon AI — loyiha qoidalari

## Mahsulot
Qoʻychilik uchun raqamli ekotizim: GPS/IoT boʻyinbogʻ va quloq birkasi, fermer ilovasi, veb-dashboard, AI tahlil.
Auditoriya: 30–60 yoshli qishloq fermerlari (telefondan, quyosh ostida) + xoʻjaliklar, davlat, investorlar.

## Ohang
- Sodda, hurmatli, vahimasiz. "Siz" deb murojaat. Texnik atama yoʻq.
- ✓ "3 ta qoʻy suruvdan uzoqlashdi." ✗ "3 ta obyekt geozona perimetridan chiqdi."
- Oʻzbek lotinida faqat `ʻ` (U+02BB) va `ʼ` (U+02BC). Brend nomi: **Choʻpon AI** (ikki soʻz).

## Brend
Toʻliq roʻyxat: `brand/tokens.css`.
- Fon: Jun `#F4F0E6` (60%) · Asosiy: Yaylov `#1F4D3A` (30%) · Aksent: Signal `#D9F24A`, Tuproq `#B8793A` (10%)
- Matn: Tun `#16201B`; ikkinchi darajali `#3A4540`; kichik matnda tuproq oʻrniga `#8A5A2B`
- Holatlar: Normal `#2E9E5B` · Diqqat `#F2A900` (ustida qora matn) · Xavf `#D7322B` (ustida oq) · Aloqasiz `#6B726E`
- Holat hech qachon faqat rang bilan berilmaydi: rang + ikonka shakli (✓ ◆ ▲ –) + soʻz
- Shriftlar: Onest (400/500/600/700/800) — hammasi; JetBrains Mono (500/600) — faqat raqam, ID, summa, koordinata
- Radiuslar: 10 / 14 / 18 / 24 px. Soya deyarli yoʻq. Gradient yoʻq. Emoji yoʻq (Telegram xabardan tashqari).
- Logo: `brand/logo.svg`, `brand/logo-mark.svg` — oʻzgartirma, choʻzma, soya qoʻshma.

## Accessibility (majburiy)
- Kontrast ≥ 4.5:1, ogohlantirish va asosiy matn ≥ 7:1
- Bosish maydoni ≥ 48 px (ilovada 56 px)
- `prefers-reduced-motion` hurmat qilinadi
- Formalarda har bir xato matn bilan, `aria-invalid` + `aria-describedby`

## Xarajatlar — hisob-kitob qoidalari
- Toifalar: `BUY` (Qoʻy sotib olish), `FEED` (Yem-xashak), `MED` (Dori va qoʻshimcha). Keyin: `VET`, `TRANSPORT`, `OTHER`.
- Qoʻy sotib olish narxi `Sheep.purchasePrice` da saqlanadi va BUY toifasiga qoʻshiladi.
- Umumiy (FEED + MED) xarajat suruvdagi **faol** qoʻylarga teng boʻlinadi, agar xarajat aniq qoʻyga bogʻlanmagan boʻlsa (`sheepId = null`).
- Qoʻy boʻyicha jami = purchasePrice + unga bogʻlangan xarajatlar + umumiy xarajat ulushi.
- "1 qoʻyga" = jami / faol qoʻylar soni.
- "Boqish xarajati %" = (FEED + MED) / BUY × 100, bir kasr bilan.
- Pul: `Int` (soʻm), float ishlatilmaydi. Format: `Intl.NumberFormat('ru-RU')` + NBSP → oddiy boʻsh joy.
- Sana: `DD.MM.YYYY`. Davr filtri: oy / yil / hammasi.

## Kod
- Server Components default; client faqat interaktivlik uchun
- Komponentlar: `src/components/{landing,cabinet,ui}`
- Matnlar faqat `messages/*.json` da, kodda qattiq yozilgan matn yoʻq
- Har bir server action Zod bilan tekshiriladi va foydalanuvchi faqat oʻz fermasi maʼlumotini koʻradi
