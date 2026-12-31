/**
 * Navigation principale : Sidebar Desktop Navy + Header mobile + Barre basse mobile.
 */

import { getBadgeCounts, getState } from "../store.js";
import { escapeHtml } from "../utils/dom.js";
import { icon } from "../utils/icons.js";

const PRIMARY_NAV = [
  { id: "dashboard", label: "Tableau de bord", shortLabel: "Accueil", icon: "dashboard" },
  { id: "traites", label: "Mes traites", shortLabel: "Traites", icon: "layers" },
  { id: "paiements", label: "Paiements", shortLabel: "Paiements", icon: "wallet", badge: true },
  { id: "stats", label: "Statistiques", shortLabel: "Stats", icon: "chart" },
  { id: "notifications", label: "Notifications", shortLabel: "Rappels", icon: "bell" },
];

export function renderSidebar(currentRoute) {
  const state = getState();
  const { alertCount } = getBadgeCounts();
  const user = state.user;
  const fullName = state.profile?.full_name || user?.email?.split("@")[0] || "Utilisateur";
  const initials = fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("") || "U";

  let syncLabel = "Synchronisé";
  let dotClass = "status-dot";
  if (state.syncStatus === "syncing") {
    syncLabel = "Synchronisation…";
    dotClass = "status-dot status-dot--syncing";
  } else if (state.syncStatus === "offline" || state.isOfflineSnapshot) {
    syncLabel = "Hors ligne (lecture)";
    dotClass = "status-dot status-dot--offline";
  } else if (state.syncStatus === "error") {
    syncLabel = "Erreur réseau";
    dotClass = "status-dot status-dot--error";
  }

  return `
    <aside class="sidebar" aria-label="Navigation principale">
      <div class="sidebar__brand">
        <img src="./assets/icons/icon-96.png" alt="Gestion Pro" />
        <div>
          <div class="sidebar__brand-title">Gestion Pro</div>
          <div class="sidebar__brand-sub">Traites &amp; Échéances</div>
        </div>
      </div>

      <nav class="sidebar__nav">
        <div class="sidebar__section-label">Gestion</div>
        ${PRIMARY_NAV.map(
          (item) => `
          <a href="#/${item.id}" class="sidebar__link ${currentRoute === item.id ? "is-active" : ""}">
            ${icon(item.icon, 19)}
            <span>${escapeHtml(item.label)}</span>
            ${
              item.badge && alertCount > 0
                ? `<span class="sidebar__pill" aria-label="${alertCount} échéances urgentes">${alertCount}</span>`
                : ""
            }
          </a>
        `,
        ).join("")}

        <div class="sidebar__section-label mt-3">Compte</div>
        <a href="#/settings" class="sidebar__link ${currentRoute === "settings" ? "is-active" : ""}">
          ${icon("settings", 19)}
          <span>Paramètres &amp; PWA</span>
        </a>
      </nav>

      <div class="sidebar__footer">
        <button type="button" class="sidebar__sync" data-action="sync-now" title="Forcer la synchronisation avec Supabase">
          <span class="${dotClass}"></span>
          <span style="flex:1;text-align:left;">${escapeHtml(syncLabel)}</span>
          ${icon("refresh", 14)}
        </button>

        <div class="sidebar__user">
          <div class="sidebar__avatar">${escapeHtml(initials)}</div>
          <div class="sidebar__user-meta">
            <div class="sidebar__user-name truncate">${escapeHtml(fullName)}</div>
            <div class="sidebar__user-email truncate">${escapeHtml(user?.email || "")}</div>
          </div>
          <button type="button" class="btn btn--ghost btn--icon" data-action="logout" title="Se déconnecter" style="color:rgba(241,245,249,0.75);">
            ${icon("logout", 17)}
          </button>
        </div>
      </div>
    </aside>
  `;
}

export function renderMobileHeader() {
  const state = getState();
  const syncIcon =
    state.syncStatus === "offline" || state.isOfflineSnapshot
      ? icon("wifiOff", 17)
      : icon("refresh", 17);

  return `
    <header class="mobile-header">
      <a href="#/dashboard" class="mobile-brand">
        <img src="./assets/icons/icon-96.png" alt="Gestion Pro" />
        <div class="mobile-brand__text">
          <span class="mobile-brand__title truncate">Gestion Pro</span>
          <span class="mobile-brand__sub truncate">Traites &amp; Échéances</span>
        </div>
      </a>
      <div class="mobile-header__actions">
        <button type="button" class="btn btn--ghost btn--icon" data-action="sync-now" aria-label="Synchroniser" title="Synchroniser">
          ${syncIcon}
        </button>
        <a href="#/settings" class="btn btn--ghost btn--icon" aria-label="Paramètres" title="Paramètres">
          ${icon("settings", 19)}
        </a>
      </div>
    </header>
  `;
}

export function renderMobileNav(currentRoute) {
  const { alertCount } = getBadgeCounts();
  return `
    <nav class="mobile-nav" aria-label="Navigation mobile">
      ${PRIMARY_NAV.map(
        (item) => `
        <a href="#/${item.id}" class="mobile-nav__item ${currentRoute === item.id ? "is-active" : ""}">
          ${icon(item.icon, 21)}
          <span>${escapeHtml(item.shortLabel)}</span>
          ${item.badge && alertCount > 0 ? `<span class="nav-badge">${alertCount > 99 ? "99+" : alertCount}</span>` : ""}
        </a>
      `,
      ).join("")}
    </nav>
  `;
}
