/**
 * Vue « Paramètres des notifications »
 * Contrôle complet global ET individuel par traite, gestion des tokens FCM,
 * test réel via Edge Function `send-reminders`, journal des envois.
 */

import { getConfig } from "../config.js";
import { getGlobalNotifSetting, getState, getTraiteNotifSetting, getUserTimezone } from "../store.js";
import {
  deleteTraiteNotificationOverride,
  getDefaultDeviceLabel,
  isIosSafariNotStandalone,
  registerCurrentDeviceForPush,
  removeDevice,
  saveGlobalNotificationSettings,
  saveTraiteNotificationSettings,
  sendTestPushNotification,
  toggleDeviceActive,
} from "../services/notifications.service.js";
import { toggleTraiteNotifications } from "../services/traites.service.js";
import { formatDateTimeFr } from "../utils/dates.js";
import { badge, confirmDialog, escapeHtml, openModal, showToast } from "../utils/dom.js";
import { icon } from "../utils/icons.js";

const PRESET_DAYS = [1, 2, 3, 5, 7, 14];

function renderRuleEditorHtml(prefix, setting) {
  const days = Array.isArray(setting?.days_before) ? setting.days_before : [3, 1];
  const time = (setting?.reminder_time || "09:00").slice(0, 5);
  return `
    <div class="form-grid">
      <label class="switch">
        <input type="checkbox" id="${prefix}-enabled" ${setting?.enabled !== false ? "checked" : ""} />
        <span class="switch__track"></span>
        <span class="fw-600 text-navy text-sm">Activer les notifications</span>
      </label>

      <div class="field">
        <span class="field__label">Rappels avant l'échéance (plusieurs choix possibles)</span>
        <div class="chip-group" id="${prefix}-chips">
          ${PRESET_DAYS.map(
            (d) => `
            <button type="button" class="chip ${days.includes(d) ? "is-selected" : ""}" data-day-chip="${d}">
              J-${d}
            </button>`,
          ).join("")}
          ${days
            .filter((d) => !PRESET_DAYS.includes(d))
            .map(
              (d) => `
              <button type="button" class="chip is-selected" data-day-chip="${d}">
                J-${d} <span class="chip__remove" aria-hidden="true">×</span>
              </button>`,
            )
            .join("")}
        </div>
        <div style="display:flex;gap:0.5rem;margin-top:0.5rem;max-width:260px;">
          <input type="number" min="1" max="90" class="input tabular" id="${prefix}-custom-day" placeholder="Autre nb jours" />
          <button type="button" class="btn btn--secondary btn--sm" id="${prefix}-add-day">Ajouter</button>
        </div>
      </div>

      <div class="form-grid form-grid--2">
        <div class="field">
          <label class="field__label" for="${prefix}-time">Heure exacte d'envoi</label>
          <input id="${prefix}-time" type="time" class="input tabular" value="${escapeHtml(time)}" />
        </div>
        <div class="field" style="justify-content:center;gap:0.65rem;">
          <label class="switch">
            <input type="checkbox" id="${prefix}-due-day" ${setting?.remind_on_due_day !== false ? "checked" : ""} />
            <span class="switch__track"></span>
            <span class="text-sm text-navy">Rappel le jour de l'échéance (Jour J)</span>
          </label>
          <label class="switch">
            <input type="checkbox" id="${prefix}-repeat" ${setting?.repeat_daily_when_unpaid ? "checked" : ""} />
            <span class="switch__track"></span>
            <span class="text-sm text-navy">Répétition quotidienne tant que non payée</span>
          </label>
        </div>
      </div>

      <div class="alert alert--teal">
        ${icon("shield", 16)}
        <span><strong>Arrêt automatique activé :</strong> dès qu'un paiement est enregistré pour une échéance, tous ses rappels s'arrêtent immédiatement.</span>
      </div>
    </div>
  `;
}

function wireRuleEditor(root, prefix, initialDays) {
  const selectedDays = new Set(Array.isArray(initialDays) ? initialDays : [3, 1]);
  const chipsContainer = root.querySelector(`#${prefix}-chips`);

  chipsContainer?.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-day-chip]");
    if (!chip) return;
    const d = Number(chip.dataset.dayChip);
    if (selectedDays.has(d)) {
      selectedDays.delete(d);
      chip.classList.remove("is-selected");
      if (!PRESET_DAYS.includes(d)) chip.remove();
    } else {
      selectedDays.add(d);
      chip.classList.add("is-selected");
    }
  });

  root.querySelector(`#${prefix}-add-day`)?.addEventListener("click", () => {
    const input = root.querySelector(`#${prefix}-custom-day`);
    const d = Number(input?.value);
    if (!Number.isInteger(d) || d < 1 || d > 90) {
      showToast("Saisissez un nombre entier entre 1 et 90 jours.", "warning");
      return;
    }
    if (selectedDays.has(d)) {
      input.value = "";
      return;
    }
    selectedDays.add(d);
    const existing = chipsContainer?.querySelector(`[data-day-chip="${d}"]`);
    if (existing) {
      existing.classList.add("is-selected");
    } else {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip is-selected";
      btn.dataset.dayChip = String(d);
      btn.innerHTML = `J-${d} <span class="chip__remove" aria-hidden="true">×</span>`;
      chipsContainer?.appendChild(btn);
    }
    input.value = "";
  });

  return () => ({
    enabled: Boolean(root.querySelector(`#${prefix}-enabled`)?.checked),
    days_before: [...selectedDays].sort((a, b) => b - a),
    reminder_time: root.querySelector(`#${prefix}-time`)?.value || "09:00",
    remind_on_due_day: Boolean(root.querySelector(`#${prefix}-due-day`)?.checked),
    repeat_daily_when_unpaid: Boolean(root.querySelector(`#${prefix}-repeat`)?.checked),
    stop_on_paid: true,
    timezone: getUserTimezone(),
  });
}

function summarizeRule(rule) {
  const tags = [];
  if (!rule || !rule.enabled) {
    return [`<span class="badge badge--cancelled">Désactivé</span>`];
  }
  const days = Array.isArray(rule.days_before) ? rule.days_before : [];
  if (days.length > 0) {
    tags.push(`<span class="badge badge--upcoming">Avant : ${days.map((d) => `J-${d}`).join(", ")}</span>`);
  }
  if (rule.remind_on_due_day) {
    tags.push(`<span class="badge badge--teal">Jour J</span>`);
  }
  tags.push(`<span class="badge badge--cancelled">À ${(rule.reminder_time || "09:00").slice(0, 5)}</span>`);
  if (rule.repeat_daily_when_unpaid) {
    tags.push(`<span class="badge badge--due">Répétition quotidienne si impayé</span>`);
  }
  return tags;
}

export function renderNotificationsView(container, { onRefresh } = {}) {
  const state = getState();
  const cfg = getConfig();
  const globalSetting = getGlobalNotifSetting() || {
    enabled: true,
    remind_on_due_day: true,
    reminder_time: "09:00",
    days_before: [3, 1],
    repeat_daily_when_unpaid: false,
    stop_on_paid: true,
  };

  const permission = "Notification" in window ? Notification.permission : "unsupported";
  const iosWarning = isIosSafariNotStandalone();

  container.innerHTML = `
    <div class="page-container animate-fade-up">
      <div class="page-header">
        <div class="page-header__copy">
          <h1>Paramètres des notifications</h1>
          <p class="page-header__subtitle">
            Rappels Push réels via Firebase Cloud Messaging + Supabase Edge Functions + Cron (même app fermée)
          </p>
        </div>
      </div>

      ${
        !cfg.hasFirebase
          ? `<div class="alert alert--warning">
              ${icon("alertTriangle", 18)}
              <div style="flex:1;">
                <strong>Firebase Cloud Messaging (FCM) non encore configuré.</strong>
                Les règles ci-dessous sont bien enregistrées dans Supabase, mais l'envoi réel de notifications push nécessite vos clés Firebase publiques (dans <code>config/config.js</code> ou <a href="#/settings">Paramètres</a>) ainsi que le déploiement de l'Edge Function <code>send-reminders</code> et du secret <code>FIREBASE_SERVICE_ACCOUNT_JSON</code>.
              </div>
            </div>`
          : ""
      }

      ${
        iosWarning
          ? `<div class="alert alert--info">
              ${icon("smartphone", 18)}
              <span><strong>Appareil iOS détecté :</strong> pour recevoir les notifications Push sur iPhone/iPad (iOS 16.4+), ajoutez d'abord l'application à l'écran d'accueil via Safari (Partager → Sur l'écran d'accueil), puis ouvrez-la depuis l'icône installée.</span>
            </div>`
          : ""
      }

      <!-- 1. Appareils connectés & test réel -->
      <div class="card">
        <div class="card__header">
          <div>
            <h2 class="card__title">${icon("smartphone", 18)}<span>Appareils autorisés (${state.notificationDevices.length})</span></h2>
            <p class="card__subtitle">
              Permission navigateur actuelle :
              <strong>${
                permission === "granted"
                  ? "Accordée"
                  : permission === "denied"
                  ? "Refusée"
                  : permission === "default"
                  ? "Non demandée"
                  : "Non supportée"
              }</strong>
            </p>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:0.5rem;">
            <button type="button" class="btn btn--teal btn--sm" id="notif-register-device">
              ${icon("bell", 15)} Activer sur cet appareil
            </button>
            <button type="button" class="btn btn--secondary btn--sm" id="notif-send-test" ${state.notificationDevices.filter((d) => d.is_active).length === 0 ? "disabled" : ""}>
              ${icon("send", 15)} Tester l'envoi réel
            </button>
          </div>
        </div>

        ${
          state.notificationDevices.length === 0
            ? `<p class="text-sm text-muted">Aucun appareil n'est encore enregistré pour recevoir des notifications push FCM.</p>`
            : `<div class="item-list">
                ${state.notificationDevices
                  .map(
                    (dev) => `
                  <div class="item-row">
                    <div class="item-row__info">
                      <div class="item-row__title">${escapeHtml(dev.device_label || dev.platform)} <span class="badge badge--cancelled">${escapeHtml(dev.platform)}</span></div>
                      <div class="item-row__meta">
                        <span>Dernière activité : ${formatDateTimeFr(dev.last_seen_at)}</span>
                        ${dev.is_active ? badge("active", "Actif") : badge("suspended", "Inactif")}
                      </div>
                    </div>
                    <div style="display:flex;align-items:center;gap:0.5rem;">
                      <label class="switch" title="Activer/désactiver cet appareil">
                        <input type="checkbox" data-dev-toggle="${dev.id}" ${dev.is_active ? "checked" : ""} />
                        <span class="switch__track"></span>
                      </label>
                      <button type="button" class="btn btn--danger-soft btn--sm" data-dev-remove="${dev.id}" aria-label="Supprimer cet appareil">
                        ${icon("trash", 14)}
                      </button>
                    </div>
                  </div>`,
                  )
                  .join("")}
              </div>`
        }
      </div>

      <!-- 2. Règle globale par défaut -->
      <div class="card">
        <div class="card__header">
          <div>
            <h2 class="card__title">${icon("bell", 18)}<span>Règles globales par défaut</span></h2>
            <p class="card__subtitle">Appliquées à toutes les traites qui n'ont pas de règle personnalisée</p>
          </div>
        </div>
        ${renderRuleEditorHtml("glob", globalSetting)}
        <div class="mt-4" style="display:flex;justify-content:flex-end;">
          <button type="button" class="btn btn--primary" id="save-global-notif">
            ${icon("check", 16)} Enregistrer les paramètres globaux
          </button>
        </div>
      </div>

      <!-- 3. Règles individuelles par traite -->
      <div class="card">
        <div class="card__header">
          <div>
            <h2 class="card__title">${icon("layers", 18)}<span>Paramètres personnalisés par traite</span></h2>
            <p class="card__subtitle">Chaque traite peut avoir ses propres délais, heures et répétitions</p>
          </div>
        </div>

        ${
          state.traites.length === 0
            ? `<p class="text-sm text-muted">Ajoutez une traite pour personnaliser ses rappels individuellement.</p>`
            : `<div style="display:flex;flex-direction:column;gap:0.75rem;">
                ${state.traites
                  .map((t) => {
                    const override = getTraiteNotifSetting(t.id);
                    const eff = override || globalSetting;
                    return `
                    <div class="notif-rule-card">
                      <div class="notif-rule-card__head">
                        <div>
                          <div class="fw-700 text-navy">${escapeHtml(t.name)}</div>
                          <div class="text-xs text-muted">
                            ${override ? "Règle personnalisée" : "Utilise la règle globale"}
                            · ${badge(t.status)}
                          </div>
                        </div>
                        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.5rem;">
                          <label class="switch" title="Activer/désactiver les notifications pour cette traite">
                            <input type="checkbox" data-tr-notif-toggle="${t.id}" ${t.notifications_enabled ? "checked" : ""} />
                            <span class="switch__track"></span>
                          </label>
                          <button type="button" class="btn btn--secondary btn--sm" data-customize-traite="${t.id}">
                            ${icon("edit", 14)} Personnaliser
                          </button>
                          ${
                            override
                              ? `<button type="button" class="btn btn--ghost btn--sm" data-reset-traite="${t.id}">Réinitialiser</button>`
                              : ""
                          }
                        </div>
                      </div>
                      <div class="notif-summary-tags">
                        ${
                          t.notifications_enabled
                            ? summarizeRule(eff).join("")
                            : `<span class="badge badge--cancelled">Rappels coupés pour cette traite</span>`
                        }
                      </div>
                    </div>`;
                  })
                  .join("")}
              </div>`
        }
      </div>

      <!-- 4. Journal des envois -->
      <div class="card">
        <div class="card__header">
          <div>
            <h2 class="card__title">${icon("history", 18)}<span>Journal des notifications (${state.notificationLogs.length})</span></h2>
            <p class="card__subtitle">Traçabilité des envois réels, erreurs FCM et protections anti-doublon</p>
          </div>
        </div>
        ${
          state.notificationLogs.length === 0
            ? `<p class="text-sm text-muted">Aucune notification envoyée pour le moment.</p>`
            : `<div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Type</th>
                      <th>Titre</th>
                      <th>Statut</th>
                      <th>Détail / Erreur</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${state.notificationLogs
                      .map(
                        (log) => `
                      <tr>
                        <td class="tabular text-xs">${formatDateTimeFr(log.sent_at || log.created_at)}</td>
                        <td>${badge(log.reminder_type)}</td>
                        <td class="fw-600 text-navy text-sm">${escapeHtml(log.title || "—")}</td>
                        <td>${badge(log.status)}</td>
                        <td class="text-xs text-muted">${escapeHtml(log.error_message || "OK")}</td>
                      </tr>`,
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>`
        }
      </div>
    </div>
  `;

  const readGlobalRule = wireRuleEditor(container, "glob", globalSetting.days_before);

  container.querySelector("#save-global-notif")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await saveGlobalNotificationSettings(readGlobalRule());
      showToast("Paramètres globaux de notification enregistrés.", "success");
      if (onRefresh) await onRefresh();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });

  container.querySelector("#notif-register-device")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await registerCurrentDeviceForPush(getDefaultDeviceLabel());
      showToast("Appareil enregistré auprès de Firebase Cloud Messaging !", "success");
      if (onRefresh) await onRefresh();
    } catch (err) {
      showToast(err.message, "error", 7000);
    } finally {
      btn.disabled = false;
    }
  });

  container.querySelector("#notif-send-test")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const res = await sendTestPushNotification();
      showToast(`Notification de test envoyée (${res.sent} réussie(s), ${res.failed} échec(s)).`, "success", 6000);
      if (onRefresh) await onRefresh();
    } catch (err) {
      showToast(err.message, "error", 7500);
    } finally {
      btn.disabled = false;
    }
  });

  container.querySelectorAll("[data-dev-toggle]").forEach((input) => {
    input.addEventListener("change", async () => {
      try {
        await toggleDeviceActive(input.dataset.devToggle, input.checked);
        showToast(input.checked ? "Appareil activé." : "Appareil désactivé.", "info");
        if (onRefresh) await onRefresh();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  container.querySelectorAll("[data-dev-remove]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const ok = await confirmDialog({
        title: "Supprimer cet appareil ?",
        message: "Cet appareil ne recevra plus aucune notification push.",
        confirmLabel: "Supprimer",
        danger: true,
      });
      if (!ok) return;
      try {
        await removeDevice(btn.dataset.devRemove);
        showToast("Appareil retiré.", "info");
        if (onRefresh) await onRefresh();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  container.querySelectorAll("[data-tr-notif-toggle]").forEach((input) => {
    input.addEventListener("change", async () => {
      try {
        await toggleTraiteNotifications(input.dataset.trNotifToggle, input.checked);
        showToast(input.checked ? "Rappels réactivés pour cette traite." : "Rappels coupés pour cette traite.", "info");
        if (onRefresh) await onRefresh();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  container.querySelectorAll("[data-reset-traite]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await deleteTraiteNotificationOverride(btn.dataset.resetTraite);
        showToast("La traite utilise désormais la règle globale.", "info");
        if (onRefresh) await onRefresh();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  container.querySelectorAll("[data-customize-traite]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const traite = state.traites.find((x) => x.id === btn.dataset.customizeTraite);
      if (!traite) return;
      const existing = getTraiteNotifSetting(traite.id) || globalSetting;
      let readRule;
      openModal({
        title: `Rappels : ${traite.name}`,
        bodyHtml: renderRuleEditorHtml("trnotif", existing),
        footerHtml: `
          <button type="button" class="btn btn--secondary" data-close-modal>Annuler</button>
          <button type="button" class="btn btn--teal" id="save-tr-notif-btn">${icon("check", 16)} Enregistrer</button>
        `,
        onMount(overlay, close) {
          readRule = wireRuleEditor(overlay, "trnotif", existing.days_before);
          overlay.querySelector("#save-tr-notif-btn")?.addEventListener("click", async (e2) => {
            const b = e2.currentTarget;
            b.disabled = true;
            try {
              await saveTraiteNotificationSettings(traite.id, readRule());
              showToast(`Règles personnalisées enregistrées pour « ${traite.name} ».`, "success");
              close();
              if (onRefresh) await onRefresh();
            } catch (err) {
              showToast(err.message, "error");
            } finally {
              b.disabled = false;
            }
          });
        },
      });
    });
  });
}
