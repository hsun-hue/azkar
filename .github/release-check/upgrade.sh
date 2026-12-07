#!/bin/bash
# The update a phone will get: the previous release installed and opened, then this release installed over it.
# Android refuses an update signed with another key, so this is also the check that the key is the same one.
set -u
OUT=/tmp/verify
PKG=io.github.hsunhue.azkar
if [ ! -f /tmp/rel/previous.apk ]; then
  echo "no previous release named; update check skipped" >> "$OUT/summary.txt"
  exit 0
fi
adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; do sleep 2; done
if ! adb install -g /tmp/rel/previous.apk > "$OUT/previous_install.txt" 2>&1; then
  echo "PREVIOUS RELEASE DID NOT INSTALL" >> "$OUT/summary.txt"; cat "$OUT/previous_install.txt"; exit 1
fi
adb shell am start -W -n "$PKG/io.github.hsunhue.azkar.MainActivity" > /dev/null 2>&1
sleep 15
adb exec-out screencap -p > "$OUT/previous_home.png"
before=$(adb shell dumpsys package "$PKG" | grep -m1 firstInstallTime | tr -d '\r' | xargs)
if ! adb install -r -g /tmp/rel/azkar.apk > "$OUT/update_install.txt" 2>&1; then
  echo "UPDATE OVER ${REL_UPGRADE_FROM:-the previous release} FAILED" >> "$OUT/summary.txt"; cat "$OUT/update_install.txt"; exit 1
fi
after=$(adb shell dumpsys package "$PKG" | grep -m1 firstInstallTime | tr -d '\r' | xargs)
vc=$(adb shell dumpsys package "$PKG" | grep -m1 versionCode | tr -d '\r' | xargs)
if [ -n "$before" ] && [ "$before" = "$after" ]; then
  echo "UPDATE OVER ${REL_UPGRADE_FROM:-the previous release} OK (same app, data kept; $vc)" >> "$OUT/summary.txt"
else
  echo "UPDATE DID NOT KEEP THE APP ($before / $after)" >> "$OUT/summary.txt"; exit 1
fi
