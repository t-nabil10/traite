/**
 * Vue « Paiements » — Onglet Échéances à régler + Historique permanent des paiements.
 */

import { getState, getUserCurrency, getUserTimezone } from "../store.js";
import { openPayEcheanceModal, openPaiementDetailModal } from "../components/modals.js";
import { cancelEcheance } from "../services/echeances.service.js";
import { formatDateFr, getTodayIso, relativeDueLabel } from "../utils/dates.js";
import { badge, confirmDialog, escapeHtml, showToast } from "../utils/dom.js";
import { icon } from "../utils/icons.js";
import { formatMoney, sumAmounts } from "../utils/money.js";

const viewState = {
  tab: "pending", // 'pending' | 'history'
  traiteFilter: "all",
  statusFilter: "all",
};

export function renderPaiementsView(container, { onRefresh } = {}) {
  const state = getState();
  const currency = getUserCurrency();
  const todayIso = getTodayIso(getUserTimezone());
  const traitesMap = new Map(state.traites.map((t) => [t.id, t]));

  const pendingEcheances = state.echeances
    .filter((e) => {
      if (e.status === "paid" || e.status === "cancelled") return false;
      if (viewState.traiteFilter !== "all" && e.traite_id !== viewState.traiteFilter) return false;
      if (viewState.statusFilter !== "all" && e.status !== viewState.statusFilter) return false;
      return true;
    })
    .sort((a, b) => a.due_date.localeCompare(b.due_date));

  const historyPayments = state.paiements.filter((p) => {
    if (viewState.traiteFilter !== "all" && p.traite_id !== viewState.traiteFilter) return false;
    if (viewState.statusFilter !== "all" && p.status !== viewState.statusFilter) return false;
    return true;
  });

  const totalPendingAmount = sumAmounts(pendingEcheances.map((e) => e.expected_amount));
  const totalConfirmedPaid = sumAmounts(
    state.paiements.filter((p) => p.status === "confirmed").map((p) => p.paid_amount),
  );

  container.innerHTML = `
    <div class="page-container animate-fade-up">
      <div class="page-header">
        <div class="page-header__copy">
          <h1>Paiements</h1>
          <p class="page-header__subtitle">
            Aucune échéance n'est jamais considérée comme payée automatiquement
          </p>
        </div>
        <div class="tabs" role="tablist">
          <button type="button" class="tab ${viewState.tab === "pending" ? "is-active" : ""}" data-pay-tab="pending">
            À régler (${state.echeances.filter((e) => e.status !== "paid" && e.status !== "cancelled").length})
          </button>
          <button type="button" class="tab ${viewState.tab === "history" ? "is-active" : ""}" data-pay-tab="history">
            Historique (${state.paiements.length})
          </button>
        </div>
      </div>

      <section class="grid-2">
        <div class="kpi-card">
          <div class="kpi-card__label">Total confirmé réellement payé (historique)</div>
          <div class="kpi-card__value text-success">${escapeHtml(formatMoney(totalConfirmedPaid, currency))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-card__label">Montant prévisionnel filtré restant à payer</div>
          <div class="kpi-card__value">${escapeHtml(formatMoney(totalPendingAmount, currency))}</div>
        </div>
      </section>

      <div class="card" style="padding:1rem;">
        <div class="filter-bar">
          <select id="pay-traite-filter" class="select">
            <option value="all">Toutes les traites</option>
            ${state.traites
              .map(
                (t) =>
                  `<option value="${t.id}" ${viewState.traiteFilter === t.id ? "selected" : ""}>${escapeHtml(t.name)}</option>`,
              )
              .join("")}
          </select>
          <select id="pay-status-filter" class="select">
            ${
              viewState.tab === "pending"
                ? `
                  <option value="all" ${viewState.statusFilter === "all" ? "selected" : ""}>Tous les statuts ouverts</option>
                  <option value="overdue" ${viewState.statusFilter === "overdue" ? "selected" : ""}>En retard</option>
                  <option value="due" ${viewState.statusFilter === "due" ? "selected" : ""}>À payer aujourd'hui</option>
                  <option value="upcoming" ${viewState.statusFilter === "upcoming" ? "selected" : ""}>À venir</option>
                `
                : `
                  <option value="all" ${viewState.statusFilter === "all" ? "selected" : ""}>Tous les statuts</option>
                  <option value="confirmed" ${viewState.statusFilter === "confirmed" ? "selected" : ""}>Confirmés</option>
                  <option value="cancelled" ${viewState.statusFilter === "cancelled" ? "selected" : ""}>Annulés (audit)</option>
                `
            }
          </select>
        </div>
      </div>

      <div class="card">
        ${
          viewState.tab === "pending"
            ? pendingEcheances.length === 0
              ? `<div class="empty-state">
                  <div class="empty-state__icon">${icon("checkCircle", 24)}</div>
                  <div class="empty-state__title">Aucune échéance à régler</div>
                  <div class="empty-state__text">Toutes les échéances filtrées sont soldées ou aucune traite active n'est enregistrée.</div>
                </div>`
              : `<div class="table-wrap">
                  <table class="table">
                    <thead>
                      <tr>
                        <th>Date d'échéance</th>
                        <th>Traite</th>
                        <th>Statut</th>
                        <th class="text-right">Montant prévu</th>
                        <th class="text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${pendingEcheances
                        .map((e) => {
                          const t = traitesMap.get(e.traite_id);
                          return `
                          <tr>
                            <td class="tabular">
                              <div class="fw-600 text-navy">${formatDateFr(e.due_date)}</div>
                              <div class="text-xs text-muted">${escapeHtml(relativeDueLabel(e.due_date, todayIso))}</div>
                            </td>
                            <td>
                              <div class="fw-600 text-navy">${escapeHtml(t?.name || "Traite")}</div>
                              <div class="text-xs text-muted">${escapeHtml(t?.beneficiary || "—")} · #${e.sequence_number}</div>
                            </td>
                            <td>${badge(e.status)}</td>
                            <td class="text-right fw-700 tabular text-navy">${escapeHtml(formatMoney(e.expected_amount, currency))}</td>
                            <td class="text-right">
                              <div style="display:inline-flex;gap:0.35rem;">
                                <button type="button" class="btn btn--teal btn--sm" data-pay-ech="${e.id}">
                                  ${icon("check", 14)} Marquer payée
                                </button>
                                <button type="button" class="btn btn--ghost btn--sm" data-cancel-ech="${e.id}" title="Annuler l'échéance">
                                  ${icon("x", 15)}
                                </button>
                              </div>
                            </td>
                          </tr>`;
                        })
                        .join("")}
                    </tbody>
                  </table>
                </div>`
            : historyPayments.length === 0
            ? `<div class="empty-state">
                <div class="empty-state__icon">${icon("history", 24)}</div>
                <div class="empty-state__title">Historique vide</div>
                <div class="empty-state__text">Les paiements que vous confirmez apparaîtront ici de manière permanente.</div>
              </div>`
            : `<div class="table-wrap">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Date réelle</th>
                      <th>Traite</th>
                      <th>Observation</th>
                      <th>Statut</th>
                      <th class="text-right">Montant payé</th>
                      <th class="text-right">Détails</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${historyPayments
                      .map(
                        (p) => `
                      <tr>
                        <td class="tabular fw-600 text-navy">
                          ${formatDateFr(p.paid_date)}
                          ${p.revision > 1 ? `<div class="text-xs text-muted">Rév. v${p.revision}</div>` : ""}
                        </td>
                        <td>
                          <div class="fw-600 text-navy">${escapeHtml(p.traite_name_snapshot)}</div>
                          <div class="text-xs text-muted">${escapeHtml(p.beneficiary_snapshot || "—")}</div>
                        </td>
                        <td class="text-sm text-secondary" style="max-width:220px;">${escapeHtml(p.observation || "—")}</td>
                        <td>${badge(p.status)}</td>
                        <td class="text-right fw-700 tabular ${p.status === "cancelled" ? "text-muted" : "text-success"}" style="${p.status === "cancelled" ? "text-decoration:line-through;" : ""}">
                          ${escapeHtml(formatMoney(p.paid_amount, currency))}
                        </td>
                        <td class="text-right">
                          <button type="button" class="btn btn--secondary btn--sm" data-open-pay="${p.id}">
                            ${icon("eye", 14)} Détails
                          </button>
                        </td>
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

  container.querySelectorAll("[data-pay-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      viewState.tab = btn.dataset.payTab;
      viewState.statusFilter = "all";
      renderPaiementsView(container, { onRefresh });
    });
  });

  container.querySelector("#pay-traite-filter")?.addEventListener("change", (e) => {
    viewState.traiteFilter = e.target.value;
    renderPaiementsView(container, { onRefresh });
  });

  container.querySelector("#pay-status-filter")?.addEventListener("change", (e) => {
    viewState.statusFilter = e.target.value;
    renderPaiementsView(container, { onRefresh });
  });

  container.querySelectorAll("[data-pay-ech]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const ech = state.echeances.find((x) => x.id === btn.dataset.payEch);
      if (ech) openPayEcheanceModal(ech, traitesMap.get(ech.traite_id), onRefresh);
    });
  });

  container.querySelectorAll("[data-cancel-ech]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const ech = state.echeances.find((x) => x.id === btn.dataset.cancelEch);
      if (!ech) return;
      const res = await confirmDialog({
        title: "Annuler cette échéance ?",
        message: `L'échéance du ${formatDateFr(ech.due_date)} passera au statut « Annulée ».`,
        confirmLabel: "Annuler l'échéance",
        danger: true,
        inputLabel: "Motif (facultatif)",
      });
      if (!res.confirmed) return;
      try {
        await cancelEcheance(ech.id, res.value);
        showToast("Échéance annulée.", "warning");
        if (onRefresh) await onRefresh();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  container.querySelectorAll("[data-open-pay]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const pay = state.paiements.find((x) => x.id === btn.dataset.openPay);
      if (pay) openPaiementDetailModal(pay, onRefresh);
    });
  });
}
