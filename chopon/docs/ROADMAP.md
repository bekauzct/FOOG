# Cho‘pon AI — ROADMAP.md

> Holat: Phase 0 — tasdiqlash uchun taklif. Master-prompt 11, 12-bandlari: implementatsiya rejasi va qabul mezonlari.

---

## 1. Asosiy tavsiya: avval bitta to‘liq zanjir

Master-promptda 23 rol, 12 iqtisodiy zanjir, 100+ jadval bor. Hammasini bir vaqtda qurish — bitta ham ishlaydigan funksiyasiz, katta, sinovdan o‘tmagan kod degani. Shuning uchun Phase 1–4 **bitta vertikal zanjirni** to‘liq, production sifatida quradi:

> **Investor 5 000 VSOM → tovuq → yem va suv → tuxum → ombor → bozor → transport → ledger’da P&L**

Bu zanjir barcha yadro modullarni (identity, ledger, inventory, clock, animals, utilities, market, logistics) majburan sinovdan o‘tkazadi. Keyingi zanjirlar (sut, jun, go‘sht, qurilish) shu yadroga **retsept va config** sifatida qo‘shiladi, yangi arxitektura kerak bo‘lmaydi.

Har bir faza oxirida: testlar yashil, hujjatlar yangilangan, demo stendda ishlaydi. Tugallanmagan funksiya UI’da ko‘rinmaydi (feature flag o‘chiq) — «tayyor» deb ko‘rsatilgan soxta tugma bo‘lmaydi.

---

## 2. Fazalar

Hajm baholari bitta tajribali full-stack dasturchi + Claude Code uchun taxminiy. Jamoa kattaroq bo‘lsa qisqaradi.

| Faza | Mazmun | Taxminiy hajm |
|---|---|---|
| **0** | Audit + 5 hujjat (shu hujjatlar) | ✅ tasdiq kutilmoqda |
| **1** | Monorepo, Docker, CI. Identity (Telegram + refresh rotation), RBAC, organizations. **Ledger** (double-entry, triggerlar, idempotency, reconciliation). Audit log. Config versiyalari | 3–4 hafta |
| **2** | Katalog, birliklar. **Inventory** (batch, rezerv, FIFO/FEFO, movements). Clock + tick runner (BullMQ, lock, idempotency). Utilities (suv, elektr — NPC provayder). Animals: tovuq batch, yem, suv, tuxum. Starter kit. Ekonomik simulyator skripti (bot o‘yinchilar) | 4–5 hafta |
| **3** | Production engine (retsept, job lifecycle, xarajatlar). Yem zavodi zanjiri: don → tegirmon → yem. Dehqonchilik: bug‘doy, makkajo‘xori, soya, beda | 3–4 hafta |
| **4** | Marketplace (order book, matching, escrow, komissiya, NPC xaridor/sotuvchi). Logistika (transport, yuk, ETA, sovuq zanjir). **Majburiy e2e ssenariy yashil**. Frontend: dashboard, ferma, ombor, bozor, portfel | 4–5 hafta |
| — | 🚩 **MVP yopiq beta** (50–200 o‘yinchi), iqtisodiyot kalibrovkasi | 2 hafta |
| **5** | Sut zavodi (9 mahsulot retsepti), qo‘ychilik: jun → mato → kiyim, go‘sht kombinati, tuxum saralash | 4 hafta |
| **6** | Energetika (quyosh, shamol, gaz, biogaz — o‘yinchi provayderlar), suv va gaz tarmoqlari, ishchilar va mehnat bozori (NPC + o‘yinchi) | 4 hafta |
| **7** | Qurilish (materiallar, loyihalar), texnika va uskuna (eskirish, servis), chiqindilarni qayta ishlash (aylanma iqtisodiyot) | 4 hafta |
| **8** | Investor portfeli (ulushlar, ikkilamchi bozor), virtual bank (kredit), sug‘urta, soliqlar. **Faqat virtual** | 3 hafta |
| **9** | AI yordamchi (read-only + draft actions), interaktiv iqtisodiy xarita, analitika. ru/en tarjima | 3–4 hafta |
| **10** | Security audit, RLS, load test, backup/restore sinovi, production deploy, monitoring | 2–3 hafta |

Jami: taxminan 9–11 oy. MVP (Phase 1–4) ≈ 4 oy.

---

## 3. Qabul mezonlari

### 3.1. Umumiy (har bir faza uchun)

- [ ] Yangi kodga unit test, modullar chegarasiga integration test; CI yashil.
- [ ] `dependency-cruiser` modul chegaralari buzilmagan.
- [ ] OpenAPI spetsifikatsiyasi yangilangan, hujjatlar (`docs/*.md`) yangilangan.
- [ ] Tugallanmagan funksiya feature flag ortida va UI’da ko‘rinmaydi.
- [ ] Demo va real ma’lumot aralashmagan (`seed:demo` faqat demo world’da).

### 3.2. Phase 1 — Ledger

- [ ] Muvozanatsiz journal entry DB darajasida rad etiladi.
- [ ] `ledger_postings` ga UPDATE/DELETE har qanday roldan (super_admin DB foydalanuvchisi bundan mustasno emas, faqat migratsiya roli) rad etiladi.
- [ ] Bir xil `Idempotency-Key` bilan 100 ta parallel so‘rov → aynan 1 ta entry.
- [ ] 1 000 ta parallel transfer bitta wallet’dan → balans hech qachon manfiy emas, yakuniy balans = kutilgan.
- [ ] Reconciliation: `SUM(balance) = 0` va `balance = SUM(postings)` har hisob uchun.
- [ ] Refresh token qayta ishlatilsa butun oila bekor qilinadi (test).

### 3.3. Phase 2 — Inventory va simulyatsiya

- [ ] `available < requested` bo‘lsa sarflash/sotish rad etiladi (parallel testda ham).
- [ ] Har `inventory_batches.quantity` = `SUM(movements.delta)` (inventory reconciliation testi).
- [ ] Bir tick’ni 2 marta (parallel va ketma-ket) ishga tushirish → mahsulot va pul o‘zgarishi bir martalik bilan bir xil.
- [ ] Worker tick o‘rtasida o‘ldirilsa → qayta ishga tushganda tick to‘g‘ri yakunlanadi, dublikat yo‘q.
- [ ] Yem berilmagan tovuq 2 kundan keyin tuxum bermaydi; suv yo‘q bo‘lsa tezroq.
- [ ] 1 000 000 hayvon (batchlarda) bilan bitta tick < 30 soniya (tick oralig‘i 150 soniya).
- [ ] 90 kunlik bot-simulyatsiya: pul massasi o‘sishi config’dagi chegarada, CPI ±20% ichida.

### 3.4. Phase 3 — Production

- [ ] Resurs yetmasa job `reserved` ga o‘tmaydi; rezerv atomik (hammasi yoki hech narsa).
- [ ] Cancel → barcha rezervlar qaytariladi.
- [ ] Completed job: inputlar aynan retsept bo‘yicha kamaygan, output kirim, `production_job_costs` yig‘indisi = output `cost_basis`.
- [ ] Elektr uzilsa job `paused`, qaytganda davom etadi.

### 3.5. Phase 4 — Majburiy ssenariy (master-prompt 24-band)

Avtomatik e2e test, toza bazada:

1. [ ] Investor ro‘yxatdan o‘tadi, 5 000 VSOM bonus oladi (ledger: `system:mint` → investor).
2. [ ] Starter kit sotib oladi → balans 0, tovuq batch, 0,36 kg yem fermada.
3. [ ] 3 o‘yin kuni o‘tadi (tezlashtirilgan clock) → yem 0, ~2,4 tuxum (deterministik seed bilan aniq son).
4. [ ] Tuxumlar `animal_product` movement bilan omborga kirgan, har biri yem sarfiga bog‘langan.
5. [ ] Sell order → boshqa o‘yinchining buy order’i bilan match → escrow.
6. [ ] Shipment yaratiladi → `in_transit` → `delivered`; xaridor omborida tuxum paydo bo‘ladi, sotuvchida kamayadi.
7. [ ] Escrow bo‘shaydi: sotuvchi +tushum −komissiya, xaridor −to‘lov, `system:fees` +komissiya.
8. [ ] Investor P&L: tushum − (tovuq amortizatsiyasi + yem + xizmat haqi + komissiya + transport) — ledger bilan bir xil.
9. [ ] Butun ssenariydan keyin ledger va inventory reconciliation yashil.

Shu bilan birga:
- [ ] O‘z-o‘zi bilan savdo (bir tashkilot buy+sell) rad etiladi.
- [ ] Browser DevTools orqali narx/miqdor yuborish urinishi `400 forbidden_field`.

### 3.6. Phase 10 — Production

- [ ] OWASP ASVS L2 tekshiruvi, tashqi penetratsion test (tavsiya).
- [ ] Load test: 1 000 parallel foydalanuvchi, p95 < 300 ms (o‘qish), < 800 ms (order).
- [ ] Backup’dan to‘liq tiklash sinovi hujjatlashtirilgan, RPO ≤ 15 daqiqa, RTO ≤ 2 soat.
- [ ] Grafana: tick davomiyligi, outbox lag, DLQ hajmi, pul massasi, CPI — alertlar bilan.

---

## 4. Tasdiqlash kerak bo‘lgan qarorlar

1. **Joylashuv:** alohida repo (`bekauzct/chopon`) yoki shu repoda `chopon/` papka? Tavsiya — alohida repo, alohida DB.
2. **Backend:** NestJS (master-prompt tavsiyasi, tavsiya etaman) yoki foog’dagi Express’ni davom ettirish?
3. **Login:** faqat Telegram (foog kabi) yoki Telegram + email/parol?
4. **Mahsulot yo‘nalishi:** Cho‘pon AI ilgari qo‘y monitoringi ekotizimi sifatida tasvirlangan edi. Bu iqtisodiy o‘yin o‘sha mahsulotning bir qismimi (masalan, real fermerlar uchun o‘rgatuvchi simulyator) yoki alohida mahsulotmi? Bu brend, landing va MVP’dagi birinchi hayvon (tovuq yoki qo‘y) tanlovini o‘zgartiradi.
5. **MVP zanjiri:** tovuq-tuxum (master-promptdagi majburiy ssenariy) yoki qo‘y (Cho‘pon brendiga yaqinroq)? Tavsiya — tovuq: sikl qisqa, test oson. Qo‘y Phase 5 da.
6. **Real pul:** Phase 8 dan keyin ham o‘chirilgan qoladi — yuridik xulosa olinmaguncha. Tasdiqlaysizmi?
