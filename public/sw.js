/*
 * LoanScope service worker. Privacy first: personal pages and API responses
 * are never stored (they can hold financial data on a shared phone). Cached:
 * Next.js build assets, icons, the offline page, and the calculator pages
 * (public, no personal data), so calculators work offline.
 */
const VERSION = "loanscope-v4";
const OFFLINE_URL = "/offline.html";
const PRECACHE = [OFFLINE_URL, "/calculators", "/brand/icon-192x192.png", "/brand/icon-512x512.png", "/favicon.ico"];
const isCalculator = (path) => path === "/calculators" || path.startsWith("/calculators/");

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Calculator pages: network first, keep a copy for offline use.
  if (request.mode === "navigate" && isCalculator(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((cache) => cache.put(url.pathname, copy));
          }
          return res;
        })
        .catch(() => caches.match(url.pathname).then((hit) => hit || caches.match(OFFLINE_URL))),
    );
    return;
  }

  // Other pages: always from the network; show the offline page when there is none.
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  // Immutable build assets and brand icons: cache first.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/brand/")) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(VERSION).then((cache) => cache.put(request, copy));
            }
            return res;
          }),
      ),
    );
  }
  // Everything else (API, data, images) goes straight to the network.
});

// Web push: show the notification; open the related page when tapped.
self.addEventListener("push", (event) => {
  let data = { title: "LoanScope", body: "You have a new notification.", link: "/notifications" };
  try {
    data = { ...data, ...(event.data ? event.data.json() : {}) };
  } catch {
    /* keep the defaults */
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/brand/icon-192x192.png",
      badge: "/brand/icon-192x192.png",
      data: { link: typeof data.link === "string" && data.link.startsWith("/") ? data.link : "/notifications" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.link ?? "/notifications", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url === target);
      return open ? open.focus() : self.clients.openWindow(target);
    }),
  );
});
