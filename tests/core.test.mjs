import test from "node:test";
import assert from "node:assert/strict";

import {
  computeMonthlyDueDate,
  getDaysInMonth,
  isLeapYear,
} from "../js/utils/dates.js";
import {
  computeEcheanceStatus,
  computePaymentStats,
  generateMissingEcheances,
} from "../js/utils/echeance-generator.js";
import { formatMoney, roundAmount, sumAmounts } from "../js/utils/money.js";
import {
  validatePaiementInput,
  validateSupabaseConfig,
  validateTraiteInput,
} from "../js/utils/validators.js";

test("Gestion des années bissextiles et fins de mois (28/29/30/31)", () => {
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(2025), false);
  assert.equal(isLeapYear(2000), true);
  assert.equal(isLeapYear(1900), false);

  assert.equal(getDaysInMonth(2024, 2), 29);
  assert.equal(getDaysInMonth(2025, 2), 28);
  assert.equal(getDaysInMonth(2026, 4), 30);
  assert.equal(getDaysInMonth(2026, 12), 31);

  assert.equal(computeMonthlyDueDate(2024, 2, 31), "2024-02-29");
  assert.equal(computeMonthlyDueDate(2025, 2, 31), "2025-02-28");
  assert.equal(computeMonthlyDueDate(2026, 4, 31), "2026-04-30");
  assert.equal(computeMonthlyDueDate(2026, 6, 31), "2026-06-30");
  assert.equal(computeMonthlyDueDate(2026, 7, 31), "2026-07-31");
});

test("Génération d'échéances : jour 31, respect de end_date et total_installments", () => {
  const traite = {
    id: "t-1",
    user_id: "u-1",
    status: "active",
    monthly_amount: 1500.5,
    first_due_date: "2024-01-31",
    payment_day: 31,
    total_installments: 5,
    end_date: null,
  };

  const gen = generateMissingEcheances(traite, [], { todayIso: "2024-02-15", monthsAhead: 12 });
  assert.equal(gen.length, 5);
  assert.deepEqual(
    gen.map((e) => e.due_date),
    ["2024-01-31", "2024-02-29", "2024-03-31", "2024-04-30", "2024-05-31"],
  );
  // Vérifie qu'aucune échéance n'est jamais marquée automatiquement 'paid'
  assert.ok(gen.every((e) => e.status !== "paid"));
  assert.equal(gen[0].status, "overdue");
  assert.equal(gen[1].status, "upcoming");

  // Respect strict de end_date
  const traiteWithEnd = { ...traite, total_installments: null, end_date: "2024-03-15" };
  const genEnd = generateMissingEcheances(traiteWithEnd, [], { todayIso: "2024-01-01", monthsAhead: 12 });
  assert.deepEqual(genEnd.map((e) => e.due_date), ["2024-01-31", "2024-02-29"]);
});

test("Idempotence stricte : aucun doublon lors de régénérations successives", () => {
  const traite = {
    id: "t-2",
    user_id: "u-1",
    status: "active",
    monthly_amount: 2200,
    first_due_date: "2026-01-10",
    payment_day: 10,
    total_installments: 6,
    end_date: null,
  };

  const firstRun = generateMissingEcheances(traite, [], { todayIso: "2026-01-10", monthsAhead: 12 });
  assert.equal(firstRun.length, 6);

  // Relance avec les échéances déjà présentes
  const secondRun = generateMissingEcheances(traite, firstRun, { todayIso: "2026-01-10", monthsAhead: 12 });
  assert.equal(secondRun.length, 0);

  // Relance partielle : seule la manquante est créée
  const partialExisting = firstRun.slice(0, 4);
  const thirdRun = generateMissingEcheances(traite, partialExisting, { todayIso: "2026-01-10", monthsAhead: 12 });
  assert.equal(thirdRun.length, 2);
  assert.deepEqual(thirdRun.map((e) => e.due_date), ["2026-05-10", "2026-06-10"]);
});

test("Traite suspendue ou terminée ne génère aucune nouvelle échéance", () => {
  const suspended = {
    id: "t-3",
    user_id: "u-1",
    status: "suspended",
    monthly_amount: 900,
    first_due_date: "2026-01-05",
    payment_day: 5,
  };
  assert.equal(generateMissingEcheances(suspended, [], { todayIso: "2026-02-01" }).length, 0);
  assert.equal(
    generateMissingEcheances({ ...suspended, status: "completed" }, [], { todayIso: "2026-02-01" }).length,
    0,
  );
});

test("Statut des échéances : préserve paid et cancelled", () => {
  assert.equal(computeEcheanceStatus("2025-01-01", "paid", "2026-12-31"), "paid");
  assert.equal(computeEcheanceStatus("2025-01-01", "cancelled", "2026-12-31"), "cancelled");
  assert.equal(computeEcheanceStatus("2026-12-30", "upcoming", "2026-12-31"), "overdue");
  assert.equal(computeEcheanceStatus("2026-12-31", "upcoming", "2026-12-31"), "due");
  assert.equal(computeEcheanceStatus("2027-01-01", "upcoming", "2026-12-31"), "upcoming");
});

test("Arithmétique monétaire exacte (évite les erreurs flottantes JS)", () => {
  assert.equal(sumAmounts([0.1, 0.2]), 0.3);
  assert.equal(roundAmount(1234.567), 1234.57);
  assert.match(formatMoney(1234.5, "MAD"), /1\s234,50\sDH/);
  assert.match(formatMoney(500, "EUR"), /500,00\s€/);
});

test("Statistiques strictement basées sur les paiements confirmés et filtres", () => {
  const traites = [
    { id: "t-a", name: "Logement" },
    { id: "t-b", name: "Auto" },
  ];
  const paiements = [
    { id: "p-1", traite_id: "t-a", traite_name_snapshot: "Logement", paid_date: "2025-11-05", paid_amount: 3000, status: "confirmed" },
    { id: "p-2", traite_id: "t-a", traite_name_snapshot: "Logement", paid_date: "2025-12-05", paid_amount: 3000, status: "confirmed" },
    { id: "p-3", traite_id: "t-b", traite_name_snapshot: "Auto", paid_date: "2026-01-10", paid_amount: 1500.25, status: "confirmed" },
    // Paiement annulé => doit être exclu des totaux confirmés
    { id: "p-4", traite_id: "t-b", traite_name_snapshot: "Auto", paid_date: "2026-01-11", paid_amount: 9999, status: "cancelled" },
    // Paiement d'une traite supprimée => toujours comptabilisé grâce au snapshot !
    { id: "p-5", traite_id: null, traite_name_snapshot: "Ancien crédit", paid_date: "2026-02-01", paid_amount: 500, status: "confirmed" },
  ];

  const all = computePaymentStats(paiements, traites, { status: "confirmed" });
  assert.equal(all.totalAllConfirmed, 8000.25);
  assert.equal(all.countAllConfirmed, 4);
  assert.equal(all.byYear.find((y) => y.year === "2025").total, 6000);
  assert.equal(all.byYear.find((y) => y.year === "2026").total, 2000.25);
  assert.equal(all.byTraite[0].name, "Logement");
  assert.equal(all.byTraite[0].total, 6000);

  const feb2026 = computePaymentStats(paiements, traites, { year: "2026", month: "2", status: "confirmed" });
  assert.equal(feb2026.totalFilteredConfirmed, 500);
  assert.equal(feb2026.countFilteredConfirmed, 1);
});

test("Validateurs de formulaires et configuration Supabase", () => {
  assert.equal(
    validateTraiteInput({
      name: "Crédit",
      monthly_amount: 1000,
      first_due_date: "2026-01-01",
      payment_day: 15,
    }).valid,
    true,
  );
  assert.equal(
    validateTraiteInput({
      name: "A",
      monthly_amount: -5,
      first_due_date: "2026-02-30",
      payment_day: 32,
      end_date: "2025-01-01",
    }).valid,
    false,
  );
  assert.equal(validatePaiementInput({ paid_amount: 100, paid_date: "2026-12-31" }).valid, true);
  assert.equal(validatePaiementInput({ paid_amount: 0, paid_date: "invalid" }).valid, false);
  assert.equal(validateSupabaseConfig("https://VOTRE-PROJET.supabase.co", "VOTRE_CLE_ANON"), false);
  assert.equal(validateSupabaseConfig("https://abcxyz.supabase.co", "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9_valid_len"), true);
});
