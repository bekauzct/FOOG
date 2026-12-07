#!/usr/bin/env bash
# Hammasini bitta buyruq bilan o'rnatish / yangilash (FOOG serveri, Ubuntu 24.04):
#   1) FOOG (foog.uz)             – install.sh
#   2) Obyektivka (/obyektivka)   – install-obyektivka.sh
#   3) QuizPro (/quizpro)         – install-quizpro.sh
#   4) Cho‘pon AI (/ai_invest)    – install-chopon.sh   (landing’dagi «Ferma» tugmasi)
#   5) Choʻponia (/choponia)      – install-choponia.sh
#
#   curl -fsSL https://raw.githubusercontent.com/bekauzct/FOOG/claude/practical-hypatia-trzo8f/foog-code/deploy/install-all.sh -o ~/install-all.sh && sudo bash ~/install-all.sh
#
# Faqat bittasini o'tkazib yuborish: SKIP="choponia obyektivka" sudo -E bash ~/install-all.sh
# Bittasi xato bersa, qolganlari baribir o'rnatiladi; oxirida natijalar jadvali chiqadi.
set -uo pipefail

BRANCH="${BRANCH:-claude/practical-hypatia-trzo8f}"
RAW="https://raw.githubusercontent.com/bekauzct/FOOG/$BRANCH/foog-code/deploy"
DEPLOY=/opt/foog/foog-code/deploy
LOG_DIR=/var/log/foog-install
SKIP="${SKIP:-}"

say() { printf '\n\033[1;36m━━━━━━━━ %s ━━━━━━━━\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m✖ %s\033[0m\n' "$*"; exit 1; }
[ "$(id -u)" = 0 ] || die "sudo bilan ishga tushiring: sudo bash $0"
mkdir -p "$LOG_DIR"
STAMP=$(date +%Y%m%d-%H%M%S)
declare -a NAMES=() RESULTS=()

run() { # run <nom> <skript fayli>
  local name="$1" file="$2" log="$LOG_DIR/$STAMP-$1.log"
  if [[ " $SKIP " == *" $name "* ]]; then NAMES+=("$name"); RESULTS+=("o‘tkazib yuborildi"); return 0; fi
  say "$name"
  local t0=$SECONDS
  if bash "$file" 2>&1 | tee "$log"; then
    NAMES+=("$name"); RESULTS+=("✓ tayyor ($((SECONDS - t0)) s)")
  else
    NAMES+=("$name"); RESULTS+=("✖ XATO – log: $log")
    return 1
  fi
}

# 1) FOOG – eng so'nggi install.sh GitHub’dan olinadi; u /opt/foog kodini ham yangilaydi
say "Skriptlar yuklanmoqda"
TMP=$(mktemp -d)
curl -fsSL "$RAW/install.sh" -o "$TMP/install.sh" || die "install.sh ni yuklab bo‘lmadi"
run foog "$TMP/install.sh" || die "FOOG o‘rnatilmadi – qolganlari unga bog‘liq. Log: $LOG_DIR/$STAMP-foog.log"

# 2–5) Qolganlari – yangilangan /opt/foog dagi skriptlardan
for pair in "obyektivka:install-obyektivka.sh" "quizpro:install-quizpro.sh" "chopon:install-chopon.sh" "choponia:install-choponia.sh"; do
  name="${pair%%:*}"; file="$DEPLOY/${pair#*:}"
  if [ ! -f "$file" ]; then NAMES+=("$name"); RESULTS+=("skript topilmadi"); continue; fi
  # Nusxadan ishga tushiriladi: skript o'zi git checkout qilganda ishlayotgan fayl o'zgarib qolmasin
  cp "$file" "$TMP/$name.sh"
  run "$name" "$TMP/$name.sh" || true
done
rm -rf "$TMP"

# ---------------------------------------------------------------- yakuniy tekshiruv
DOMAIN="$(sed -n 's#^WEB_ORIGIN=https\?://##p' /opt/foog/foog-code/api/.env 2>/dev/null)"
code() { curl -s -o /dev/null -w '%{http_code}' -m 15 "$1" || echo "---"; }
say "Natija"
for i in "${!NAMES[@]}"; do printf '  %-11s %s\n' "${NAMES[$i]}" "${RESULTS[$i]}"; done
echo
echo "  Saytlar (200/30x – ishlayapti):"
printf '    %-38s %s\n' "https://$DOMAIN" "$(code "https://$DOMAIN")"
printf '    %-38s %s\n' "https://$DOMAIN/obyektivka/" "$(code "https://$DOMAIN/obyektivka/") (302 – kirish so‘raydi)"
printf '    %-38s %s\n' "https://$DOMAIN/quizpro" "$(code "https://$DOMAIN/quizpro")"
printf '    %-38s %s\n' "https://$DOMAIN/ai_invest" "$(code "https://$DOMAIN/ai_invest")"
printf '    %-38s %s\n' "https://$DOMAIN/choponia" "$(code "https://$DOMAIN/choponia")"
echo
echo "  Loglar: $LOG_DIR/$STAMP-*.log"
if [ -f /var/run/reboot-required ]; then
  echo "  ℹ Tizim yangilanishlari qayta yuklashni kutyapti: sudo reboot (barcha saytlar o'zi qayta turadi)"
fi
