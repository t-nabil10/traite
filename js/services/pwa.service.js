/**
 * Service PWA : enregistrement du Service Worker, détection de mises à jour
 * sans blocage, gestion de l'installation Android (`beforeinstallprompt`) et iOS.
 */

import { getConfig } from "../config.js";
import { setState } from "../store.js";

export function isStandaloneMode() {
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator.standalone === true
  );
}

export function isIosDevice() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent || "");
}

export function isAndroidDevice() {
  return /android/i.test(navigator.userAgent || "");
}

export function initPwa() {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    setState({ deferredInstallPrompt: e });
  });

  window.addEventListener("appinstalled", () => {
    setState({ deferredInstallPrompt: null });
  });

  if (!("serviceWorker" in navigator)) return;

  window.addEventListener("load", async () => {
    try {
      const reg = await navigator.serviceWorker.register("./sw.js", { scope: "./" });
      setState({ swRegistration: reg });

      // Transmet la config Firebase publique au SW s'il est actif
      const cfg = getConfig();
      if (cfg.hasFirebase && reg.active) {
        reg.active.postMessage({ type: "SET_FIREBASE_CONFIG", config: cfg.firebase });
      }

      reg.addEventListener("updatefound", () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener("statechange", () => {
          if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
            setState({ swUpdateAvailable: true });
          }
        });
      });

      // Vérifie régulièrement les nouvelles versions sans bloquer l'utilisateur
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (sessionStorage.getItem("gp-sw-reloading")) return;
        sessionStorage.setItem("gp-sw-reloading", "1");
        window.location.reload();
      });
    } catch (err) {
      console.warn("[PWA] Échec d'enregistrement du Service Worker:", err);
    }
  });
}

export async function applySwUpdate() {
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg?.waiting) {
    reg.waiting.postMessage({ type: "SKIP_WAITING" });
  } else {
    window.location.reload();
  }
}

export async function triggerAndroidInstall(deferredPrompt) {
  if (!deferredPrompt) return { outcome: "unavailable" };
  deferredPrompt.prompt();
  const choice = await deferredPrompt.userChoice;
  if (choice.outcome === "accepted") {
    setState({ deferredInstallPrompt: null });
  }
  return choice;
}
