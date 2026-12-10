#!/bin/sh
# foogpro APK yig'ish (Ubuntu: apt install aapt apksigner zipalign android-sdk-platform-23 dalvik-exchange openjdk-17-jdk)
# O'yin fayllari ../game papkasidan olinadi. Yangi versiyada AndroidManifest.xml dagi versionCode ni 1 ga oshiring.
# Imzo kaliti (foog.keystore) repoda YO'Q — uni xavfsiz joyda saqlang va shu papkaga qo'yib yig'ing.
set -e
A=/usr/lib/android-sdk/platforms/android-23/android.jar
rm -rf out && mkdir -p out/cls
javac --release 8 -cp $A -d out/cls src/uz/foog/pro/MainActivity.java
dalvik-exchange --dex --output=out/classes.dex out/cls
rm -rf out/assets && mkdir -p out/assets && cp -r ../game/index.html ../game/fonts out/assets/
aapt package -f -M AndroidManifest.xml -S res -A out/assets -I $A -F out/unsigned.apk
cd out && aapt add unsigned.apk classes.dex && zipalign -f 4 unsigned.apk aligned.apk
[ -f ../foog.keystore ] || { echo "foog.keystore topilmadi"; exit 1; }
apksigner sign --ks ../foog.keystore --ks-pass pass:"${KS_PASS:?KS_PASS ni bering}" --key-pass pass:"$KS_PASS" --out foogpro.apk aligned.apk
echo "Tayyor: out/foogpro.apk"
