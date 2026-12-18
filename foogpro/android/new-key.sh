#!/bin/sh
# Yangi APK imzo kalitini yaratadi. BIR MARTA, o'z kompyuteringiz yoki serveringizda ishga tushiring
# (Java kerak: apt install openjdk-17-jre-headless). Kalitni repoga qo'ymang va hech kimga yubormang.
#   KS_PASS='kuchli-parol' sh new-key.sh
# Keyin GitHub: repo → Settings → Secrets and variables → Actions → New repository secret:
#   FOOGPRO_KEYSTORE_B64 = foogpro.keystore.b64 fayli ichidagi matn
#   FOOGPRO_KS_PASS      = yuqoridagi parol
# foogpro.keystore faylini xavfsiz joyda saqlang: u yo'qolsa, keyingi APK eski ilova ustidan o'rnatilmaydi.
set -e
KS=${1:-foogpro.keystore}
[ -e "$KS" ] && { echo "$KS allaqachon bor, ustiga yozmayman"; exit 1; }
: "${KS_PASS:?Parol bering: KS_PASS='kamida 6 belgi' sh new-key.sh}"
keytool -genkeypair -keystore "$KS" -storetype PKCS12 -alias foogpro -keyalg RSA -keysize 2048 -validity 10000 \
  -storepass "$KS_PASS" -keypass "$KS_PASS" -dname "CN=foogpro, O=foog, C=UZ" >/dev/null
base64 "$KS" | tr -d '\n' > "$KS.b64"
chmod 600 "$KS" "$KS.b64"
echo "Tayyor: $KS (saqlang) va $KS.b64 (GitHub siriga qo'ying, keyin o'chiring)."

