#!/usr/bin/env bash
# Builds dist/Asena-Music.apk without Gradle: aapt2 -> javac -> d8 -> zipalign -> apksigner.
# Your own room runs inside the app on Node.js for Android: needs .android-sdk/nodejs-mobile (nodejs-mobile
# v18.20.4 android zip, unpacked) and .android-sdk/ndk (Android NDK r30) for the small native bridge.
# Run from Git Bash:  bash android/build.sh [versionCode] [versionName]
# KEEP android/asena-release.jks AND android/keystore-password.txt SAFE (back them up):
# Android only installs an update over an existing app if it is signed with the same key.
set -euo pipefail
cd "$(dirname "$0")"
OUTAPK="${OUTAPK:-../dist/Asena-Music.apk}"
VC="${1:-1}"; VN="${2:-1.0}"
export JAVA_HOME="${JAVA_HOME:-/c/Program Files/Eclipse Adoptium/jdk-21.0.12.101-hotspot}"
export PATH="$JAVA_HOME/bin:$PATH"
SDK="$(cd .. && pwd)/.android-sdk"; BT="$SDK/build-tools/35.0.0"; JAR="$SDK/platforms/android-35/android.jar"
OUT=out; rm -rf "$OUT"; mkdir -p "$OUT/flat" "$OUT/gen" "$OUT/classes" "$OUT/dex" "$OUT/assets" "$OUT/node"

# the room server (the PC app's src/ and public/), zipped into the APK; the app unpacks it on first start
cp -r assets/. "$OUT/assets/"
cp node/main.js ../package.json "$OUT/node/"; cp -r ../src ../public "$OUT/node/"
(cd .. && node android/node/deps.js) | while read -r d; do mkdir -p "$OUT/node/$d"; cp -r "../$d/." "$OUT/node/$d/"; done
node node/no-icu.js "$OUT/node/src"
(cd "$OUT/node" && "$JAVA_HOME/bin/jar" -cMf ../assets/node.zip .)

# Node.js itself, the C++ runtime it needs, and the bridge that starts it. Phones are arm64;
# ABIS="arm64-v8a x86_64" OUTAPK=... makes a build that also runs on the PC emulator.
TC="$SDK/ndk/toolchains/llvm/prebuilt/windows-x86_64"
for ABI in ${ABIS:-arm64-v8a}; do
  case "$ABI" in arm64-v8a) T=aarch64-linux-android;; x86_64) T=x86_64-linux-android;; *) echo "unknown ABI $ABI"; exit 1;; esac
  NM="$SDK/nodejs-mobile/bin/$ABI"; L="$OUT/lib/lib/$ABI"; mkdir -p "$L"
  cp "$NM/libnode.so" "$TC/sysroot/usr/lib/$T/libc++_shared.so" "$L/"
  "$TC/bin/clang++.exe" --target=${T}24 -shared -fPIC -O2 -Wl,-soname,libasenanode.so \
    -o "$L/libasenanode.so" jni/bridge.cpp -L"$NM" -lnode
done

"$BT/aapt2.exe" compile --dir res -o "$OUT/flat"
"$BT/aapt2.exe" link -I "$JAR" --manifest AndroidManifest.xml -A "$OUT/assets" --java "$OUT/gen" \
  --min-sdk-version 24 --target-sdk-version 35 --version-code "$VC" --version-name "$VN" \
  -o "$OUT/base.apk" "$OUT"/flat/*.flat
javac -nowarn -source 8 -target 8 -bootclasspath "$JAR" -d "$OUT/classes" \
  $(find src "$OUT/gen" -name '*.java') 2>&1 | grep -v "^warning\|^Note\|^1 warning" || true
"$BT/d8.bat" --release --min-api 24 --lib "$JAR" --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')
(cd "$OUT/dex" && "$JAVA_HOME/bin/jar" -uf ../base.apk classes.dex)
(cd "$OUT/lib" && "$JAVA_HOME/bin/jar" -uf ../base.apk lib)
"$BT/zipalign.exe" -f -p 4 "$OUT/base.apk" "$OUT/aligned.apk"

if [ ! -f asena-release.jks ]; then
  PW="$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)"
  echo "$PW" > keystore-password.txt
  keytool -genkeypair -keystore asena-release.jks -alias asena -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$PW" -keypass "$PW" -dname "CN=Asena Music, O=Asenavfx" >/dev/null 2>&1
fi
PW="$(cat keystore-password.txt | tr -d '\r\n')"
"$BT/apksigner.bat" sign --v4-signing-enabled false --ks asena-release.jks --ks-key-alias asena --ks-pass "pass:$PW" --key-pass "pass:$PW" \
  --out "$OUTAPK" "$OUT/aligned.apk"
"$BT/apksigner.bat" verify "$OUTAPK" && ls -l "$OUTAPK"
