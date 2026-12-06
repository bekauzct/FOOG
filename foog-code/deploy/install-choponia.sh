#!/usr/bin/env bash
# Choʻpon AI ni foog.uz/choponia manzilida ishga tushirish (FOOG serveri, Ubuntu 24.04).
# FOOG avval install.sh bilan o‘rnatilgan bo‘lishi kerak (kod /opt/foog da, Node 20 + PM2, nginx + SSL sozlangan).
#
#   curl -fsSL https://raw.githubusercontent.com/bekauzct/FOOG/claude/practical-hypatia-trzo8f/foog-code/deploy/install-choponia.sh -o ~/install-choponia.sh && sudo bash ~/install-choponia.sh
#
# Qayta ishga tushirsa – FOOG kodidan yangilaydi va qayta quradi (sozlamalar va baza saqlanadi).
# Sozlamalar: /var/lib/foog/choponia.env (o‘zgartirgach: sudo -u foog pm2 reload choponia --update-env)
set -euo pipefail

APP_DIR=/opt/foog
SRC="$APP_DIR/foog-code/choponia"
APP_USER=foog
DATA_DIR=/var/lib/foog/choponia
ENV_FILE=/var/lib/foog/choponia.env
NGX_CONF=/etc/nginx/sites-available/foog
NGX_DIR=/etc/nginx/foog.d
PORT=3200   # 3000 – FOOG web, 4000 – FOOG API, 3100/4100 – QuizPro, 8000 – Obyektivka

say() { printf '\n\033[1;32m▶ %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✖ %s\033[0m\n' "$*"; exit 1; }
as_app() { sudo -H -u "$APP_USER" bash -c "cd '$SRC' && $*"; }

[ "$(id -u)" = 0 ] || die "sudo bilan ishga tushiring: sudo bash $0"
[ -f "$NGX_CONF" ] || die "$NGX_CONF topilmadi – avval FOOG install.sh ni ishga tushiring"
[ -d "$APP_DIR/.git" ] || die "$APP_DIR topilmadi – avval FOOG install.sh ni ishga tushiring"
id "$APP_USER" >/dev/null 2>&1 || die "$APP_USER foydalanuvchisi yo‘q – avval FOOG install.sh ni ishga tushiring"
command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || die "Node.js 20+ topilmadi – avval FOOG install.sh ni ishga tushiring"
command -v pm2 >/dev/null || die "PM2 topilmadi – avval FOOG install.sh ni ishga tushiring"

# ---------------------------------------------------------------- kodni yangilash
# Choʻpon AI kodi FOOG repozitoriyasida – har ishga tushirishda eng so‘nggi versiya olinadi
# (ishlab turgan FOOG sayti o‘zgarmaydi: u qurilgan nusxadan ishlaydi)
BRANCH="${BRANCH:-claude/practical-hypatia-trzo8f}"
say "Kod GitHub’dan yangilanmoqda ($BRANCH)…"
OWNER="$(stat -c %U "$APP_DIR")"
sudo -H -u "$OWNER" git -C "$APP_DIR" fetch -q origin "$BRANCH"
sudo -H -u "$OWNER" git -C "$APP_DIR" checkout -q -B "$BRANCH" "origin/$BRANCH"
echo "Versiya: $(sudo -H -u "$OWNER" git -C "$APP_DIR" log -1 --format='%h %s' | cut -c1-80)"
[ -f "$SRC/package.json" ] || die "$SRC topilmadi"
DOMAIN="$(sed -n 's#^WEB_ORIGIN=https\?://##p' "$APP_DIR/foog-code/api/.env" 2>/dev/null || true)"
DOMAIN="${DOMAIN:-foog.uz}"

if ss -ltn "sport = :$PORT" | grep -q LISTEN && ! sudo -H -u "$APP_USER" pm2 describe choponia >/dev/null 2>&1; then
  die "$PORT-port boshqa dastur bilan band. Skriptdagi PORT va foog-code/choponia/deploy/ecosystem.config.js ni o‘zgartiring."
fi

# ---------------------------------------------------------------- sozlamalar (faqat birinchi marta)
mkdir -p "$DATA_DIR"
NEW_DB=0; [ -f "$DATA_DIR/chopon.db" ] || NEW_DB=1
if [ ! -f "$ENV_FILE" ]; then
  say "Sozlamalar yaratilmoqda…"
  ADM="${ADMIN_PHONES:-}"
  if [ -z "$ADM" ] && [ -t 0 ]; then
    read -rp "Admin telefon raqami – arizalarni ko‘radi (+998XXXXXXXXX, Enter = keyin): " ADM || true
  fi
  cat > "$ENV_FILE" <<ENV
SITE_URL=https://$DOMAIN/choponia
DATABASE_URL="file:$DATA_DIR/chopon.db"
AUTH_SECRET=$(openssl rand -hex 32)
# SMS provayder ulanmaguncha kod kirish sahifasida ko‘rsatiladi (sinov rejimi; admin raqamlariga – yo‘q).
# Eskiz ulangach: SMS_PROVIDER=eskiz, ESKIZ_EMAIL, ESKIZ_PASSWORD va AUTH_DEMO_CODE=false
SMS_PROVIDER=console
AUTH_DEMO_CODE=true
ESKIZ_EMAIL=
ESKIZ_PASSWORD=
ESKIZ_FROM=4546
PLAYMOBILE_LOGIN=
PLAYMOBILE_PASSWORD=
PLAYMOBILE_ORIGINATOR=3700
# Admin kodi sahifada ko‘rsatilmaydi: sudo -u $APP_USER pm2 logs choponia
ADMIN_PHONES=$ADM
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=
ENV
fi
chown -R "$APP_USER:$APP_USER" "$DATA_DIR" "$ENV_FILE"
chmod 600 "$ENV_FILE"
# Next.js va Prisma .env ni loyiha papkasidan o‘qiydi (git uni e’tiborsiz qoldiradi)
ln -sfn "$ENV_FILE" "$SRC/.env"
chown -h "$APP_USER:$APP_USER" "$SRC/.env"

# ---------------------------------------------------------------- qurish
say "Kutubxonalar o‘rnatilmoqda…"
as_app "npm ci --no-audit --no-fund --silent"
say "Baza sxemasi qo‘llanmoqda…"
as_app "npx prisma db push --skip-generate"
if [ "$NEW_DB" = 1 ]; then
  say "Namuna ferma (+998 90 123 45 67) qo‘shilmoqda…"
  as_app "npm run db:seed"
fi
say "Build (2–4 daqiqa)…"
as_app "NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS=--max-old-space-size=1536 npm run build"

# ---------------------------------------------------------------- PM2
say "PM2 orqali ishga tushirilmoqda (port $PORT)…"
if sudo -H -u "$APP_USER" pm2 describe choponia >/dev/null 2>&1; then
  as_app "pm2 reload deploy/ecosystem.config.js --update-env"
else
  as_app "pm2 start deploy/ecosystem.config.js"
fi
sudo -H -u "$APP_USER" pm2 save >/dev/null

for _ in $(seq 1 30); do
  curl -fsS "http://localhost:$PORT/choponia/api/health" >/dev/null 2>&1 && break
  sleep 2
done
curl -fsS "http://localhost:$PORT/choponia/api/health" >/dev/null || { sudo -H -u "$APP_USER" pm2 logs choponia --lines 40 --nostream; die "Choʻpon AI javob bermadi"; }

# ---------------------------------------------------------------- nginx: foog.uz/choponia
say "nginx sozlanmoqda…"
mkdir -p "$NGX_DIR"
cat > "$NGX_DIR/choponia.conf" <<NGINX
# foog.uz/choponia -> Choʻpon AI (Next.js, PM2, localhost:$PORT). Ilova basePath=/choponia bilan qurilgan.
location = /choponia {
  proxy_pass http://localhost:$PORT;
  proxy_set_header Host \$host;
  proxy_set_header X-Real-IP \$remote_addr;
  proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto \$scheme;
}
location ^~ /choponia/ {
  proxy_pass http://localhost:$PORT;
  proxy_http_version 1.1;
  proxy_set_header Host \$host;
  proxy_set_header X-Real-IP \$remote_addr;
  proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto \$scheme;
  proxy_read_timeout 120s;
  client_max_body_size 4m;
}
# MCP/OAuth metama’lumotlari domen ildizida (RFC 8414 / RFC 9728). Bu yo‘llar QuizPro’ning
# umumiy /.well-known/oauth- blokidan uzunroq – nginx shularni tanlaydi.
location = /.well-known/oauth-authorization-server/choponia {
  proxy_pass http://localhost:$PORT/choponia/.well-known/oauth-authorization-server;
  proxy_set_header Host \$host;
  proxy_set_header X-Forwarded-Proto \$scheme;
}
location = /.well-known/openid-configuration/choponia {
  proxy_pass http://localhost:$PORT/choponia/.well-known/openid-configuration;
  proxy_set_header Host \$host;
  proxy_set_header X-Forwarded-Proto \$scheme;
}
location ^~ /.well-known/oauth-protected-resource/choponia {
  proxy_pass http://localhost:$PORT/choponia/.well-known/oauth-protected-resource;
  proxy_set_header Host \$host;
  proxy_set_header X-Forwarded-Proto \$scheme;
}
NGINX

# FOOG server blokiga bir marta include qo‘shiladi (install-quizpro.sh / install-obyektivka.sh bilan bir xil)
if ! grep -q "foog.d/\*.conf" "$NGX_CONF"; then
  BAK="$NGX_CONF.bak-$(date +%Y%m%d%H%M%S)"
  cp "$NGX_CONF" "$BAK"
  sed -i "s|^\([[:space:]]*\)location / {|\1include $NGX_DIR/*.conf;\n\1location / {|" "$NGX_CONF"
  if ! nginx -t -q 2>/dev/null; then
    cp "$BAK" "$NGX_CONF"
    die "nginx sozlamasi xato berdi – eski holatiga qaytarildi ($BAK)"
  fi
fi
if ! nginx -t -q 2>/dev/null; then
  rm -f "$NGX_DIR/choponia.conf"
  nginx -t -q && systemctl reload nginx
  die "choponia.conf nginx xatosini berdi – olib tashlandi. Tekshiring: sudo nginx -t"
fi
systemctl reload nginx

# ---------------------------------------------------------------- tekshiruv
sleep 1
CODE=$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN/choponia/uz" || true)
MCP=$(curl -s -o /dev/null -w '%{http_code}' -X POST "https://$DOMAIN/choponia/mcp" -H 'content-type: application/json' -d '{}' || true)
META=$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN/.well-known/oauth-protected-resource/choponia/mcp" || true)
if [ "$CODE" = "200" ]; then
  say "Tayyor: https://$DOMAIN/choponia"
  echo "Kabinet: https://$DOMAIN/choponia/uz/kirish  (namuna ferma: +998 90 123 45 67)"
  echo "MCP: https://$DOMAIN/choponia/mcp  (javob $MCP – 401 bo‘lishi kerak; metama’lumot $META – 200)"
else
  say "Ilova ishlayapti, lekin https://$DOMAIN/choponia/uz javobi: $CODE. Tekshiring: sudo nginx -T | grep -n choponia"
fi
grep -q '^AUTH_DEMO_CODE=true' "$ENV_FILE" && echo "ℹ Sinov rejimi: SMS kod sahifada ko‘rinadi. Eskiz ulangach $ENV_FILE da AUTH_DEMO_CODE=false qiling."
echo "Loglar: sudo -u $APP_USER pm2 logs choponia"
