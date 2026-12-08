// The Android app's side of the page (runs before the page's own scripts). The phone does what a browser would:
// vibration (also with the screen off), keeping the screen on, the share sheet, saving a backup file, the Back
// button and the colour of the bars. The app serves its own files offline, so the page needs no service worker.
(() => {
  const N = window.AzkarNative;
  if (!N) return;
  try { N.listening(false, "", "", ""); N.keepScreenOn(false); N.compass(false, 0, 0); N.earStop(); } catch (_) {}     // a fresh page: nothing listens yet

  // the phone's own listener (the model run by the phone, the microphone as Android gives it to speech recognisers),
  // unless the owner chose the page's own (Settings → Listening). It loads now, while the page opens.
  const AR = location.pathname.startsWith("/ar/");
  const pick = (k, d) => { try { const v = localStorage.getItem("az_" + k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } };
  window.__azEarOn = typeof N.earStatus === "function" && pick("listener", "phone") !== "page";
  window.__azEarStatus = () => {
    let s;
    try { s = JSON.parse(N.earStatus()); } catch (_) { s = { ready: false, error: "unavailable" }; }
    s.note = s.code === "download" ? (AR ? `تنزيل المستمع (مرة واحدة فقط) — ${s.pct}٪` : `Downloading the listener (one time) — ${s.pct}%`)
      : s.code === "start" ? (AR ? "جارٍ تشغيل المستمع…" : "Starting the listener…") : "";
    return s;
  };
  if (window.__azEarOn) try { N.earPrepare(); } catch (_) { window.__azEarOn = false; }
  else try { N.earRelease(); } catch (_) {}
  try { delete Navigator.prototype.serviceWorker; } catch (_) {}

  // vibration
  navigator.vibrate = (p) => { try { N.vibrate(JSON.stringify(p === undefined ? 0 : p)); } catch (_) {} return true; };

  // keeping the screen on (the page's Screen Wake Lock)
  let held = 0;
  const request = async () => {
    held++; N.keepScreenOn(true);
    const s = new EventTarget();
    s.type = "screen"; s.released = false;
    s.release = async () => {
      if (s.released) return;
      s.released = true; held = Math.max(0, held - 1);
      if (!held) N.keepScreenOn(false);
      s.dispatchEvent(new Event("release"));
    };
    return s;
  };
  try { Object.defineProperty(Navigator.prototype, "wakeLock", { configurable: true, get: () => ({ request }) }); } catch (_) {}

  // the phone's share sheet (the app's public link goes with it)
  navigator.share = async (d) => { N.share(JSON.stringify(d || {})); };
  navigator.canShare = () => true;

  // "Save a backup": a file saved where you choose
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.download && /^blob:/.test(this.href)) {
      const name = this.download;
      fetch(this.href).then((r) => r.text()).then((t) => N.saveFile(name, t)).catch(() => {});
      return;
    }
    return click.call(this);
  };

  // the Back button: close what is open, else go home; false at home (the app then steps aside)
  window.__azBack = () => {
    const modal = document.querySelector(".modal.open");
    if (modal) { modal.classList.remove("open"); return true; }
    const drawer = document.getElementById("drawer");
    if (drawer && drawer.classList.contains("open")) { const s = document.getElementById("scrim"); if (s) s.click(); else drawer.classList.remove("open"); return true; }
    const tasbih = document.getElementById("tasbih");
    if (tasbih && !tasbih.classList.contains("hidden")) { history.back(); return true; }
    const home = document.getElementById("home");
    if (home && home.classList.contains("hidden")) { const b = document.getElementById("btnHome"); if (b) { b.click(); return true; } }
    return false;
  };

  // the bars around the page take its background (dark or light theme)
  const bars = () => {
    try {
      const top = document.documentElement.classList.contains("app") && document.getElementById("top");
      const m = getComputedStyle(top || document.body).backgroundColor.match(/[\d.]+/g);
      if (m && m.length >= 3) N.setBars(Math.round(+m[0]), Math.round(+m[1]), Math.round(+m[2]));
    } catch (_) {}
  };
  addEventListener("DOMContentLoaded", () => {
    bars();
    new MutationObserver(() => { setTimeout(bars, 60); setTimeout(bars, 450); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const browser = document.querySelector('#sEngine option[value="browser"]');    // no Chrome speech inside the app
    if (browser) browser.remove();
  });
})();
