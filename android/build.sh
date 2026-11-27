#!/usr/bin/env bash
# Builds dist/Asena-Music.apk without Gradle: aapt2 -> javac -> d8 -> zipalign -> apksigner.
# Run from Git Bash:  bash android/build.sh [versionCode] [versionName]
# KEEP android/asena-release.jks AND android/keystore-password.txt SAFE (back them up):
# Android only installs an update over an existing app if it is signed with the same key.
set -euo pipefail
cd "$(dirname "$0")"
VC="${1:-1}"; VN="${2:-1.0}"
export JAVA_HOME="${JAVA_HOME:-/c/Program Files/Eclipse Adoptium/jdk-21.0.12.101-hotspot}"
export PATH="$JAVA_HOME/bin:$PATH"
SDK="$(cd .. && pwd)/.android-sdk"; BT="$SDK/build-tools/35.0.0"; JAR="$SDK/platforms/android-35/android.jar"
OUT=out; rm -rf "$OUT"; mkdir -p "$OUT/flat" "$OUT/gen" "$OUT/classes" "$OUT/dex"

"$BT/aapt2.exe" compile --dir res -o "$OUT/flat"
"$BT/aapt2.exe" link -I "$JAR" --manifest AndroidManifest.xml -A assets --java "$OUT/gen" \
  --min-sdk-version 24 --target-sdk-version 35 --version-code "$VC" --version-name "$VN" \
  -o "$OUT/base.apk" "$OUT"/flat/*.flat
javac -nowarn -source 8 -target 8 -bootclasspath "$JAR" -d "$OUT/classes" \
  $(find src "$OUT/gen" -name '*.java') 2>&1 | grep -v "^warning\|^Note\|^1 warning" || true
"$BT/d8.bat" --release --min-api 24 --lib "$JAR" --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')
(cd "$OUT/dex" && "$JAVA_HOME/bin/jar" -uf ../base.apk classes.dex 2>/dev/null) || (cd "$OUT/dex" && "$BT/aapt.exe" add ../base.apk classes.dex)
"$BT/zipalign.exe" -f -p 4 "$OUT/base.apk" "$OUT/aligned.apk"

if [ ! -f asena-release.jks ]; then
  PW="$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)"
  echo "$PW" > keystore-password.txt
  keytool -genkeypair -keystore asena-release.jks -alias asena -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$PW" -keypass "$PW" -dname "CN=Asena Music, O=Asenavfx" >/dev/null 2>&1
fi
PW="$(cat keystore-password.txt | tr -d '\r\n')"
"$BT/apksigner.bat" sign --v4-signing-enabled false --ks asena-release.jks --ks-key-alias asena --ks-pass "pass:$PW" --key-pass "pass:$PW" \
  --out ../dist/Asena-Music.apk "$OUT/aligned.apk"
"$BT/apksigner.bat" verify ../dist/Asena-Music.apk && ls -l ../dist/Asena-Music.apk
