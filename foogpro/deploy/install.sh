#!/usr/bin/env bash
# foogpro o'yinini foog serveriga o'rnatish / yangilash.
# Ishlatish (serverda, root yoki sudo bilan):
#   curl -fsSL https://raw.githubusercontent.com/bekauzct/foog/main/foogpro/deploy/install.sh | sudo bash
# Qayta ishga tushirsangiz — o'yin yangilanadi, o'yinchilar ma'lumoti (/var/lib/foogpro) saqlanib qoladi.
set -euo pipefail

DOMAIN="${DOMAIN:-foog.uz}"
REPO="${REPO:-https://github.com/bekauzct/foog}"
BRANCH="${BRANCH:-main}"
PORT="${PORT:-4100}"
APP=/opt/foogpro
DATA=/var/lib/foogpro
BACKUPS=/var/backups/foogpro

say(){ printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }
die(){ printf '\n\033[1;31mXATO: %s\033[0m\n' "$*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "root kerak: skriptni 'sudo bash' bilan ishga tushiring"

say "1/7 Kerakli dasturlar"
command -v git >/dev/null || apt-get install -y git
command -v curl >/dev/null || apt-get install -y curl
command -v python3 >/dev/null || apt-get install -y python3
if ! command -v node >/dev/null; then apt-get update && apt-get install -y nodejs; fi
NODE_BIN="$(command -v node)"
NODE_MAJOR="$("$NODE_BIN" -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 18 ] || die "Node.js 18+ kerak (hozir: $($NODE_BIN -v))"
echo "node $($NODE_BIN -v) — $NODE_BIN"

say "2/7 Kodni GitHub'dan olish ($REPO, $BRANCH)"
mkdir -p "$APP"
if [ -d "$APP/src/.git" ]; then
  git -C "$APP/src" fetch --depth 1 origin "$BRANCH"
  git -C "$APP/src" reset --hard "origin/$BRANCH"
else
  rm -rf "$APP/src"
  git clone --depth 1 --branch "$BRANCH" "$REPO" "$APP/src"
fi
[ -f "$APP/src/foogpro/server/server.js" ] || die "Repoda foogpro/ papkasi topilmadi (branch: $BRANCH)"
rm -rf "$APP/server.new" "$APP/game.new"
cp -r "$APP/src/foogpro/server" "$APP/server.new"
cp -r "$APP/src/foogpro/game" "$APP/game.new"
rm -rf "$APP/server" "$APP/game"
mv "$APP/server.new" "$APP/server"; mv "$APP/game.new" "$APP/game"

say "3/7 Ma'lumotlar papkasi va zaxira"
id foogpro >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin foogpro
mkdir -p "$DATA/players" "$BACKUPS"
chown -R foogpro:foogpro "$DATA"
if [ -f "$DATA/world.json" ]; then tar czf "$BACKUPS/before-update-$(date +%F-%H%M).tgz" -C "$DATA" . ; fi
cat > /etc/cron.daily/foogpro-backup <<CRON
#!/bin/sh
tar czf $BACKUPS/foogpro-\$(date +%F).tgz -C $DATA .
find $BACKUPS -name 'foogpro-*.tgz' -mtime +14 -delete
CRON
chmod +x /etc/cron.daily/foogpro-backup

systemctl stop foogpro >/dev/null 2>&1 || true
sleep 1
port_busy(){ ss -ltnH "sport = :$1" 2>/dev/null | grep -q . ; }
START_PORT="$PORT"
while port_busy "$PORT"; do
  echo "port $PORT band (boshqa dastur ishlatyapti) — keyingisini sinayman"
  PORT=$((PORT+1)); [ "$PORT" -lt $((START_PORT+100)) ] || die "bo'sh port topilmadi"
done
say "4/7 systemd xizmati (port $PORT)"
cat > /etc/systemd/system/foogpro.service <<UNIT
[Unit]
Description=foogpro o'yin serveri
After=network.target

[Service]
User=foogpro
Group=foogpro
Environment=PORT=$PORT
Environment=HOST=127.0.0.1
Environment=DATA_DIR=$DATA
Environment=GAME_DIR=$APP/game
ExecStart=$NODE_BIN $APP/server/server.js
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=full
ReadWritePaths=$DATA

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable foogpro >/dev/null 2>&1
systemctl restart foogpro
sleep 2
curl -fsS "http://127.0.0.1:$PORT/api/health" 2>/dev/null | grep -q '"players"' || { journalctl -u foogpro -n 30 --no-pager; die "foogpro xizmati ishga tushmadi"; }
echo "xizmat ishlayapti"

say "5/7 nginx: https://$DOMAIN/foogpro/"
command -v nginx >/dev/null || die "nginx topilmadi"
mkdir -p /etc/nginx/snippets
cat > /etc/nginx/snippets/foogpro.conf <<NGX
# foogpro o'yini (install.sh yaratgan)
location = /foogpro { return 301 /foogpro/; }
location ^~ /foogpro/ {
    proxy_pass http://127.0.0.1:$PORT/;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    client_max_body_size 2m;
}
NGX
CONF="$(DOMAIN="$DOMAIN" python3 - <<'PY'
import glob, os, re
dom = os.environ['DOMAIN']
files = sorted(set(glob.glob('/etc/nginx/sites-enabled/*') + glob.glob('/etc/nginx/conf.d/*.conf')))
def blocks(txt):
    out = []; i = 0
    for m in re.finditer(r'(^|\n)\s*server\s*\{', txt):
        start = m.end(); depth = 1; j = start
        while j < len(txt) and depth:
            if txt[j] == '{': depth += 1
            elif txt[j] == '}': depth -= 1
            j += 1
        out.append((m.start(), j, txt[start:j-1]))
    return out
best = None
for f in files:
    try: t = open(os.path.realpath(f)).read()
    except Exception: continue
    for s, e, body in blocks(t):
        names = re.findall(r'server_name\s+([^;]+);', body)
        if not any(dom in n.split() for n in names): continue
        ssl = bool(re.search(r'listen\s+[^;]*443', body))
        score = 2 if ssl else 1
        if 'return 301' in body and not ssl: score = 0
        if best is None or score > best[0]: best = (score, os.path.realpath(f))
print(best[1] if best and best[0] > 0 else '')
PY
)"
[ -n "$CONF" ] || die "nginx'da $DOMAIN uchun server bloki topilmadi. Qo'lda qo'shing: server { ... } ichiga 'include snippets/foogpro.conf;'"
echo "nginx fayli: $CONF"
if grep -q 'snippets/foogpro.conf' "$CONF"; then
  echo "include allaqachon bor"
else
  cp "$CONF" "$CONF.bak-foogpro-$(date +%s)"
  DOMAIN="$DOMAIN" CONF="$CONF" python3 - <<'PY'
import os, re
dom, f = os.environ['DOMAIN'], os.environ['CONF']
t = open(f).read()
best = None
for m in re.finditer(r'(^|\n)\s*server\s*\{', t):
    start = m.end(); depth = 1; j = start
    while j < len(t) and depth:
        if t[j] == '{': depth += 1
        elif t[j] == '}': depth -= 1
        j += 1
    body = t[start:j-1]
    names = re.findall(r'server_name\s+([^;]+);', body)
    if not any(dom in n.split() for n in names): continue
    ssl = bool(re.search(r'listen\s+[^;]*443', body))
    score = 2 if ssl else (0 if 'return 301' in body else 1)
    if best is None or score > best[0]: best = (score, j - 1)
pos = best[1]
t = t[:pos] + "\n    include snippets/foogpro.conf;\n" + t[pos:]
open(f, 'w').write(t)
PY
fi
if ! nginx -t 2>/tmp/foogpro-nginx.log; then
  cat /tmp/foogpro-nginx.log
  B="$(ls -t "$CONF".bak-foogpro-* 2>/dev/null | head -1 || true)"
  [ -n "$B" ] && cp "$B" "$CONF" && echo "nginx sozlamasi avvalgi holatiga qaytarildi"
  die "nginx sinovdan o'tmadi"
fi
systemctl reload nginx

say "6/7 Tekshiruv"
sleep 1
if curl -fsS "https://$DOMAIN/foogpro/api/health" | grep '"players"'; then echo "foog.uz/foogpro to'g'ri ishlayapti"; else echo "(https orqali tekshirib bo'lmadi — DNS/SSL ni tekshiring; lokal xizmat ishlayapti)"; fi

say "7/7 Tayyor!"
echo "O'yin:        https://$DOMAIN/foogpro/"
echo "APK:          https://$DOMAIN/foogpro/foogpro.apk"
echo "Ma'lumotlar:  $DATA  (kunlik zaxira: $BACKUPS)"
echo "Loglar:       journalctl -u foogpro -f"
echo "Yangilash:    shu skriptni qayta ishga tushiring"
