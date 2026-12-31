/**
 * Générateur pur et idempotent d'échéances mensuelles.
 *
 * Règles garanties :
 * 1. Gère strictement les mois de 28, 29, 30 et 31 jours (années bissextiles incluses).
 * 2. Ne génère jamais deux fois la même échéance (clé `traite_id + due_date`).
 * 3. Conserve intégralement les échéances passées.
 * 4. Ne génère jamais d'échéance après `end_date` ni au-delà de `total_installments`.
 * 5. Ne génère aucune nouvelle échéance si la traite n'est pas `active`.
 * 6. Ne marque JAMAIS automatiquement une échéance comme `paid`.
 */

import {
  addMonthsToYm,
  compareIsoDates,
  computeMonthlyDueDate,
  parseIsoDate,
} from "./dates.js";
import { roundAmount } from "./money.js";

/**
 * Calcule le statut d'une échéance non soldée à partir de sa date.
 * Préserve toujours `paid` et `cancelled`.
 */
export function computeEcheanceStatus(dueDate, currentStatus, todayIso) {
  if (currentStatus === "paid" || currentStatus === "cancelled") {
    return currentStatus;
  }
  if (dueDate < todayIso) return "overdue";
  if (dueDate === todayIso) return "due";
  return "upcoming";
}

/**
 * Génère uniquement les échéances manquantes pour une traite active.
 *
 * @param {object} traite - Objet traite
 * @param {Array<object>} existingEcheances - Échéances déjà existantes pour cette traite
 * @param {object} options
 * @param {string} options.todayIso - Date du jour (`YYYY-MM-DD`)
 * @param {number} [options.monthsAhead=12] - Horizon de génération en mois
 * @returns {Array<object>} Nouvelles lignes prêtes à être insérées en base
 */
export function generateMissingEcheances(
  traite,
  existingEcheances = [],
  { todayIso, monthsAhead = 12 } = {},
) {
  if (!traite || traite.status !== "active") {
    return [];
  }

  const start = parseIsoDate(traite.first_due_date);
  const today = parseIsoDate(todayIso);
  if (!start || !today) {
    return [];
  }

  const paymentDay = Math.max(1, Math.min(31, Number(traite.payment_day) || start.day));
  const totalInstallments =
    traite.total_installments !== null &&
    traite.total_installments !== undefined &&
    traite.total_installments !== ""
      ? Number(traite.total_installments)
      : null;
  const endDate = traite.end_date ? String(traite.end_date).slice(0, 10) : null;

  const clampedHorizonMonths = Math.max(1, Math.min(60, Number(monthsAhead) || 12));
  const horizonYm = addMonthsToYm(today.year, today.month, clampedHorizonMonths);
  let horizonDate = computeMonthlyDueDate(horizonYm.year, horizonYm.month, today.day);
  if (endDate && compareIsoDates(endDate, horizonDate) < 0) {
    horizonDate = endDate;
  }

  const existingDateSet = new Set(
    existingEcheances.map((e) => String(e.due_date).slice(0, 10)),
  );
  const existingSeqSet = new Set(
    existingEcheances.map((e) => Number(e.sequence_number)),
  );

  const toInsert = [];
  let seq = 1;

  for (let offset = 0; offset <= 1200; offset++) {
    const { year, month } = addMonthsToYm(start.year, start.month, offset);
    const dueDate = computeMonthlyDueDate(year, month, paymentDay);

    // Si payment_day tombe avant first_due_date sur le tout premier mois, passe au mois suivant
    if (offset === 0 && compareIsoDates(dueDate, traite.first_due_date) < 0) {
      continue;
    }

    if (endDate && compareIsoDates(dueDate, endDate) > 0) {
      break;
    }
    if (totalInstallments !== null && seq > totalInstallments) {
      break;
    }
    if (totalInstallments === null && compareIsoDates(dueDate, horizonDate) > 0) {
      break;
    }

    if (!existingDateSet.has(dueDate) && !existingSeqSet.has(seq)) {
      toInsert.push({
        user_id: traite.user_id,
        traite_id: traite.id,
        sequence_number: seq,
        due_date: dueDate,
        expected_amount: roundAmount(traite.monthly_amount),
        status: computeEcheanceStatus(dueDate, "upcoming", todayIso),
      });
      existingDateSet.add(dueDate);
      existingSeqSet.add(seq);
    }

    seq++;
  }

  return toInsert;
}

/**
 * Calcule des statistiques strictement basées sur les paiements réellement enregistrés et confirmés.
 */
export function computePaymentStats(paiements = [], traites = [], filters = {}) {
  const { month = "", year = "", traiteId = "", status = "confirmed" } = filters;

  const filtered = paiements.filter((p) => {
    if (status && status !== "all" && p.status !== status) return false;
    if (traiteId && traiteId !== "all") {
      if (p.traite_id !== traiteId) return false;
    }
    const dateStr = String(p.paid_date || "");
    if (year && year !== "all" && !dateStr.startsWith(`${year}-`)) return false;
    if (month && month !== "all") {
      const m = dateStr.slice(5, 7);
      if (m !== String(month).padStart(2, "0")) return false;
    }
    return true;
  });

  const confirmedAll = paiements.filter((p) => p.status === "confirmed");
  const confirmedFiltered = filtered.filter((p) => p.status === "confirmed");

  const sumCents = (list) =>
    list.reduce((acc, p) => acc + Math.round((Number(p.paid_amount) || 0) * 100), 0) / 100;

  // Par mois (sur tous les paiements confirmés, ou filtrés par année/traite)
  const byMonthMap = new Map();
  const byYearMap = new Map();
  const byTraiteMap = new Map();

  const traiteMap = new Map(traites.map((t) => [t.id, t]));

  for (const p of confirmedFiltered) {
    const ym = String(p.paid_date || "").slice(0, 7);
    const yr = String(p.paid_date || "").slice(0, 4);
    const amt = Number(p.paid_amount) || 0;

    if (ym) {
      byMonthMap.set(ym, Math.round(((byMonthMap.get(ym) || 0) + amt) * 100) / 100);
    }
    if (yr) {
      byYearMap.set(yr, Math.round(((byYearMap.get(yr) || 0) + amt) * 100) / 100);
    }

    const key = p.traite_id || `deleted:${p.traite_name_snapshot}`;
    const existing = byTraiteMap.get(key) || {
      key,
      traiteId: p.traite_id,
      name: traiteMap.get(p.traite_id)?.name || p.traite_name_snapshot || "Traite supprimée",
      total: 0,
      count: 0,
    };
    existing.total = Math.round((existing.total + amt) * 100) / 100;
    existing.count += 1;
    byTraiteMap.set(key, existing);
  }

  return {
    totalAllConfirmed: sumCents(confirmedAll),
    totalFilteredConfirmed: sumCents(confirmedFiltered),
    countAllConfirmed: confirmedAll.length,
    countFilteredConfirmed: confirmedFiltered.length,
    byMonth: [...byMonthMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([ym, total]) => ({ ym, total })),
    byYear: [...byYearMap.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([y, total]) => ({ year: y, total })),
    byTraite: [...byTraiteMap.values()].sort((a, b) => b.total - a.total),
    filteredPayments: [...filtered].sort((a, b) =>
      String(b.paid_date).localeCompare(String(a.paid_date)),
    ),
  };
}
