# Azkar

A companion for the morning, evening and before-sleep adhkār. You count on your fingers; the app listens, logs each
full recitation, and points out meaning-changing slips. It runs entirely on the phone (installable, works offline):
the listener is Quran Lab's zipformer_p-arabic-v3.1 phoneme model, run in the browser with ONNX Runtime Web.

- Qur'anic passages: the King Fahd Complex's colour-tajweed muṣḥaf page fonts (QCF v4); translation Al-Hilali & Khan.
- Duʿāʾs: KFGQPC Uthmānī Ḥafṣ font, tajweed coloured by the same eight muṣḥaf groups.
- Each dhikr carries its source and what the muḥaddithūn said of it; weak narrations are marked.

Counts and history stay on the device (Settings → Backup to save or restore them).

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
