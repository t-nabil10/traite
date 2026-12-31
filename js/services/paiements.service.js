/**
 * Service des paiements — Historique permanent avec trace d'audit complète.
 * Aucune suppression physique autorisée : toute correction ou annulation
 * conserve la révision précédente dans `audit_history`.
 */

import { getSupabase } from "../supabase.js";
import { getState } from "../store.js";
import { roundAmount } from "../utils/money.js";

export async function fetchPaiements(userId) {
  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from("paiements")
    .select("*")
    .eq("user_id", userId)
    .order("paid_date", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function recordPaiement({ echeance, traite, paid_date, paid_amount, observation = "" }) {
  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");

  const payload = {
    user_id: user.id,
    traite_id: traite?.id || echeance?.traite_id || null,
    echeance_id: echeance?.id || null,
    traite_name_snapshot: traite?.name || "Traite",
    beneficiary_snapshot: traite?.beneficiary || "",
    due_date_snapshot: echeance?.due_date || null,
    paid_date,
    paid_amount: roundAmount(paid_amount),
    observation: (observation || "").trim() || null,
    status: "confirmed",
  };

  const { data, error } = await supabase
    .from("paiements")
    .insert(payload)
    .select()
    .single();
  if (error) {
    if (error.code === "23505") {
      throw new Error("Un paiement confirmé existe déjà pour cette échéance.");
    }
    throw error;
  }

  // Le trigger PostgreSQL passe automatiquement l'échéance à `paid`.
  return data;
}

export async function updatePaiement(paiementId, { paid_date, paid_amount, observation = "" }) {
  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");

  const { data, error } = await supabase
    .from("paiements")
    .update({
      paid_date,
      paid_amount: roundAmount(paid_amount),
      observation: (observation || "").trim() || null,
    })
    .eq("id", paiementId)
    .eq("user_id", user.id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function cancelPaiement(paiementId, reason = "") {
  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");

  const { data, error } = await supabase
    .from("paiements")
    .update({
      status: "cancelled",
      cancelled_at: new Date().toISOString(),
      cancelled_reason: (reason || "").trim() || "Annulation demandée par l'utilisateur",
    })
    .eq("id", paiementId)
    .eq("user_id", user.id)
    .select()
    .single();
  if (error) throw error;
  // Le trigger PostgreSQL recalcule le statut de l'échéance liée.
  return data;
}
