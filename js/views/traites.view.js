/**
 * Vue « Mes traites » — Gestion complète et indépendante d'un nombre illimité de traites.
 */

import { getState, getUserCurrency } from "../store.js";
import { deleteTraite, setTraiteStatus } from "../services/traites.service.js";
import { openTraiteDetailDrawer, openTraiteModal } from "../components/modals.js";
import { badge, confirmDialog, escapeHtml, showToast } from "../utils/dom.js";
import { formatDateShortFr } from "../utils/dates.js";
import { icon } from "../utils/icons.js";
import { formatMoney, sumAmounts } from "../utils/money.js";

const viewState = {
  search: "",
  statusFilter: "all",
};

export function renderTraitesView(container, { onRefresh } = {}) {
  const state = getState();
  const currency = getUserCurrency();

  const q = viewState.search.trim().toLowerCase();
  const filtered = state.traites.filter((t) => {
    if (viewState.statusFilter !== "all" && t.status !== viewState.statusFilter) return false;
    if (!q) return true;
    return (
      String(t.name || "").toLowerCase().includes(q) ||
      String(t.beneficiary || "").toLowerCase().includes(q) ||
      String(t.description || "").toLowerCase().includes(q)
    );
  });

  const paidByTraite = new Map();
  for (const p of state.paiements) {
    if (p.status !== "confirmed" || !p.traite_id) continue;
    paidByTraite.set(p.traite_id, sumAmounts([paidByTraite.get(p.traite_id) || 0, p.paid_amount]));
  }

  const nextDueByTraite = new Map();
  for (const e of state.echeances) {
    if (e.status === "paid" || e.status === "cancelled") continue;
    const prev = nextDueByTraite.get(e.traite_id);
    if (!prev || e.due_date < prev.due_date) {
      nextDueByTraite.set(e.traite_id, e);
    }
  }

  container.innerHTML = `
    <div class="page-container animate-fade-up">
      <div class="page-header">
        <div class="page-header__copy">
          <h1>Mes traites</h1>
          <p class="page-header__subtitle">
            ${state.traites.length} traite${state.traites.length > 1 ? "s" : ""} enregistrée${state.traites.length > 1 ? "s" : ""} · Capacité illimitée, gestion individuelle
          </p>
        </div>
        <div class="page-header__actions">
          <button type="button" class="btn btn--teal" id="traites-add-btn">
            ${icon("plus", 17)}
            <span>Ajouter une traite</span>
          </button>
        </div>
      </div>

      <div class="card" style="padding:1rem;">
        <div class="filter-bar">
          <div class="input-group">
            <span class="input-group__icon">${icon("search", 16)}</span>
            <input id="traites-search" type="search" class="input" placeholder="Rechercher par nom, bénéficiaire..." value="${escapeHtml(viewState.search)}" />
          </div>
          <select id="traites-status-filter" class="select" aria-label="Filtrer par statut">
            <option value="all" ${viewState.statusFilter === "all" ? "selected" : ""}>Tous les statuts</option>
            <option value="active" ${viewState.statusFilter === "active" ? "selected" : ""}>Actives</option>
            <option value="suspended" ${viewState.statusFilter === "suspended" ? "selected" : ""}>Suspendues</option>
            <option value="completed" ${viewState.statusFilter === "completed" ? "selected" : ""}>Terminées</option>
          </select>
        </div>
      </div>

      ${
        filtered.length === 0
          ? `<div class="card">
              <div class="empty-state">
                <div class="empty-state__icon">${icon("layers", 24)}</div>
                <div class="empty-state__title">${state.traites.length === 0 ? "Aucune traite enregistrée" : "Aucun résultat"}</div>
                <div class="empty-state__text">
                  ${
                    state.traites.length === 0
                      ? "Créez votre première traite mensuelle pour générer automatiquement son calendrier d'échéances et configurer vos rappels."
                      : "Modifiez votre recherche ou le filtre de statut."
                  }
                </div>
                ${
                  state.traites.length === 0
                    ? `<button type="button" class="btn btn--teal mt-2" data-empty-add>${icon("plus", 16)} Créer ma première traite</button>`
                    : ""
                }
              </div>
            </div>`
          : `<div class="grid-cards">
              ${filtered
                .map((t) => {
                  const totalPaid = paidByTraite.get(t.id) || 0;
                  const nextDue = nextDueByTraite.get(t.id);
                  return `
                  <article class="card card--interactive traite-card">
                    <div class="traite-card__head">
                      <div style="min-width:0;">
                        <h3 class="traite-card__title truncate">${escapeHtml(t.name)}</h3>
                        <div class="traite-card__beneficiary truncate">${escapeHtml(t.beneficiary || "Bénéficiaire non précisé")}</div>
                      </div>
                      ${badge(t.status)}
                    </div>

                    <div class="traite-card__amount-box">
                      <div>
                        <span class="traite-card__amount-label">Mensualité prévue</span>
                        <div class="traite-card__amount">${escapeHtml(formatMoney(t.monthly_amount, currency))}</div>
                      </div>
                      <span class="badge ${t.notifications_enabled ? "badge--teal" : "badge--cancelled"}" title="État des rappels">
                        ${icon(t.notifications_enabled ? "bell" : "bellOff", 12)}
                        <span>${t.notifications_enabled ? "Rappels" : "Silence"}</span>
                      </span>
                    </div>

                    <div class="traite-card__meta-grid">
                      <div class="traite-card__meta-item">
                        <span>Jour mensuel</span>
                        <strong>Le ${t.payment_day} du mois</strong>
                      </div>
                      <div class="traite-card__meta-item">
                        <span>Prochaine échéance</span>
                        <strong>${nextDue ? formatDateShortFr(nextDue.due_date) : "Aucune"}</strong>
                      </div>
                      <div class="traite-card__meta-item">
                        <span>Total déjà payé</span>
                        <strong class="text-success tabular">${escapeHtml(formatMoney(totalPaid, currency))}</strong>
                      </div>
                      <div class="traite-card__meta-item">
                        <span>Fin / Nombre</span>
                        <strong>${t.end_date ? formatDateShortFr(t.end_date) : t.total_installments ? `${t.total_installments} échéances` : "Illimité"}</strong>
                      </div>
                    </div>

                    <div class="traite-card__actions">
                      <button type="button" class="btn btn--secondary btn--sm" data-tr-action="details" data-id="${t.id}">
                        ${icon("eye", 14)} Détails
                      </button>
                      <button type="button" class="btn btn--ghost btn--sm" data-tr-action="edit" data-id="${t.id}" title="Modifier">
                        ${icon("edit", 14)} Modifier
                      </button>
                      ${
                        t.status === "active"
                          ? `<button type="button" class="btn btn--ghost btn--sm" data-tr-action="suspend" data-id="${t.id}" title="Suspendre">
                              ${icon("pause", 14)} Suspendre
                            </button>`
                          : `<button type="button" class="btn btn--success-soft btn--sm" data-tr-action="activate" data-id="${t.id}" title="Réactiver">
                              ${icon("play", 14)} Réactiver
                            </button>`
                      }
                      <button type="button" class="btn btn--danger-soft btn--sm" data-tr-action="delete" data-id="${t.id}" title="Supprimer" style="margin-left:auto;">
                        ${icon("trash", 14)}
                      </button>
                    </div>
                  </article>`;
                })
                .join("")}
            </div>`
      }
    </div>
  `;

  container.querySelector("#traites-add-btn")?.addEventListener("click", () => openTraiteModal(null, onRefresh));
  container.querySelector("[data-empty-add]")?.addEventListener("click", () => openTraiteModal(null, onRefresh));

  container.querySelector("#traites-search")?.addEventListener("input", (e) => {
    const pos = e.target.selectionStart ?? e.target.value.length;
    viewState.search = e.target.value;
    renderTraitesView(container, { onRefresh });
    const nextInput = container.querySelector("#traites-search");
    if (nextInput) {
      nextInput.focus();
      nextInput.setSelectionRange(pos, pos);
    }
  });

  container.querySelector("#traites-status-filter")?.addEventListener("change", (e) => {
    viewState.statusFilter = e.target.value;
    renderTraitesView(container, { onRefresh });
  });

  container.querySelectorAll("[data-tr-action]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const action = btn.dataset.trAction;
      const traite = state.traites.find((x) => x.id === btn.dataset.id);
      if (!traite) return;

      if (action === "details") {
        openTraiteDetailDrawer(traite, onRefresh);
      } else if (action === "edit") {
        openTraiteModal(traite, onRefresh);
      } else if (action === "suspend") {
        const ok = await confirmDialog({
          title: "Suspendre cette traite ?",
          message: `La traite « ${traite.name} » sera suspendue temporairement : aucune nouvelle échéance ne sera générée et ses rappels seront mis en pause. L'historique reste intact.`,
          confirmLabel: "Suspendre",
        });
        if (!ok) return;
        try {
          await setTraiteStatus(traite.id, "suspended");
          showToast("Traite suspendue.", "warning");
          if (onRefresh) await onRefresh();
        } catch (err) {
          showToast(err.message, "error");
        }
      } else if (action === "activate") {
        try {
          await setTraiteStatus(traite.id, "active");
          showToast("Traite réactivée et échéances synchronisées.", "success");
          if (onRefresh) await onRefresh();
        } catch (err) {
          showToast(err.message, "error");
        }
      } else if (action === "delete") {
        const ok = await confirmDialog({
          title: "Supprimer cette traite ?",
          message: `Êtes-vous sûr de vouloir supprimer « ${traite.name} » ? Ses échéances futures seront supprimées, mais TOUS les paiements déjà enregistrés resteront conservés définitivement dans l'historique.`,
          confirmLabel: "Supprimer",
          danger: true,
        });
        if (!ok) return;
        try {
          await deleteTraite(traite.id);
          showToast("Traite supprimée. L'historique des paiements est conservé.", "info");
          if (onRefresh) await onRefresh();
        } catch (err) {
          showToast(err.message, "error");
        }
      }
    });
  });
}
