# Cho‘pon AI — iqtisodiy ekotizim (MVP)

Server-authoritative virtual qishloq xo‘jaligi iqtisodiyoti. MVP zanjiri:
**investor 5 000 VSOM → tovuq → yem va suv → tuxum → ombor → bozor → transport → ledger’da P&L.**

Faqat virtual so‘m (VSOM). Real pul, pul yechish va real aktivlar arxitektura darajasida yo‘q (`docs/ARCHITECTURE.md` §4.5).

## Tuzilma

```
chopon/
  apps/api/   NestJS 10 + Drizzle ORM + PostgreSQL 16 + Redis 7 + BullMQ
              src/main.ts (HTTP API, /api/v1, Swagger: /api/docs) · src/worker.ts (simulyatsiya tick + outbox relay)
              src/modules/  identity · ledger · inventory · catalog · config · clock · utilities · animals · investment · market · logistics
              drizzle/      migratsiyalar (0001_constraints.sql — ledger muvozanati, o‘zgarmaslik, manfiy qoldiq taqiqi)
  apps/web/   Next.js 15 + Tailwind + TanStack Query + next-intl (uz / ru / en)
  docs/       ARCHITECTURE · DATABASE · ECONOMY · API · ROADMAP
```

## Ishga tushirish

Talablar: Node.js 20+, Docker (yoki o‘zingizning Postgres 16 + Redis 7).

```bash
docker compose up -d                       # Postgres :5433, Redis :6380 (foog bilan to‘qnashmaydi)
npm install
cd apps/api
cp .env.example .env                       # DATABASE_URL portini 5433 ga moslang
npm run migrate && npm run seed            # jadvallar + dunyo "main", NPC tashkilotlar, config v1
npm run build
npm start                                  # API  http://localhost:4100/api/v1
npm run start:worker                       # simulyatsiya: 1 tick = 2,5 daqiqa, 1 o‘yin kuni = 1 real soat

cd ../web && cp .env.example .env.local    # NEXT_PUBLIC_DEV_LOGIN=true — sinov uchun botsiz kirish
npm run build && npm start                 # http://localhost:3100
```

Eslatma: API’ni `tsx` bilan ishga tushirmang — u NestJS uchun kerakli decorator metadata’ni chiqarmaydi. `npm run dev` (tsc + node --watch) ishlating.

## Testlar

Har modul o‘z test bazasida (masalan `chopon_test`):

```bash
cd apps/api
TEST_DATABASE_URL=postgresql://chopon:chopon@127.0.0.1:5433/chopon_test npm run migrate   # bir marta
TEST_DATABASE_URL=postgresql://chopon:chopon@127.0.0.1:5433/chopon_test npx vitest run
```

Holat (2026-12-07): **131 test, hammasi o‘tadi** — identity 11, ledger 18, inventory/catalog/config/seed 23, simulyatsiya 27, bozor/logistika 43, to‘liq e2e ssenariy 9.

E2E ssenariy (`test/e2e/investor-scenario.e2e.spec.ts`) to‘liq ilovani HTTP orqali yuritadi: starter kit → 72 tick → 2 tuxum → savdo → yetkazib berish → ledger va inventory reconciliation, anti-cheat tekshiruvlari, tick’ni qayta ishlatish idempotentligi.

## Phase 0 hujjatlaridan farqlar

- **ORM: Prisma o‘rniga Drizzle.** Qurilish muhitida Prisma dvigatellarini yuklab bo‘lmadi. Drizzle sof TypeScript, binar fayl talab qilmaydi; schema `apps/api/src/db/schema.ts`.
- Ledger’da `revenue/expense` hisoblari hozircha ishlatilmaydi — to‘lovlar `cash → cash` o‘tkazma, P&L `tx_type` bo‘yicha hisoblanadi (pastga qarang).

## Ma’lum kamchiliklar (keyingi bosqich)

1. **Kredit-normal hisoblar.** `allow_negative=false` hamma org hisoblariga qo‘llanadi, shuning uchun revenue/liability hisoblari kredit qoldiq ushlay olmaydi. To‘g‘ri yechim: «normal tomon» bo‘yicha tekshiruv (asset/expense ≥ 0, revenue/liability/equity ≤ 0).
2. **Starter kit pulni to‘liq sarflaydi** — investor birinchi 3 kun ferma xizmat haqini (60 VSOM/kun) to‘lay olmaydi, stress oshadi, 3 kunda 2,4 emas 2 tuxum. Balans qarori kerak: bonusni oshirish yoki xizmat haqini to‘plamga qo‘shish.
3. **NPC do‘kon taklif bo‘lmaganda band shiftida (1 000 VSOM) xarid qiladi** — o‘yinchi xaridorlar u bilan raqobatlasha olmaydi. Narx formulasini kalibrlash kerak.
4. O‘z-o‘zi bilan savdo xato bermaydi, jimgina o‘tkazib yuboriladi (o‘zaro mos kelmaydi).
5. Idempotency kaliti jarayon o‘rtada qulasa `in_progress` holatida qolib ketadi (muddat/qayta olish yo‘q).
6. Model konstantalari (stress/sog‘liq) hali `animal-model.ts` da, config’ga ko‘chirilmagan. Suv quvvati limiti config sxemasida yo‘q.
7. Rate limiting global (300/daqiqa); auth va pul endpointlari uchun alohida qattiqroq limitlar qo‘yilmagan.
8. Sut, jun, go‘sht, dehqonchilik, production engine, ishchilar, qurilish, bank, AI yordamchi — `docs/ROADMAP.md` Phase 3, 5–9.
