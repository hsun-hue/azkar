#!/bin/bash
# The app on an Android emulator (run by .github/workflows/android.yml, emulator already booted).
set -u
OUT=/tmp/e2e
mkdir -p "$OUT"
PKG=io.github.hsunhue.azkar.debug
APK=android/app/build/outputs/apk/debug/app-debug.apk
adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; do sleep 2; done
sleep 25          # let the emulator's own services settle after boot
adb shell getprop ro.build.version.release > "$OUT/android_version.txt"
adb shell dumpsys webviewupdate | grep -i "current webview package" > "$OUT/webview.txt" || true
adb install -r -g "$APK" || exit 1
adb logcat -c
adb shell am start -W -n "$PKG/io.github.hsunhue.azkar.MainActivity"
python3 android/ci/e2e.py "$PKG" "$OUT"
code=$?
adb logcat -d -v time > "$OUT/logcat.txt"
grep -E "AzkarPage|Azkar|chromium|AndroidRuntime|FATAL" "$OUT/logcat.txt" > "$OUT/logcat_app.txt" || true
exit $code
