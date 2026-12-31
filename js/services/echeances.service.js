/**
 * Service des échéances (chargement, rafraîchissement des statuts, annulation).
 */

import { getSupabase } from "../supabase.js";
import { getState, getUserTimezone } from "../store.js";
import { getConfig } from "../config.js";
import { getTodayIso } from "../utils/dates.js";
import { computeEcheanceStatus } from "../utils/echeance-generator.js";

export async function fetchEcheances(userId) {
  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from("echeances")
    .select("*")
    .eq("user_id", userId)
    .order("due_date", { ascending: true });
  if (error) throw error;
  return data || [];
}

/**
 * Synchronise toutes les échéances actives côté serveur et rafraîchit les statuts.
 */
export async function syncAllEcheancesServer() {
  const supabase = await getSupabase();
  const monthsAhead = getConfig().app.monthsAheadToGenerate || 12;
  const { error } = await supabase.rpc("sync_all_user_echeances", {
    p_months_ahead: monthsAhead,
  });
  if (error) {
    // Fallback silencieux si la fonction RPC n'a pas encore été exécutée
    console.warn("[syncAllEcheancesServer] fallback:", error.message);
  }
}

/**
 * Recalcule l'affichage temps réel des statuts d'échéance côté client
 * (ne modifie jamais `paid` ni `cancelled`).
 */
export function normalizeEcheancesStatuses(echeances) {
  const todayIso = getTodayIso(getUserTimezone());
  return (echeances || []).map((e) => ({
    ...e,
    status: computeEcheanceStatus(e.due_date, e.status, todayIso),
  }));
}

export async function cancelEcheance(echeanceId, reason = "") {
  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");

  const { data, error } = await supabase
    .from("echeances")
    .update({
      status: "cancelled",
      notes: reason ? `Annulée : ${reason}` : "Annulée par l'utilisateur",
    })
    .eq("id", echeanceId)
    .eq("user_id", user.id)
    .neq("status", "paid")
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function restoreEcheance(echeance) {
  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");
  const todayIso = getTodayIso(getUserTimezone());
  const nextStatus = computeEcheanceStatus(echeance.due_date, "upcoming", todayIso);

  const { data, error } = await supabase
    .from("echeances")
    .update({ status: nextStatus, notes: null })
    .eq("id", echeance.id)
    .eq("user_id", user.id)
    .select()
    .single();
  if (error) throw error;
  return data;
}
