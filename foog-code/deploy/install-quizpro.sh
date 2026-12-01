#!/usr/bin/env bash
# QuizPro’ni foog.uz/quizpro manzilida ishga tushirish (FOOG serveri, Ubuntu 24.04).
# FOOG avval install.sh bilan o‘rnatilgan bo‘lishi kerak (kod /opt/foog da, nginx + SSL sozlangan).
#
#   curl -fsSL https://raw.githubusercontent.com/bekauzct/FOOG/claude/practical-hypatia-trzo8f/foog-code/deploy/install-quizpro.sh -o ~/install-quizpro.sh && sudo bash ~/install-quizpro.sh
#
# Qayta ishga tushirsa – FOOG kodidan yangilaydi va konteynerlarni qayta quradi (sozlamalar va baza saqlanadi).
# AI uchun OpenAI kaliti: birinchi marta so‘raydi; keyin o‘zgartirish – /var/lib/foog/quizpro.env dagi OPENAI_API_KEY.
set -euo pipefail

APP_DIR=/opt/foog
SRC="$APP_DIR/foog-code/quizpro"
ENV_FILE=/var/lib/foog/quizpro.env
NGX_CONF=/etc/nginx/sites-available/foog
NGX_DIR=/etc/nginx/foog.d
WEB_PORT=3100
SERVER_PORT=4100
COMPOSE=(docker compose -p quizpro -f "$SRC/docker-compose.foog.yml" --env-file "$ENV_FILE")

say() { printf '\n\033[1;32m▶ %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✖ %s\033[0m\n' "$*"; exit 1; }

[ "$(id -u)" = 0 ] || die "sudo bilan ishga tushiring: sudo bash $0"
[ -f "$NGX_CONF" ] || die "$NGX_CONF topilmadi – avval FOOG install.sh ni ishga tushiring"
[ -d "$APP_DIR/.git" ] || die "$APP_DIR topilmadi – avval FOOG install.sh ni ishga tushiring"

# ---------------------------------------------------------------- kodni yangilash
# QuizPro kodi FOOG repozitoriyasida – har ishga tushirishda eng so'nggi versiya olinadi
# (ishlab turgan FOOG sayti o'zgarmaydi: u qurilgan nusxadan ishlaydi, keyingi install.sh da yangilanadi)
BRANCH="${BRANCH:-claude/practical-hypatia-trzo8f}"
say "Kod GitHub’dan yangilanmoqda ($BRANCH)…"
OWNER="$(stat -c %U "$APP_DIR")"
sudo -H -u "$OWNER" git -C "$APP_DIR" fetch -q origin "$BRANCH"
sudo -H -u "$OWNER" git -C "$APP_DIR" checkout -q -B "$BRANCH" "origin/$BRANCH"
echo "Versiya: $(sudo -H -u "$OWNER" git -C "$APP_DIR" log -1 --format='%h %s' | cut -c1-80)"
[ -f "$SRC/docker-compose.foog.yml" ] || die "$SRC topilmadi – avval FOOG install.sh ni ishga tushiring (kodni yangilaydi)"
DOMAIN="$(sed -n 's#^WEB_ORIGIN=https\?://##p' "$APP_DIR/foog-code/api/.env")"
[ -n "$DOMAIN" ] || die "FOOG domeni aniqlanmadi ($APP_DIR/foog-code/api/.env)"

# ---------------------------------------------------------------- Docker
say "Docker tekshirilmoqda…"
if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1 || ! docker buildx version >/dev/null 2>&1; then
  apt-get update -qq
  apt-get install -y -qq docker.io docker-compose-v2 docker-buildx
fi
systemctl enable --now docker >/dev/null

for P in $WEB_PORT $SERVER_PORT; do
  if ss -ltn "sport = :$P" | grep -q LISTEN && ! docker ps --format '{{.Ports}}' | grep -q "127.0.0.1:$P->"; then
    die "$P-port boshqa dastur bilan band. Skriptdagi WEB_PORT/SERVER_PORT ni o‘zgartiring."
  fi
done

# ---------------------------------------------------------------- sozlamalar (faqat birinchi marta)
if [ ! -f "$ENV_FILE" ]; then
  say "Sozlamalar yaratilmoqda…"
  mkdir -p "$(dirname "$ENV_FILE")"
  KEY="${OPENAI_API_KEY:-}"
  if [ -z "$KEY" ] && [ -t 0 ]; then
    read -rp "Platformaning umumiy OpenAI kaliti (ixtiyoriy – o‘qituvchilar o‘z kalitini Sozlamalarda kiritadi; Enter = yo‘q): " KEY || true
  fi
  ADMIN_PASS="$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-16)"
  cat > "$ENV_FILE" <<ENV
POSTGRES_PASSWORD=$(openssl rand -hex 24)
JWT_SECRET=$(openssl rand -hex 32)
PUBLIC_URL=https://$DOMAIN
OPENAI_API_KEY=$KEY
OPENAI_MODEL=gpt-4o-mini
ADMIN_EMAIL=admin@$DOMAIN
ADMIN_PASSWORD=$ADMIN_PASS
MAX_PLAYERS_PER_GAME=200
WEB_PORT=$WEB_PORT
SERVER_PORT=$SERVER_PORT
ENV
  chmod 600 "$ENV_FILE"
  NEW_ADMIN=1
fi

# ---------------------------------------------------------------- qurish va ishga tushirish
say "Konteynerlar qurilmoqda (birinchi marta 5–10 daqiqa)…"
"${COMPOSE[@]}" up -d --build --remove-orphans

say "Ilova ishga tushishi kutilmoqda…"
for _ in $(seq 1 60); do
  curl -fsS "http://127.0.0.1:$SERVER_PORT/api/health" >/dev/null 2>&1 && curl -fsS -o /dev/null "http://127.0.0.1:$WEB_PORT/quizpro" 2>/dev/null && break
  sleep 3
done
curl -fsS "http://127.0.0.1:$SERVER_PORT/api/health" >/dev/null || { "${COMPOSE[@]}" logs --tail 40 server; die "QuizPro API javob bermadi"; }
curl -fsS -o /dev/null "http://127.0.0.1:$WEB_PORT/quizpro" || { "${COMPOSE[@]}" logs --tail 40 web; die "QuizPro sayti javob bermadi"; }

# ---------------------------------------------------------------- nginx: foog.uz/quizpro
say "nginx sozlanmoqda…"
mkdir -p "$NGX_DIR"
cat > "$NGX_DIR/quizpro.conf" <<NGINX
# foog.uz/quizpro -> QuizPro (Docker). Sayt basePath=/quizpro bilan qurilgan; API va Socket.IO prefikssiz kutadi.
location = /quizpro/ { return 301 /quizpro; }
location ^~ /quizpro/socket.io/ {
  proxy_pass http://127.0.0.1:$SERVER_PORT/socket.io/;
  proxy_http_version 1.1;
  proxy_set_header Upgrade \$http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host \$host;
  proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto \$scheme;
  proxy_read_timeout 3600s;
}
# MCP serveri (Claude, ChatGPT ulagichlari) – OAuth bilan
location = /quizpro/mcp {
  proxy_pass http://127.0.0.1:$SERVER_PORT/mcp;
  proxy_http_version 1.1;
  proxy_set_header Host \$host;
  proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto \$scheme;
  proxy_buffering off;
  proxy_read_timeout 120s;
  client_max_body_size 4m;
}
# OAuth metama'lumotlari domen ildizida bo'lishi shart (RFC 8414 / RFC 9728)
location ^~ /.well-known/oauth- {
  proxy_pass http://127.0.0.1:$SERVER_PORT;
  proxy_set_header Host \$host;
}
location ^~ /.well-known/openid-configuration {
  proxy_pass http://127.0.0.1:$SERVER_PORT;
  proxy_set_header Host \$host;
}
location ^~ /quizpro/api/ {
  proxy_pass http://127.0.0.1:$SERVER_PORT/api/;
  proxy_set_header Host \$host;
  proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto \$scheme;
  client_max_body_size 12m;
  proxy_read_timeout 120s;
}
location ^~ /quizpro {
  proxy_pass http://127.0.0.1:$WEB_PORT;
  proxy_set_header Host \$host;
  proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto \$scheme;
}
NGINX

# FOOG server blokiga bir marta include qo‘shiladi (install-obyektivka.sh bilan bir xil)
if ! grep -q "foog.d/\*.conf" "$NGX_CONF"; then
  BAK="$NGX_CONF.bak-$(date +%Y%m%d%H%M%S)"
  cp "$NGX_CONF" "$BAK"
  sed -i "s|^\([[:space:]]*\)location / {|\1include $NGX_DIR/*.conf;\n\1location / {|" "$NGX_CONF"
  if ! nginx -t -q 2>/dev/null; then
    cp "$BAK" "$NGX_CONF"
    die "nginx sozlamasi xato berdi – eski holatiga qaytarildi ($BAK)"
  fi
fi
nginx -t -q && systemctl reload nginx

# ---------------------------------------------------------------- tekshiruv
sleep 1
CODE=$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN/quizpro" || true)
API=$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN/quizpro/api/health" || true)
MCP=$(curl -s -o /dev/null -w '%{http_code}' -X POST "https://$DOMAIN/quizpro/mcp" -H 'content-type: application/json' -d '{}' || true)
META=$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN/.well-known/oauth-protected-resource/quizpro/mcp" || true)
if [ "$CODE" = "200" ] && [ "$API" = "200" ]; then
  say "Tayyor: https://$DOMAIN/quizpro  (o‘yinchilar: https://$DOMAIN/quizpro/join)"
  echo "MCP: https://$DOMAIN/quizpro/mcp  (javob $MCP – 401 bo‘lishi kerak; metama’lumot $META – 200)"
else
  say "Ilova ishlayapti, lekin tekshiruv: sayt $CODE, API $API. Tekshiring: sudo nginx -T | grep -n quizpro"
fi
if [ "${NEW_ADMIN:-0}" = 1 ]; then
  echo "Admin: $(sed -n 's/^ADMIN_EMAIL=//p' "$ENV_FILE")  parol: $(sed -n 's/^ADMIN_PASSWORD=//p' "$ENV_FILE")  (saqlab qo‘ying)"
fi
grep -q '^OPENAI_API_KEY=.\+' "$ENV_FILE" || echo "ℹ Platformaning umumiy AI kaliti yo‘q: o‘qituvchilar AI uchun o‘z OpenAI/Claude kalitini QuizPro → Sozlamalar → «AI kaliti» da kiritadi."
echo "Loglar: sudo docker compose -p quizpro -f $SRC/docker-compose.foog.yml --env-file $ENV_FILE logs -f"
