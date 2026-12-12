/* Offline support. After the first visit (online), the sheet and master
   list keep working with no connection.

   Network first, so phones pick up updates whenever they're online; falls
   back to the cached copy when offline or when the network is too slow.
   Bump CACHE_VERSION when the file list changes. */
"use strict";

var CACHE_VERSION = "biobuzz-v9";
var NETWORK_TIMEOUT_MS = 3500;

var ASSETS = [
  "./",
  "index.html",
  "master.html",
  "styles.css",
  "schema.js",
  "state.js",
  "transfer.js",
  "report.js",
  "compat.js",
  "ftcscout.js",
  "competition.js",
  "sync-config.js",
  "sync.js",
  "app.js",
  "master.js",
  "partner.js",
  "rankings.js",
  "live.js",
  "pwa.js",
  "secret.js",
  "manifest.webmanifest",
  "vendor/qrcode.js",
  "vendor/jsQR.js",
  "icons/icon.svg",
  "icons/robot.svg",
  "icons/secret/og-developer.jpg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-192.png",
  "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png",
  "icons/favicon-32.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then(function (cache) { return cache.addAll(ASSETS); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE_VERSION; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function fromCache(request) {
  return caches.match(request, { ignoreSearch: true }).then(function (hit) {
    if (hit) return hit;
    if (request.mode === "navigate") return caches.match("index.html");
    return undefined;
  });
}

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;

  event.respondWith(new Promise(function (resolve) {
    var settled = false;
    function finish(response) {
      if (!settled && response) { settled = true; resolve(response); }
    }

    // Slow event Wi-Fi: use the cached copy if the network takes too long.
    var timer = setTimeout(function () { fromCache(request).then(finish); }, NETWORK_TIMEOUT_MS);

    fetch(request).then(function (response) {
      clearTimeout(timer);
      if (response.ok) {
        var copy = response.clone();
        caches.open(CACHE_VERSION).then(function (cache) { cache.put(request, copy); });
      }
      finish(response);
    }).catch(function () {
      clearTimeout(timer);
      fromCache(request).then(function (hit) {
        finish(hit || new Response("Offline and not cached yet. Open the app once while online.", {
          status: 503, headers: { "Content-Type": "text/plain" }
        }));
      });
    });
  }));
});
