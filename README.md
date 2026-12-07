# Azkar

A companion for the morning, evening, after-prayer and before-sleep adhkār. You count on your fingers; the app listens, logs each
full recitation, and points out meaning-changing slips. It runs entirely on the phone (installable, works offline):
the listener is Quran Lab's zipformer_p-arabic-v3.1 phoneme model, run in the browser with ONNX Runtime Web.

- Qur'anic passages: the King Fahd Complex's colour-tajweed muṣḥaf page fonts (QCF v4); translation Al-Hilali & Khan.
- Duʿāʾs: KFGQPC Uthmānī Ḥafṣ font, tajweed coloured by the same eight muṣḥaf groups.
- Each dhikr carries its source and what the muḥaddithūn said of it; weak narrations are marked.

The adhkār after the prayers keep their own counts for each of the five prayers (the Fajr and Maghrib extras appear
only there). A day's adhkār run until 3 am, so a late ʿIshāʾ or bedtime set stays on its evening.

Counts and history stay on the device (Settings → Backup to save or restore them).

## Reminders
A notification some minutes after each prayer (10 by default), the Fajr and ʿAṣr ones with the morning and evening
adhkār; on by default, turned off or timed in Settings → Reminders. Tapping one opens that prayer's adhkār, and a
prayer whose adhkār are already done gets no reminder. A web app can't wake itself while it is closed, so the reminders
come from a small push server (`push/`, a Cloudflare Worker): each phone sends it only the times of its next reminders
and the push address its browser gives it. On iPhone, reminders need the app added to the Home Screen.

## Sharing
The link can be shared freely: every phone keeps its own counts, history and settings (nothing is sent anywhere). On a
new phone, prayer times start from the phone's time zone and a banner offers "Set my location" (city search or GPS).

## How the counting works
The listener turns your voice into Arabic letters; the app counts each complete recitation of the dhikr in front of
you. Two things make it dependable for 100× adhkar: after a repetition is heard in full, the model starts afresh at
your next pause (so the start of the next one isn't lost), and right after a count the opening of the next repetition
may be partly swallowed without losing the count. When one dhikr is complete and the next begins straight away
(33, 33, 33), what was heard since the last count goes to the next one. The live highlight follows the word you are
reciting.

## Android app
`android/` is the same app as a real Android app (both editions, chosen in Settings → App language). It bundles these
pages and adds what a browser can't do: it keeps counting with the screen off (a foreground service while a session
listens), sets the prayer reminders on the phone itself (Android alarms, no server), and vibrates on each count even in a
pocket. The listener model is fetched once from this site on first launch and kept in the app's files.
`android/tools/prepare_assets.py` builds the bundled pages from this repository; GitHub Actions builds the APKs and
checks them on an emulator (`.github/workflows/android.yml`, results on the `ci-results` branch). The release APK is
signed with the app's own key, which is never in the repository.

## Arabic edition
`ar/` is the same app in Arabic (right to left, no translation, Saudi prayer times by Umm al-Qura), installable on its
own from `/ar/`. It shares the listener model and ONNX Runtime with the English app. Its UI font is IBM Plex Sans
Arabic (SIL Open Font License, `ar/fonts/OFL-IBM-Plex-Sans-Arabic.txt`).

## Licences
- `model/`: Quran-Lab No-Profit License 1.2 (`model/LICENSE`). Free, and must stay free: the model, and any feature it
  powers, may never be charged for. Its output is no authoritative ruling on anyone's recitation; automatic hints can be
  wrong and do not replace a teacher.
- `ort/`: ONNX Runtime Web, MIT (`ort/LICENSE`).
- `fonts/`: King Fahd Glorious Qur'an Printing Complex fonts, under their own terms (free to use and distribute, not to
  sell or modify).
