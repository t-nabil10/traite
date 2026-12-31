/**
 * Validations de formulaires en français.
 */

import { parseIsoDate } from "./dates.js";

export function validateTraiteInput(data) {
  const errors = {};

  if (!data.name || data.name.trim().length < 2) {
    errors.name = "Veuillez saisir un nom de traite (2 caractères minimum).";
  }
  const amount = Number(data.monthly_amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    errors.monthly_amount = "Le montant mensuel doit être supérieur à 0.";
  }
  if (!parseIsoDate(data.first_due_date)) {
    errors.first_due_date = "Veuillez saisir une date de première échéance valide.";
  }
  const day = Number(data.payment_day);
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    errors.payment_day = "Le jour de paiement doit être compris entre 1 et 31.";
  }
  if (data.total_installments !== null && data.total_installments !== "" && data.total_installments !== undefined) {
    const n = Number(data.total_installments);
    if (!Number.isInteger(n) || n < 1 || n > 1200) {
      errors.total_installments = "Le nombre total d'échéances doit être un entier entre 1 et 1200.";
    }
  }
  if (data.end_date) {
    if (!parseIsoDate(data.end_date)) {
      errors.end_date = "La date de fin est invalide.";
    } else if (data.first_due_date && data.end_date < data.first_due_date) {
      errors.end_date = "La date de fin doit être postérieure à la première échéance.";
    }
  }
  if (data.total_commitment_amount !== null && data.total_commitment_amount !== "" && data.total_commitment_amount !== undefined) {
    const total = Number(data.total_commitment_amount);
    if (!Number.isFinite(total) || total < 0) {
      errors.total_commitment_amount = "Le montant total de l'engagement doit être positif.";
    }
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function validatePaiementInput(data) {
  const errors = {};
  const amount = Number(data.paid_amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    errors.paid_amount = "Le montant réellement payé doit être supérieur à 0.";
  }
  if (!parseIsoDate(data.paid_date)) {
    errors.paid_date = "Veuillez saisir une date réelle de paiement valide.";
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateSupabaseConfig(url, anonKey) {
  const cleanUrl = (url || "").trim().replace(/\/+$/, "");
  const cleanKey = (anonKey || "").trim();
  if (!cleanUrl || !cleanKey) return false;
  if (cleanUrl.includes("VOTRE-PROJET") || cleanKey.includes("VOTRE_CLE")) return false;
  if (!/^https?:\/\/.+/i.test(cleanUrl)) return false;
  return cleanKey.length >= 20;
}

export function isFirebaseConfigured(fb) {
  return Boolean(
    fb &&
    fb.apiKey &&
    fb.projectId &&
    fb.messagingSenderId &&
    fb.appId &&
    fb.vapidKey &&
    !String(fb.apiKey).includes("VOTRE_"),
  );
}
