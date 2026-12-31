/**
 * Service Worker — Gestion Pro – Traites & Échéances
 * 1. Cache versionné de l'App Shell (ne bloque jamais les mises à jour).
 * 2. Stratégie Network-First pour la navigation et les scripts JS/CSS.
 * 3. Jamais de mise en cache des appels API Supabase / Firebase / OAuth.
 * 4. Réception réelle des notifications Push FCM en arrière-plan (app fermée).
 */

const CACHE_VERSION = "gestion-pro-v1.0.0";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./assets/favicon.svg",
  "./assets/icons/icon-96.png",
  "./assets/icons/icon-180.png",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/badge-72.png",
  "./css/variables.css",
  "./css/base.css",
  "./css/layout.css",
  "./css/components.css",
  "./css/pages.css",
];

let firebaseInitialized = false;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_SHELL))
      .catch((err) => console.warn("[SW] pre-cache warning:", err)),
  );
  // Ne force pas skipWaiting sans accord pour permettre une bannière propre,
  // sauf lors du premier install où aucun contrôleur n'existe encore.
  if (!self.registration.active) {
    self.skipWaiting();
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_VERSION)
          .map((oldKey) => caches.delete(oldKey)),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (event.data?.type === "SET_FIREBASE_CONFIG" && event.data.config) {
    try {
      initFirebaseInSw(event.data.config);
    } catch (err) {
      console.warn("[SW] initFirebaseInSw error:", err);
    }
  }
});

function initFirebaseInSw(firebaseConfig) {
  if (firebaseInitialized || !firebaseConfig?.projectId) return;
  try {
    importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
    importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");
    if (!self.firebase.apps.length) {
      self.firebase.initializeApp(firebaseConfig);
    }
    const messaging = self.firebase.messaging();
    messaging.onBackgroundMessage((payload) => {
      const title = payload?.notification?.title || payload?.data?.title || "Rappel — Gestion Pro";
      const body = payload?.notification?.body || payload?.data?.body || "Vous avez une échéance à vérifier.";
      const url = payload?.fcmOptions?.link || payload?.data?.url || "./#/paiements";
      const tag = payload?.data?.tag || "gestion-pro-rappel";

      self.registration.showNotification(title, {
        body,
        icon: "./assets/icons/icon-192.png",
        badge: "./assets/icons/badge-72.png",
        tag,
        renotify: true,
        data: { url },
      });
    });
    firebaseInitialized = true;
  } catch (err) {
    console.warn("[SW] Impossible d'initialiser Firebase Messaging compat:", err);
  }
}

// Gestion directe de l'événement push standard Web Push (compatible FCM HTTP v1 même sans compat initialisé)
self.addEventListener("push", (event) => {
  if (firebaseInitialized) return; // déjà géré par firebase.messaging().onBackgroundMessage
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { notification: { title: "Gestion Pro", body: event.data.text() } };
  }

  const title = payload?.notification?.title || payload?.data?.title || "Rappel — Gestion Pro";
  const body = payload?.notification?.body || payload?.data?.body || "Une échéance nécessite votre attention.";
  const url = payload?.fcmOptions?.link || payload?.data?.url || "./#/paiements";
  const tag = payload?.data?.tag || "gestion-pro-rappel";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "./assets/icons/icon-192.png",
      badge: "./assets/icons/badge-72.png",
      tag,
      renotify: true,
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification?.data?.url || "./#/paiements";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          client.focus();
          if (targetUrl.startsWith("/#") || targetUrl.startsWith("./#")) {
            client.navigate(targetUrl).catch(() => {});
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Ne jamais mettre en cache les API dynamiques (Supabase, FCM, Google APIs)
  if (
    url.hostname.includes("supabase.co") ||
    url.hostname.includes("supabase.in") ||
    url.hostname.includes("googleapis.com") ||
    url.hostname.includes("firebaseio.com") ||
    url.pathname.endsWith("config/config.js")
  ) {
    return;
  }

  // Stratégie Network-First avec repli cache pour les pages et assets locaux
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then((cached) => {
            if (cached) return cached;
            if (req.mode === "navigate") {
              return caches.match("./index.html");
            }
            return new Response("Hors ligne", { status: 503, statusText: "Offline" });
          }),
        ),
    );
  }
});
