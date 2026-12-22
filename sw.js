/* Offline-Betrieb: immer zuerst das Neueste aus dem Netz, sonst die zuletzt geladene Fassung.
   Im Laden ohne Empfang öffnet sich die App damit trotzdem. */
"use strict";
const LAGER = "einkauf-v1";
const START = ["./", "app.js", "thema.js", "vendor/html5-qrcode.min.js", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png",
  "data/maerkte.json", "data/produkte.json", "data/angebote.json", "data/wuensche.json"];
const WARTEN = 5000;
// Zusätze wie ?t=… oder ?v=… weglassen, damit je Datei nur eine Fassung gespeichert wird
const schluessel = u => { const x = new URL(u); return x.origin + x.pathname; };

self.addEventListener("install", e => {
  e.waitUntil(caches.open(LAGER).then(c => Promise.all(START.map(p => {
    const u = new URL(p, self.location).href;
    return fetch(u, {cache: "no-store"}).then(r => r.ok ? c.put(schluessel(u), r) : null).catch(() => null);
  }))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("einkauf-") && k !== LAGER).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const r = e.request;
  if(r.method !== "GET" || new URL(r.url).origin !== self.location.origin) return;
  const key = schluessel(r.url);
  const netz = fetch(r).then(a => {
    if(a.ok){ const k = a.clone(); caches.open(LAGER).then(c => c.put(key, k)).catch(() => {}); }
    return a;
  });
  e.waitUntil(netz.catch(() => {}));
  e.respondWith((async () => {
    const zeit = new Promise(ok => setTimeout(ok, WARTEN, null));
    try{ const a = await Promise.race([netz, zeit]); if(a) return a; }catch(err){}
    const alt = await caches.match(key);
    return alt || netz;
  })());
});
