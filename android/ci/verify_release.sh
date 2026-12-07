#!/bin/bash
# The release APK on an emulator: installs (Android checks the signature), opens, shows its page.
set -u
OUT=/tmp/verify
PKG=io.github.hsunhue.azkar
adb wait-for-device
if adb install -r -g /tmp/rel/azkar.apk > "$OUT/install.txt" 2>&1; then echo "INSTALL OK" >> "$OUT/summary.txt"; else echo "INSTALL FAILED" >> "$OUT/summary.txt"; cat "$OUT/install.txt"; exit 1; fi
adb shell dumpsys package "$PKG" | grep -E "versionCode|versionName|targetSdk|signatures" | head -6 > "$OUT/package.txt"
adb logcat -c
adb shell am start -W -n "$PKG/io.github.hsunhue.azkar.MainActivity" > "$OUT/start.txt" 2>&1
sleep 25
adb exec-out screencap -p > "$OUT/release_home.png"
adb shell dumpsys activity activities | grep -E "mResumedActivity|topResumedActivity" > "$OUT/resumed.txt" || true
adb logcat -d -v time > "$OUT/logcat.txt"
if grep -q "$PKG" "$OUT/resumed.txt" && ! grep -q "FATAL EXCEPTION" "$OUT/logcat.txt"; then
  echo "OPENS OK" >> "$OUT/summary.txt"
else
  echo "OPEN FAILED" >> "$OUT/summary.txt"; exit 1
fi
