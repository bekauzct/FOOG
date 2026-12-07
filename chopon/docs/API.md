# Cho‘pon AI — API.md

> Holat: Phase 0 — tasdiqlash uchun taklif. Master-prompt 6, 7-bandlari: API kontrakti va event katalogi.
> To‘liq OpenAPI 3.1 spetsifikatsiyasi NestJS Swagger dekoratorlaridan avtomatik generatsiya qilinadi (`/api/docs`), bu hujjat esa kontrakt qoidalari va asosiy endpointlar.

---

## 1. Umumiy kontrakt

### 1.1. Asosiy qoidalar

- Bazaviy yo‘l: `/api/v1`. Breaking change faqat `/api/v2` da.
- JSON, `camelCase`. Vaqt: ISO-8601 UTC + kerak joyda `gameTick`.
- **Pul** har doim string ko‘rinishidagi butun son, tiyinda: `"amount": "500000"` (= 5 000 VSOM). JavaScript `number` aniqlikni yo‘qotmasligi uchun.
- **Miqdor** string decimal: `"quantity": "0.3600"` + `"unit": "kg"`.
- Klient **hech qachon** narx, balans, tannarx yoki mahsuldorlik yubormaydi. Yuborsa — `400 forbidden_field`.

### 1.2. Header’lar

| Header | Qachon | Izoh |
|---|---|---|
| `Authorization: Bearer <access>` yoki cookie | himoyalangan endpointlar | |
| `X-Org-Id` | biznes kontekstidagi so‘rovlar | foydalanuvchi qaysi tashkilot nomidan ishlayapti; a’zolik tekshiriladi |
| `Idempotency-Key` | pul yoki aktivni o‘zgartiruvchi **har bir** POST | UUID. Yo‘q bo‘lsa `428 idempotency_key_required`. Bir xil kalit + boshqa body → `409 idempotency_conflict` |
| `X-CSRF-Token` | cookie auth + holat o‘zgartiruvchi so‘rov | |
| `Accept-Language` | | `uz`, `ru`, `en` — xato xabarlari tili |

### 1.3. Pagination, filter, sort

```
GET /api/v1/market/orders?productId=...&side=sell&status=open&sort=-createdAt&limit=50&cursor=eyJ...
```

Cursor-based pagination (offset emas — katta jadvallarda tez va barqaror).

```json
{ "data": [ ... ], "page": { "nextCursor": "eyJ...", "limit": 50 } }
```

### 1.4. Standart xato formati

```json
{
  "error": {
    "code": "insufficient_inventory",
    "message": "Omborda yetarli tuxum yo‘q",
    "details": { "productId": "…", "requested": "100", "available": "42" },
    "traceId": "4bf92f3577b34da6"
  }
}
```

| HTTP | Kodlar (misollar) |
|---|---|
| 400 | `validation_failed`, `forbidden_field` |
| 401 | `unauthorized`, `token_expired` |
| 403 | `forbidden`, `org_access_denied`, `feature_disabled` |
| 404 | `not_found` |
| 409 | `idempotency_conflict`, `version_conflict`, `insufficient_funds`, `insufficient_inventory`, `invalid_state_transition`, `self_trade_forbidden` |
| 422 | `price_out_of_band`, `quality_below_minimum`, `utility_unavailable` |
| 428 | `idempotency_key_required` |
| 429 | `rate_limited` (`Retry-After` bilan) |

### 1.5. Rate limit (v1)

| Guruh | Limit |
|---|---|
| Auth | 5 / daqiqa / IP |
| O‘qish (GET) | 300 / daqiqa / foydalanuvchi |
| Pul/aktiv o‘zgartirish | 30 / daqiqa / foydalanuvchi |
| Market order | 30 / daqiqa / tashkilot |
| Admin | 60 / daqiqa |

---

## 2. Endpointlar

Belgilar: 🔓 ochiq, 🔐 login, 🏢 `X-Org-Id` + permission, 💰 `Idempotency-Key` majburiy, 🛡 admin.

### auth / users
| Metod | Yo‘l | | Izoh |
|---|---|---|---|
| POST | `/auth/telegram/start` | 🔓 | bot deep-link nonce |
| POST | `/auth/telegram/verify` | 🔓 | nonce tasdiqlangach access + refresh |
| POST | `/auth/refresh` | 🔓 | refresh rotation |
| POST | `/auth/logout` | 🔐 | sessiya oilasini bekor qilish |
| GET | `/users/me` | 🔐 | profil, rollar, tashkilotlar |
| PATCH | `/users/me` | 🔐 | ism, til |
| GET | `/users/me/sessions` | 🔐 | faol sessiyalar |

### businesses / organizations
| POST | `/businesses` | 🔐💰 | yangi biznes (turi, joylashuv). Ro‘yxatdan o‘tish narxi bo‘lsa ledger |
|---|---|---|---|
| GET | `/businesses` | 🔐 | mening bizneslarim |
| GET | `/businesses/:id` | 🏢 | |
| POST | `/businesses/:id/members` | 🏢 | a’zo qo‘shish (`org:members:manage`) |

### animals / farms
| GET | `/farms/:id/animals` | 🏢 | batchlar ro‘yxati |
|---|---|---|---|
| GET | `/animals/batches/:id` | 🏢 | holat, tarix grafiklari |
| POST | `/animals/purchase` | 🏢💰 | `{breedCode, headCount, farmBuildingId}` — narx serverda |
| POST | `/animals/batches/:id/feed` | 🏢💰 | qo‘lda yem berish `{productId, quantity}` |
| PUT | `/animals/batches/:id/feeding-policy` | 🏢 | auto-feed qoidalari |
| POST | `/animals/batches/:id/treat` | 🏢💰 | veterinar xizmati |
| POST | `/animals/batches/:id/sell` | 🏢💰 | bozorga yoki NPC’ga |

### crops
| POST | `/crops/fields/:id/plant` | 🏢💰 | urug‘ + o‘g‘it rezerv qilinadi |
|---|---|---|---|
| POST | `/crops/cycles/:id/irrigate` | 🏢💰 | |
| POST | `/crops/cycles/:id/harvest` | 🏢💰 | faqat `ready` holatda |

### production / factories / feed
| GET | `/production/recipes` | 🔐 | filter: factoryType |
|---|---|---|---|
| POST | `/production/jobs` | 🏢💰 | `{lineId, recipeCode, batches}` → resurs tekshiruvi + rezerv → `queued/reserved` |
| GET | `/production/jobs/:id` | 🏢 | status, progress, xarajatlar |
| POST | `/production/jobs/:id/pause` · `/resume` · `/cancel` | 🏢💰 | cancel → rezerv qaytariladi |
| GET | `/factories/:id/lines` | 🏢 | |
| GET | `/feed/recipes` | 🔐 | yem retseptlari (production’ning filtri) |

### warehouses / inventory
| GET | `/warehouses` | 🏢 | |
|---|---|---|---|
| GET | `/inventory/batches` | 🏢 | filter: productId, warehouseId, expiringBeforeTick |
| GET | `/inventory/movements` | 🏢 | audit izi |
| POST | `/inventory/transfers` | 🏢💰 | o‘z omborlari orasida → shipment yaratadi |

### market / orders
| GET | `/market/products/:id/book` | 🔐 | order book (agregatsiya) |
|---|---|---|---|
| GET | `/market/products/:id/prices` | 🔐 | OHLC, `interval=day` |
| POST | `/market/orders` | 🏢💰 | `{productId, side, type, quantity, limitPrice?, minQuality?, deliveryTerms}` — buy: escrow, sell: inventory rezerv |
| DELETE | `/market/orders/:id` | 🏢💰 | bekor — escrow/rezerv qaytariladi |
| GET | `/orders` | 🏢 | mening orderlarim va trade’larim |
| POST | `/market/listings/:id/buy` | 🏢💰 | direct purchase |
| POST | `/market/auctions` · `/market/auctions/:id/bids` | 🏢💰 | Phase 4+ |
| POST | `/market/contracts` | 🏢💰 | ulgurji shartnoma, Phase 4+ |

### wallets / transactions
| GET | `/wallets` | 🏢 | balanslar |
|---|---|---|---|
| GET | `/transactions` | 🏢 | journal entry + postinglar, filter: type, reference |
| GET | `/transactions/:id` | 🏢 | |
| POST | `/wallets/transfer` | 🏢💰 | o‘yinchilar orasida (limit va anti-abuse bilan) |

### investments
| POST | `/investments/starter-kit` | 🔐💰 | 5 000 VSOM to‘plam (ECONOMY.md 6) |
|---|---|---|---|
| GET | `/investments/portfolio` | 🔐 | aktivlar, qiymat, kunlik P&L, risk |
| POST | `/investments/assets/:id/buy` · `/sell` | 🔐💰 | ulush, ikkilamchi bozor |

### workers / logistics / utilities / construction
| GET | `/workers/market` · POST `/workers/hire` · POST `/workers/contracts/:id/terminate` | 🏢💰 | |
|---|---|---|---|
| GET | `/logistics/shipments` · `/logistics/shipments/:id` | 🏢 | statuslar, eventlar |
| POST | `/logistics/vehicles/:id/assign` | 🏢💰 | |
| GET | `/utilities/connections` · `/utilities/meters/:id/consumption` · `/utilities/bills` | 🏢 | |
| POST | `/utilities/connections` | 🏢💰 | tarmoqqa ulanish |
| POST | `/construction/projects` | 🏢💰 | material rezerv, ishchi, muddat |

### analytics / notifications / admin
| GET | `/analytics/dashboard` · `/analytics/pnl?from=&to=` · `/analytics/supply-chain` | 🏢 | |
|---|---|---|---|
| GET | `/analytics/economy` | 🔐 | ommaviy indekslar |
| POST | `/analytics/assistant/ask` | 🏢 | AI yordamchi — faqat **o‘qiydi**, tavsiyani «draft action» sifatida qaytaradi |
| GET | `/notifications` · POST `/notifications/:id/read` | 🔐 | |
| GET/POST | `/admin/config/versions` | 🛡 | yangi config versiyasi (draft → activate) |
| POST | `/admin/clock/pause` · `/resume` · `/speed` | 🛡 | |
| GET | `/admin/audit` · `/admin/economy/health` · `/admin/market/flags` | 🛡 | |
| POST | `/admin/ledger/reversal-requests` | 🛡 | **ikki admin tasdig‘i** bilan reversal (to‘g‘ridan-to‘g‘ri o‘zgartirish yo‘q) |

### WebSocket (`/ws`)

Kanallar: `org:{id}:inventory`, `org:{id}:production`, `org:{id}:wallet`, `market:{productId}`, `world:{id}:clock`, `user:{id}:notifications`. Server faqat push qiladi; klientdan WS orqali buyruq qabul qilinmaydi (buyruqlar faqat REST + idempotency orqali).

---

## 3. AI yordamchi kontrakti

```http
POST /api/v1/analytics/assistant/ask
{ "question": "Yem necha kunga yetadi?" }
→
{
  "answer": "Ferma №1 omborida 18,4 kg tuxumchi tovuq yemi bor. 120 tovuq kuniga 14,4 kg yeydi — 1,3 kunga yetadi.",
  "facts": [ { "source": "inventory_batches", "ids": ["…"] } ],
  "suggestedActions": [
    { "type": "market_order", "draft": { "productCode": "layer_feed", "side": "buy", "quantity": "50" },
      "requiresConfirmation": true }
  ]
}
```

AI faqat read-model’dan o‘qiydi (o‘zining `organization_id` doirasida). `suggestedActions` hech qachon avtomatik bajarilmaydi — foydalanuvchi UI’da tasdiqlaganda oddiy REST endpoint o‘z `Idempotency-Key` i bilan chaqiriladi.

---

## 4. Event katalogi

### 4.1. Konvert

```json
{
  "eventId": "uuid",
  "eventType": "InventoryConsumed",
  "eventVersion": 1,
  "aggregate": "inventory_batch",
  "aggregateId": "uuid",
  "organizationId": "uuid",
  "worldId": "uuid",
  "gameTick": 18432,
  "occurredAt": "2026-12-07T06:46:00Z",
  "causationId": "uuid",
  "correlationId": "uuid",
  "payload": { }
}
```

Event biznes o‘zgarishi bilan **bitta DB transaction** ichida `outbox_events` ga yoziladi. `worker` jarayonidagi relay ularni BullMQ / Redis pub/sub ga chiqaradi. Har consumer `processed_events(consumer, event_id)` orqali idempotent.

### 4.2. Eventlar

| Event | Chiqaruvchi modul | Asosiy payload | Consumerlar |
|---|---|---|---|
| AnimalPurchased | animals | batchId, breed, headCount, price, sellerOrgId | analytics, notifications, investment |
| AnimalFed | animals | batchId, feedProductId, kg, waterL | analytics |
| AnimalProductGenerated | animals | batchId, productId, qty, batchInventoryId | analytics, notifications |
| AnimalHealthChanged | animals | batchId, from, to, cause | notifications, insurance |
| CropPlanted | agriculture | cycleId, seedId, fieldId, expectedHarvestTick | analytics |
| CropHarvested | agriculture | cycleId, productId, qty, quality | analytics, notifications |
| InventoryReserved | inventory | reservationId, batchId, qty, holder | — (audit) |
| InventoryConsumed | inventory | batchId, qty, reason, sourceRef | analytics |
| InventoryReceived | inventory | batchId, productId, qty, reason, sourceRef | analytics, notifications |
| ProductionStarted | production | jobId, recipe, version, etaTick | notifications |
| ProductionCompleted | production | jobId, outputs[], totalCost, unitCost | analytics, notifications |
| ProductionFailed | production | jobId, reason | notifications |
| MarketOrderCreated | market | orderId, side, productId, qty, limitPrice | market-stats, npc |
| MarketTradeCompleted | market | tradeId, buyer, seller, qty, price, fee | logistics, analytics, notifications |
| ShipmentCreated | logistics | shipmentId, from, to, etaTick, cost | notifications |
| ShipmentDelivered | logistics | shipmentId, items[], deliveredTick, spoiledQty | inventory, market (escrow release), notifications |
| UtilityConsumed | utilities | meterId, utility, qty, tick | finance (billing), analytics |
| UtilitySupplyInterrupted | utilities | networkId, utility, deficitPct | animals, production, notifications |
| WorkerHired | workforce | contractId, workerId, businessId, wage | analytics |
| SalaryPaid | workforce | payrollId, amount, entryId | analytics |
| AssetTransferred | investment | assetId, fromOrg, toOrg, units, price | analytics |
| PaymentCompleted | ledger | entryId, txType, amount, reference | notifications |
| ConstructionCompleted | construction | projectId, buildingId | org (bino faol), notifications |

**Qo‘shimcha (taklif):** `TickCompleted` (clock → analytics snapshot), `EconomyConfigActivated` (config → barcha modullar kesh yangilash), `BusinessBankrupt` (finance → market auksion), `InventorySpoiled` (inventory → notifications, insurance).

**Muhim:** eventlar **xabar** beradi, lekin pul yoki mahsulotni o‘zi yaratmaydi. Masalan, `ShipmentDelivered` consumeri escrow’ni bo‘shatganda ham buni o‘z idempotent transaction’i va ledger yozuvi orqali qiladi.
