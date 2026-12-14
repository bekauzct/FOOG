#!/bin/sh
# foogpro APK yig'ish.
#
# Ilova o'yinni https://foog.uz/foogpro/ dan ochadi, shuning uchun o'yin (game/index.html) yangilanganda
# APK'ni qayta yig'ish shart emas. Qayta yig'ish faqat android/ papkasi o'zgarganda kerak
# (AndroidManifest.xml dagi versionCode ni 1 ga oshiring).
#
# Odatda APK'ni GitHub Actions yig'adi: .github/workflows/foogpro-apk.yml (foogpro branchi).
# Qo'lda yig'ish:
#   Ubuntu: apt install aapt apksigner zipalign android-sdk-platform-23 dalvik-exchange openjdk-17-jdk
#   yoki Android SDK: ANDROID_HOME=... (build-tools va platforms/android-NN bo'lsa o'zi topadi)
#   KS_FILE=foog.keystore KS_PASS=... sh build.sh
# Imzo kaliti (foog.keystore) repoda YO'Q. Har doim bitta kalit bilan imzolang, aks holda telefonlar
# yangi versiyani eskisining ustidan o'rnatmaydi.
# Natija: out/foogpro.apk va out/apk.json. COPY=1 bo'lsa ../game/ ga ham ko'chiriladi (sayt shu yerdan beradi).
set -e
cd "$(dirname "$0")"
if [ -n "$ANDROID_HOME" ] && [ -d "$ANDROID_HOME/build-tools" ]; then
  BT="$ANDROID_HOME/build-tools/$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)"
  : "${ANDROID_JAR:=$ANDROID_HOME/platforms/$(ls "$ANDROID_HOME/platforms" | sort -V | tail -1)/android.jar}"
  : "${AAPT:=$BT/aapt}"; : "${ZIPALIGN:=$BT/zipalign}"; : "${APKSIGNER:=$BT/apksigner}"; : "${D8:=$BT/d8}"
fi
: "${ANDROID_JAR:=/usr/lib/android-sdk/platforms/android-23/android.jar}"
: "${AAPT:=aapt}"; : "${ZIPALIGN:=zipalign}"; : "${APKSIGNER:=apksigner}"
rm -rf out && mkdir -p out/cls out/dex
javac --release 8 -Xlint:-options -cp "$ANDROID_JAR" -d out/cls src/uz/foog/pro/*.java
if [ -n "$D8" ]; then
  "$D8" --release --min-api 21 --lib "$ANDROID_JAR" --output out/dex $(find out/cls -name '*.class')
else
  dalvik-exchange --dex --output=out/dex/classes.dex out/cls
fi
"$AAPT" package -f -M AndroidManifest.xml -S res -A assets -I "$ANDROID_JAR" -F out/unsigned.apk
(cd out/dex && "$AAPT" add ../unsigned.apk classes.dex >/dev/null)
"$ZIPALIGN" -f 4 out/unsigned.apk out/aligned.apk
if [ -z "$KS_FILE" ]; then
  [ -f foog.keystore ] && KS_FILE=foog.keystore
fi
if [ -z "$KS_FILE" ]; then
  [ -n "$ALLOW_UNSIGNED" ] || { echo "Imzo kaliti yo'q: KS_FILE=foog.keystore KS_PASS=... bering"; exit 1; }
  echo "Ogohlantirish: imzosiz yig'ildi (faqat tekshiruv uchun): out/aligned.apk"; exit 0
fi
"$APKSIGNER" sign --ks "$KS_FILE" --ks-pass env:KS_PASS --key-pass env:KS_PASS --out out/foogpro.apk out/aligned.apk
VC=$(sed -n 's/.*android:versionCode="\([0-9]*\)".*/\1/p' AndroidManifest.xml)
VN=$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' AndroidManifest.xml)
SIZE=$(wc -c < out/foogpro.apk | tr -d ' ')
SHA=$(sha256sum out/foogpro.apk | cut -d' ' -f1)
printf '{\n  "versionCode": %s,\n  "versionName": "%s",\n  "size": %s,\n  "sha256": "%s",\n  "date": "%s"\n}\n' "$VC" "$VN" "$SIZE" "$SHA" "$(TZ=Asia/Tashkent date +%F)" > out/apk.json
if [ -n "$COPY" ]; then cp out/foogpro.apk out/apk.json ../game/; fi
echo "Tayyor: out/foogpro.apk (v$VN, $VC)"
