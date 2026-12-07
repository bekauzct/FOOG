# Cho‘pon AI’ni foog.uz/ai_invest da ishga tushirish

foog bilan bitta serverda ishlaydi. foog’ga tegilmaydi: alohida baza (`chopon`), alohida portlar (API 4100, web 3100), Redis’ning alohida bazasi (`/2`).

## 1. Kodni olish

```bash
cd /var/www            # yoki foog qayerda tursa
git clone -b claude/chopon-mvp https://github.com/bekauzct/foog.git chopon-src
cd chopon-src/chopon
npm ci
```

## 2. Baza

```bash
sudo -u postgres psql -c "CREATE USER chopon WITH PASSWORD 'KUCHLI_PAROL';"
sudo -u postgres psql -c "CREATE DATABASE chopon OWNER chopon;"
```

## 3. API sozlamalari — `apps/api/.env`

```env
NODE_ENV=production
PORT=4100
WEB_ORIGIN=https://foog.uz
PUBLIC_PATH_PREFIX=/ai_invest
DATABASE_URL=postgresql://chopon:KUCHLI_PAROL@127.0.0.1:5432/chopon
REDIS_URL=redis://127.0.0.1:6379/2
JWT_SECRET=<openssl rand -hex 32 natijasi>
WORLD_CODE=main
AUTH_DEV_LOGIN=false
TELEGRAM_BOT_TOKEN=<yangi bot tokeni>
TELEGRAM_BOT_USERNAME=<bot_username>
TELEGRAM_WEBHOOK_SECRET=<openssl rand -hex 16 natijasi>
SIM_ENABLED=true
```

```bash
cd apps/api
npm run build
npm run migrate        # jadvallar + SQL kafolatlar
npm run seed           # dunyo "main", NPC tashkilotlar, config v1 (qayta ishlatsa xavfsiz)
```

## 4. Web — `apps/web/.env.production`

```env
NEXT_PUBLIC_BASE_PATH=/ai_invest
API_URL=http://127.0.0.1:4100
NEXT_PUBLIC_DEV_LOGIN=false
NEXT_PUBLIC_FEATURE_NOTIFICATIONS=false
NEXT_PUBLIC_FEATURE_WS=false
NEXT_PUBLIC_POLL_MS=10000
```

```bash
cd ../web && npm run build
```

`NEXT_PUBLIC_BASE_PATH` build vaqtida **va** ishga tushirishda kerak (PM2 fayli uni beradi).

## 5. PM2

```bash
cd ..   # chopon/
pm2 start deploy/ecosystem.config.js && pm2 save
pm2 logs chopon-api --lines 30
```

## 6. Nginx

`deploy/nginx-ai_invest.conf` mazmunini foog.uz’ning `server { ... }` blokiga, `location /` dan **yuqoriga** qo‘ying:

```bash
sudo nano /etc/nginx/sites-available/foog     # yoki foog konfiguratsiyasi qayerda bo‘lsa
sudo nginx -t && sudo systemctl reload nginx
```

## 7. Telegram login boti

foog botidan **alohida** bot kerak (BotFather → /newbot). Token va username’ni `.env` ga yozgach, webhook’ni ulang:

```bash
curl "https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://foog.uz/ai_invest/telegram/webhook&secret_token=<TELEGRAM_WEBHOOK_SECRET>"
pm2 restart chopon-api
```

## 8. Tekshirish

```bash
curl -s http://127.0.0.1:4100/health                  # {"ok":true}
curl -sI https://foog.uz/ai_invest | head -3           # 307 → /ai_invest/uz
```

Brauzerda: https://foog.uz/ai_invest → Telegram orqali kirish → «Starter kit» → ferma, ombor, bozor.

## Yangilash

```bash
cd chopon-src && git pull && cd chopon && npm ci
cd apps/api && npm run build && npm run migrate && cd ../web && npm run build
pm2 restart chopon-api chopon-worker chopon-web
```

## Telegram botsiz tez sinov (faqat vaqtincha)

Xavfsizlik uchun `NODE_ENV=production` da sinov logini bloklangan. Botsiz tez ko‘rmoqchi bo‘lsangiz, API `.env` da `NODE_ENV=development` va `AUTH_DEV_LOGIN=true`, web `.env.production` da `NEXT_PUBLIC_DEV_LOGIN=true` qo‘yib, ikkalasini qayta build qiling. **Bu rejimda istalgan odam istalgan telefon raqami bilan kira oladi** — faqat yopiq sinov uchun, ochiq e’londan oldin albatta o‘chiring.
