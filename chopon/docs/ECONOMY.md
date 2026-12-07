# Cho‘pon AI — ECONOMY.md

> Holat: Phase 0 — tasdiqlash uchun taklif. Master-prompt 8-bandi: iqtisodiy simulyatsiya spetsifikatsiyasi.
> Barcha raqamlar **boshlang‘ich config v1**. Ular kodda emas, `economy_config_versions` da saqlanadi va Phase 2 da avtomatik simulyatsiya (bot o‘yinchilar bilan 90 o‘yin kuni) orqali kalibrlanadi.

---

## 1. Vaqt modeli

| Parametr | v1 qiymati | Izoh |
|---|---|---|
| `real_seconds_per_tick` | 150 (2,5 daqiqa) | |
| `ticks_per_game_day` | 24 | 1 tick = 1 o‘yin soati |
| Natija | **1 real soat = 1 o‘yin kuni** | master-promptdagi misol |
| `game_days_per_season` | 30 | bahor, yoz, kuz, qish |
| O‘yin yili | 120 o‘yin kuni = 5 real kun | |

Admin tezlikni o‘zgartirsa, yangi qiymat **keyingi o‘yin kuni boshidan** kuchga kiradi (tick o‘rtasida emas). Barcha davomiylik (o‘sish, ishlab chiqarish, yaroqlilik) real vaqtda emas, **tick**da saqlanadi — shuning uchun tezlik o‘zgarishi hisob-kitobni buzmaydi.

Har bir oflayn o‘yinchi uchun ham tick ishlaydi: tovuq o‘yinchi kirmasa ham yem yeydi. Shuning uchun avtomatik yem berish (auto-feed) qoidasi boshlang‘ich holatda yoqilgan.

---

## 2. Pul va mahsulot yaxlitligi

**Asosiy invariant:** dunyoda pul faqat ikki yo‘l bilan paydo bo‘ladi va ikkalasi ham ledger’da ko‘rinadi:

1. `system:mint` hisobidan emissiya — boshlang‘ich bonus, admin tasdiqlagan aksiya, NPC xaridorlar byudjeti.
2. Tasdiqlangan kredit (bank moduli, Phase 8) — bu pul yaratmaydi, qarz yaratadi.

Mahsulot faqat quyidagilardan paydo bo‘ladi: `genesis` (faqat system tashkiloti), `production_in` (retsept bajarilganda, inputlar sarflanganda), `harvest` (urug‘, suv, o‘g‘it sarflangan ekin siklidan), `animal_product` (yem va suv iste’mol qilgan hayvondan).

**Har kuni tekshiriladigan tenglama (reconciliation):**

```
SUM(barcha hisoblar balansi) = 0                       -- double-entry
pul massasi = -balance(system:mint) - balance(system:burn)
Δ pul massasi (kun) = emissiya - yo‘q qilish (sink)
```

---

## 3. Tannarx formulasi

Master-prompt 18-bandi formulasi, aniq hisoblash qoidalari bilan:

```
Tannarx(job) = Σ input batch cost_basis (FIFO/FEFO bo‘yicha olingan)
             + Σ ish haqi (smena davomida biriktirilgan ishchilar)
             + kWh × elektr tarifi
             + m³ suv × suv tarifi
             + m³ gaz × gaz tarifi
             + transport (input yetkazib berish, agar job’ga biriktirilgan bo‘lsa)
             + amortizatsiya (uskuna book_value × eskirish stavkasi × duration_ticks)
             + soliq (ishlab chiqarish solig‘i, agar config’da bo‘lsa)
             + boshqa (ijara, sug‘urta ulushi)

Birlik tannarxi = Tannarx(job) / asosiy output miqdori
Byproduct’ga tannarx bozor narxi nisbatida taqsimlanadi (relative sales value usuli)
Sof foyda = sotuv tushumi − jami xarajatlar (har bir trade’da va har bir davr uchun P&L)
```

Har bir xarajat turi `production_job_costs` ga alohida qator bo‘lib yoziladi. Shunday qilib AI yordamchi «qaysi mahsulot zarar keltiryapti» degan savolga aniq raqam bilan javob bera oladi.

---

## 4. Simulation tick (13 bosqich)

| # | Bosqich | Nima qiladi | Pul/mahsulot oqimi |
|---|---|---|---|
| 1 | Clock | `current_tick++`, kun/mavsum chegarasini aniqlaydi | — |
| 2 | Weather | mavsum + deterministik seed → harorat, yog‘in | — |
| 3 | Utilities | har tarmoq uchun so‘ralgan va mavjud quvvat. Yetmasa — proporsional taqsimlash, zaxira generatori yoqilsa yoqilg‘i sarflanadi | `utility_consumption` |
| 4 | Animal consumption | yem va suv sarfi. Avval auto-feed qoidasi bo‘yicha ombordan (FEFO) | `inventory feed` chiqim |
| 5 | Animal productivity | ochlik, chanqoq, stress, sog‘liq, yosh, harorat, veterinariya → mahsuldorlik | `animal_product` kirim (kunlik, 24-tickda) |
| 6 | Crops | o‘sish %, suv yetishmasa sekinlashadi, kasallik xavfi | hosil tayyor bo‘lsa status |
| 7 | Production | `in_progress` joblar `eta_tick` ga yetsa — rezerv qilingan input sarflanadi, output kirim, xarajatlar yoziladi | `production_out/in`, ledger |
| 8 | Logistics | yuklar harakati, `eta_tick` da yetkazish, tez buziladigan mahsulot harorati | `shipment_in` |
| 9 | Workforce | charchoq, smena, ish haqi hisoblanadi (to‘lov kun oxirida) | ledger: payroll |
| 10 | Expiration | `expires_tick <= now` bo‘lgan batchlar — `spoilage` | chiqim (sink) |
| 11 | Finance | kunlik: kommunal hisoblar, ish haqi, soliq, kredit foizi, sug‘urta, amortizatsiya | ledger |
| 12 | Market stats | OHLC narx, hajm, talab-taklif nisbati, NPC buyurtmalarini yangilash | `market_prices` |
| 13 | Notifications | eventlardan bildirishnoma: «yem 1 kunga qoldi», «elektr uzildi» | — |

1–3 va 12 bosqichlar har tickda. 4–5, 9–11 bosqichlarning moliyaviy qismi **kun oxirida** (24-tick) yig‘ilib yoziladi — shunda ledger qatorlari soni 24 marta kam bo‘ladi.

---

## 5. Hayvon modeli

Holat ko‘rsatkichlari 0–10 000 basis point (bp): `health`, `hunger`, `thirst`, `stress`, `productivity`.

```
hunger  += (talab - berilgan yem) / talab × 2500 bp    (bir kunda to‘liq och qolsa 25% ga oshadi)
thirst  += (talab - berilgan suv) / talab × 5000 bp    (suv yetishmasligi tezroq ta’sir qiladi)
stress  += harorat qulay oraliqdan tashqarida bo‘lsa, zichlik yuqori bo‘lsa, elektr uzilsa
health  -= kasallik, uzoq ochlik/chanqoq, emlanmaganlik; += veterinar davolashi

productivity = breed.base
             × age_curve(age)             -- yosh egri chizig‘i
             × (1 - hunger/10000)^1.5
             × (1 - thirst/10000)^2
             × (1 - stress/20000)
             × health/10000
             × season_factor
```

Mahsulot (tuxum, sut, jun) faqat **sarflangan yem va suvdan** paydo bo‘ladi — yem berilmasa productivity 0 ga tushadi va mahsulot chiqmaydi.

### 5.1. Tovuq (tuxumchi) v1 parametrlari

| Parametr | Qiymat |
|---|---|
| Yem sarfi | 0,12 kg/kun (tuxumchi tovuq yemi) |
| Suv sarfi | 0,25 l/kun |
| Bazaviy mahsuldorlik | 0,8 tuxum/kun |
| Mahsuldor davr | 20–400 o‘yin kuni, 300 kundan keyin pasayadi |
| Yemsiz 2 kun | mahsuldorlik ≈ 0, sog‘liq pasaya boshlaydi |
| Yemsiz 7 kun | o‘lim xavfi (`death` chiqimi, sug‘urta bo‘lsa claim) |

---

## 6. Majburiy ssenariy: 5 000 VSOM investor

Master-prompt 9 va 24-bandlari. Barcha narxlar config v1.

**Boshlang‘ich to‘plam (starter kit) = 5 000 VSOM:**

| Element | Hisob | VSOM |
|---|---|---|
| 1 ta tuxumchi tovuq | | 3 650 |
| 3 kunlik yem | 0,12 kg × 3 = 0,36 kg × 3 750 VSOM/kg | 1 350 |
| **Jami** | | **5 000** |

Yem miqdori config’dan hisoblanadi: `starter_feed_days × daily_feed_kg × feed_price`. Admin `starter_feed_days` ni o‘zgartirsa, to‘plam narxi avtomatik qayta hisoblanadi.

**Tovuq qayerda turadi?** Kichik investorning o‘z tovuqxonasi yo‘q. Tovuq **xizmat ko‘rsatuvchi ferma**da (NPC yoki o‘yinchi fermer) joylashadi, investor kunlik xizmat haqi to‘laydi (ishchi, elektr, suv, joy). Bu investor va fermerni iqtisodiy bog‘laydi.

**Kunlik iqtisodiyot (100% mahsuldorlikda):**

| Qator | Hisob | VSOM/kun |
|---|---|---|
| Tushum | 0,8 tuxum × 800 VSOM (NPC bazaviy narx) | +640,0 |
| Bozor komissiyasi | 2% | −12,8 |
| Yem | 0,12 kg × 3 750 | −450,0 |
| Ferma xizmat haqi | ishchi + elektr + suv + joy | −60,0 |
| **Sof foyda** | | **+117,2** |

- Bitta tuxum tannarxi: (450 + 60) / 0,8 = **637,5 VSOM**.
- Tovuq narxini qoplash: 3 650 / 117,2 ≈ **31 o‘yin kuni ≈ 31 real soat**.
- Dastlabki 3 kunda (yem oldindan to‘langan) naqd tushum ≈ 1 702 VSOM, keyingi 3 kunlik yem 1 350 VSOM — ya’ni investor o‘z-o‘zini ta’minlay oladi, lekin juda tor marjada. Yemni o‘z vaqtida sotib olmasa, zarar ko‘radi. Bu o‘yinning asosiy «o‘rgatuvchi» halqasi.

**Zanjir (har bir qadam DB va ledger’da):**

1. `POST /investments/starter-kit` → ledger: investor naqd −5 000; tovuq sotuvchisi (NPC hatchery) +3 650; yem sotuvchisi (NPC feed mill) +1 350. Inventory: tovuq `animal_batches` ga (head_count=1), yem 0,36 kg investor batchiga ferma omborida.
2. Har tick: yem va suv sarfi (`feeding_records`, `inventory_movements: feed`).
3. 24-tickda: tuxum `animal_production_records` + `inventory_movements: animal_product` → investor batchi.
4. Investor sotish orderi qo‘yadi → `inventory_reservations` (tuxum), matching.
5. Trade: xaridor escrow’i → sotuvchiga (komissiya `system:fees` ga), tuxum reservation `trade_out`.
6. Shipment yaratiladi → yetkazilganda xaridor omborida `shipment_in`. Transport narxi xaridor yoki sotuvchiga (order shartiga ko‘ra).
7. Kun oxirida xizmat haqi, P&L hisoboti.

---

## 7. Narx shakllanishi

**O‘yinchilar o‘rtasida:** order book (limit va market order), narx = matching narxi (avval qo‘yilgan order narxi).

**NPC bazaviy narxi (referens):**

```
npc_price(product, day) = base_price
  × (1 + elasticity × (demand - supply) / max(demand, supply))   -- talab/taklif
  × season_factor(product, season)
  × quality_factor(quality)
  × (1 + inflation_index)
  -- ±25% koridor bilan cheklanadi (config)
```

`supply` = so‘nggi 3 o‘yin kunidagi sotuv orderlari hajmi, `demand` = NPC iste’mol byudjeti + o‘yinchi buy orderlari.

---

## 8. Pul manbalari (faucets) va yo‘q qiluvchilari (sinks)

O‘yin iqtisodiyotining barqarorligi shu ikkisining balansiga bog‘liq.

| Manbalar (pul kiradi) | Yo‘q qiluvchilar (pul chiqadi) |
|---|---|
| Boshlang‘ich bonus (telefon raqamiga 1 marta) | Bozor komissiyasi (2%) |
| NPC xaridorlar (kunlik byudjet) | Soliqlar (foyda, mulk) |
| Admin aksiyalari (audit bilan) | NPC kommunal tariflar (elektr, suv, gaz o‘yinchi provayder bo‘lmasa) |
| | NPC ish haqi (NPC ishchilarga to‘langan pul dunyodan chiqadi) |
| | Uskuna eskirishi va ta’mir (NPC servis) |
| | Buzilgan mahsulot (pul emas, lekin tannarx yo‘qoladi) |
| | Qurilish (NPC materiallar) |

### 8.1. NPC xaridorlarni cheklash

- Har mahsulot uchun kunlik NPC byudjeti: `npc_daily_budget = k × aktiv o‘yinchilar soni`.
- NPC bir o‘yinchidan kuniga ko‘pi bilan `npc_max_share_per_seller` (masalan, 5%) hajmni oladi.
- NPC narxi bozor taklifi oshgan sari tushadi (7-bo‘lim formulasi) — cheksiz daromad imkonsiz.
- Yangi o‘yinchilar uchun birinchi 7 o‘yin kunida «yangi fermer» kvotasi (kafolatlangan kichik NPC xaridi) — bu yordam, lekin hajmi cheklangan.

### 8.2. Monitoring va avtomatik stabilizator

`economy_snapshots` (har o‘yin kuni): pul massasi, emissiya, sinklar, o‘rtacha narx indeksi (CPI savati: tuxum, sut, go‘sht, don, yem), bankrotlar soni, Gini koeffitsiyenti.

- CPI 7 kunda +10% dan oshsa → admin’ga alert, NPC byudjeti avtomatik kamayishi (config’da yoqilgan bo‘lsa).
- CPI −10% dan tushsa → NPC byudjeti oshadi.
- Avtomatik o‘zgarishlar ham `economy_config_versions` ga yangi versiya sifatida yoziladi.

---

## 9. Bankrotlik

Balans manfiy bo‘la olmaydi. Majburiy to‘lov (ish haqi, kommunal, kredit) uchun pul yetmasa:

1. 3 o‘yin kuni ogohlantirish + qarzdorlik (`payables`).
2. Kommunal xizmat cheklanadi → ishlab chiqarish quvvati pasayadi.
3. 7 kundan keyin aktivlar NPC auksioniga chiqadi, tushum qarzni yopadi.
4. Biznes `bankrupt` statusiga o‘tadi. O‘yinchi hisobi o‘chirilmaydi.

---

## 10. Konfiguratsiya

```jsonc
// economy_config_versions.payload (v1, qisqartirilgan)
{
  "clock": { "real_seconds_per_tick": 150, "ticks_per_game_day": 24, "game_days_per_season": 30 },
  "currency": { "code": "VSOM", "minor_units": 100 },
  "starter": { "bonus_vsom": 5000, "starter_feed_days": 3 },
  "market": { "fee_bp": 200, "price_band_bp": 2500, "self_trade": "forbid" },
  "npc": { "budget_per_active_player_vsom": 2000, "max_share_per_seller_bp": 500, "newbie_days": 7 },
  "animals": {
    "layer_hen": { "price": 3650, "feed_kg_day": 0.12, "water_l_day": 0.25, "eggs_day": 0.8,
                   "productive_from_day": 20, "decline_from_day": 300, "service_fee_day": 60 }
  },
  "products": { "egg": { "npc_base_price": 800 }, "layer_feed": { "npc_base_price_per_kg": 3750 } }
}
```

Har o‘zgarish: kim, qachon, nima uchun, oldingi qiymat (audit). Joriy tickda ishlayotgan joblar o‘zlari boshlangan config versiyasini saqlaydi (`recipe_version`, `config_version`).
