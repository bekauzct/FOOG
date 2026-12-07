# Cho‘pon AI — ARCHITECTURE.md

> Holat: **Phase 0 — tasdiqlash uchun taklif**. Kod hali yozilmagan.
> Sana: 2026-12-07

Ushbu hujjat master-promptdagi 1, 2, 5, 10-bandlarni qamraydi: joriy holat auditi, taklif etilayotgan arxitektura, modullar bog‘liqlik grafi va xavfsizlik modeli. Ma’lumotlar bazasi `DATABASE.md` da, iqtisodiyot `ECONOMY.md` da, API va eventlar `API.md` da, reja va qabul mezonlari `ROADMAP.md` da.

---

## 1. Joriy arxitektura auditi

### 1.1. Nima tekshirildi

| Manba | Natija |
|---|---|
| `github.com/bekauzct/FOOG` — `main` (oxirgi commit 2026-10-16) | foog futbol platformasi. Cho‘pon kodi **yo‘q** |
| Branch `claude/blissful-hypatia-x52rkd` (2026-12-01) | faqat stiker PNG fayllari |
| Branch `claude/fervent-pascal-a34kn0` (2026-11-22) | PrintShare landing sahifasi |
| Branch `claude/practical-hypatia-trzo8f` | `main` ga merge qilingan |
| `foog.uz/choppnai` | sahifa ochilmadi (client error) |
| Repoda `chopon`, `cho'pon`, `choppn` qidiruvi | moslik yo‘q |

**Xulosa:** Cho‘pon AI uchun mavjud backend, database yoki UI yo‘q. Saqlanishi kerak bo‘lgan ishlayotgan funksiya ham, o‘chirib yuborilishi mumkin bo‘lgan ma’lumot ham yo‘q. Loyiha yangidan quriladi (greenfield). Agar Cho‘pon kodi boshqa joyda (boshqa repo, serverdagi papka, lokal kompyuter) bo‘lsa, Phase 1 dan oldin uni ko‘rsatish kerak.

### 1.2. Qayta ishlatsa bo‘ladigan foog bazasi

foog-code ishlab turgan, sinalgan stek. Undan Cho‘pon uchun pattern va tajriba olinadi:

| Qatlam | foog-code | Cho‘pon uchun baho |
|---|---|---|
| Frontend | Next.js 14 App Router, TypeScript, o‘z UI komponentlari, Leaflet | Saqlanadi. Next.js 15 + Tailwind + shadcn/ui ga o‘tiladi |
| Backend | Express 4 + TypeScript, zod validatsiya | Iqtisodiy domen uchun juda kichik. **NestJS** ga o‘tiladi (modul chegaralari, DI, guardlar) |
| ORM / DB | Prisma 5 + PostgreSQL 16, raw SQL `EXCLUDE` constraint | Saqlanadi. Ledger va inventory uchun raw SQL constraint va triggerlar qo‘shiladi |
| Kesh / navbat | Redis 7 (qulf, pub/sub), `setInterval` worker | Redis saqlanadi. `setInterval` o‘rniga **BullMQ** |
| Real vaqt | `ws` + qisqa muddatli WS token + Redis pub/sub | Pattern saqlanadi, NestJS WebSocket Gateway ga ko‘chiriladi |
| Auth | Faqat Telegram (bot telefon so‘raydi), JWT 30 kun, httpOnly cookie | Telegram login qoldiriladi, lekin access 15 daqiqa + refresh rotation |
| Rollar | `users.role` enum: player/owner/admin | Yetarli emas. Ko‘p-rolli RBAC + tashkilot permissionlari |
| Deploy | PM2 + nginx + certbot, docker-compose (faqat Postgres/Redis) | To‘liq Docker image, CI/CD, backup |
| Test | Faqat Playwright e2e skripti (`e2e/flows.js`), unit test yo‘q | Moliya va inventory uchun to‘liq test piramidasi shart |

### 1.3. foog-code’dagi xavfsizlik kuzatuvlari (Cho‘ponda takrorlanmasin)

1. **JWT 30 kunlik, rotation va revoke yo‘q.** O‘g‘irlangan token 30 kun ishlaydi. Cho‘ponda: access 15 daqiqa, refresh token DB’da hash ko‘rinishida, har ishlatilganda almashadi, qayta ishlatilsa butun oila bekor qilinadi.
2. **Rate limiting yo‘q** (API kodida topilmadi). Cho‘ponda: Redis asosidagi limit, ayniqsa bozor, sotib olish va login uchun.
3. **Bitta rol ustuni.** Foydalanuvchi bir vaqtda fermer va investor bo‘la olmaydi. Cho‘ponda: `user_roles` + `organization_members`.
4. **Audit log matn ko‘rinishida, o‘zgarmasligi kafolatlanmagan.** Cho‘ponda: append-only, DB triggeri bilan UPDATE/DELETE taqiqlangan.
5. **Unit/integration test yo‘q.** Moliyaviy tizimda bu qabul qilinmaydi.
6. **Yaxshi tomoni (saqlanadi):** bron uchun ikki qatlamli himoya (Redis qulf + Postgres `EXCLUDE`). Shu yondashuv Cho‘ponda inventory rezervatsiyasi va bozor savdosiga qo‘llanadi.

### 1.4. Joylashuv bo‘yicha qaror (tasdiq kerak)

Tavsiya: Cho‘pon **alohida repozitoriy** (`bekauzct/chopon`) yoki shu repoda alohida `chopon/` papka, **alohida database** bilan. foog bilan bitta DB yoki bitta backend jarayonini bo‘lishish tavsiya etilmaydi: bu iqtisodiy tizimdagi xato yoki yuklama futbol platformasini to‘xtatib qo‘yishi mumkin. Domen: `chopon.foog.uz` yoki `foog.uz/chopon` (nginx orqali proksi).

---

## 2. Taklif etilayotgan tizim arxitekturasi

### 2.1. Tamoyillar

1. **Server-authoritative.** Barcha narx, balans, miqdor, mahsuldorlik faqat serverda hisoblanadi. Frontend faqat buyruq (intent) yuboradi: «10 ta tovuq sotib olmoqchiman», «bu retsept bo‘yicha ishlab chiqarishni boshla».
2. **Hech narsa sababsiz paydo bo‘lmaydi.** Har bir mahsulot kirimi `inventory_movements` da manbaga (production job, harvest, animal product, trade, genesis) bog‘lanadi. Har bir pul harakati `ledger_postings` da debit = kredit.
3. **Modular monolith.** Bitta NestJS jarayoni, lekin har bir domen alohida modul: o‘z jadvallari, o‘z servisi, boshqa modul jadvaliga to‘g‘ridan-to‘g‘ri yozmaydi. Modullar bir-biri bilan public service interfeysi yoki domain event orqali gaplashadi.
4. **Ikki xil jarayon:** `api` (HTTP + WebSocket) va `worker` (simulation tick, BullMQ consumerlar, outbox relay). Bitta kod bazasi, ikki entrypoint.
5. **Konfiguratsiya versiyalanadi.** Iqtisodiy parametrlar kodda emas, `economy_config_versions` jadvalida.

### 2.2. Komponentlar

```mermaid
flowchart LR
  subgraph Client
    W[Next.js web<br/>uz / ru / en]
    TG[Telegram bot<br/>login + bildirishnoma]
  end
  subgraph Edge
    NX[Nginx<br/>TLS, rate limit, static]
  end
  subgraph App["NestJS (bitta kod bazasi)"]
    API[api jarayoni<br/>REST /api/v1 + WS Gateway]
    WK[worker jarayoni<br/>Simulation tick, BullMQ, Outbox relay]
  end
  subgraph Data
    PG[(PostgreSQL 16<br/>asosiy manba)]
    RD[(Redis 7<br/>qulf, navbat, kesh, pub/sub)]
    S3[(S3-compatible<br/>rasmlar, eksport)]
  end
  subgraph Ops
    OT[OpenTelemetry] --> PR[Prometheus] --> GF[Grafana]
    BK[pg_dump + WAL backup]
  end
  W --> NX --> API
  TG --> API
  API --> PG
  API --> RD
  WK --> PG
  WK --> RD
  API --> S3
  RD -- pub/sub --> API -- WS push --> W
  PG --> BK
```

### 2.3. Texnologiyalar (yakuniy)

| Qatlam | Tanlov | Izoh |
|---|---|---|
| Frontend | Next.js 15, TypeScript, Tailwind, shadcn/ui, TanStack Query, Zustand, next-intl | Zustand faqat UI holati uchun. Server ma’lumoti faqat TanStack Query orqali |
| Backend | NestJS 10, TypeScript, class-validator yoki zod, Swagger | REST + WS Gateway |
| Navbat | BullMQ (Redis) | tick, outbox relay, bildirishnoma, hisobot |
| DB | PostgreSQL 16 + Prisma | Prisma CRUD uchun. Ledger, rezervatsiya, matching uchun `$transaction` + raw SQL, `SELECT ... FOR UPDATE` |
| Kesh | Redis | narx statistikasi, sessiya, rate limit, distributed lock |
| Fayl | S3-compatible (MinIO lokal, keyin bulut) | |
| Infra | Docker, Nginx, GitHub Actions, OpenTelemetry, Prometheus, Grafana | |

### 2.4. Simulation engine joylashuvi

- `worker` jarayonida BullMQ **repeatable job** har tick uchun `tick:{worldId}:{tickNo}` ID bilan qo‘yiladi. Bir xil ID ikki marta navbatga tushmaydi.
- Tick boshlanishida Redis lock (`SET NX PX`) + DB’da `simulation_ticks (world_id, tick_no) UNIQUE`. Agar qator allaqachon `completed` bo‘lsa, tick o‘tkazib yuboriladi.
- Tick 13 bosqichdan iborat (masterprompt 16-band). Har bir bosqich obyektlarni **batch** (masalan, 500 ta) bo‘lib, alohida transaction ichida qayta ishlaydi va har batch uchun `processed_events(tick_no, stage, batch_key)` yozadi. Qayta ishga tushganda bajarilgan batchlar o‘tkazib yuboriladi.
- Determinizm: tasodifiy hodisalar (kasallik, ob-havo) `seed = hash(worldId, tickNo, entityId)` dan olinadi. Bir xil tick ikki marta hisoblansa natija bir xil.
- Xato bo‘lgan batch 3 marta retry, keyin dead-letter queue va admin bildirishnomasi.

---

## 3. Domen modullari va bog‘liqlik grafi

| Modul | Mas’uliyat | Asosiy jadvallar |
|---|---|---|
| `identity` | auth, sessiya, foydalanuvchi, RBAC | users, sessions, roles, permissions |
| `org` | tashkilot, biznes, a’zolik, joylashuv | organizations, businesses, locations, land_plots, buildings |
| `catalog` | mahsulot, birlik, kategoriya | products, measurement_units, product_categories |
| `ledger` | double-entry pul tizimi | ledger_accounts, journal_entries, ledger_postings, wallets |
| `inventory` | ombor, batch, rezerv, harakat | warehouses, inventory_batches, inventory_movements, inventory_reservations |
| `config` | iqtisodiy parametrlar versiyasi, feature flag | economy_config_versions, feature_flags |
| `clock` | o‘yin vaqti, tick, ob-havo, mavsum | game_worlds, game_clock, simulation_ticks, weather_records |
| `utilities` | elektr, suv, gaz: tarmoq, hisoblagich, tarif, hisob | utility_* |
| `animals` | hayvon/partiya, yem, suv, sog‘liq, mahsulot | animal_*, feeding_records |
| `agriculture` | dala, ekin sikli, sug‘orish, hosil | fields, planting_cycles, harvests |
| `production` | retsept, zavod, liniya, job, uskuna | recipes, production_jobs, equipment |
| `workforce` | ishchi, shartnoma, smena, ish haqi | workers, employment_contracts, payroll_records |
| `market` | listing, order, matching, auksion, narx tarixi | market_* |
| `logistics` | transport, haydovchi, yuk, marshrut | vehicles, shipments |
| `construction` | qurilish loyihasi, material, progress | construction_* |
| `investment` | aktiv ulushlari, portfel, baholash | investment_* |
| `finance-ext` | kredit, sug‘urta, soliq, invoys, escrow | loans, insurance_*, taxes, escrow_accounts |
| `npc` | NPC iste’molchi va yetkazib beruvchilar | npc_agents (config ichida) |
| `analytics` | snapshot, dashboard, AI yordamchi uchun o‘qish modeli | economy_snapshots |
| `notifications` | in-app, WS, Telegram | notifications |
| `audit` | append-only audit | audit_logs |
| `admin` | boshqaruv paneli (faqat config va moderatsiya) | — |

```mermaid
flowchart TD
  identity --> org
  org --> ledger
  org --> inventory
  catalog --> inventory
  config --> clock
  clock --> utilities
  clock --> animals
  clock --> agriculture
  clock --> production
  clock --> logistics
  ledger --> utilities
  inventory --> animals
  utilities --> animals
  inventory --> agriculture
  utilities --> agriculture
  inventory --> production
  utilities --> production
  workforce --> production
  workforce --> animals
  ledger --> workforce
  inventory --> market
  ledger --> market
  market --> logistics
  inventory --> logistics
  production --> construction
  inventory --> construction
  ledger --> investment
  org --> investment
  ledger --> finance_ext[finance-ext]
  market --> npc
  analytics -.o‘qiydi.-> market
  analytics -.o‘qiydi.-> production
  analytics -.o‘qiydi.-> animals
  notifications -.eventlar.-> market
```

**Qoida:** strelka yo‘nalishi «chaqiradi» degani. Teskari bog‘liqlik (masalan, `ledger` → `market`) taqiqlanadi va CI’da `dependency-cruiser` bilan tekshiriladi. Teskari xabar kerak bo‘lsa, domain event ishlatiladi.

`ledger` va `inventory` — yadro. Ularga faqat o‘zlarining service metodlari orqali yoziladi (`ledger.post(entry)`, `inventory.reserve(...)`, `inventory.consume(reservationId)`). Boshqa modullar bu jadvallarga to‘g‘ridan-to‘g‘ri INSERT qilmaydi.

---

## 4. Xavfsizlik modeli

### 4.1. Autentifikatsiya

- **Asosiy kirish:** Telegram (foog’dagi kabi bot telefon raqamini so‘raydi) — o‘zbek foydalanuvchilari uchun eng qulay.
- **Qo‘shimcha:** email + parol (Argon2id), adminlar uchun majburiy TOTP 2FA.
- **Tokenlar:** access JWT 15 daqiqa (httpOnly, `SameSite=Lax`, `Secure`), refresh token tasodifiy 256-bit, DB’da SHA-256 hash, har ishlatilganda almashadi. Qayta ishlatilgan refresh aniqlansa butun sessiya oilasi bekor qilinadi.
- **WebSocket:** 2 daqiqalik bir martalik WS token (foog pattern).

### 4.2. Avtorizatsiya: RBAC + tashkilot doirasi

- **Global rollar** (`roles`): `user`, `admin`, `super_admin`. Kam va qat’iy.
- **Biznes rollari** (master-promptdagi 23 ta rol) — bu permission emas, **biznes turi + a’zolik roli**. Masalan «Fermer» = foydalanuvchi `business_type = poultry_farm` bo‘lgan tashkilotda `owner` yoki `manager`.
- **Tashkilot a’zolik rollari:** `owner`, `manager`, `accountant`, `operator`, `viewer`.
- **Permission** formati `resource:action` (`inventory:consume`, `market:order:create`, `ledger:read`). Tekshiruv: `can(user, permission, organizationId)`.
- **Tenant isolation:** har bir biznes jadvalida `organization_id`. Repository qatlami har so‘rovga `organization_id` filtri qo‘shadi. Qo‘shimcha himoya sifatida PostgreSQL Row Level Security (`SET app.org_ids`) Phase 10 da yoqiladi.

### 4.3. Iqtisodiy yaxlitlik (anti-cheat)

| Xavf | Himoya |
|---|---|
| Browserdan narx/balans/miqdorni o‘zgartirish | Klient faqat ID va miqdor yuboradi. Narx serverda config va order book’dan olinadi |
| Ikki marta bosish, tarmoq retry | Har bir pul/aktiv o‘zgartiruvchi POST’da majburiy `Idempotency-Key` header. `idempotency_keys(user_id, key) UNIQUE` + javob keshi 24 soat |
| Bir vaqtda ikki xarid (race condition) | `SELECT ... FOR UPDATE` wallet va batch qatorlarida, `version` ustuni bilan optimistic lock, DB CHECK `available >= 0`, `balance >= 0` |
| Tick ikki marta ishlashi | `simulation_ticks` UNIQUE + `processed_events` + deterministik seed |
| Wash trading (o‘zi bilan savdo) | Matching’da bir xil `organization_id` yoki bog‘langan hisoblar (bir xil telefon/qurilma/IP klasteri) o‘rtasida savdo taqiqlanadi |
| Multi-account farming (yangi hisob bonuslari) | Telegram ID + telefon unikal, boshlang‘ich bonus telefon raqamiga bir marta |
| Cheksiz pul (NPC exploit) | NPC xaridi kunlik byudjet va narx tushishi bilan cheklangan (`ECONOMY.md` 6-bo‘lim) |
| Narx manipulyatsiyasi | Limit order narxi oxirgi 24 soatlik o‘rtacha narxdan ±X% oralig‘ida (config), shubhali savdolar `market_flags` ga |
| Admin ledgerni o‘zgartirishi | `ledger_postings` va `journal_entries` ga UPDATE/DELETE DB triggeri bilan taqiqlangan, admin roli uchun ham. Tuzatish faqat reversal entry |

### 4.4. Umumiy veb xavfsizligi

- Input: har bir DTO validatsiya, raqamlar `BigInt` string ko‘rinishida qabul qilinadi.
- SQL injection: Prisma parametrlangan so‘rov, raw SQL faqat `Prisma.sql` tagged template.
- XSS: React escaping, CSP header, foydalanuvchi matni HTML sifatida render qilinmaydi.
- CSRF: cookie `SameSite=Lax` + holat o‘zgartiruvchi so‘rovlarda `X-CSRF-Token` (double-submit).
- Rate limit: nginx `limit_req` + NestJS throttler (Redis store). Login 5/daqiqa, market order 30/daqiqa.
- Secrets: `.env` faqat serverda, repoda `.env.example`. Productionda Docker secrets yoki Doppler/Vault.
- TLS hamma joyda, Postgres va Redis faqat ichki tarmoqda.
- Backup: kunlik `pg_dump` + WAL arxivi, 30 kun saqlash, oyiga bir marta tiklash sinovi (Phase 10 qabul mezoni).

### 4.5. Real pul — qat’iy ajratish

Master-prompt 9-bandiga ko‘ra, real investitsiya, pul yechish, dividend va real aktivga egalik **o‘chirilgan** bo‘ladi. Arxitektura darajasida:

- Faqat bitta valyuta: `VSOM` (virtual so‘m). `currencies` jadvalida real valyuta qatori **yo‘q**.
- Real to‘lov provayderlari (Payme, Click, Uzum) uchun kod va endpoint **yozilmaydi**.
- Feature flag `real_money.*` mavjud emas — ya’ni uni tasodifan yoqib bo‘lmaydi.
- UI’da «virtual so‘m» doim aniq ko‘rsatiladi, «daromad», «investitsiya» so‘zlari yonida «o‘yin ichida» belgisi.

Sabab: virtual aktivni real pulga sotib olish va qaytarib real pulga aylantirish O‘zbekistonda qimmatli qog‘ozlar, kraudfanding yoki qimor qonunchiligiga tushishi mumkin. Buni yoqishdan oldin yurist xulosasi kerak. Men yurist emasman, bu faqat texnik ehtiyot chorasi.
