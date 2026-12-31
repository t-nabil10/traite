/**
 * Point d'entrée principal — Gestion Pro – Traites & Échéances.
 * Orchestre la configuration Supabase, l'authentification persistante,
 * la synchronisation temps réel / retry réseau, le routage hash et le rendu SPA.
 */

import { getConfig } from "./config.js";
import { getSupabase } from "./supabase.js";
import { signOutUser } from "./auth.js";
import {
  getState,
  loadOfflineSnapshot,
  resetState,
  saveOfflineSnapshot,
  setState,
} from "./store.js";
import { fetchProfile } from "./services/profile.service.js";
import { fetchTraites } from "./services/traites.service.js";
import {
  fetchEcheances,
  normalizeEcheancesStatuses,
  syncAllEcheancesServer,
} from "./services/echeances.service.js";
import { fetchPaiements } from "./services/paiements.service.js";
import { fetchNotificationData } from "./services/notifications.service.js";
import { applySwUpdate, initPwa } from "./services/pwa.service.js";
import { renderMobileHeader, renderMobileNav, renderSidebar } from "./components/sidebar.js";
import { renderAuthView, renderSetupConfigView } from "./views/auth.view.js";
import { renderDashboardView } from "./views/dashboard.view.js";
import { renderTraitesView } from "./views/traites.view.js";
import { renderPaiementsView } from "./views/paiements.view.js";
import { renderStatsView } from "./views/stats.view.js";
import { renderNotificationsView } from "./views/notifications.view.js";
import { renderSettingsView } from "./views/settings.view.js";
import { confirmDialog, escapeHtml, showToast } from "./utils/dom.js";
import { icon } from "./utils/icons.js";

const VALID_ROUTES = ["dashboard", "traites", "paiements", "stats", "notifications", "settings"];
let authMode = "login";
let syncPromise = null;
let retryTimer = null;
let authSubscription = null;

function getRoot() {
  return document.getElementById("app");
}

function getCurrentRoute() {
  const hash = window.location.hash.replace(/^#\/?/, "").split("?")[0];
  if (hash === "reset-password") return "reset-password";
  if (VALID_ROUTES.includes(hash)) return hash;
  return "dashboard";
}

function renderShellAndCurrentView() {
  const root = getRoot();
  if (!root) return;

  const state = getState();
  const route = getCurrentRoute();

  if (route === "reset-password") {
    renderAuthView(root, "reset-password", {
      onModeChange: (m) => {
        authMode = m;
        renderAuthView(root, m, { onModeChange: handleAuthMode, onAuthenticated: bootstrapSession });
      },
    });
    return;
  }

  let bannerHtml = "";
  if (state.swUpdateAvailable) {
    bannerHtml += `
      <div class="sync-banner sync-banner--ok mb-3">
        <span>Une nouvelle version de l'application est disponible.</span>
        <button type="button" class="btn btn--teal btn--sm" id="sw-update-btn">Mettre à jour</button>
      </div>`;
  }
  if (state.isOfflineSnapshot || state.syncStatus === "offline") {
    bannerHtml += `
      <div class="sync-banner mb-3">
        <span>${icon("wifiOff", 15)} Mode hors ligne : affichage des dernières données synchronisées en lecture seule.</span>
        <button type="button" class="btn btn--secondary btn--sm" data-action="sync-now">Réessayer</button>
      </div>`;
  } else if (state.syncStatus === "error" && state.syncError) {
    bannerHtml += `
      <div class="sync-banner sync-banner--error mb-3">
        <span>Erreur de synchronisation : ${escapeHtml(state.syncError)}</span>
        <button type="button" class="btn btn--secondary btn--sm" data-action="sync-now">Réessayer</button>
      </div>`;
  }

  root.innerHTML = `
    <div class="app-shell">
      ${renderSidebar(route)}
      ${renderMobileHeader()}
      <main class="main-area">
        ${bannerHtml}
        <div id="view-container"></div>
      </main>
      ${renderMobileNav(route)}
    </div>
  `;

  root.querySelector("#sw-update-btn")?.addEventListener("click", () => applySwUpdate());

  root.querySelectorAll('[data-action="sync-now"]').forEach((btn) => {
    btn.addEventListener("click", async () => {
      await syncAllData({ showSuccessToast: true });
    });
  });

  root.querySelectorAll('[data-action="logout"]').forEach((btn) => {
    btn.addEventListener("click", handleLogout);
  });

  const viewContainer = root.querySelector("#view-container");
  const viewProps = {
    onRefresh: () => syncAllData({ showSuccessToast: false }),
    onLogout: handleLogout,
  };

  if (route === "dashboard") renderDashboardView(viewContainer, viewProps);
  else if (route === "traites") renderTraitesView(viewContainer, viewProps);
  else if (route === "paiements") renderPaiementsView(viewContainer, viewProps);
  else if (route === "stats") renderStatsView(viewContainer, viewProps);
  else if (route === "notifications") renderNotificationsView(viewContainer, viewProps);
  else if (route === "settings") renderSettingsView(viewContainer, viewProps);
}

function handleAuthMode(mode) {
  authMode = mode;
  renderAuthView(getRoot(), authMode, {
    onModeChange: handleAuthMode,
    onAuthenticated: bootstrapSession,
  });
}

async function handleLogout() {
  const ok = await confirmDialog({
    title: "Se déconnecter ?",
    message: "Vos données restent en sécurité dans Supabase et seront resynchronisées à votre prochaine connexion.",
    confirmLabel: "Déconnexion",
  });
  if (!ok) return;
  const userId = getState().user?.id;
  await signOutUser(userId);
  resetState();
  authMode = "login";
  renderAuthView(getRoot(), "login", {
    onModeChange: handleAuthMode,
    onAuthenticated: bootstrapSession,
  });
}

/**
 * Synchronise toutes les données depuis Supabase avec reprise automatique en cas d'erreur réseau.
 */
async function syncAllData({ showSuccessToast = false } = {}) {
  const user = getState().user;
  if (!user) return;
  if (syncPromise) return syncPromise;

  if (!navigator.onLine) {
    const snap = await loadOfflineSnapshot(user.id);
    if (snap) {
      setState({
        ...snap,
        echeances: normalizeEcheancesStatuses(snap.echeances || []),
        syncStatus: "offline",
        isOfflineSnapshot: true,
        lastSyncedAt: snap.cachedAt,
      });
    } else {
      setState({ syncStatus: "offline", isOfflineSnapshot: true });
    }
    renderShellAndCurrentView();
    return;
  }

  setState({ syncStatus: "syncing", syncError: null });

  syncPromise = (async () => {
    try {
      // Met d'abord à jour les échéances côté serveur (RPC atomique si présente)
      await syncAllEcheancesServer();

      const [profile, traites, echeancesRaw, paiements, notifData] = await Promise.all([
        fetchProfile(user.id),
        fetchTraites(user.id),
        fetchEcheances(user.id),
        fetchPaiements(user.id),
        fetchNotificationData(user.id),
      ]);

      const echeances = normalizeEcheancesStatuses(echeancesRaw);
      const nowIso = new Date().toISOString();

      const snapshot = {
        profile,
        traites,
        echeances,
        paiements,
        ...notifData,
      };

      setState({
        ...snapshot,
        syncStatus: "synced",
        isOfflineSnapshot: false,
        syncError: null,
        lastSyncedAt: nowIso,
      });

      await saveOfflineSnapshot(user.id, snapshot);

      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }

      if (showSuccessToast) {
        showToast("Données synchronisées avec Supabase.", "success");
      }
    } catch (err) {
      console.error("[syncAllData] error:", err);
      const snap = await loadOfflineSnapshot(user.id);
      setState({
        ...(snap ? { ...snap, echeances: normalizeEcheancesStatuses(snap.echeances || []) } : {}),
        syncStatus: "error",
        syncError: err?.message || "Connexion interrompue",
        isOfflineSnapshot: Boolean(snap),
      });
      if (showSuccessToast) {
        showToast(`Échec de synchronisation : ${err?.message || "réseau indisponible"}`, "error");
      }
      // Stratégie de reprise automatique douce (15s)
      if (!retryTimer) {
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (navigator.onLine && getState().user) {
            syncAllData({ showSuccessToast: false });
          }
        }, 15_000);
      }
    } finally {
      syncPromise = null;
      renderShellAndCurrentView();
    }
  })();

  return syncPromise;
}

async function bootstrapSession() {
  const cfg = getConfig();
  const root = getRoot();
  if (!cfg.hasSupabase) {
    renderSetupConfigView(root, bootstrapSession);
    return;
  }

  let supabase;
  try {
    supabase = await getSupabase();
  } catch (err) {
    root.innerHTML = `
      <div class="app-boot" style="padding:1.5rem;text-align:center;">
        <img src="./assets/icons/icon-128.png" class="app-boot__logo" alt="Gestion Pro" />
        <h2>Connexion impossible</h2>
        <p style="max-width:420px;">Impossible de charger le client Supabase. Vérifiez votre connexion Internet puis rechargez la page.</p>
        <button type="button" class="btn btn--teal" onclick="location.reload()">Réessayer</button>
      </div>`;
    return;
  }

  const { data } = await supabase.auth.getSession();
  const session = data?.session || null;

  if (!session?.user) {
    renderAuthView(root, authMode, {
      onModeChange: handleAuthMode,
      onAuthenticated: bootstrapSession,
    });
    return;
  }

  setState({ user: session.user });
  renderShellAndCurrentView();
  await syncAllData({ showSuccessToast: false });

  // Écoute les changements de session sans empiler plusieurs abonnements
  if (authSubscription?.unsubscribe) {
    authSubscription.unsubscribe();
  }
  const { data: listenerData } = supabase.auth.onAuthStateChange(async (event, newSession) => {
    if (event === "PASSWORD_RECOVERY") {
      window.location.hash = "#/reset-password";
      renderShellAndCurrentView();
      return;
    }
    if (event === "SIGNED_OUT") {
      resetState();
      renderAuthView(getRoot(), "login", {
        onModeChange: handleAuthMode,
        onAuthenticated: bootstrapSession,
      });
      return;
    }
    if (event === "TOKEN_REFRESHED" && newSession?.user) {
      setState({ user: newSession.user });
    }
  });
  authSubscription = listenerData?.subscription || null;
}

function initNetworkListeners() {
  window.addEventListener("online", () => {
    if (getState().user) {
      showToast("Connexion rétablie — synchronisation en cours…", "info", 2800);
      syncAllData({ showSuccessToast: false });
    }
  });

  window.addEventListener("offline", () => {
    if (getState().user) {
      setState({ syncStatus: "offline", isOfflineSnapshot: true });
      renderShellAndCurrentView();
    }
  });

  window.addEventListener("hashchange", () => {
    if (getState().user) {
      renderShellAndCurrentView();
    }
  });

  // Resynchronise automatiquement quand l'utilisateur revient sur l'application (multi-appareils)
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && getState().user && navigator.onLine) {
      syncAllData({ showSuccessToast: false });
    }
  });
}

initPwa();
initNetworkListeners();
bootstrapSession();
