// Offline app shell + the headers that let the listener use several cores (cross-origin isolation).
const VERSION = "azkar-db7b79405670";
const SHELL = ["./", "index.html", "backend.js", "listener.js", "remind.js", "azkar.json", "manifest.webmanifest", "model/manifest.json", "model/LICENSE", "ort/ort.wasm.min.mjs", "ort/ort-wasm-simd-threaded.mjs", "ort/ort-wasm-simd-threaded.wasm", "fonts/hafs.woff2", "fonts/p1.woff2", "fonts/p42.woff2", "fonts/p49.woff2", "fonts/p603.woff2", "fonts/p604.woff2", "icons/apple-180.png", "icons/badge-96.png", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("azkar-") && !k.startsWith("azkar-ar-") && !k.startsWith("azkar-model") && k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

function isolated(res) {
  if (!res || res.status === 0 || res.type === "opaque") return res;
  const h = new Headers(res.headers);
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  h.set("Cross-Origin-Embedder-Policy", "require-corp");
  h.set("Cross-Origin-Resource-Policy", "same-origin");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.includes("/model/") && url.pathname.includes(".part")) return;   // the worker keeps the model itself
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const key = req.mode === "navigate" ? new URL("./", self.registration.scope).href : req;
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) return isolated(hit);
    try {
      const res = await fetch(req);
      if (res.ok && req.mode !== "navigate") cache.put(req, res.clone());
      return isolated(res);
    } catch (err) {
      return new Response("Offline", { status: 503 });
    }
  })());
});

// ---- prayer reminders, sent by the reminder server (remind.js, push/)
const R = {
  lang: "en", dir: "ltr",
  title: { fajr: "After Fajr", dhuhr: "After Dhuhr", asr: "After ʿAṣr", maghrib: "After Maghrib", isha: "After ʿIshāʾ", test: "Adhkār" },
  body: { fajr: "The adhkār after the prayer, then the morning adhkār.", asr: "The adhkār after the prayer, then the evening adhkār.", test: "Reminders are working.", other: "Time for the adhkār after the prayer." },
};
const mine = (url) => url.startsWith(self.registration.scope) && !(R.lang === "en" && url.startsWith(self.registration.scope + "ar/"));
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) {}
  const k = d && d.k in R.title ? d.k : "";
  e.waitUntil(self.registration.showNotification(R.title[k] || R.title.test, {
    body: R.body[k] || R.body.other, tag: "azkar-" + (k || "reminder"), renotify: true,
    icon: "icons/icon-192.png", badge: "icons/badge-96.png", lang: R.lang, dir: R.dir,
    timestamp: (d && d.t) || Date.now(), data: { go: k && k !== "test" ? k : "" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const go = (e.notification.data || {}).go || "";
  e.waitUntil((async () => {
    const wins = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).filter((c) => mine(c.url));
    if (wins.length) { await wins[0].focus(); if (go) wins[0].postMessage({ go }); return; }
    await self.clients.openWindow(new URL("./" + (go ? "#go=" + go : ""), self.registration.scope).href);
  })());
});
