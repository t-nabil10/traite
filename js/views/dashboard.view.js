/**
 * Vue Tableau de bord — 5 indicateurs clés, prochaines échéances,
 * échéances du mois, derniers paiements enregistrés et calendrier mensuel.
 * Sépare strictement les montants PRÉVISIONNELS des montants RÉELLEMENT PAYÉS.
 */

import { getState, getUserCurrency, getUserTimezone } from "../store.js";
import { renderMonthlyCalendar } from "../components/calendar.js";
import { openPayEcheanceModal, openPaiementDetailModal, openTraiteModal } from "../components/modals.js";
import {
  formatDateFr,
  getDayAndShortMonth,
  getMonthLabelFr,
  getTodayIso,
  getYearMonthKey,
  relativeDueLabel,
} from "../utils/dates.js";
import { badge, escapeHtml } from "../utils/dom.js";
import { icon } from "../utils/icons.js";
import { formatMoney, sumAmounts } from "../utils/money.js";

const viewState = {
  calYear: null,
  calMonth: null,
  selectedDate: null,
};

export function renderDashboardView(container, { onRefresh } = {}) {
  const state = getState();
  const currency = getUserCurrency();
  const tz = getUserTimezone();
  const todayIso = getTodayIso(tz);
  const currentYm = getYearMonthKey(todayIso);
  const todayYear = Number(todayIso.slice(0, 4));
  const todayMonth = Number(todayIso.slice(5, 7));

  if (!viewState.calYear) {
    viewState.calYear = todayYear;
    viewState.calMonth = todayMonth;
  }

  const traitesMap = new Map(state.traites.map((t) => [t.id, t]));
  const confirmedPayments = state.paiements.filter((p) => p.status === "confirmed");

  // 1. Total des traites enregistrées (nombre + engagement mensuel actif prévisionnel)
  const totalTraitesCount = state.traites.length;
  const activeTraitesMonthly = sumAmounts(
    state.traites.filter((t) => t.status === "active").map((t) => t.monthly_amount),
  );

  // 2. Total des paiements réellement effectués (confirmés uniquement)
  const totalPaidAmount = sumAmounts(confirmedPayments.map((p) => p.paid_amount));

  // 3. Total des échéances à payer CE MOIS (prévisionnel non payé, hors annulées)
  const dueThisMonthList = state.echeances.filter(
    (e) =>
      getYearMonthKey(e.due_date) === currentYm &&
      e.status !== "paid" &&
      e.status !== "cancelled",
  );
  const thisMonthAll = state.echeances
    .filter((e) => getYearMonthKey(e.due_date) === currentYm && e.status !== "cancelled")
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
  const totalDueThisMonth = sumAmounts(dueThisMonthList.map((e) => e.expected_amount));

  // 4. Nombre d'échéances en attente (upcoming + due)
  const pendingCount = state.echeances.filter(
    (e) => e.status === "upcoming" || e.status === "due",
  ).length;

  // 5. Nombre d'échéances en retard
  const overdueList = state.echeances.filter((e) => e.status === "overdue");
  const overdueCount = overdueList.length;

  // Prochaines échéances (en retard + à payer + à venir, max 6)
  const upcomingEcheances = state.echeances
    .filter((e) => e.status === "overdue" || e.status === "due" || e.status === "upcoming")
    .sort((a, b) => a.due_date.localeCompare(b.due_date))
    .slice(0, 6);

  // Derniers paiements enregistrés (max 6)
  const latestPayments = state.paiements.slice(0, 6);

  container.innerHTML = `
    <div class="page-container animate-fade-up">
      <div class="page-header">
        <div class="page-header__copy">
          <h1>Tableau de bord</h1>
          <p class="page-header__subtitle">
            Situation au ${escapeHtml(formatDateFr(todayIso))} · Vue claire de vos engagements mensuels
          </p>
        </div>
        <div class="page-header__actions">
          <button type="button" class="btn btn--teal" id="dash-add-traite">
            ${icon("plus", 17)}
            <span>Nouvelle traite</span>
          </button>
        </div>
      </div>

      ${
        overdueCount > 0
          ? `<div class="alert alert--danger">
              ${icon("alertTriangle", 18)}
              <div style="flex:1;">
                <strong>${overdueCount} échéance${overdueCount > 1 ? "s" : ""} en retard</strong> —
                Total attendu : <strong>${escapeHtml(formatMoney(sumAmounts(overdueList.map((e) => e.expected_amount)), currency))}</strong>.
              </div>
              <a href="#/paiements" class="btn btn--danger-soft btn--sm">Régler maintenant</a>
            </div>`
          : ""
      }

      <!-- 5 indicateurs principaux -->
      <section class="grid-kpis" aria-label="Indicateurs principaux">
        <div class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Traites enregistrées</span>
            <span class="kpi-card__icon">${icon("layers", 17)}</span>
          </div>
          <div class="kpi-card__value">${totalTraitesCount}</div>
          <div class="kpi-card__meta">Prévisionnel mensuel : ${escapeHtml(formatMoney(activeTraitesMonthly, currency))}</div>
        </div>

        <div class="kpi-card kpi-card--highlight">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Total réellement payé</span>
            <span class="kpi-card__icon kpi-card__icon--dark">${icon("checkCircle", 17)}</span>
          </div>
          <div class="kpi-card__value">${escapeHtml(formatMoney(totalPaidAmount, currency))}</div>
          <div class="kpi-card__meta">${confirmedPayments.length} paiement${confirmedPayments.length > 1 ? "s" : ""} confirmé${confirmedPayments.length > 1 ? "s" : ""}</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">À payer ce mois (prévu)</span>
            <span class="kpi-card__icon kpi-card__icon--teal">${icon("wallet", 17)}</span>
          </div>
          <div class="kpi-card__value">${escapeHtml(formatMoney(totalDueThisMonth, currency))}</div>
          <div class="kpi-card__meta">${dueThisMonthList.length} échéance${dueThisMonthList.length > 1 ? "s" : ""} restante${dueThisMonthList.length > 1 ? "s" : ""}</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Échéances en attente</span>
            <span class="kpi-card__icon kpi-card__icon--warning">${icon("clock", 17)}</span>
          </div>
          <div class="kpi-card__value">${pendingCount}</div>
          <div class="kpi-card__meta">À venir &amp; du jour</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-card__top">
            <span class="kpi-card__label">Échéances en retard</span>
            <span class="kpi-card__icon kpi-card__icon--danger">${icon("alertTriangle", 17)}</span>
          </div>
          <div class="kpi-card__value ${overdueCount > 0 ? "text-danger" : ""}">${overdueCount}</div>
          <div class="kpi-card__meta">${overdueCount > 0 ? "Action recommandée" : "Aucun retard"}</div>
        </div>
      </section>

      <div class="clarity-strip">
        ${icon("info", 17)}
        <span>Les montants <strong>prévisionnels</strong> (échéances planifiées) ne sont jamais additionnés au total des paiements <strong>réellement effectués</strong>.</span>
      </div>

      <!-- Ligne principale : Prochaines échéances + Calendrier mensuel -->
      <section class="grid-dashboard-split">
        <div class="card">
          <div class="card__header">
            <div>
              <h2 class="card__title">${icon("clock", 18)}<span>Prochaines échéances</span></h2>
              <p class="card__subtitle">Classement chronologique prioritaire</p>
            </div>
            <a href="#/paiements" class="btn btn--ghost btn--sm">Tout voir</a>
          </div>

          ${
            upcomingEcheances.length === 0
              ? `<div class="empty-state">
                  <div class="empty-state__icon">${icon("calendar", 24)}</div>
                  <div class="empty-state__title">Aucune échéance en attente</div>
                  <div class="empty-state__text">Ajoutez une traite pour générer automatiquement votre calendrier de paiements.</div>
                  <button type="button" class="btn btn--teal btn--sm mt-2" data-empty-add-traite>${icon("plus", 15)} Ajouter une traite</button>
                </div>`
              : `<div class="item-list">
                  ${upcomingEcheances
                    .map((e) => {
                      const t = traitesMap.get(e.traite_id);
                      const { day, month } = getDayAndShortMonth(e.due_date);
                      return `
                      <div class="item-row">
                        <div class="item-row__main">
                          <div class="item-row__date-box item-row__date-box--${escapeHtml(e.status)}">
                            <span class="item-row__day">${day}</span>
                            <span class="item-row__month">${escapeHtml(month)}</span>
                          </div>
                          <div class="item-row__info">
                            <div class="item-row__title truncate">${escapeHtml(t?.name || "Traite")}</div>
                            <div class="item-row__meta">
                              ${badge(e.status)}
                              <span>${escapeHtml(relativeDueLabel(e.due_date, todayIso))}</span>
                            </div>
                          </div>
                        </div>
                        <div class="item-row__right">
                          <span class="item-row__amount">${escapeHtml(formatMoney(e.expected_amount, currency))}</span>
                          <button type="button" class="btn btn--teal btn--sm" data-action="pay-echeance" data-id="${e.id}">Payer</button>
                        </div>
                      </div>`;
                    })
                    .join("")}
                </div>`
          }
        </div>

        <div class="card">
          <div class="card__header">
            <div>
              <h2 class="card__title">${icon("calendar", 18)}<span>Calendrier mensuel</span></h2>
              <p class="card__subtitle">Touchez une date pour consulter ses échéances</p>
            </div>
          </div>
          <div id="dash-calendar-mount">
            ${renderMonthlyCalendar({
              year: viewState.calYear,
              month: viewState.calMonth,
              echeances: state.echeances,
              traitesMap,
              todayIso,
              selectedDate: viewState.selectedDate,
              currency,
            })}
          </div>
        </div>
      </section>

      <!-- Ligne secondaire : Échéances du mois + Derniers paiements -->
      <section class="grid-2">
        <div class="card">
          <div class="card__header">
            <div>
              <h2 class="card__title">${icon("layers", 18)}<span>Échéances de ${escapeHtml(getMonthLabelFr(todayYear, todayMonth))}</span></h2>
              <p class="card__subtitle">${thisMonthAll.length} échéance${thisMonthAll.length > 1 ? "s" : ""} ce mois-ci</p>
            </div>
          </div>
          ${
            thisMonthAll.length === 0
              ? `<p class="text-sm text-muted">Aucune échéance prévue pour le mois en cours.</p>`
              : `<div class="item-list">
                  ${thisMonthAll
                    .map((e) => {
                      const t = traitesMap.get(e.traite_id);
                      return `
                      <div class="item-row">
                        <div class="item-row__info">
                          <div class="item-row__title truncate">${escapeHtml(t?.name || "Traite")}</div>
                          <div class="item-row__meta">
                            <span>${escapeHtml(formatDateFr(e.due_date))}</span>
                            ${badge(e.status)}
                          </div>
                        </div>
                        <div class="item-row__right">
                          <span class="item-row__amount">${escapeHtml(formatMoney(e.expected_amount, currency))}</span>
                          ${
                            e.status !== "paid" && e.status !== "cancelled"
                              ? `<button type="button" class="btn btn--secondary btn--sm" data-action="pay-echeance" data-id="${e.id}">Marquer payée</button>`
                              : ""
                          }
                        </div>
                      </div>`;
                    })
                    .join("")}
                </div>`
          }
        </div>

        <div class="card">
          <div class="card__header">
            <div>
              <h2 class="card__title">${icon("checkCircle", 18)}<span>Derniers paiements enregistrés</span></h2>
              <p class="card__subtitle">Historique réel confirmé et permanent</p>
            </div>
            <a href="#/stats" class="btn btn--ghost btn--sm">Statistiques</a>
          </div>
          ${
            latestPayments.length === 0
              ? `<p class="text-sm text-muted">Aucun paiement n'a encore été enregistré.</p>`
              : `<div class="item-list">
                  ${latestPayments
                    .map(
                      (p) => `
                    <div class="item-row">
                      <div class="item-row__info">
                        <div class="item-row__title truncate">${escapeHtml(p.traite_name_snapshot)}</div>
                        <div class="item-row__meta">
                          <span>Payé le ${escapeHtml(formatDateFr(p.paid_date))}</span>
                          ${badge(p.status)}
                        </div>
                      </div>
                      <div class="item-row__right">
                        <span class="item-row__amount ${p.status === "cancelled" ? "text-muted" : "text-success"}" style="${p.status === "cancelled" ? "text-decoration:line-through;" : ""}">
                          ${escapeHtml(formatMoney(p.paid_amount, currency))}
                        </span>
                        <button type="button" class="btn btn--ghost btn--sm" data-action="view-payment" data-id="${p.id}">Détails</button>
                      </div>
                    </div>`,
                    )
                    .join("")}
                </div>`
          }
        </div>
      </section>
    </div>
  `;

  // Actions
  container.querySelector("#dash-add-traite")?.addEventListener("click", () => openTraiteModal(null, onRefresh));
  container.querySelector("[data-empty-add-traite]")?.addEventListener("click", () => openTraiteModal(null, onRefresh));

  container.onclick = (e) => {
    const payBtn = e.target.closest('[data-action="pay-echeance"]');
    if (payBtn) {
      const ech = state.echeances.find((x) => x.id === payBtn.dataset.id);
      if (ech) openPayEcheanceModal(ech, traitesMap.get(ech.traite_id), onRefresh);
      return;
    }

    const viewPayBtn = e.target.closest('[data-action="view-payment"]');
    if (viewPayBtn) {
      const pay = state.paiements.find((x) => x.id === viewPayBtn.dataset.id);
      if (pay) openPaiementDetailModal(pay, onRefresh);
      return;
    }

    const navBtn = e.target.closest("[data-cal-nav]");
    if (navBtn) {
      if (navBtn.dataset.calNav === "prev") {
        if (viewState.calMonth === 1) {
          viewState.calMonth = 12;
          viewState.calYear -= 1;
        } else {
          viewState.calMonth -= 1;
        }
      } else {
        if (viewState.calMonth === 12) {
          viewState.calMonth = 1;
          viewState.calYear += 1;
        } else {
          viewState.calMonth += 1;
        }
      }
      renderDashboardView(container, { onRefresh });
      return;
    }

    const dayBtn = e.target.closest("[data-cal-date]");
    if (dayBtn) {
      const d = dayBtn.dataset.calDate;
      viewState.selectedDate = viewState.selectedDate === d ? null : d;
      renderDashboardView(container, { onRefresh });
    }
  };
}
