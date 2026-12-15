/* Service worker PWA Copotins + SDK OneSignal pour les notifications Web Push. */
importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");

const CACHE_NAME = "copotins-shell-v6";
const APP_SHELL = ["./", "./login.html", "./index.html", "./style.css", "./app.js?v=28", "./login.js?v=28", "./social.js", "./collaboration.js", "./favicon.png", "./logo-copotins.png", "./manifest.webmanifest"];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))));
  self.clients.claim();
});
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  const isAppCode = /\\.(?:html|js|css)$/.test(url.pathname);
  const networkRequest = isAppCode
    ? new Request(event.request, { cache: "no-store" })
    : event.request;
  event.respondWith(fetch(networkRequest).then(response => {
    const copy = response.clone();
    caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
    return response;
  }).catch(() => caches.match(event.request)));
});
