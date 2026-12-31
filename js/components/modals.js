/**
 * Modales et Drawers métier :
 * - Ajout / Modification d'une traite
 * - Enregistrement d'un paiement
 * - Correction d'un paiement avec aperçu du journal d'audit
 * - Détails d'une traite (échéances + historique permanent des paiements)
 */

import { getState, getUserCurrency, getUserTimezone } from "../store.js";
import { createTraite, updateTraite } from "../services/traites.service.js";
import { cancelEcheance, restoreEcheance } from "../services/echeances.service.js";
import { cancelPaiement, recordPaiement, updatePaiement } from "../services/paiements.service.js";
import {
  badge,
  confirmDialog,
  escapeHtml,
  openDrawer,
  openModal,
  showToast,
  statusLabelFr,
} from "../utils/dom.js";
import {
  formatDateFr,
  formatDateShortFr,
  formatDateTimeFr,
  getTodayIso,
} from "../utils/dates.js";
import { formatMoney, sumAmounts } from "../utils/money.js";
import { validatePaiementInput, validateTraiteInput } from "../utils/validators.js";
import { icon } from "../utils/icons.js";

/**
 * Ouvre la modale de création ou d'édition d'une traite.
 */
export function openTraiteModal(existing = null, onSaved = null) {
  const isEdit = Boolean(existing);
  const currency = getUserCurrency();
  const todayIso = getTodayIso(getUserTimezone());
  const defaultDay = Number(todayIso.slice(8, 10));

  const bodyHtml = `
    <form id="traite-form" novalidate class="form-grid">
      <div class="field">
        <label class="field__label" for="tr-name">Nom de la traite <span class="req">*</span></label>
        <input id="tr-name" name="name" class="input" type="text" maxlength="140" required
          placeholder="Ex. Crédit immobilier, Leasing auto, Abonnement..." value="${escapeHtml(existing?.name || "")}" />
        <span class="field__error" data-err="name" hidden></span>
      </div>

      <div class="form-grid form-grid--2">
        <div class="field">
          <label class="field__label" for="tr-beneficiary">Organisme ou bénéficiaire</label>
          <input id="tr-beneficiary" name="beneficiary" class="input" type="text" maxlength="140"
            placeholder="Ex. Banque, Société, Propriétaire..." value="${escapeHtml(existing?.beneficiary || "")}" />
        </div>
        <div class="field">
          <label class="field__label" for="tr-amount">Montant mensuel (${escapeHtml(currency)}) <span class="req">*</span></label>
          <input id="tr-amount" name="monthly_amount" class="input tabular" type="number" step="0.01" min="0.01" required
            placeholder="0.00" value="${escapeHtml(existing?.monthly_amount ?? "")}" />
          <span class="field__error" data-err="monthly_amount" hidden></span>
        </div>
      </div>

      <div class="form-grid form-grid--2">
        <div class="field">
          <label class="field__label" for="tr-first-date">Date de première échéance <span class="req">*</span></label>
          <input id="tr-first-date" name="first_due_date" class="input tabular" type="date" required
            value="${escapeHtml(existing?.first_due_date || todayIso)}" />
          <span class="field__error" data-err="first_due_date" hidden></span>
        </div>
        <div class="field">
          <label class="field__label" for="tr-day">Jour de paiement mensuel (1–31) <span class="req">*</span></label>
          <input id="tr-day" name="payment_day" class="input tabular" type="number" min="1" max="31" required
            value="${escapeHtml(existing?.payment_day ?? defaultDay)}" />
          <span class="field__hint">Ajusté automatiquement pour les mois de 28, 29 ou 30 jours.</span>
          <span class="field__error" data-err="payment_day" hidden></span>
        </div>
      </div>

      <div class="form-grid form-grid--2">
        <div class="field">
          <label class="field__label" for="tr-count">Nombre total d'échéances <span class="text-muted fw-500">(facultatif)</span></label>
          <input id="tr-count" name="total_installments" class="input tabular" type="number" min="1" max="1200"
            placeholder="Illimité si vide" value="${escapeHtml(existing?.total_installments ?? "")}" />
          <span class="field__error" data-err="total_installments" hidden></span>
        </div>
        <div class="field">
          <label class="field__label" for="tr-end">Date de fin <span class="text-muted fw-500">(facultatif)</span></label>
          <input id="tr-end" name="end_date" class="input tabular" type="date"
            value="${escapeHtml(existing?.end_date || "")}" />
          <span class="field__error" data-err="end_date" hidden></span>
        </div>
      </div>

      <div class="form-grid form-grid--2">
        <div class="field">
          <label class="field__label" for="tr-commitment">Montant total engagé <span class="text-muted fw-500">(facultatif)</span></label>
          <input id="tr-commitment" name="total_commitment_amount" class="input tabular" type="number" step="0.01" min="0"
            placeholder="0.00" value="${escapeHtml(existing?.total_commitment_amount ?? "")}" />
          <span class="field__error" data-err="total_commitment_amount" hidden></span>
        </div>
        <div class="field">
          <label class="field__label" for="tr-status">Statut</label>
          <select id="tr-status" name="status" class="select">
            <option value="active" ${(!existing || existing.status === "active") ? "selected" : ""}>Active</option>
            <option value="suspended" ${existing?.status === "suspended" ? "selected" : ""}>Suspendue</option>
            <option value="completed" ${existing?.status === "completed" ? "selected" : ""}>Terminée</option>
          </select>
        </div>
      </div>

      <div class="field">
        <label class="field__label" for="tr-desc">Description <span class="text-muted fw-500">(facultatif)</span></label>
        <textarea id="tr-desc" name="description" class="textarea" placeholder="Notes, numéro de dossier, référence contrat...">${escapeHtml(existing?.description || "")}</textarea>
      </div>

      <label class="switch">
        <input type="checkbox" id="tr-notif" ${existing?.notifications_enabled !== false ? "checked" : ""} />
        <span class="switch__track"></span>
        <span class="text-sm fw-600 text-navy">Activer les rappels pour cette traite</span>
      </label>

      ${
        isEdit
          ? `
          <label class="switch">
            <input type="checkbox" id="tr-update-future" checked />
            <span class="switch__track"></span>
            <span class="text-sm text-secondary">Mettre à jour le montant des échéances futures <strong>non payées</strong></span>
          </label>
          <div class="alert alert--info">
            ${icon("shield", 17)}
            <span>Les paiements déjà enregistrés et les échéances passées payées restent strictement intacts.</span>
          </div>`
          : ""
      }
    </form>
  `;

  const footerHtml = `
    <button type="button" class="btn btn--secondary" data-close-modal>Annuler</button>
    <button type="submit" form="traite-form" class="btn btn--teal" id="tr-save-btn">
      ${icon("check", 17)}
      <span>${isEdit ? "Enregistrer les modifications" : "Créer la traite"}</span>
    </button>
  `;

  openModal({
    title: isEdit ? "Modifier la traite" : "Nouvelle traite",
    bodyHtml,
    footerHtml,
    size: "lg",
    onMount(overlay, close) {
      const form = overlay.querySelector("#traite-form");
      const firstDateInput = overlay.querySelector("#tr-first-date");
      const dayInput = overlay.querySelector("#tr-day");
      let dayManuallyEdited = isEdit;

      dayInput?.addEventListener("input", () => { dayManuallyEdited = true; });
      firstDateInput?.addEventListener("change", () => {
        if (!dayManuallyEdited && firstDateInput.value) {
          dayInput.value = Number(firstDateInput.value.slice(8, 10));
        }
      });

      form?.addEventListener("submit", async (e) => {
        e.preventDefault();
        overlay.querySelectorAll("[data-err]").forEach((el) => {
          el.hidden = true;
          el.textContent = "";
        });

        const payload = {
          name: form.name.value,
          beneficiary: form.beneficiary.value,
          monthly_amount: form.monthly_amount.value,
          first_due_date: form.first_due_date.value,
          payment_day: form.payment_day.value,
          total_installments: form.total_installments.value,
          end_date: form.end_date.value,
          total_commitment_amount: form.total_commitment_amount.value,
          status: form.status.value,
          description: form.description.value,
          notifications_enabled: overlay.querySelector("#tr-notif").checked,
        };

        const { valid, errors } = validateTraiteInput(payload);
        if (!valid) {
          for (const [k, msg] of Object.entries(errors)) {
            const errEl = overlay.querySelector(`[data-err="${k}"]`);
            if (errEl) {
              errEl.textContent = msg;
              errEl.hidden = false;
            }
          }
          return;
        }

        const btn = overlay.querySelector("#tr-save-btn");
        btn.disabled = true;
        try {
          if (isEdit) {
            const updateFuture = Boolean(overlay.querySelector("#tr-update-future")?.checked);
            await updateTraite(existing.id, payload, { updateUnpaidFutureAmount: updateFuture });
            showToast("Traite mise à jour avec succès.", "success");
          } else {
            await createTraite(payload);
            showToast("Traite enregistrée et échéances générées.", "success");
          }
          close();
          if (typeof onSaved === "function") await onSaved();
        } catch (err) {
          showToast(err.message || "Erreur lors de l'enregistrement.", "error");
        } finally {
          btn.disabled = false;
        }
      });
    },
  });
}

/**
 * Ouvre la modale d'enregistrement d'un paiement réel pour une échéance.
 */
export function openPayEcheanceModal(echeance, traite, onSaved = null) {
  const currency = getUserCurrency();
  const todayIso = getTodayIso(getUserTimezone());

  const bodyHtml = `
    <div class="alert alert--teal mb-4">
      ${icon("calendar", 17)}
      <div>
        <strong>${escapeHtml(traite?.name || "Traite")}</strong>
        ${traite?.beneficiary ? `<span class="text-sm"> · ${escapeHtml(traite.beneficiary)}</span>` : ""}
        <div class="text-xs mt-1">Échéance prévue le ${escapeHtml(formatDateFr(echeance.due_date))} · Montant prévu : <strong>${escapeHtml(formatMoney(echeance.expected_amount, currency))}</strong></div>
      </div>
    </div>

    <form id="pay-form" novalidate class="form-grid">
      <div class="form-grid form-grid--2">
        <div class="field">
          <label class="field__label" for="pay-date">Date réelle du paiement <span class="req">*</span></label>
          <input id="pay-date" name="paid_date" class="input tabular" type="date" required value="${todayIso}" />
          <span class="field__error" data-err="paid_date" hidden></span>
        </div>
        <div class="field">
          <label class="field__label" for="pay-amount">Montant réellement payé (${escapeHtml(currency)}) <span class="req">*</span></label>
          <input id="pay-amount" name="paid_amount" class="input tabular" type="number" step="0.01" min="0.01" required value="${escapeHtml(echeance.expected_amount)}" />
          <span class="field__error" data-err="paid_amount" hidden></span>
        </div>
      </div>
      <div class="field">
        <label class="field__label" for="pay-obs">Observation <span class="text-muted fw-500">(facultatif)</span></label>
        <textarea id="pay-obs" name="observation" class="textarea" placeholder="Mode de paiement, référence reçu, remarque..."></textarea>
      </div>
      <p class="text-xs text-muted">Une fois enregistré, les rappels automatiques pour cette échéance s'arrêtent immédiatement.</p>
    </form>
  `;

  const footerHtml = `
    <button type="button" class="btn btn--secondary" data-close-modal>Annuler</button>
    <button type="submit" form="pay-form" class="btn btn--teal" id="pay-submit-btn">
      ${icon("checkCircle", 17)}
      <span>Confirmer le paiement</span>
    </button>
  `;

  openModal({
    title: "Enregistrer un paiement",
    bodyHtml,
    footerHtml,
    size: "sm",
    onMount(overlay, close) {
      const form = overlay.querySelector("#pay-form");
      form?.addEventListener("submit", async (e) => {
        e.preventDefault();
        overlay.querySelectorAll("[data-err]").forEach((el) => (el.hidden = true));

        const payload = {
          paid_date: form.paid_date.value,
          paid_amount: form.paid_amount.value,
          observation: form.observation.value,
        };

        const { valid, errors } = validatePaiementInput(payload);
        if (!valid) {
          for (const [k, msg] of Object.entries(errors)) {
            const el = overlay.querySelector(`[data-err="${k}"]`);
            if (el) {
              el.textContent = msg;
              el.hidden = false;
            }
          }
          return;
        }

        const btn = overlay.querySelector("#pay-submit-btn");
        btn.disabled = true;
        try {
          await recordPaiement({ echeance, traite, ...payload });
          showToast("Paiement enregistré et ajouté à l'historique permanent.", "success");
          close();
          if (typeof onSaved === "function") await onSaved();
        } catch (err) {
          showToast(err.message || "Erreur lors de l'enregistrement du paiement.", "error");
        } finally {
          btn.disabled = false;
        }
      });
    },
  });
}

/**
 * Ouvre la modale de détail / correction / annulation d'un paiement existant avec journal d'audit.
 */
export function openPaiementDetailModal(paiement, onSaved = null) {
  const currency = getUserCurrency();
  const auditEntries = Array.isArray(paiement.audit_history) ? [...paiement.audit_history].reverse() : [];
  const isCancelled = paiement.status === "cancelled";

  const bodyHtml = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;margin-bottom:1rem;">
      <div>
        <div class="fw-700 text-navy">${escapeHtml(paiement.traite_name_snapshot)}</div>
        <div class="text-xs text-muted">
          ${paiement.beneficiary_snapshot ? `${escapeHtml(paiement.beneficiary_snapshot)} · ` : ""}
          Révision v${paiement.revision || 1}
          ${paiement.due_date_snapshot ? ` · Échéance du ${formatDateShortFr(paiement.due_date_snapshot)}` : ""}
        </div>
      </div>
      ${badge(paiement.status)}
    </div>

    ${
      isCancelled
        ? `<div class="alert alert--danger mb-4">
            ${icon("alertTriangle", 17)}
            <div>
              <strong>Paiement annulé le ${formatDateTimeFr(paiement.cancelled_at)}</strong>
              <div>Motif : ${escapeHtml(paiement.cancelled_reason || "Non précisé")}</div>
            </div>
          </div>`
        : `
        <form id="edit-pay-form" novalidate class="form-grid">
          <div class="form-grid form-grid--2">
            <div class="field">
              <label class="field__label" for="ep-date">Date réelle du paiement</label>
              <input id="ep-date" name="paid_date" class="input tabular" type="date" value="${escapeHtml(paiement.paid_date)}" required />
              <span class="field__error" data-err="paid_date" hidden></span>
            </div>
            <div class="field">
              <label class="field__label" for="ep-amount">Montant payé (${escapeHtml(currency)})</label>
              <input id="ep-amount" name="paid_amount" class="input tabular" type="number" step="0.01" min="0.01" value="${escapeHtml(paiement.paid_amount)}" required />
              <span class="field__error" data-err="paid_amount" hidden></span>
            </div>
          </div>
          <div class="field">
            <label class="field__label" for="ep-obs">Observation</label>
            <textarea id="ep-obs" name="observation" class="textarea">${escapeHtml(paiement.observation || "")}</textarea>
          </div>
          <p class="text-xs text-muted">Chaque modification est conservée dans l'historique d'audit ci-dessous.</p>
        </form>`
    }

    <div class="divider"></div>
    <h4 class="mb-2" style="display:flex;align-items:center;gap:0.4rem;">
      ${icon("history", 16)}
      <span>Traçabilité &amp; modifications (${auditEntries.length})</span>
    </h4>
    ${
      auditEntries.length === 0
        ? `<p class="text-xs text-muted">Aucune modification depuis l'enregistrement initial le ${formatDateTimeFr(paiement.created_at)}.</p>`
        : `<div class="audit-list">
            ${auditEntries
              .map(
                (entry) => `
              <div class="audit-entry">
                <div style="display:flex;justify-content:space-between;gap:0.5rem;">
                  <strong class="text-navy">${entry.action === "cancelled" ? "Annulation" : "Correction"} (rév. ${entry.revision} → ${entry.revision + 1})</strong>
                  <span class="text-xs text-muted">${formatDateTimeFr(entry.changed_at)}</span>
                </div>
                <div class="text-xs text-secondary">
                  Avant : ${escapeHtml(formatMoney(entry.previous?.paid_amount, currency))} le ${formatDateShortFr(entry.previous?.paid_date)}
                  → Après : ${escapeHtml(formatMoney(entry.next?.paid_amount, currency))} le ${formatDateShortFr(entry.next?.paid_date)}
                </div>
                ${entry.next?.cancelled_reason ? `<div class="text-xs text-danger">Motif : ${escapeHtml(entry.next.cancelled_reason)}</div>` : ""}
              </div>`,
              )
              .join("")}
          </div>`
    }
  `;

  const footerHtml = isCancelled
    ? `<button type="button" class="btn btn--secondary" data-close-modal>Fermer</button>`
    : `
      <button type="button" class="btn btn--danger-soft" id="ep-cancel-btn" style="margin-right:auto;">
        ${icon("trash", 15)} Annuler le paiement
      </button>
      <button type="button" class="btn btn--secondary" data-close-modal>Fermer</button>
      <button type="submit" form="edit-pay-form" class="btn btn--primary" id="ep-save-btn">
        ${icon("check", 16)} Enregistrer
      </button>
    `;

  openModal({
    title: "Détails du paiement",
    bodyHtml,
    footerHtml,
    onMount(overlay, close) {
      const form = overlay.querySelector("#edit-pay-form");
      form?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const payload = {
          paid_date: form.paid_date.value,
          paid_amount: form.paid_amount.value,
          observation: form.observation.value,
        };
        const { valid, errors } = validatePaiementInput(payload);
        if (!valid) {
          for (const [k, msg] of Object.entries(errors)) {
            const el = overlay.querySelector(`[data-err="${k}"]`);
            if (el) {
              el.textContent = msg;
              el.hidden = false;
            }
          }
          return;
        }
        const btn = overlay.querySelector("#ep-save-btn");
        btn.disabled = true;
        try {
          await updatePaiement(paiement.id, payload);
          showToast("Paiement corrigé. L'ancienne version reste tracée.", "success");
          close();
          if (typeof onSaved === "function") await onSaved();
        } catch (err) {
          showToast(err.message || "Erreur lors de la correction.", "error");
        } finally {
          btn.disabled = false;
        }
      });

      overlay.querySelector("#ep-cancel-btn")?.addEventListener("click", async () => {
        const res = await confirmDialog({
          title: "Annuler ce paiement ?",
          message:
            "Le paiement ne sera jamais effacé : il passera au statut « Annulé » avec une trace d'audit et l'échéance redeviendra à payer.",
          confirmLabel: "Confirmer l'annulation",
          danger: true,
          inputLabel: "Motif d'annulation",
          inputPlaceholder: "Ex. erreur de saisie, virement rejeté...",
          inputRequired: true,
        });
        if (!res.confirmed) return;
        try {
          await cancelPaiement(paiement.id, res.value);
          showToast("Paiement annulé avec trace d'audit conservée.", "warning");
          close();
          if (typeof onSaved === "function") await onSaved();
        } catch (err) {
          showToast(err.message || "Erreur lors de l'annulation.", "error");
        }
      });
    },
  });
}

/**
 * Ouvre le drawer de détail complet d'une traite : paramètres, échéancier, historique paiements.
 */
export function openTraiteDetailDrawer(traite, onRefresh = null) {
  const state = getState();
  const currency = getUserCurrency();
  const echeances = state.echeances
    .filter((e) => e.traite_id === traite.id)
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  const paiements = state.paiements
    .filter((p) => p.traite_id === traite.id)
    .sort((a, b) => b.paid_date.localeCompare(a.paid_date));
  const totalPaid = sumAmounts(
    paiements.filter((p) => p.status === "confirmed").map((p) => p.paid_amount),
  );

  const bodyHtml = `
    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.75rem;">
      <div>
        <div class="text-xs text-muted">${escapeHtml(traite.beneficiary || "Sans bénéficiaire précisé")}</div>
        <div class="fw-700 text-navy mt-1" style="font-size:1.35rem;font-variant-numeric:tabular-nums;">
          ${escapeHtml(formatMoney(traite.monthly_amount, currency))} <span class="text-xs fw-500 text-muted">/ mois</span>
        </div>
      </div>
      ${badge(traite.status)}
    </div>

    ${traite.description ? `<p class="text-sm text-secondary mt-3">${escapeHtml(traite.description)}</p>` : ""}

    <div class="grid-kpis mt-4" style="grid-template-columns:repeat(2,minmax(0,1fr));">
      <div class="kpi-card">
        <div class="kpi-card__label">Total réellement payé</div>
        <div class="kpi-card__value text-success">${escapeHtml(formatMoney(totalPaid, currency))}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">Jour de paiement</div>
        <div class="kpi-card__value">Le ${traite.payment_day}</div>
      </div>
    </div>

    <div class="traite-card__meta-grid mt-4">
      <div class="traite-card__meta-item">
        <span>Première échéance</span>
        <strong>${formatDateFr(traite.first_due_date)}</strong>
      </div>
      <div class="traite-card__meta-item">
        <span>Date de fin</span>
        <strong>${traite.end_date ? formatDateFr(traite.end_date) : "Indéterminée"}</strong>
      </div>
      <div class="traite-card__meta-item">
        <span>Nombre d'échéances</span>
        <strong>${traite.total_installments || "Illimité"}</strong>
      </div>
      <div class="traite-card__meta-item">
        <span>Notifications</span>
        <strong>${traite.notifications_enabled ? "Activées" : "Désactivées"}</strong>
      </div>
    </div>

    <div class="divider"></div>
    <h3 class="mb-2">Échéancier (${echeances.length})</h3>
    ${
      echeances.length === 0
        ? `<p class="text-sm text-muted">Aucune échéance générée pour cette traite.</p>`
        : `<div class="item-list">
            ${echeances
              .map(
                (e) => `
              <div class="item-row">
                <div class="item-row__info">
                  <div class="item-row__title">#${e.sequence_number} — ${formatDateFr(e.due_date)}</div>
                  <div class="item-row__meta">${badge(e.status)}${e.notes ? `<span>${escapeHtml(e.notes)}</span>` : ""}</div>
                </div>
                <div class="item-row__right">
                  <span class="item-row__amount">${escapeHtml(formatMoney(e.expected_amount, currency))}</span>
                  <div style="display:flex;gap:0.3rem;">
                    ${
                      e.status !== "paid" && e.status !== "cancelled"
                        ? `<button type="button" class="btn btn--teal btn--sm" data-drawer-pay="${e.id}">Payer</button>
                           <button type="button" class="btn btn--ghost btn--sm" data-drawer-cancel-ech="${e.id}" title="Annuler l'échéance">${icon("x", 14)}</button>`
                        : e.status === "cancelled"
                        ? `<button type="button" class="btn btn--secondary btn--sm" data-drawer-restore-ech="${e.id}">Rétablir</button>`
                        : ""
                    }
                  </div>
                </div>
              </div>`,
              )
              .join("")}
          </div>`
    }

    <div class="divider"></div>
    <h3 class="mb-2">Historique des paiements (${paiements.length})</h3>
    ${
      paiements.length === 0
        ? `<p class="text-sm text-muted">Aucun paiement enregistré pour cette traite.</p>`
        : `<div class="item-list">
            ${paiements
              .map(
                (p) => `
              <div class="item-row">
                <div class="item-row__info">
                  <div class="item-row__title">${formatDateFr(p.paid_date)}</div>
                  <div class="item-row__meta">${badge(p.status)}${p.observation ? `<span>${escapeHtml(p.observation)}</span>` : ""}</div>
                </div>
                <div class="item-row__right">
                  <span class="item-row__amount">${escapeHtml(formatMoney(p.paid_amount, currency))}</span>
                  <button type="button" class="btn btn--ghost btn--sm" data-drawer-edit-pay="${p.id}">Détails</button>
                </div>
              </div>`,
              )
              .join("")}
          </div>`
    }
  `;

  openDrawer({
    title: traite.name,
    bodyHtml,
    footerHtml: `
      <button type="button" class="btn btn--secondary" data-close-drawer>Fermer</button>
      <button type="button" class="btn btn--primary" id="drawer-edit-traite">${icon("edit", 16)} Modifier</button>
    `,
    onMount(overlay, close) {
      overlay.querySelector("#drawer-edit-traite")?.addEventListener("click", () => {
        close();
        openTraiteModal(traite, onRefresh);
      });

      overlay.querySelectorAll("[data-drawer-pay]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const ech = echeances.find((x) => x.id === btn.dataset.drawerPay);
          if (!ech) return;
          close();
          openPayEcheanceModal(ech, traite, onRefresh);
        });
      });

      overlay.querySelectorAll("[data-drawer-edit-pay]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const pay = paiements.find((x) => x.id === btn.dataset.drawerEditPay);
          if (!pay) return;
          close();
          openPaiementDetailModal(pay, onRefresh);
        });
      });

      overlay.querySelectorAll("[data-drawer-cancel-ech]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const ech = echeances.find((x) => x.id === btn.dataset.drawerCancelEch);
          if (!ech) return;
          const ok = await confirmDialog({
            title: "Annuler cette échéance ?",
            message: `L'échéance du ${formatDateFr(ech.due_date)} passera au statut « ${statusLabelFr("cancelled")} ».`,
            confirmLabel: "Annuler l'échéance",
            danger: true,
          });
          if (!ok) return;
          try {
            await cancelEcheance(ech.id);
            showToast("Échéance annulée.", "warning");
            close();
            if (onRefresh) await onRefresh();
          } catch (err) {
            showToast(err.message, "error");
          }
        });
      });

      overlay.querySelectorAll("[data-drawer-restore-ech]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const ech = echeances.find((x) => x.id === btn.dataset.drawerRestoreEch);
          if (!ech) return;
          try {
            await restoreEcheance(ech);
            showToast("Échéance rétablie.", "success");
            close();
            if (onRefresh) await onRefresh();
          } catch (err) {
            showToast(err.message, "error");
          }
        });
      });
    },
  });
}
