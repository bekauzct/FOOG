#!/usr/bin/env bash
# Cho‘pon AI’ni foog.uz/ai_invest manzilida ishga tushirish (FOOG serveri, Ubuntu 24.04). Hammasini o'zi qiladi.
# FOOG avval install.sh bilan o‘rnatilgan bo‘lishi kerak (nginx + SSL + FOOG boti).
#
#   curl -fsSL https://raw.githubusercontent.com/bekauzct/FOOG/claude/practical-hypatia-trzo8f/foog-code/deploy/install-chopon.sh -o ~/install-chopon.sh && sudo bash ~/install-chopon.sh
#
# Telegram: FOOG boti ishlatiladi (yangi bot kerak emas). Telegram bitta botga bitta webhook beradi, shuning uchun
# FOOG boti Cho‘pon’ning kirish so‘rovlarini server ichida Cho‘pon’ga uzatadi (CHOPON_WEBHOOK_URL).
# Qayta ishga tushirsa – kodni yangilaydi, migratsiya qiladi, qayta quradi (sozlamalar va baza saqlanadi).
set -euo pipefail

FOOG_DIR=/opt/foog
FOOG_ENV="$FOOG_DIR/foog-code/api/.env"
APP_USER=foog
DIR=/opt/chopon
SRC="$DIR/chopon"
REPO="https://github.com/bekauzct/FOOG.git"
BRANCH="${CHOPON_BRANCH:-claude/chopon-mvp}"
SECRETS=/var/lib/foog/chopon.env
API_PORT=4300   # band: 3000/4000 FOOG, 3100/4100 QuizPro, 3200 Choponia, 8000 Obyektivka
WEB_PORT=3300
PREFIX=/ai_invest
NGX_CONF=/etc/nginx/sites-available/foog
NGX_DIR=/etc/nginx/foog.d

say() { printf '\n\033[1;32m▶ %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✖ %s\033[0m\n' "$*"; exit 1; }
as_app() { sudo -H -u "$APP_USER" bash -c "$1"; }
envget() { sed -n "s/^$1=//p" "$2" | head -1 | tr -d '"'; }

[ "$(id -u)" = 0 ] || die "sudo bilan ishga tushiring: sudo bash $0"
[ -f "$FOOG_ENV" ] && [ -f "$NGX_CONF" ] || die "FOOG topilmadi – avval FOOG install.sh ni ishga tushiring"
grep -q "choponWebhookUrl" "$FOOG_DIR/foog-code/api/dist/env.js" 2>/dev/null \
  || die "FOOG eski (bot Cho‘pon’ga uzata olmaydi). Avval FOOG install.sh ni qayta ishga tushiring."
DOMAIN="$(envget WEB_ORIGIN "$FOOG_ENV" | sed 's#^https\?://##')"
BOT_TOKEN="$(envget TELEGRAM_BOT_TOKEN "$FOOG_ENV")"
BOT_USERNAME="$(envget TELEGRAM_BOT_USERNAME "$FOOG_ENV")"
[ -n "$BOT_TOKEN" ] && [ -n "$BOT_USERNAME" ] || die "FOOG’da Telegram bot sozlanmagan ($FOOG_ENV)"

# Portni o'zimizning (PM2 dagi chopon-*) jarayon egallagan bo'lsa – qayta o'rnatish, xato emas
if ! sudo -H -u "$APP_USER" pm2 describe chopon-api >/dev/null 2>&1 && ! sudo -H -u "$APP_USER" pm2 describe chopon-web >/dev/null 2>&1; then
  for P in $API_PORT $WEB_PORT; do
    if ss -ltn "sport = :$P" | grep -q LISTEN; then
      die "$P-port boshqa dastur bilan band: $(ss -ltnp "sport = :$P" | grep -o 'users:(("[^"]*"' | head -1)"
    fi
  done
fi

# ---------------------------------------------------------------- kod
say "Kod GitHub’dan olinmoqda ($BRANCH)…"
mkdir -p "$DIR"; chown "$APP_USER:$APP_USER" "$DIR"
if [ -d "$DIR/.git" ]; then
  as_app "git -C '$DIR' fetch -q --depth 1 origin '$BRANCH' && git -C '$DIR' checkout -q -B '$BRANCH' FETCH_HEAD"
else
  as_app "git clone -q --depth 1 --branch '$BRANCH' '$REPO' '$DIR'"
fi
echo "Versiya: $(as_app "git -C '$DIR' log -1 --format='%h %s'" | cut -c1-80)"

# ---------------------------------------------------------------- maxfiy sozlamalar (faqat birinchi marta)
if [ ! -f "$SECRETS" ]; then
  say "Sozlamalar yaratilmoqda…"
  cat > "$SECRETS" <<ENV
DB_PASS=$(openssl rand -hex 16)
JWT_SECRET=$(openssl rand -hex 32)
WEBHOOK_SECRET=$(openssl rand -hex 16)
ENV
  chmod 600 "$SECRETS"
fi
DB_PASS="$(envget DB_PASS "$SECRETS")"; JWT="$(envget JWT_SECRET "$SECRETS")"; HOOK="$(envget WEBHOOK_SECRET "$SECRETS")"

# ---------------------------------------------------------------- baza
say "PostgreSQL bazasi…"
if sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='chopon'" | grep -q 1; then
  sudo -u postgres psql -qc "ALTER ROLE chopon WITH LOGIN PASSWORD '$DB_PASS';"
else
  sudo -u postgres psql -qc "CREATE ROLE chopon WITH LOGIN PASSWORD '$DB_PASS';"
fi
sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='chopon'" | grep -q 1 || sudo -u postgres createdb -O chopon chopon

# ---------------------------------------------------------------- .env fayllari
cat > "$SRC/apps/api/.env" <<ENV
NODE_ENV=production
PORT=$API_PORT
WEB_ORIGIN=https://$DOMAIN
PUBLIC_PATH_PREFIX=$PREFIX
DATABASE_URL=postgresql://chopon:$DB_PASS@127.0.0.1:5432/chopon
REDIS_URL=redis://127.0.0.1:6379/2
JWT_SECRET=$JWT
WORLD_CODE=main
AUTH_DEV_LOGIN=false
TELEGRAM_BOT_TOKEN=$BOT_TOKEN
TELEGRAM_BOT_USERNAME=$BOT_USERNAME
TELEGRAM_WEBHOOK_SECRET=$HOOK
SIM_ENABLED=true
ENV
cat > "$SRC/apps/web/.env.production" <<ENV
NEXT_PUBLIC_BASE_PATH=$PREFIX
API_URL=http://127.0.0.1:$API_PORT
NEXT_PUBLIC_DEV_LOGIN=false
NEXT_PUBLIC_FEATURE_NOTIFICATIONS=false
NEXT_PUBLIC_FEATURE_WS=false
NEXT_PUBLIC_POLL_MS=10000
ENV
chown "$APP_USER:$APP_USER" "$SRC/apps/api/.env" "$SRC/apps/web/.env.production"
chmod 600 "$SRC/apps/api/.env"

# ---------------------------------------------------------------- qurish
say "Paketlar va API build (bir necha daqiqa)…"
as_app "cd '$SRC' && npm ci --no-audit --no-fund --silent"
as_app "cd '$SRC/apps/api' && npm run build --silent && npm run migrate && npm run seed"
say "Web build (bir necha daqiqa)…"
as_app "cd '$SRC/apps/web' && NODE_OPTIONS=--max-old-space-size=1536 npm run build"

# ---------------------------------------------------------------- PM2 (FOOG bilan bir xil foydalanuvchi – qayta yuklashda o'zi turadi)
say "PM2 orqali ishga tushirilmoqda…"
cat > "$DIR/ecosystem.foog.config.js" <<JS
// install-chopon.sh yaratgan. Portlar: API $API_PORT, web $WEB_PORT (QuizPro bilan to'qnashmasin).
module.exports = {
  apps: [
    { name: 'chopon-api', cwd: '$SRC/apps/api', script: 'dist/main.js', env: { NODE_ENV: 'production' }, max_memory_restart: '500M' },
    { name: 'chopon-worker', cwd: '$SRC/apps/api', script: 'dist/worker.js', env: { NODE_ENV: 'production' }, max_memory_restart: '500M' },
    { name: 'chopon-web', cwd: '$SRC/apps/web', script: 'node_modules/next/dist/bin/next', args: 'start -p $WEB_PORT', env: { NODE_ENV: 'production', NEXT_PUBLIC_BASE_PATH: '$PREFIX' } },
  ],
};
JS
chown "$APP_USER:$APP_USER" "$DIR/ecosystem.foog.config.js"
# next bin workspace’da yuqoriga ko'tarilgan bo'lishi mumkin
[ -e "$SRC/apps/web/node_modules/next/dist/bin/next" ] || sed -i "s#script: 'node_modules/next/dist/bin/next'#script: '$SRC/node_modules/next/dist/bin/next'#" "$DIR/ecosystem.foog.config.js"
# -H bilan bog'langan eski jarayon qolmasin (u o'zini localhost deb bilib, localhost:PORT ga yo'naltirardi): qaytadan ishga tushiriladi
as_app "pm2 delete chopon-api chopon-worker chopon-web >/dev/null 2>&1; pm2 start '$DIR/ecosystem.foog.config.js' && pm2 save" >/dev/null

# ---------------------------------------------------------------- FOOG boti → Cho‘pon
say "FOOG botini Cho‘pon’ga ulash…"
sed -i '/^CHOPON_WEBHOOK_URL=/d; /^CHOPON_WEBHOOK_SECRET=/d' "$FOOG_ENV"
printf 'CHOPON_WEBHOOK_URL=http://127.0.0.1:%s/telegram/webhook\nCHOPON_WEBHOOK_SECRET=%s\n' "$API_PORT" "$HOOK" >> "$FOOG_ENV"
as_app "pm2 reload foog-api --update-env" >/dev/null

# ---------------------------------------------------------------- nginx
say "nginx sozlanmoqda…"
mkdir -p "$NGX_DIR"
cat > "$NGX_DIR/chopon.conf" <<NGINX
# foog.uz$PREFIX -> Cho‘pon AI (web :$WEB_PORT, API :$API_PORT). Telegram webhook tashqariga ochilmaydi – FOOG boti uzatadi.
location $PREFIX/api/v1/ {
  proxy_pass http://127.0.0.1:$API_PORT/api/v1/;
  proxy_set_header Host \$host;
  proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto \$scheme;
  client_max_body_size 1m;
}
location ^~ $PREFIX {
  proxy_pass http://127.0.0.1:$WEB_PORT;
  proxy_set_header Host \$host;
  proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto \$scheme;
  proxy_http_version 1.1;
  proxy_set_header Upgrade \$http_upgrade;
  proxy_set_header Connection "upgrade";
}
NGINX
if ! grep -q "foog.d/\*.conf" "$NGX_CONF"; then
  BAK="$NGX_CONF.bak-$(date +%Y%m%d%H%M%S)"; cp "$NGX_CONF" "$BAK"
  sed -i "s|^\([[:space:]]*\)location / {|\1include $NGX_DIR/*.conf;\n\1location / {|" "$NGX_CONF"
  nginx -t -q 2>/dev/null || { cp "$BAK" "$NGX_CONF"; die "nginx sozlamasi xato – eski holatiga qaytarildi"; }
fi
nginx -t -q && systemctl reload nginx

# ---------------------------------------------------------------- tekshiruv
say "Tekshirilmoqda…"
for _ in $(seq 1 30); do curl -fsS "http://127.0.0.1:$API_PORT/health" >/dev/null 2>&1 && break; sleep 2; done
H=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$API_PORT/health" || true)
for _ in $(seq 1 20); do curl -fsS -o /dev/null "http://127.0.0.1:$WEB_PORT$PREFIX/uz" 2>/dev/null && break; sleep 2; done
W=$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN$PREFIX/uz" || true)
LOC=$(curl -s -o /dev/null -w '%{redirect_url}' "https://$DOMAIN$PREFIX" || true)
F=$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN" || true)
Q=$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN/quizpro" || true)
echo "================================================================"
echo " Cho‘pon AI: https://$DOMAIN$PREFIX"
echo "   API: $H (200)   Sayt: $W (200)   FOOG: $F   QuizPro: $Q"
echo "   Yo'naltirish: $LOC (https://$DOMAIN$PREFIX/uz bo'lishi kerak)"
echo "   Telegram: @$BOT_USERNAME (FOOG boti orqali)"
echo "   Loglar:  sudo -u $APP_USER pm2 logs chopon-api --lines 50"
echo "   Yangilash: shu skriptni qayta ishga tushiring"
echo "================================================================"
[ "$H" = "200" ] || { as_app "pm2 logs chopon-api --lines 30 --nostream" || true; die "Cho‘pon API ishga tushmadi"; }
