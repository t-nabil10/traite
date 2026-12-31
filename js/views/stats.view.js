/**
 * Vue « Statistiques & Historique »
 * Tous les totaux et graphiques sont calculés EXCLUSIVEMENT sur les paiements
 * réellement enregistrés et confirmés.
 */

import { getState, getUserCurrency } from "../store.js";
import { renderHorizontalBreakdown, renderMonthlyBarChart } from "../components/charts.js";
import { openPaiementDetailModal } from "../components/modals.js";
import { computePaymentStats } from "../utils/echeance-generator.js";
import { MONTHS_FR, formatDateFr, getMonthLabelFr } from "../utils/dates.js";
import { badge, downloadCsv, escapeHtml, statusLabelFr } from "../utils/dom.js";
import { icon } from "../utils/icons.js";
import { formatMoney } from "../utils/money.js";

const viewState = {
  month: "all",
  year: "all",
  traiteId: "all",
  status: "confirmed",
};

export function renderStatsView(container, { onRefresh } = {}) {
  const state = getState();
  const currency = getUserCurrency();

  const availableYears = [
    ...new Set(
      state.paiements
        .map((p) => String(p.paid_date || "").slice(0, 4))
        .filter((y) => /^\d{4}$/.test(y)),
    ),
  ].sort((a, b) => b.localeCompare(a));

  const stats = computePaymentStats(state.paiements, state.traites, viewState);

  container.innerHTML = `
    <div class="page-container animate-fade-up">
      <div class="page-header">
        <div class="page-header__copy">
          <h1>Statistiques &amp; Historique</h1>
          <p class="page-header__subtitle">
            Calculs basés exclusivement sur les paiements réellement enregistrés et confirmés
          </p>
        </div>
        <div class="page-header__actions">
          <button type="button" class="btn btn--secondary" id="stats-export-csv" ${stats.filteredPayments.length === 0 ? "disabled" : ""}>
            ${icon("download", 16)}
            <span>Exporter CSV</span>
          </button>
        </div>
      </div>

      <!-- Filtres -->
      <div class="card" style="padding:1rem;">
        <div class="filter-bar">
          <select id="st-month" class="select" aria-label="Filtrer par mois">
            <option value="all" ${viewState.month === "all" ? "selected" : ""}>Tous les mois</option>
            ${MONTHS_FR.map(
              (m, idx) =>
                `<option value="${idx + 1}" ${String(viewState.month) === String(idx + 1) ? "selected" : ""}>${escapeHtml(m.charAt(0).toUpperCase() + m.slice(1))}</option>`,
            ).join("")}
          </select>

          <select id="st-year" class="select" aria-label="Filtrer par année">
            <option value="all" ${viewState.year === "all" ? "selected" : ""}>Toutes les années</option>
            ${availableYears
              .map((y) => `<option value="${y}" ${viewState.year === y ? "selected" : ""}>${y}</option>`)
              .join("")}
          </select>

          <select id="st-traite" class="select" aria-label="Filtrer par traite">
            <option value="all" ${viewState.traiteId === "all" ? "selected" : ""}>Toutes les traites</option>
            ${state.traites
              .map(
                (t) =>
                  `<option value="${t.id}" ${viewState.traiteId === t.id ? "selected" : ""}>${escapeHtml(t.name)}</option>`,
              )
              .join("")}
          </select>

          <select id="st-status" class="select" aria-label="Filtrer par statut">
            <option value="confirmed" ${viewState.status === "confirmed" ? "selected" : ""}>Confirmés uniquement</option>
            <option value="cancelled" ${viewState.status === "cancelled" ? "selected" : ""}>Annulés uniquement</option>
            <option value="all" ${viewState.status === "all" ? "selected" : ""}>Tous (confirmés + annulés)</option>
          </select>
        </div>
      </div>

      <!-- KPIs -->
      <section class="grid-3">
        <div class="kpi-card kpi-card--highlight">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Total général payé (confirmé)</span>
            <span class="kpi-card__icon kpi-card__icon--dark">${icon("checkCircle", 17)}</span>
          </div>
          <div class="kpi-card__value">${escapeHtml(formatMoney(stats.totalAllConfirmed, currency))}</div>
          <div class="kpi-card__meta">${stats.countAllConfirmed} paiement${stats.countAllConfirmed > 1 ? "s" : ""} au total</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Total payé sur la sélection</span>
            <span class="kpi-card__icon kpi-card__icon--teal">${icon("trendingUp", 17)}</span>
          </div>
          <div class="kpi-card__value text-teal">${escapeHtml(formatMoney(stats.totalFilteredConfirmed, currency))}</div>
          <div class="kpi-card__meta">${stats.countFilteredConfirmed} paiement${stats.countFilteredConfirmed > 1 ? "s" : ""} filtré${stats.countFilteredConfirmed > 1 ? "s" : ""}</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Nombre d'années actives</span>
            <span class="kpi-card__icon">${icon("calendar", 17)}</span>
          </div>
          <div class="kpi-card__value">${stats.byYear.length}</div>
          <div class="kpi-card__meta">${stats.byTraite.length} traite${stats.byTraite.length > 1 ? "s" : ""} payée${stats.byTraite.length > 1 ? "s" : ""}</div>
        </div>
      </section>

      <!-- Évolution mensuelle -->
      <div class="card">
        <div class="card__header">
          <div>
            <h2 class="card__title">${icon("chart", 18)}<span>Évolution mensuelle des paiements</span></h2>
            <p class="card__subtitle">Somme des montants réellement payés par mois (paiements confirmés)</p>
          </div>
        </div>
        ${renderMonthlyBarChart(stats.byMonth, currency)}
      </div>

      <!-- Répartition par traite & par année -->
      <section class="grid-2">
        <div class="card">
          <div class="card__header">
            <h2 class="card__title">${icon("layers", 18)}<span>Total payé par traite</span></h2>
          </div>
          ${renderHorizontalBreakdown(stats.byTraite, currency)}
        </div>

        <div class="card">
          <div class="card__header">
            <h2 class="card__title">${icon("calendar", 18)}<span>Total payé par année &amp; par mois</span></h2>
          </div>
          ${
            stats.byYear.length === 0
              ? `<p class="text-sm text-muted">Aucune donnée annuelle pour cette sélection.</p>`
              : `<div class="item-list">
                  ${stats.byYear
                    .map(
                      (y) => `
                    <div class="item-row">
                      <span class="fw-700 text-navy">Année ${escapeHtml(y.year)}</span>
                      <span class="fw-700 tabular text-success">${escapeHtml(formatMoney(y.total, currency))}</span>
                    </div>`,
                    )
                    .join("")}
                </div>`
          }
          ${
            stats.byMonth.length > 0
              ? `<div class="divider"></div>
                 <div class="item-list" style="max-height:220px;overflow-y:auto;">
                   ${[...stats.byMonth]
                     .reverse()
                     .map((m) => {
                       const yr = Number(m.ym.slice(0, 4));
                       const mo = Number(m.ym.slice(5, 7));
                       return `
                       <div class="item-row">
                         <span class="text-sm text-secondary" style="text-transform:capitalize;">${escapeHtml(getMonthLabelFr(yr, mo))}</span>
                         <span class="text-sm fw-700 tabular text-navy">${escapeHtml(formatMoney(m.total, currency))}</span>
                       </div>`;
                     })
                     .join("")}
                 </div>`
              : ""
          }
        </div>
      </section>

      <!-- Historique chronologique complet -->
      <div class="card">
        <div class="card__header">
          <div>
            <h2 class="card__title">${icon("history", 18)}<span>Historique chronologique (${stats.filteredPayments.length})</span></h2>
            <p class="card__subtitle">Chaque paiement reste consultable avec son journal de modifications</p>
          </div>
        </div>
        ${
          stats.filteredPayments.length === 0
            ? `<p class="text-sm text-muted">Aucun paiement correspondant à vos filtres.</p>`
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
                    ${stats.filteredPayments
                      .map(
                        (p) => `
                      <tr>
                        <td class="tabular fw-600 text-navy">${formatDateFr(p.paid_date)}</td>
                        <td>
                          <div class="fw-600 text-navy">${escapeHtml(p.traite_name_snapshot)}</div>
                          <div class="text-xs text-muted">${escapeHtml(p.beneficiary_snapshot || "—")}</div>
                        </td>
                        <td class="text-sm text-secondary">${escapeHtml(p.observation || "—")}</td>
                        <td>${badge(p.status)}</td>
                        <td class="text-right fw-700 tabular ${p.status === "cancelled" ? "text-muted" : "text-success"}" style="${p.status === "cancelled" ? "text-decoration:line-through;" : ""}">
                          ${escapeHtml(formatMoney(p.paid_amount, currency))}
                        </td>
                        <td class="text-right">
                          <button type="button" class="btn btn--ghost btn--sm" data-st-pay="${p.id}">Détails</button>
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

  container.querySelector("#st-month")?.addEventListener("change", (e) => {
    viewState.month = e.target.value;
    renderStatsView(container, { onRefresh });
  });
  container.querySelector("#st-year")?.addEventListener("change", (e) => {
    viewState.year = e.target.value;
    renderStatsView(container, { onRefresh });
  });
  container.querySelector("#st-traite")?.addEventListener("change", (e) => {
    viewState.traiteId = e.target.value;
    renderStatsView(container, { onRefresh });
  });
  container.querySelector("#st-status")?.addEventListener("change", (e) => {
    viewState.status = e.target.value;
    renderStatsView(container, { onRefresh });
  });

  container.querySelector("#stats-export-csv")?.addEventListener("click", () => {
    downloadCsv(
      `gestion-pro-paiements-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Date réelle", "Traite", "Bénéficiaire", "Échéance prévue", "Montant payé", "Devise", "Statut", "Observation", "Révision"],
      stats.filteredPayments.map((p) => [
        p.paid_date,
        p.traite_name_snapshot,
        p.beneficiary_snapshot || "",
        p.due_date_snapshot || "",
        p.paid_amount,
        currency,
        statusLabelFr(p.status),
        p.observation || "",
        p.revision || 1,
      ]),
    );
  });

  container.querySelectorAll("[data-st-pay]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const pay = state.paiements.find((x) => x.id === btn.dataset.stPay);
      if (pay) openPaiementDetailModal(pay, onRefresh);
    });
  });
}
