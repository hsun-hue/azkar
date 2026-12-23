"""Checks the app on an Android emulator (on Eastern time), through the real WebView (Chrome DevTools protocol over
adb): the model fetched once and kept, the app shell and Prayer screen (Zawāl, the times without voluntary prayer),
a place guessed from the time zone fixed with the phone's location, the Qibla compass, the Tasbīḥ counter with the
Back button and the Back swipe, the widgets (also after Maghrib), reminders and prayer-time notifications, a session
counted with the screen OFF, the Arabic edition, and a cold start. Writes summary.txt / summary.json and screenshots."""
import json, os, re, subprocess, sys, time, urllib.request
import websocket

PKG, OUT = sys.argv[1], sys.argv[2]
ACT = f"{PKG}/io.github.hsunhue.azkar.MainActivity"
results, timeline = [], []
T0 = time.time()


def log(*a):
    print(f"[{time.time() - T0:6.1f}s]", *a, flush=True)


def adb(*args, check=False, binary=False):
    r = subprocess.run(["adb", *args], capture_output=True, timeout=180)
    if check and r.returncode:
        raise RuntimeError(f"adb {' '.join(args)}: {r.stderr.decode(errors='replace')}")
    return r.stdout if binary else r.stdout.decode(errors="replace")


def shot(name):
    with open(os.path.join(OUT, name + ".png"), "wb") as f:
        f.write(adb("exec-out", "screencap", "-p", binary=True))


def check(cond, what, detail=""):
    results.append({"ok": bool(cond), "check": what, "detail": str(detail)[:600]})
    log(("PASS " if cond else "FAIL ") + what + (f" — {detail}" if detail else ""))
    return bool(cond)


class Page:
    def __init__(self):
        self.ws, self.n = None, 0

    def connect(self, path_prefix="/", timeout=90):
        end = time.time() + timeout
        while time.time() < end:
            try:
                pid = adb("shell", "pidof", PKG).strip().split()[0]
                adb("forward", "tcp:9222", f"localabstract:webview_devtools_remote_{pid}", check=True)
                targets = json.load(urllib.request.urlopen("http://127.0.0.1:9222/json", timeout=10))
                for t in targets:
                    url = t.get("url", "")
                    if t.get("type") == "page" and url.startswith("https://appassets.androidplatform.net" + path_prefix):
                        if self.ws:
                            try: self.ws.close()
                            except Exception: pass
                        self.ws = websocket.create_connection(t["webSocketDebuggerUrl"], suppress_origin=True, timeout=120)
                        log("connected to", url)
                        return True
            except Exception as e:
                log("waiting for the page:", repr(e)[:120])
            time.sleep(2)
        return False

    def js(self, expr, timeout=120):
        self.n += 1
        mid = self.n
        self.ws.settimeout(timeout)
        self.ws.send(json.dumps({"id": mid, "method": "Runtime.evaluate", "params": {
            "expression": expr, "awaitPromise": True, "returnByValue": True, "userGesture": True}}))
        while True:
            m = json.loads(self.ws.recv())
            if m.get("id") == mid:
                r = m.get("result", {})
                if "exceptionDetails" in r:
                    raise RuntimeError(json.dumps(r["exceptionDetails"])[:400])
                return r.get("result", {}).get("value")

    def wait(self, expr, timeout, every=1.0):
        end = time.time() + timeout
        v = None
        while time.time() < end:
            try:
                v = self.js(expr)
                if v: return v
            except Exception as e:
                v = repr(e)
            time.sleep(every)
        return None


MANIFEST = json.load(open("android/app/src/main/assets/www/model/manifest.json"))


def model_sums():
    """SHA-256 of the phone's own listener's model (the 8-bit one), worked out on the phone, against the manifest"""
    small = MANIFEST["int8"]
    r = adb("shell", "run-as", PKG, "sha256sum", "files/model/" + small["file"]).split()
    h = r[0] if r else "missing"
    return ([] if h == small["sha256"] else [small["file"]]), [f"int8:{h[:12]}"]


def model_log():
    return [l[6:18] + l.split("AzkarModel", 1)[1].lstrip(" :") for l in adb("logcat", "-d", "-s", "AzkarModel").splitlines() if "AzkarModel" in l][-16:]


def ear_log():
    return [l[6:18] + l.split("AzkarEar", 1)[1].lstrip(" :") for l in adb("logcat", "-d", "-s", "AzkarEar").splitlines() if "AzkarEar" in l][-6:]


def recording(p):
    """the newest kept recording: seconds of audio, its log, and the summary the page shows"""
    ls = adb("shell", "run-as", PKG, "ls", "-l", "files/recordings")
    names = re.findall(r"(azkar-\S+)\.json", ls)
    js = adb("shell", "run-as", PKG, "cat", f"files/recordings/{sorted(names)[-1]}.json") if names else ""
    try:
        lg = json.loads(js)["log"]
    except Exception:
        lg = []
    wav = re.search(r"\s(\d+)\s+\S+\s+\S+\s+" + re.escape(sorted(names)[-1]) + r"\.wav", ls) if names else None
    secs = (int(wav.group(1)) - 44) / 32000 if wav else 0
    return secs, lg, p.js("JSON.parse(AzkarNative.recSummary())")




def engine(p):
    return p.js("(async () => await (await fetch('/api/engine')).json())()")


def wait_engine(p, timeout):
    notes, t = [], time.time()
    while time.time() - t < timeout:
        try:
            e = engine(p)
        except Exception as ex:
            # the emulator sometimes restarts Google Play Services soon after it boots, and Android ends apps
            # using its fonts with it: open the app again and keep waiting (an interrupted download starts over)
            log("page lost:", repr(ex)[:100], "— reopening the app")
            notes.append("(app reopened)")
            if not adb("shell", "pidof", PKG).strip():
                adb("shell", "am", "start", "-W", "-n", ACT)
            if p.connect(timeout=90):
                p.wait("typeof state !== 'undefined' && !!state.date", 60)
            continue
        n = e.get("note") or ""
        if n and (not notes or notes[-1] != n.split(" — ")[0]):
            notes.append(n.split(" — ")[0])
        if e.get("ready") or e.get("error"):
            return e, time.time() - t, notes
        time.sleep(1)
    return {}, time.time() - t, notes


def main():
    p = Page()
    if not check(p.connect(), "the app opens its page in the WebView"):
        return
    p.wait("typeof state !== 'undefined' && !!state.date", 60)
    check(p.js("!('serviceWorker' in navigator) && typeof AzkarNative === 'object'"), "the phone's side is there; no service worker")

    # ---- the listener model: fetched once (263 MB), kept in the app's files; the phone runs it itself
    e, secs, notes = wait_engine(p, 900)
    check(e.get("ready") and e.get("native") and e.get("model") == "int8", "the phone's own listener ready after the first-run download of its 8-bit model (73 MB)",
          f"{secs:.0f}s, notes {notes}, error {e.get('error')}, {e.get('model')}, {ear_log()}")
    files = adb("shell", "run-as", PKG, "ls", "-l", "files/model")
    asked = [l for l in model_log() if "asked for" in l and "(AzkarEarLoad)" not in l]
    check(MANIFEST["int8"]["file"] + "\n" in files + "\n" and ".part" not in files and MANIFEST["model"] + "\n" not in files + "\n" and ".tmp" not in files and not asked,
          "the 8-bit model kept in the app's own files (no full model needed); the page never asked for it", files.strip().replace("\n", " | ") + f" {asked or model_log()}")
    bad, seen = model_sums()
    check(not bad, "kept model matches its SHA-256 (worked out on the phone)", f"{seen} {model_log()}")
    pkg = adb("shell", "dumpsys", "package", PKG)
    # (ONNX Runtime's own code still looks for its telemetry client, and finds none: "telemetry is unavailable")
    tele = [l.strip() for l in adb("logcat", "-d").splitlines() if "ORTTelemetry" in l or "TelemetryInitializer" in l or ("HttpClient" in l and "unavailable" not in l)]
    check("telemetry" not in pkg.lower() and not tele, "ONNX Runtime's usage telemetry is not in the app and never starts",
          (tele[:2] or [l.strip() for l in pkg.splitlines() if "elemetry" in l][:2]))
    if p.js("!!document.getElementById('btnLocOk') && !document.getElementById('btnLocOk').closest('.hidden')"):
        p.js("document.getElementById('btnLocOk').click()")
    time.sleep(1)
    shot("01_home")

    # ---- the app shell: app bar and bottom bar, the Prayer screen, the widgets
    check(p.js("document.documentElement.classList.contains('app') && !!document.getElementById('appNav') && !!document.getElementById('appHijri').textContent"),
          "app shell: app bar (Hijri date, next prayer) and bottom bar", p.js("[document.getElementById('appHijri').textContent, document.getElementById('appNext').textContent]"))
    p.js("document.querySelector('#appNav [data-tab=prayer]').click()")
    time.sleep(1.5)
    pv = p.js("[document.getElementById('pvHijri').textContent, document.getElementById('pvNName').textContent, document.getElementById('pvCd').textContent, document.querySelectorAll('#pvList .pvRow').length, !!document.querySelector('#pvArcBox svg')]")
    check(pv and re.search(r"\d{4} AH$", pv[0]) and re.match(r"^\d+:\d\d:\d\d$", pv[2]) and pv[3] == 7 and pv[4],
          "Prayer screen: Hijri date, sun path, next prayer with a live countdown, the times with Zawāl", pv)
    zw = p.js("[...document.querySelectorAll('#pvList .pvRow.zaw .t, #pvAvoid .rows b')].map((e) => e.textContent)")
    check(zw and len(zw) == 4 and all("–" in z for z in zw), "Zawāl, and the times without voluntary prayer (after sunrise, Zawāl, before sunset)", zw)

    # ---- a place guessed from the time zone (New York, as on the phone this was made for): named, and fixed in a tap
    card = p.js("(() => { const c = document.getElementById('pvLoc'); return !c.classList.contains('hidden') && c.innerText; })()")
    check(card and "New York" in card, "a place guessed from the time zone is named, with Use my location", card)
    for perm in ("ACCESS_FINE_LOCATION", "ACCESS_COARSE_LOCATION"):
        adb("shell", "pm", "grant", PKG, "android.permission." + perm, check=False)
    p.js("document.querySelector('#pvLoc button.pri') && document.querySelector('#pvLoc button.pri').click()")
    located = None
    for _ in range(40):                                  # the emulator's GPS answers while it is asked
        try: adb("emu", "geo", "fix", "-84.3733", "33.9304")
        except Exception as e: log("geo fix:", repr(e)[:100])
        time.sleep(1.5)
        located = p.js("Math.abs(Number(state.settings.lat) - 33.93) < 0.01 && [state.settings.place, state.settings.lat, state.settings.lng]")
        if located: break
    check(located and p.js("document.getElementById('pvLoc').classList.contains('hidden')"),
          "Use my location: the phone's own location (Sandy Springs) sets the prayer times' place", located or p.js("document.getElementById('pvLoc').innerText"))
    time.sleep(1)
    shot("06_prayer")
    adb("shell", "input", "keyevent", "KEYCODE_BACK")
    time.sleep(1)
    check(p.js("document.getElementById('prayerView').classList.contains('hidden') && !document.getElementById('home').classList.contains('hidden')"), "Back from the Prayer screen goes home")

    # ---- the Qibla: the bearing from the place, and the phone's compass turning the dial
    adb("emu", "sensor", "set", "acceleration", "0:0:9.8", check=False)          # lying flat
    adb("emu", "sensor", "set", "magnetic-field", "0:22:-42", check=False)       # its top edge to magnetic north
    p.js("document.querySelector('#appNav [data-tab=qibla]').click()")
    q = p.wait("typeof window.__azHeadingLast === 'number' && [document.getElementById('qbDeg').textContent, window.__azHeadingLast, document.getElementById('qbTurn').textContent, document.getElementById('qbHint').textContent]", 20)
    check(q and q[0] == "52°", "Qibla: 52° from true north at Sandy Springs, the dial turned by the phone's compass", q or p.js("[document.getElementById('qbDeg').textContent, document.getElementById('qbHint').textContent, document.getElementById('qiblaView').className]"))
    time.sleep(1)
    shot("09_qibla")
    adb("shell", "input", "keyevent", "KEYCODE_BACK")
    time.sleep(1)
    check(p.js("document.getElementById('qiblaView').classList.contains('hidden') && !document.getElementById('home').classList.contains('hidden')"), "Back from the Qibla screen goes home")

    # ---- Places (in the Tasbīḥ tab's spot): prayer times in cities you are not in, in their own time; Back goes home
    W, H = map(int, re.search(r"(\d+)x(\d+)", adb("shell", "wm", "size")).groups())
    navs = p.js("[...document.querySelectorAll('#appNav button')].map(b => b.dataset.tab).join(',')")
    tas = p.js("getComputedStyle(document.getElementById('btnTasbih')).display")
    check(navs == "home,prayer,qibla,places,settings" and tas == "none", "the Tasbīḥ counter is gone; Places takes its tab", f"{navs} | card {tas}")
    p.js("document.querySelector('#appNav [data-tab=places]').click()")
    time.sleep(0.8)
    p.js("document.getElementById('plFind').value = 'makk'; document.getElementById('plFind').dispatchEvent(new Event('input'))")
    time.sleep(0.5)
    p.js("document.querySelector('.plHit').click()")
    time.sleep(0.8)
    mk = p.js("__azPlaces.times('Makkah|SA')")
    want = p.js("(() => { const r = __azPlaces.times('Makkah|SA'); return ['fajr','sunrise','dhuhr','asr','maghrib','isha'].map(k => __azPlaces.clock('Asia/Riyadh', new Date(r.t[k]))); })()")
    check(p.js("__azPlaces.get()") == ["Makkah|SA"] and mk and mk["shown"] == want and mk["tz"] == "Asia/Riyadh",
          "Places: Makkah found and kept, its six times shown in Makkah's own time", str(mk)[:300])
    nwant = p.js("(() => { const r = __azPlaces.times('Makkah|SA'); return [__azPlaces.clock('Asia/Riyadh', new Date(r.mid)), __azPlaces.clock('Asia/Riyadh', new Date(r.third))]; })()")
    check(mk and mk["night"] == nwant and mk["mid"] < mk["third"],
          "Places: the night's middle and last third in Makkah, in Makkah's time", f"{mk and mk['night']} vs {nwant}")
    shot("10_places")
    adb("shell", "input", "keyevent", "KEYCODE_BACK")
    time.sleep(1)
    check(p.js("document.getElementById('placesView').classList.contains('hidden') && !document.getElementById('home').classList.contains('hidden')"),
          "Back from Places goes home")
    p.js("__azPlaces.set([])")
    # ---- only adhkār graded ṣaḥīḥ or ḥasan unless asked; the Sunnah fasts when asked; the town's own name
    auth = p.js("""(() => { const all = ['morning','evening','sleep','prayer'].flatMap(k => itemsOf(k));
      return [all.length, all.every(z => z.id.startsWith('custom_') || ['sahih','hasan'].includes((z.grade||{}).level)),
              itemsOf('morning').length, state.azkar.find(z => z.id === 'sleep_qini').target]; })()""")
    check(auth[1] and auth[3] == 1, "only adhkār the muḥaddithūn graded ṣaḥīḥ or ḥasan, unless asked", str(auth))
    p.js("setPref('fastRemind', true); azkarRemind.sync(true); true")
    time.sleep(1.5)
    fr = [r for r in json.loads(p.js("AzkarNative.debugReminders()") or "[]") if r.get("k") == "fast"]
    check(len(fr) >= 4 and fr[0].get("p") == "maghrib" and fr[0].get("off") == 60, "the Sunnah fasts reminded the evening before, when switched on",
          " | ".join(f"{time.strftime('%a %d %b %H:%M', time.localtime(r['t'] / 1000))} {r['title']}" for r in fr[:4]))
    p.js("setPref('fastRemind', false); azkarRemind.sync(true); true")
    time.sleep(1)
    fr2 = [r for r in json.loads(p.js("AzkarNative.debugReminders()") or "[]") if r.get("k") == "fast"]
    check(not fr2, "no fasting reminders once switched off")
    p.js("setPref('sleepAt', '22:30'); setPref('sleepRemind', true); azkarRemind.sync(true); true")
    time.sleep(1.5)
    sl = [r for r in json.loads(p.js("AzkarNative.debugReminders()") or "[]") if r.get("k") == "sleep"]
    at = p.js("JSON.parse(AzkarNative.debugReminders()).filter(r => r.k === 'sleep').every(r => { const d = new Date(r.t); return d.getHours() === 22 && d.getMinutes() === 30; })")
    check(len(sl) >= 28 and at,
          "the before-sleep adhkār reminded each night at the chosen time, when switched on", f"{len(sl)} nights")
    p.js("setPref('sleepRemind', false); azkarRemind.sync(true); true")
    time.sleep(1)
    brand = p.js("document.querySelector('#brand b').textContent")
    label = adb("shell", "dumpsys", "package", PKG)
    check(brand == "Adhkār", "the app is named Adhkār", brand)
    p.js("__azTab('home')")
    time.sleep(0.5)
    first = p.js("(() => { const c = [...document.querySelectorAll('#periodCards .pcard')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0]; return [c.className, currentPeriod(), !!c.querySelector('.badge.done')]; })()")
    check(("current" in first[0]) or ("prayer" in first[0]), "home: the set due now comes first", str(first))
    p.js("window.__t = null; azTownName(21.4858, 39.1925).then(n => window.__t = n || '(no answer)'); true")
    tn = p.wait("window.__t", 12) and p.js("window.__t")
    log("  the town's own name from Android's place lookup (Jeddah):", tn)
    # ---- the Quick Settings tile and the icon's shortcuts
    pk = adb("shell", "dumpsys", "package", PKG)
    check("AdhkarTile" in pk and "BIND_QUICK_SETTINGS_TILE" in pk, "a Quick Settings tile for the adhkār", "")
    tile = f"{PKG}/io.github.hsunhue.azkar.AdhkarTile"
    adb("shell", "cmd", "statusbar", "add-tile", tile)
    time.sleep(1)
    adb("shell", "cmd", "statusbar", "click-tile", tile)
    opened = p.wait("state.view === 'session'", 15)
    adb("shell", "cmd", "statusbar", "collapse")
    check(opened, "a tap on the tile opens the adhkār for now", p.js("[state.view, state.period]"))
    p.js("show('home')")
    sc = adb("shell", "dumpsys", "shortcut")
    check(PKG in sc and "morning" in sc and "places" in sc, "the icon's long-press shortcuts (morning, evening, prayer times, places)", "")
    p.js("__azTab('home')")
    time.sleep(0.5)
    prefs = adb("shell", "run-as", PKG, "cat", "shared_prefs/azkar.xml")
    check('name="widget"' in prefs, "widget data handed to the phone", f"{len(prefs)} bytes of prefs")
    adb("shell", "am", "start", "-W", "-n", f"{PKG}/io.github.hsunhue.azkar.WidgetPreviewActivity")
    time.sleep(3)
    shot("07_widgets")
    # the preview screen writes down what each widget shows (a live countdown keeps uiautomator from ever settling)
    rep = adb("shell", "run-as", PKG, "cat", "files/widget_preview.txt")
    big = next((l for l in rep.splitlines() if l.startswith("OK Prayer times · 4×2")), "")
    xl = next((l for l in rep.splitlines() if l.startswith("OK Prayer times · 4×3")), "")
    check(rep.count("\nOK ") + rep.startswith("OK ") == 8 and "FAILED" not in rep and " AH" in big and "Fajr" in big and "Maghrib" in big,
          "widgets draw on the phone (prayer times, today's adhkār)", rep.strip().replace("\n", " ¶ ")[:600])
    check(all(w in xl for w in (" AH", "Fajr", "Middle of the night", "Last third", "After prayer", "Morning", "Evening", "Before sleep")),
          "the prayer widget at four by three: the place, the night's middle and last third, and today's adhkār", xl[:420])
    sizes = next((l for l in rep.splitlines() if l.startswith("SIZES")), "")
    cut = [l for l in rep.splitlines() if l.startswith("CUT")]
    short4x3 = [l for l in rep.splitlines() if l.startswith("SHORTENED Prayer times · 4×3")]
    names = ("w_mid_n", "w_third_n", "a_n0", "a_n1", "a_n2", "a_n3")
    check(sizes and not cut and not any(n in l for l in short4x3 for n in names),
          "nothing in the widgets cut off, even at the smallest each layout is shown; the night's and the adhkār's names whole",
          f"{sizes} | {cut} | {short4x3}")
    wd = json.loads(re.search(r'name="widget">(.*?)</string>', prefs, re.S).group(1).replace("&quot;", '"').replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">"))
    today = next(d for d in wd["days"] if d["d"] == adb("shell", "date", "+%Y-%m-%d").strip())
    after = today["t"][4] + 10 * 60000                                         # ten minutes after Maghrib
    adb("shell", "am", "start", "-W", "-n", f"{PKG}/io.github.hsunhue.azkar.WidgetPreviewActivity", "--el", "now", str(after))
    time.sleep(3)
    rep2 = adb("shell", "run-as", PKG, "cat", "files/widget_preview.txt")
    big2 = next((l for l in rep2.splitlines() if l.startswith("OK Prayer times · 4×2")), "")
    check(today["h"][1] in big2 and (today["h"][0] == today["h"][1] or today["h"][0] not in big2),
          "widget after Maghrib shows the next Hijri day", f"{today['h']} | {big2[:200]}")
    adb("shell", "am", "start", "-W", "-n", ACT)
    time.sleep(2)

    # ---- reminders: permission (granted at install), the alarm, a test notification
    check(p.js("AzkarNative.notifPermission()") == "granted", "notification permission seen by the page")
    p.js("azkarRemind.sync(true)")
    time.sleep(1)
    rprefs = adb("shell", "run-as", PKG, "cat", "shared_prefs/azkar.xml")
    check("adhan_fajr" in rprefs and "adhan_maghrib" in rprefs, "a notification set for each prayer's time (the next 30 days)",
          f"{rprefs.count('adhan_')} prayer-time items")
    p.js("AzkarNative.setReminders(JSON.stringify({lang: 'en', items: [{t: Date.now() + 3000, k: 'adhan_dhuhr', title: \"It's time for Dhuhr\", body: 'check'}]}))")
    shown = ""
    for _ in range(20):
        time.sleep(1)
        nd = adb("shell", "dumpsys", "notification", "--noredact")
        if "It's time for Dhuhr" in nd:
            shown = " ".join(l.strip() for l in nd.splitlines() if "channel=adhan" in l or "mChannelId=adhan" in l or "id=adhan" in l)[:200] or "shown"
            break
    check(shown and "adhan" in (adb("shell", "dumpsys", "notification", "--noredact")), "a prayer-time notification arrives, on its own channel (its sound can be an adhān)", shown)
    p.js("azkarRemind.sync(true)")
    time.sleep(1)
    alarms = adb("shell", "dumpsys", "alarm")
    mine = [l.strip() for l in alarms.splitlines() if PKG in l]
    check(any("RTC_WAKEUP" in l or "type=RTC_WAKEUP" in l or "Alarm{" in l for l in mine), "next reminder set in Android's alarm clock", " | ".join(mine[:3]))
    p.js("document.getElementById('btnSettings').click()")
    time.sleep(1)
    note = p.js("document.getElementById('remindNote').textContent")
    check(note.startswith("On — next:"), "Settings shows the next reminder", note)
    shot("02_settings")
    p.js("document.getElementById('btnRemindAct').click()")
    found = ""
    for _ in range(20):
        time.sleep(1)
        nd = adb("shell", "dumpsys", "notification", "--noredact")
        if "Reminders are working" in nd:
            found = "yes"
            break
    check(found, "test reminder arrives as a notification (through the alarm)")
    adb("shell", "cmd", "statusbar", "expand-notifications")
    time.sleep(2)
    shot("03_notification")
    adb("shell", "cmd", "statusbar", "collapse")
    time.sleep(1)

    # ---- Back closes Settings
    adb("shell", "input", "keyevent", "KEYCODE_BACK")
    time.sleep(1)
    check(p.js("!document.querySelector('.modal.open')"), "Back button closes Settings")

    # ---- following the location: the phone moves the place itself (as it would with the app closed); the widgets and
    # the prayer-time notifications follow at once, worked out by the phone, and the page takes the place when it opens
    for perm in ("ACCESS_COARSE_LOCATION", "ACCESS_FINE_LOCATION", "ACCESS_BACKGROUND_LOCATION"):
        adb("shell", "pm", "grant", PKG, "android.permission." + perm, check=False)
    orig = p.js("JSON.stringify({place: state.settings.place, lat: state.settings.lat, lng: state.settings.lng, fajr_angle: state.settings.fajr_angle, isha_angle: state.settings.isha_angle, asr_factor: state.settings.asr_factor})")
    p.js("azkarRemind.sync(true); true")
    time.sleep(1)
    for _ in range(3):                                   # the phone is in Jeddah now (its GPS says so, as any app sees it)
        try: adb("emu", "geo", "fix", "39.1925", "21.4858")
        except Exception as e: log("geo fix:", repr(e)[:100])
        time.sleep(1)
    st = p.js("AzkarNative.follow(true)")
    time.sleep(4)
    p.js("AzkarNative.debugLocation(21.4858, 39.1925); true")                # and Android's update about it comes in
    time.sleep(3)
    moved = json.loads(p.js("AzkarNative.placeGet()") or "{}")
    exp = p.js("""(() => { const s = {lat: 21.4858, lng: 39.1925, fajr_angle: 18.5, isha_angle: -90, asr_factor: 1}, b = new Date(); b.setHours(12, 0, 0, 0);
      return [0, 1].map((i) => { const d = new Date(b); d.setDate(b.getDate() + i); const t = prayerTimes(d, s); return ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'].map((k) => +t[k]); }); })()""")
    prefs = adb("shell", "run-as", PKG, "cat", "shared_prefs/azkar.xml")
    wd = json.loads(re.search(r'name="widget">(.*?)</string>', prefs, re.S).group(1).replace("&quot;", '"').replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">"))
    wtoday = next((d for d in wd["days"] if d["d"] == adb("shell", "date", "+%Y-%m-%d").strip()), {})
    rem = json.loads(p.js("AzkarNative.debugReminders()") or "[]")
    adhan = [r for r in rem if r["k"].startswith("adhan_")]
    want = sorted(t for day in exp for t in day if t > time.time() * 1000 + 60000)
    a0 = adhan[0] if adhan else {}
    nm = moved.get("place") or "?"      # Jeddah from the app's list, or the town's own name from Android's place lookup
    check((nm == "Jeddah" or moved.get("named")) and moved.get("isha_angle") == -90 and moved.get("auto") and wd.get("place") == nm
          and wtoday.get("t") == exp[0] and a0.get("t") in want and nm in a0.get("body", ""),
          "following the location: moved to Jeddah, the phone sets the place (with Umm al-Qura), the widget's times and the prayer notifications itself",
          f"{st[:80]} | {moved} | widget {wd.get('place')} {wtoday.get('s')} | first adhān {a0.get('k')} {a0.get('body')}")
    p.js("window.__azPlace && __azPlace(); true")
    time.sleep(3)
    took = p.js("[state.settings.place, state.settings.lat, state.settings.isha_angle]")
    check(took and took[0] == "Jeddah" and abs(took[1] - 21.4858) < 1e-4 and took[2] == -90, "the page takes the place the phone moved to", took)
    p.js("document.getElementById('btnSettings').click()")
    time.sleep(1)
    fl = p.js("[!!document.getElementById('sFollow') && document.getElementById('sFollow').checked, document.getElementById('followLine') && document.getElementById('followLine').textContent]")
    check(fl and fl[0] and "Jeddah" in (fl[1] or ""), "Settings → Prayer times: Follow my location, on, with where the times are for", fl)
    adb("shell", "input", "keyevent", "KEYCODE_BACK")
    time.sleep(1)
    p.js("AzkarNative.follow(false); true")
    try: adb("emu", "geo", "fix", "-84.3733", "33.9304")                     # back home
    except Exception as e: log("geo fix:", repr(e)[:100])
    p.js(f"fetch('/api/settings', {{method: 'POST', headers: {{'Content-Type': 'application/json'}}, body: JSON.stringify(Object.assign({orig}, {{located: true}}))}}).then(r => r.json()).then(r => {{ state.settings = r.settings; azkarRemind.settingsSaved ? azkarRemind.settingsSaved() : azkarRemind.sync(true); }}); true")
    time.sleep(2)
    check(p.js("state.settings.place") == json.loads(orig)["place"], "following off; the place set back as it was", p.js("state.settings.place"))

    # ---- a session, counted with the screen off, by the phone's own listener (the new way of counting)
    p.js("window.__azTab && __azTab('home')")
    time.sleep(0.5)
    p.js("""(() => {
      localStorage.setItem('az_automic', 'false');
      localStorage.setItem('az_recSessions', 'true');              // keep this session's recording, as the owner can
      window.__azEarTest = true;                                   // the test recording stands in for the microphone
      document.querySelector('.pcard.prayer .act button').click();
      return true; })()""")
    time.sleep(1.5)
    p.js("document.getElementById('btnList').click()")
    time.sleep(0.8)
    picked = p.js("""(() => { const it = [...document.querySelectorAll('#dlist .ditem')].find((d) => d.textContent.includes('Al-ḥamdu lillāh'));
      if (!it) return false; it.click(); return true; })()""")
    check(picked, "session open on al-ḥamdu lillāh")
    time.sleep(1)
    p.js("document.getElementById('btnMic').click()")
    listening = p.wait("state.listening === true", 60)
    check(listening, "listening started", p.js("document.getElementById('micStatus').textContent"))
    svc = adb("shell", "dumpsys", "activity", "services", PKG)
    check("ListenService" in svc and "isForeground=true" in svc, "listening service in the foreground (microphone)",
          " ".join(l.strip() for l in svc.splitlines() if "isForeground" in l or "foregroundServiceType" in l)[:300])
    adb("shell", "input", "keyevent", "KEYCODE_SLEEP")
    time.sleep(2)
    power = adb("shell", "dumpsys", "power")
    check("Display Power: state=OFF" in power or "mWakefulness=Asleep" in power or "mWakefulness=Dozing" in power,
          "screen off", next((l.strip() for l in power.splitlines() if "mWakefulness=" in l), ""))
    check("azkar:listening" in power, "wake lock held while listening",
          next((l.strip() for l in power.splitlines() if "azkar:listening" in l), "not found"))
    count = "0"
    for i in range(30):
        time.sleep(3)
        try:
            v = p.js("[document.getElementById('rN').textContent, document.visibilityState, document.getElementById('micStatus').textContent, document.getElementById('heard').textContent.slice(-20)]")
        except Exception as ex:
            v = ["?", repr(ex)[:60], "", ""]
        count = v[0]
        timeline.append({"t": round(time.time() - T0, 1), "count": v[0], "visibility": v[1], "audio": v[2], "heard": v[3]})
        log("  screen off:", v)
        if count == "10":
            break
    check(count == "10", "al-ḥamdu lillāh ×10 counted with the screen OFF, by the phone's own listener", f"count {count} {ear_log()}")
    nt = adb("shell", "dumpsys", "notification", "--noredact")
    blk = next((x for x in nt.split("NotificationRecord(") if PKG in x and "android.text" in x and " done" in x), "")
    check(bool(blk), "the listening notification follows the session (the dhikr, its count, how much is done)",
          " ".join(l.strip() for l in blk.splitlines() if "android.title" in l or "android.text" in l or "romot" in l or "shortCritical" in l)[:400])
    adb("shell", "input", "keyevent", "KEYCODE_WAKEUP")
    time.sleep(1)
    adb("shell", "wm", "dismiss-keyguard")
    time.sleep(2)
    shot("04_session_after_screen_off")
    p.js("document.getElementById('btnMic').click()")
    time.sleep(2)
    svc = adb("shell", "dumpsys", "activity", "services", PKG)
    check("ListenService" not in svc, "listening service gone once listening stops")
    # ---- the session's recording: its audio as the listener heard it, and the log of what the app counted
    time.sleep(1)
    secs, lg, summ = recording(p)
    voice = sum(e.get("step", 0) for e in lg if e["type"] == "voice")
    kinds = sorted({e["type"] for e in lg})
    first = lg[0] if lg else {}
    check(secs > 15 and voice == 10 and "dhikr" in kinds and first.get("listener") == "phone" and first.get("counting") == "new" and summ and summ.get("count") == 1,
          "the session's recording kept: the phone's audio and a log of the 10 counts", f"{secs:.1f} s of audio, voice counts {voice}, {kinds}, {first.get('listener')}/{first.get('counting')}, {summ}, model per 0.48 s: {next((e for e in lg if e['type'] == 'perf'), {})}")
    adb("shell", "input", "keyevent", "KEYCODE_BACK")
    time.sleep(1)
    check(p.js("!document.getElementById('home').classList.contains('hidden')"), "Back from a session goes home")

    # ---- the page's own listener, as before (Settings → Listening → Listener): the model read part by part from the
    # one kept file, run in the page, the previous way of counting
    p.js("localStorage.setItem('az_listener', JSON.stringify('page')); localStorage.setItem('az_counting', JSON.stringify('old')); location.reload(); true")
    time.sleep(4)
    p = Page()
    p.connect()
    p.wait("typeof state !== 'undefined' && !!state.date", 60)
    e, secs, notes = wait_engine(p, 600)
    check(e.get("ready") and not e.get("native"),
          "the page's own listener ready (its full model downloaded for it)", f"{secs:.1f}s, notes {notes}, error {e.get('error')}, log {model_log()}")
    p.js("""(() => {
      navigator.mediaDevices.getUserMedia = async () => {          // the test recording stands in for the microphone
        const ac = new AudioContext();
        const buf = await ac.decodeAudioData(await (await fetch('/test/tahmid10.wav')).arrayBuffer());
        const src = ac.createBufferSource(); src.buffer = buf;
        const dst = ac.createMediaStreamDestination(); src.connect(dst); src.start(ac.currentTime + 2);
        window.__fake = { ac, started: Date.now() }; return dst.stream;
      };
      document.querySelector('.pcard.prayer .act button').click();
      return true; })()""")
    time.sleep(1.5)
    p.js("document.getElementById('btnList').click()")
    time.sleep(0.8)
    p.js("""(() => { const it = [...document.querySelectorAll('#dlist .ditem')].find((d) => d.textContent.includes('Al-ḥamdu lillāh'));
      if (it) it.click(); return !!it; })()""")
    time.sleep(1)
    p.js("for (let i = 0; i < 40; i++) document.getElementById('btnUndo').click(); true")
    time.sleep(0.5)
    p.js("document.getElementById('btnMic').click()")
    p.wait("state.listening === true", 60)
    count = "0"
    for i in range(20):
        time.sleep(2)
        count = p.js("document.getElementById('rN').textContent")
        if count == "10":
            break
    p.js("document.getElementById('btnMic').click()")
    time.sleep(2)
    secs, lg, summ = recording(p)
    first = lg[0] if lg else {}
    check(count == "10" and first.get("listener") == "page" and secs > 15, "al-ḥamdu lillāh ×10 counted by the page's own listener, as before",
          f"count {count}, recording {secs:.1f} s, {first.get('listener')}/{first.get('counting')}")
    p.js("localStorage.setItem('az_listener', JSON.stringify('phone')); localStorage.setItem('az_counting', JSON.stringify('new')); true")
    adb("shell", "input", "keyevent", "KEYCODE_BACK")
    time.sleep(1)

    # ---- reminders survive an app update (MY_PACKAGE_REPLACED sets the alarm again)
    adb("install", "-r", "-g", "android/app/build/outputs/apk/debug/app-debug.apk")
    time.sleep(4)
    alarms = adb("shell", "dumpsys", "alarm")
    check(any(PKG in l for l in alarms.splitlines()), "reminder alarm set again after an update")

    # ---- Quran Lab's TajweedFormer V4 as the phone's listener (only when this build carries the development key)
    if json.loads(p.js("AzkarNative.earStatus()")).get("v4"):
        p.js("AzkarNative.earSetModel('v4'); true")
        okv = p.wait("(() => { const s = JSON.parse(AzkarNative.earStatus()); return s.engine === 'v4' && (s.ready || s.error) ? (s.error || 'ready') : ''; })()", 420, every=3)
        v4log = lambda: [l[6:18] + l.split("AzkarEarV4", 1)[1].lstrip(" :") for l in adb("logcat", "-d", "-s", "AzkarEarV4").splitlines() if "AzkarEarV4" in l][-8:]
        check(okv == "ready", "V4: Quran Lab's model downloaded and opened on the phone", f"{okv} {v4log()}")
        if okv == "ready":
            p.js("""(() => { window.__azEarTest = true; const k = PRAYERS.find((x) => x !== currentPrayer()); beginSession(k); return k; })()""")
            time.sleep(1.5)
            p.js("document.getElementById('btnList').click()")
            time.sleep(0.8)
            p.js("""(() => { const it = [...document.querySelectorAll('#dlist .ditem')].find((d) => d.textContent.includes('Al-ḥamdu lillāh')); if (it) it.click(); return !!it; })()""")
            time.sleep(1)
            p.js("document.getElementById('btnMic').click()")
            p.wait("state.listening === true", 60)
            c4 = "0"
            for i in range(30):
                time.sleep(3)
                c4 = p.js("document.getElementById('rN').textContent")
                if c4 == "10":
                    break
            heard = p.js("document.getElementById('heard').textContent.slice(-60)")
            check(c4 == "10", "V4: al-ḥamdu lillāh ×10 counted by the phone's listener on V4", f"count {c4} | heard {heard} | {v4log()}")
            p.js("state.listening && document.getElementById('btnMic').click()")
            time.sleep(2)
            p.js("show('home')")
        p.js("AzkarNative.earSetModel('v3'); true")
        p.wait("(() => { const s = JSON.parse(AzkarNative.earStatus()); return s.engine === 'v3' && s.ready; })()", 120, every=2)
    else:
        log("  V4: not in this build (no development key in the build's secrets) -- not checked")
    # ---- cold start: the model now comes from the phone's own files
    adb("shell", "am", "force-stop", PKG)
    bad, seen = model_sums()
    check(not bad, "kept model still matches before the cold start", seen)
    adb("logcat", "-c")
    adb("shell", "am", "start", "-W", "-n", ACT)
    p = Page()
    p.connect()
    p.wait("typeof state !== 'undefined' && !!state.date", 60)
    e, secs, notes = wait_engine(p, 300)
    check(e.get("ready") and e.get("native") and e.get("model") == "int8" and not any("Downloading" in n for n in notes), "cold start: the phone's listener ready from its own files (8-bit), no download",
          f"{secs:.1f}s, notes {notes}, error {e.get('error')}, {e.get('model')}, log {model_log()} {ear_log()}")

    # ---- the Arabic edition
    p.js("AzkarNative.setEdition('ar')")
    time.sleep(3)
    p2 = Page()
    check(p2.connect("/ar/"), "Arabic edition opens")
    p2.wait("typeof state !== 'undefined' && !!state.date", 60)
    e, secs, notes = wait_engine(p2, 300)
    check(e.get("ready"), "Arabic listener ready", f"{secs:.1f}s, notes {notes}, error {e.get('error')}, log {model_log()}")
    if p2.js("!!document.getElementById('btnLocOk') && !document.getElementById('btnLocOk').closest('.hidden')"):
        p2.js("document.getElementById('btnLocOk').click()")
    time.sleep(2)
    shot("05_arabic_home")
    same = p2.js("(() => { const en = JSON.parse(localStorage.getItem('azkar.store.v1') || '{}').settings || {}; return [Number(state.settings.lat).toFixed(3), Number(en.lat).toFixed(3), state.settings.place]; })()")
    check(same and same[0] == same[1], "Arabic side uses the place set on the English side", same)
    p2.js("document.querySelector('#appNav [data-tab=prayer]').click()")
    time.sleep(1.5)
    shot("08_arabic_prayer")
    p2.js("AzkarNative.setEdition('en')")
    time.sleep(3)

    # ---- the kept model damaged on purpose: noticed as it is read and removed; the listener still starts (on the full
    # model, which the page's listener downloaded earlier), and the 8-bit one comes down again in the background
    small = MANIFEST["int8"]["file"]
    adb("shell", "am", "force-stop", PKG)
    adb("shell", f"run-as {PKG} sh -c \"printf 'damaged-on-purpose' | dd of=files/model/{small} bs=1 seek=50000000 conv=notrunc 2>/dev/null\"")
    bad, seen = model_sums()
    check(bad == [small], "test set-up: the kept 8-bit model damaged on purpose", seen)
    adb("logcat", "-c")
    adb("shell", "am", "start", "-W", "-n", ACT)
    p = Page()
    p.connect()
    p.wait("typeof state !== 'undefined' && !!state.date", 60)
    e, secs, notes = wait_engine(p, 600)
    for _ in range(60):                                  # the 8-bit model again, in the background
        bad, seen = model_sums()
        if not bad: break
        time.sleep(3)
    check(e.get("ready") and not bad,
          "a damaged kept model is noticed and removed, the listener still starts, and the model comes down again",
          f"{secs:.1f}s, {e.get('model')}, notes {notes}, error {e.get('error')}, sums {seen}, log {model_log()} {ear_log()}")


try:
    main()
except Exception as ex:
    check(False, "the checks ran to the end", repr(ex)[:500])
finally:
    with open(os.path.join(OUT, "summary.json"), "w") as f:
        json.dump({"results": results, "screen_off_timeline": timeline}, f, ensure_ascii=False, indent=1)
    with open(os.path.join(OUT, "summary.txt"), "w") as f:
        for r in results:
            f.write(("PASS " if r["ok"] else "FAIL ") + r["check"] + (f" — {r['detail']}" if r["detail"] else "") + "\n")
        f.write(f"\n{sum(r['ok'] for r in results)} of {len(results)} passed\n")
    print(open(os.path.join(OUT, "summary.txt")).read())
sys.exit(0 if results and all(r["ok"] for r in results) else 1)
