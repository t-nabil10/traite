/**
 * Vue « Paramètres & PWA » — Profil, devise, fuseau horaire, guide d'installation
 * Android/iOS, configuration Firebase Web publique, synchronisation et déconnexion.
 */

import { clearRuntimeConfig, getConfig, saveRuntimeConfig } from "../config.js";
import { getState, getUserCurrency, getUserTimezone } from "../store.js";
import { updateProfile } from "../services/profile.service.js";
import { renderInstallGuideHtml } from "../components/install-banner.js";
import { triggerAndroidInstall } from "../services/pwa.service.js";
import { formatDateTimeFr } from "../utils/dates.js";
import { confirmDialog, escapeHtml, showToast } from "../utils/dom.js";
import { icon } from "../utils/icons.js";
import { SUPPORTED_CURRENCIES } from "../utils/money.js";

const COMMON_TIMEZONES = [
  "Africa/Casablanca",
  "Europe/Paris",
  "Africa/Tunis",
  "Africa/Algiers",
  "Africa/Dakar",
  "America/Montreal",
  "UTC",
];

export function renderSettingsView(container, { onRefresh, onLogout } = {}) {
  const state = getState();
  const cfg = getConfig();
  const profile = state.profile || {};
  const currency = getUserCurrency();
  const tz = getUserTimezone();

  container.innerHTML = `
    <div class="page-container animate-fade-up">
      <div class="page-header">
        <div class="page-header__copy">
          <h1>Paramètres &amp; PWA</h1>
          <p class="page-header__subtitle">
            Profil personnel, devise, installation mobile et diagnostic de synchronisation
          </p>
        </div>
        <div class="page-header__actions">
          <button type="button" class="btn btn--danger-soft" id="settings-logout-btn">
            ${icon("logout", 16)} Déconnexion
          </button>
        </div>
      </div>

      <section class="grid-2">
        <!-- Profil -->
        <div class="card">
          <div class="card__header">
            <h2 class="card__title">${icon("settings", 18)}<span>Profil &amp; préférences</span></h2>
          </div>
          <form id="profile-form" class="form-grid">
            <div class="field">
              <label class="field__label" for="prof-email">Adresse e-mail</label>
              <input id="prof-email" class="input" type="email" value="${escapeHtml(state.user?.email || "")}" disabled />
            </div>
            <div class="field">
              <label class="field__label" for="prof-name">Nom complet</label>
              <input id="prof-name" class="input" type="text" value="${escapeHtml(profile.full_name || "")}" placeholder="Votre nom" />
            </div>
            <div class="form-grid form-grid--2">
              <div class="field">
                <label class="field__label" for="prof-currency">Devise d'affichage</label>
                <select id="prof-currency" class="select">
                  ${SUPPORTED_CURRENCIES.map(
                    (c) => `<option value="${c.code}" ${currency === c.code ? "selected" : ""}>${escapeHtml(c.label)}</option>`,
                  ).join("")}
                </select>
              </div>
              <div class="field">
                <label class="field__label" for="prof-tz">Fuseau horaire</label>
                <select id="prof-tz" class="select">
                  ${COMMON_TIMEZONES.map(
                    (z) => `<option value="${z}" ${tz === z ? "selected" : ""}>${z}</option>`,
                  ).join("")}
                </select>
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;">
              <button type="submit" class="btn btn--primary" id="prof-save-btn">
                ${icon("check", 16)} Enregistrer
              </button>
            </div>
          </form>
        </div>

        <!-- Synchronisation & sécurité -->
        <div class="card">
          <div class="card__header">
            <h2 class="card__title">${icon("shield", 18)}<span>Synchronisation &amp; sécurité</span></h2>
          </div>
          <div class="item-list">
            <div class="item-row">
              <span class="text-sm text-secondary">Base principale</span>
              <span class="text-sm fw-600 text-navy">Supabase PostgreSQL (RLS)</span>
            </div>
            <div class="item-row">
              <span class="text-sm text-secondary">Dernière synchronisation</span>
              <span class="text-sm fw-600 text-navy">${formatDateTimeFr(state.lastSyncedAt)}</span>
            </div>
            <div class="item-row">
              <span class="text-sm text-secondary">État réseau</span>
              <span class="text-sm fw-600 ${navigator.onLine ? "text-success" : "text-warning"}">${navigator.onLine ? "En ligne" : "Hors ligne"}</span>
            </div>
            <div class="item-row">
              <span class="text-sm text-secondary">Configuration FCM</span>
              <span class="text-sm fw-600 ${cfg.hasFirebase ? "text-success" : "text-warning"}">${cfg.hasFirebase ? "Configurée" : "À renseigner"}</span>
            </div>
          </div>
          <div class="mt-4" style="display:flex;flex-wrap:wrap;gap:0.5rem;">
            <button type="button" class="btn btn--teal btn--sm" data-action="sync-now">
              ${icon("refresh", 15)} Synchroniser maintenant
            </button>
            ${
              cfg.hasOverride
                ? `<button type="button" class="btn btn--secondary btn--sm" id="reset-runtime-cfg">Réinitialiser config locale</button>`
                : ""
            }
          </div>
        </div>
      </section>

      <!-- Installation PWA -->
      <div class="card">
        <div class="card__header">
          <div>
            <h2 class="card__title">${icon("smartphone", 18)}<span>Installer sur Android et iOS (PWA)</span></h2>
            <p class="card__subtitle">Expérience plein écran standalone avec consultation hors ligne des données synchronisées</p>
          </div>
        </div>
        ${renderInstallGuideHtml()}
      </div>

      <!-- Configuration Firebase Web publique -->
      <div class="card">
        <div class="card__header">
          <div>
            <h2 class="card__title">${icon("bell", 18)}<span>Configuration Firebase Web (FCM publique)</span></h2>
            <p class="card__subtitle">Clés publiques côté client uniquement. La clé privée Service Account reste exclusivement dans Supabase Secrets.</p>
          </div>
        </div>
        <form id="fb-cfg-form" class="form-grid form-grid--2">
          <div class="field">
            <label class="field__label" for="fb-apikey">apiKey</label>
            <input id="fb-apikey" class="input" type="text" value="${escapeHtml(cfg.firebase.apiKey)}" placeholder="AIzaSy..." />
          </div>
          <div class="field">
            <label class="field__label" for="fb-project">projectId</label>
            <input id="fb-project" class="input" type="text" value="${escapeHtml(cfg.firebase.projectId)}" placeholder="mon-projet-firebase" />
          </div>
          <div class="field">
            <label class="field__label" for="fb-sender">messagingSenderId</label>
            <input id="fb-sender" class="input" type="text" value="${escapeHtml(cfg.firebase.messagingSenderId)}" placeholder="1234567890" />
          </div>
          <div class="field">
            <label class="field__label" for="fb-appid">appId</label>
            <input id="fb-appid" class="input" type="text" value="${escapeHtml(cfg.firebase.appId)}" placeholder="1:1234567890:web:..." />
          </div>
          <div class="field" style="grid-column:1 / -1;">
            <label class="field__label" for="fb-vapid">Clé VAPID Web Push (certificat public)</label>
            <input id="fb-vapid" class="input" type="text" value="${escapeHtml(cfg.firebase.vapidKey)}" placeholder="BEl62i..." />
          </div>
          <div style="grid-column:1 / -1;display:flex;justify-content:flex-end;">
            <button type="submit" class="btn btn--primary">Enregistrer la configuration Firebase</button>
          </div>
        </form>
      </div>
    </div>
  `;

  container.querySelector("#profile-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = container.querySelector("#prof-save-btn");
    btn.disabled = true;
    try {
      await updateProfile({
        full_name: container.querySelector("#prof-name").value.trim(),
        currency: container.querySelector("#prof-currency").value,
        timezone: container.querySelector("#prof-tz").value,
      });
      showToast("Profil mis à jour.", "success");
      if (onRefresh) await onRefresh();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  container.querySelector("#fb-cfg-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    saveRuntimeConfig({
      firebase: {
        apiKey: container.querySelector("#fb-apikey").value.trim(),
        projectId: container.querySelector("#fb-project").value.trim(),
        messagingSenderId: container.querySelector("#fb-sender").value.trim(),
        appId: container.querySelector("#fb-appid").value.trim(),
        vapidKey: container.querySelector("#fb-vapid").value.trim(),
        authDomain: `${container.querySelector("#fb-project").value.trim()}.firebaseapp.com`,
      },
    });
    showToast("Configuration Firebase publique enregistrée sur cet appareil.", "success");
    renderSettingsView(container, { onRefresh, onLogout });
  });

  container.querySelector("#pwa-install-native-btn")?.addEventListener("click", async () => {
    const res = await triggerAndroidInstall(getState().deferredInstallPrompt);
    if (res.outcome === "accepted") {
      showToast("Installation lancée !", "success");
    }
  });

  container.querySelector("#reset-runtime-cfg")?.addEventListener("click", async () => {
    const ok = await confirmDialog({
      title: "Réinitialiser la configuration locale ?",
      message: "Cela efface uniquement les clés saisies dans ce navigateur et revient à config/config.js.",
      confirmLabel: "Réinitialiser",
      danger: true,
    });
    if (!ok) return;
    clearRuntimeConfig();
    window.location.reload();
  });

  container.querySelector("#settings-logout-btn")?.addEventListener("click", () => {
    if (onLogout) onLogout();
  });
}
