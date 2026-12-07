#!/bin/bash
# Puts this run's APKs and the emulator's results on the ci-results branch (one commit, replaced each run).
set -eu
OUT=$(mktemp -d)
cp android/app/build/outputs/apk/release/app-release-unsigned.apk "$OUT/" 2>/dev/null || true
cp android/app/build/outputs/apk/debug/app-debug.apk "$OUT/" 2>/dev/null || true
if [ -d /tmp/e2e ]; then cp -r /tmp/e2e "$OUT/e2e"; fi
printf 'run %s\ncommit %s\nversionCode %s\n' "$GITHUB_RUN_NUMBER" "$GITHUB_SHA" "$GITHUB_RUN_NUMBER" > "$OUT/RUN.txt"
cd "$OUT"
git init -q -b ci-results
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -A
git commit -q -m "Android build $GITHUB_RUN_NUMBER (${GITHUB_SHA::7})"
git push -q -f "https://x-access-token:${GITHUB_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" ci-results
echo "published to ci-results"
