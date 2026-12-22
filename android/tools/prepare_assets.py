#!/usr/bin/env python3
"""Builds the Android app's bundled pages (app/src/main/assets/www) from the web app in this repository.

Both editions are taken as they are published (English at the root, Arabic in ar/), and only the phone's hooks are
added; every hook is anchored on code that must appear exactly once, so a change in the web app that moves an anchor
stops the build instead of quietly dropping a hook. The listener model's 263 MB are not bundled: the app fetches them
once (ModelHandler.kt). The web app's service worker and push reminders are left out: the app serves its own files
and sets its reminders on the phone (remind.native.template.js).
"""
import json
import re
import shutil
import sys
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
ANDROID = TOOLS.parent
REPO = ANDROID.parent
OUT = ANDROID / "app" / "src" / "main" / "assets" / "www"

EDITIONS = {
    "en": {
        "src": REPO, "dst": OUT, "key": "azkar.remind.v1",
        "listen_text": "Listening and counting. The screen can go off.", "listen_stop": "Stop",
        "lang_title": "App language",
        "lang_note": "Each language keeps its own counts and settings.",
        "T": {
            "ask": "(m) => `Prayer reminders are on: ${m} minutes after each prayer, with the morning and evening adhkār. Allow notifications so they can reach you.`",
            "allow": '"Allow notifications"', "later": '"Not now"', "test": '"Send a test reminder"', "off": '"Off."',
            "waiting": '"Waiting for your permission."',
            "denied": '"Notifications are off for this app. Turn them on in the phone\'s settings, then come back."',
            "openSettings": '"Open notification settings"',
            "on": "(next) => `On${next ? ` — next: ${next}` : \"\"}. The phone sets these reminders itself; nothing leaves it.`",
            "inexact": '"They may come a few minutes late."',
            "started": "(next) => `Reminders on${next ? ` — next: ${next}` : \"\"}`",
            "testSent": '"A test reminder is on its way — in about five seconds"',
            "stopped": '"Reminders off"',
            "jumuah": '"Jumuʿah"',
            "adhanTitle": "(name) => `It's time for ${name}`",
            "adhanBody": "(time, place) => [time, place].filter(Boolean).join(\" · \")",
            "adhanSwitch": '"Notify me as each prayer\'s time comes in"',
            "adhanSoundNote": '"Its sound can be an adhān you have on the phone:"',
            "adhanSound": '"choose the sound"',
            "fastSwitch": '"Remind me of the Sunnah fasts, the evening before"',
            "sleepSwitch": '"Remind me of the before-sleep adhkār at"',
            "sleepTitle": '"Before sleep"', "sleepBody": '"Your adhkār before sleeping."',
            "fastNote": '"An hour after Maghrib: Mondays and Thursdays (al-Tirmidhī 747), the 13th–15th of each month (al-Tirmidhī 761), ʿArafah, and ʿĀshūrāʾ with the 9th (Muslim 1162, 1134). Never in Ramadan, on the Eids or the days of Tashrīq."',
            "fastTitle": "(why) => `Tomorrow: ${why}`",
            "fastBody": '"A Sunnah fast, inshallah — make your intention and have suḥūr."',
            "fastWhy": '{ mon: "Monday", thu: "Thursday", white: "one of the white days", arafah: "the Day of ʿArafah", ashura: "ʿĀshūrāʾ", tasua: "the 9th of Muḥarram" }',
        },
    },
    "ar": {
        "src": REPO / "ar", "dst": OUT / "ar", "key": "azkar.ar.remind.v1",
        "listen_text": "يستمع ويعدّ. يمكن إطفاء الشاشة.", "listen_stop": "إيقاف",
        "lang_title": "لغة التطبيق",
        "lang_note": "لكل لغة عدّاتها وإعداداتها.",
        "T": {
            "ask": "(m) => `التذكير بالأذكار مفعّل: بعد كل صلاة بـ${m} ${m <= 10 ? \"دقائق\" : \"دقيقة\"}، مع أذكار الصباح والمساء. اسمحي بالإشعارات ليصلك.`",
            "allow": '"السماح بالإشعارات"', "later": '"ليس الآن"', "test": '"إرسال تذكير تجريبي"', "off": '"متوقف."',
            "waiting": '"بانتظار إذنك."',
            "denied": '"الإشعارات متوقفة لهذا التطبيق. فعّليها من إعدادات الهاتف، ثم عودي."',
            "openSettings": '"فتح إعدادات الإشعارات"',
            "on": "(next) => `مفعّل${next ? ` — التالي: ${next}` : \"\"}. الهاتف نفسه يضبط هذه التذكيرات؛ ولا يخرج منه شيء.`",
            "inexact": '"قد تتأخر بضع دقائق."',
            "started": "(next) => `تم تفعيل التذكير${next ? ` — التالي: ${next}` : \"\"}`",
            "testSent": '"سيصلك تذكير تجريبي بعد نحو خمس ثوانٍ"',
            "stopped": '"أُوقف التذكير"',
            "jumuah": '"الجمعة"',
            "adhanTitle": "(name) => `حان وقت صلاة ${name}`",
            "adhanBody": "(time, place) => [time, place].filter(Boolean).join(\" · \")",
            "adhanSwitch": '"نبّهيني عند دخول وقت كل صلاة"',
            "adhanSoundNote": '"يمكن أن يكون صوته أذانًا على هاتفك:"',
            "adhanSound": '"اختاري الصوت"',
            "fastSwitch": '"ذكّريني بصيام السنة في الليلة التي قبله"',
            "sleepSwitch": '"ذكّريني بأذكار النوم عند الساعة"',
            "sleepTitle": '"أذكار النوم"', "sleepBody": '"حان وقت أذكار النوم."',
            "fastNote": '"بعد المغرب بساعة: الاثنين والخميس (الترمذي ٧٤٧)، والثالث عشر إلى الخامس عشر من كل شهر (الترمذي ٧٦١)، ويوم عرفة، وعاشوراء مع التاسع (مسلم ١١٦٢، ١١٣٤). لا في رمضان ولا في العيدين وأيام التشريق."',
            "fastTitle": "(why) => `غدًا: ${why}`",
            "fastBody": '"صيام سنة إن شاء الله — انوي الصيام وتسحّري."',
            "fastWhy": '{ mon: "الاثنين", thu: "الخميس", white: "من الأيام البيض", arafah: "يوم عرفة", ashura: "عاشوراء", tasua: "التاسع من المحرم" }',
        },
    },
}
SKIP = {"sw.js", "remind.js", "README.md", ".nojekyll"}


def once(text, old, new, where):
    n = text.count(old)
    if n != 1:
        sys.exit(f"prepare_assets: expected one {old[:60]!r} in {where}, found {n}")
    return text.replace(old, new)


def once_re(text, pattern, repl, where):
    new, n = re.subn(pattern, repl, text, flags=re.S)
    if n != 1:
        sys.exit(f"prepare_assets: expected one match of {pattern[:60]!r} in {where}, found {n}")
    return new


def copy_edition(ed, cfg):
    src, dst = cfg["src"], cfg["dst"]
    dst.mkdir(parents=True, exist_ok=True)
    for p in src.iterdir():
        if p.name in SKIP or p.name.startswith("."):
            continue
        if p.is_dir():
            if p.name in ("ar", "push", "android", "model"):
                continue
            shutil.copytree(p, dst / p.name)
        else:
            shutil.copy2(p, dst / p.name)
    for need in ("index.html", "backend.js", "listener.js", "azkar.json"):
        if not (dst / need).exists():
            sys.exit(f"prepare_assets: {ed} edition has no {need}")


def patch_page(ed, cfg):
    f = cfg["dst"] / "index.html"
    s = f.read_text(encoding="utf-8")
    s = once(s, "<head>\n", '<head>\n<script src="/native.js"></script>\n', f)
    s = once(s, "</head>", '<link rel="stylesheet" href="/app.css">\n</head>', f)
    s = once(s, '<script src="remind.js"></script>', '<script src="remind.js"></script>\n<script src="/app.js"></script>', f)
    s = once(s, 'content="width=device-width, initial-scale=1"', 'content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no"', f)
    # the screen-off listener: Android's foreground service from the moment the microphone is on, until listening stops
    s = once(s, "  const ctx = new (window.AudioContext || window.webkitAudioContext)();\n  await ctx.audioWorklet.addModule(",
             "  if (window.AzkarNative) AzkarNative.listening(true, PERIOD_NAME[state.period] || document.title, "
             + json.dumps(cfg["listen_text"], ensure_ascii=False) + ", " + json.dumps(cfg["listen_stop"], ensure_ascii=False) + ");\n"
             "  const ctx = new (window.AudioContext || window.webkitAudioContext)();\n  await ctx.audioWorklet.addModule(", f)
    s = once(s, "function setMicUi(on, status) {\n",
             "function setMicUi(on, status) {\n  if (!on && window.AzkarNative) AzkarNative.listening(false, \"\", \"\", \"\");\n", f)
    # if the page is ever slowed in the background, the microphone itself keeps the listener fed
    s = once(s, "me.pending.push(Float32Array.from(out));",
             "me.pending.push(Float32Array.from(out));\n      if (window.AzkarNative && me.started && document.hidden && !me.inflight && me.pending.reduce((a, c) => a + c.length, 0) >= 4000) sendLocal();", f)
    # recordings of listening sessions (app.js, when the owner turns them on): the audio as the listener gets it
    s = once(s, "  let o = 0; local.pending.forEach((c) => { buf.set(c, o); o += c.length; }); local.pending = [];",
             "  let o = 0; local.pending.forEach((c) => { buf.set(c, o); o += c.length; }); local.pending = [];\n"
             "  if (window.__azRec && n) window.__azRec.audio(buf);", f)
    # the Tasbīḥ counter counts a tap that lifts where it landed: Android's Back swipe starts at the screen's edge, and
    # its touch is taken back (pointercancel), so it no longer counts on its way out
    s = once(s, 'document.getElementById("tPad").addEventListener("pointerdown", (e) => { if (e.isPrimary) count(1); });',
             '{ const pad = document.getElementById("tPad"); let down = null;\n'
             '    const end = () => { down = null; pad.classList.remove("press"); };\n'
             '    pad.addEventListener("pointerdown", (e) => { if (!e.isPrimary) return; down = { id: e.pointerId, x: e.clientX, y: e.clientY }; pad.classList.add("press"); });\n'
             '    pad.addEventListener("pointercancel", end);\n'
             '    pad.addEventListener("pointerup", (e) => { const d = down; end(); if (d && d.id === e.pointerId && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 24) count(1); }); }', f)
    # Settings: the app's language (each edition is its own page, with its own counts)
    en_cls, ar_cls = ("sm pri", "sm") if ed == "en" else ("sm", "sm pri")
    section = (
        f'<h4>{cfg["lang_title"]}</h4>\n'
        f'  <div class="bkrow"><button class="{en_cls}" type="button" onclick="AzkarNative.setEdition(\'en\')">English</button>'
        f'<button class="{ar_cls}" type="button" onclick="AzkarNative.setEdition(\'ar\')">العربية</button></div>\n'
        f'  <p class="faint" style="font-size:.75rem;margin:.3rem 0 0">{cfg["lang_note"]}</p>\n  '
    )
    s = once(s, '<div id="remindSec"', section + '<div id="remindSec"', f)
    f.write_text(s, encoding="utf-8")


def patch_backend(ed, cfg):
    f = cfg["dst"] / "backend.js"
    s = f.read_text(encoding="utf-8")
    s = once_re(s, r'call\("load", \{ base: (new URL\("(?:\.\./)?model/", location\.href\)\.href) \}\)',
                r'call("load", { base: \1, nocache: !!window.AzkarNative })', f)
    f.write_text(s, encoding="utf-8")


def patch_listener(ed, cfg):
    f = cfg["dst"] / "listener.js"
    s = f.read_text(encoding="utf-8")
    s = once(s, 'const MODEL_CACHE = "azkar-model-v3.1";\n',
             'const MODEL_CACHE = "azkar-model-v3.1";\nlet NOCACHE = false;       // the Android app keeps the model in its own files\n', f)
    s = once(s, "const cache = await caches.open(MODEL_CACHE);", "const cache = NOCACHE ? null : await caches.open(MODEL_CACHE);", f)
    s = once(s, "let res = await cache.match(url), bytes;", "let res = cache ? await cache.match(url) : null, bytes;", f)
    s = once_re(s, r'(\n(\s*))(status\.note = `[^`\n]*`;)(\n\s*const r = await fetch\(url, \{ cache: "no-store" \}\);)',
                r'\1if (!NOCACHE) \3\4', f)
    s = once(s, "const reader = r.body.getReader(), chunks = [];",
             'const reader = r.body.getReader(), chunks = [], quiet = NOCACHE && r.headers.get("X-Azkar-From") === "disk";', f)
    s = once_re(s, r'(chunks\.push\(value\); got \+= value\.length;\n\s*)(status\.note = )', r'\1if (!quiet) \2', f)
    s = once(s, "await cache.put(url,", "if (cache) await cache.put(url,", f)
    s = once(s, "for (const k of await cache.keys())", "if (cache) for (const k of await cache.keys())", f)
    s = once(s, 'if (op === "load") { load(arg.base);', 'if (op === "load") { NOCACHE = !!arg.nocache; load(arg.base);', f)
    # the app checks its kept copy of the model as it reads it and drops one that no longer matches: if the model
    # will not open, read it once more (the damaged part downloads again) instead of failing every time
    s = once(s, "const { buf, man } = await modelBytes(base);",
             "let got;\n"
             "    try { got = await modelBytes(base); }\n"
             "    catch (e) { if (!NOCACHE) throw e; got = await modelBytes(base); }\n"
             "    let { buf, man } = got; got = null;", f)
    s = once(s, 'sess = await ort.InferenceSession.create(buf, { executionProviders: ["wasm"], graphOptimizationLevel: "all" });',
             'const OPTS = { executionProviders: ["wasm"], graphOptimizationLevel: "all" };\n'
             '    try { sess = await ort.InferenceSession.create(buf, OPTS); }\n'
             '    catch (e) {\n'
             '      if (!NOCACHE) throw e;\n'
             '      buf = null;\n'
             '      ({ buf, man } = await modelBytes(base));\n'
             '      sess = await ort.InferenceSession.create(buf, OPTS);\n'
             '    }', f)
    f.write_text(s, encoding="utf-8")


def sw_texts(cfg):
    """the reminder words (title and body for each prayer) as the web app's service worker shows them"""
    sw = (cfg["src"] / "sw.js").read_text(encoding="utf-8")
    m = re.search(r"const R = \{(.*?)\n\};", sw, re.S)
    if not m:
        sys.exit(f"prepare_assets: no reminder texts in {cfg['src'] / 'sw.js'}")
    body = m.group(1)
    title = re.search(r"title: (\{[^}]*\})", body).group(1)
    text = re.search(r"body: (\{[^}]*\})", body).group(1)
    return "{ title: " + title + ", body: " + text + " }"


def write_remind(ed, cfg):
    old = (cfg["src"] / "remind.js").read_text(encoding="utf-8")
    if f'"{cfg["key"]}"' not in old:
        sys.exit(f"prepare_assets: the {ed} edition's reminders no longer use {cfg['key']}")
    tpl = (TOOLS / "remind.native.template.js").read_text(encoding="utf-8")
    t = "{\n" + "".join(f"    {k}: {v},\n" for k, v in cfg["T"].items()) + "  }"
    js = (tpl.replace("__LANG__", ed).replace("__KEY__", cfg["key"]).replace("__T__", t).replace("__R__", sw_texts(cfg)))
    for left in ("__LANG__", "__KEY__", "__T__", "__R__"):
        if left in js:
            sys.exit("prepare_assets: template left " + left)
    (cfg["dst"] / "remind.js").write_text(js, encoding="utf-8")


def write_places():
    """The page's cities and usual methods by country (index.html), for the phone to name a place it moved to and to
    pick that country's method when following the location with the app closed (Place.kt)."""
    page = (REPO / "index.html").read_text(encoding="utf-8")
    def table(name):
        m = re.search(r"^const " + name + r" = (.*);$", page, re.M)
        if not m:
            raise SystemExit(f"prepare_assets: {name} not found in index.html")
        return json.loads(m.group(1))
    cities = table("CITIES")
    out = {"cities": [c[:5] for c in cities], "method": table("METHOD"), "hanafi": table("HANAFI")}
    (OUT / "places.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    for ed, cfg in EDITIONS.items():
        copy_edition(ed, cfg)
        patch_page(ed, cfg)
        patch_backend(ed, cfg)
        patch_listener(ed, cfg)
        write_remind(ed, cfg)
    (OUT / "model").mkdir()
    for name in ("manifest.json", "LICENSE"):
        shutil.copy2(REPO / "model" / name, OUT / "model" / name)
    for name in ("native.js", "app.js", "app.css"):
        shutil.copy2(TOOLS / name, OUT / name)
    write_places()
    files = [p for p in OUT.rglob("*") if p.is_file()]
    print(f"prepare_assets: {len(files)} files, {sum(p.stat().st_size for p in files) / 1e6:.1f} MB in {OUT.relative_to(ANDROID)}")


if __name__ == "__main__":
    main()
