/**
 * Service CRUD des traites & synchronisation de leurs échéances.
 */

import { getSupabase } from "../supabase.js";
import { getConfig } from "../config.js";
import { getState, getUserTimezone } from "../store.js";
import { getTodayIso } from "../utils/dates.js";
import { generateMissingEcheances } from "../utils/echeance-generator.js";
import { roundAmount } from "../utils/money.js";

export async function fetchTraites(userId) {
  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from("traites")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

/**
 * Génère les échéances manquantes pour une traite active sans créer de doublon.
 */
export async function ensureEcheancesForTraite(traite) {
  if (!traite || traite.status !== "active") return 0;
  const supabase = await getSupabase();
  const monthsAhead = getConfig().app.monthsAheadToGenerate || 12;

  // Tente d'abord la fonction RPC PostgreSQL atomique côté serveur
  const rpcRes = await supabase.rpc("generate_echeances_for_traite", {
    p_traite_id: traite.id,
    p_months_ahead: monthsAhead,
  });

  if (!rpcRes.error) {
    return rpcRes.data || 0;
  }

  // Fallback client déterministe + protection UNIQUE (traite_id, due_date)
  const { data: existing, error: exErr } = await supabase
    .from("echeances")
    .select("due_date, sequence_number")
    .eq("traite_id", traite.id);
  if (exErr) throw exErr;

  const todayIso = getTodayIso(getUserTimezone());
  const rows = generateMissingEcheances(traite, existing || [], {
    todayIso,
    monthsAhead,
  });

  if (rows.length === 0) return 0;

  const { error: upErr } = await supabase
    .from("echeances")
    .upsert(rows, { onConflict: "traite_id,due_date", ignoreDuplicates: true });
  if (upErr) throw upErr;
  return rows.length;
}

export async function createTraite(input) {
  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");

  const payload = {
    user_id: user.id,
    name: input.name.trim(),
    description: (input.description || "").trim() || null,
    beneficiary: (input.beneficiary || "").trim(),
    monthly_amount: roundAmount(input.monthly_amount),
    first_due_date: input.first_due_date,
    payment_day: Number(input.payment_day),
    total_installments:
      input.total_installments === "" || input.total_installments === null || input.total_installments === undefined
        ? null
        : Number(input.total_installments),
    end_date: input.end_date || null,
    total_commitment_amount:
      input.total_commitment_amount === "" || input.total_commitment_amount === null || input.total_commitment_amount === undefined
        ? null
        : roundAmount(input.total_commitment_amount),
    status: input.status || "active",
    notifications_enabled: input.notifications_enabled !== false,
  };

  const { data, error } = await supabase
    .from("traites")
    .insert(payload)
    .select()
    .single();
  if (error) throw error;

  if (data.status === "active") {
    await ensureEcheancesForTraite(data);
  }
  return data;
}

export async function updateTraite(traiteId, input, { updateUnpaidFutureAmount = false } = {}) {
  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");

  const payload = {
    name: input.name.trim(),
    description: (input.description || "").trim() || null,
    beneficiary: (input.beneficiary || "").trim(),
    monthly_amount: roundAmount(input.monthly_amount),
    first_due_date: input.first_due_date,
    payment_day: Number(input.payment_day),
    total_installments:
      input.total_installments === "" || input.total_installments === null || input.total_installments === undefined
        ? null
        : Number(input.total_installments),
    end_date: input.end_date || null,
    total_commitment_amount:
      input.total_commitment_amount === "" || input.total_commitment_amount === null || input.total_commitment_amount === undefined
        ? null
        : roundAmount(input.total_commitment_amount),
    status: input.status || "active",
    notifications_enabled: input.notifications_enabled !== false,
  };

  const { data, error } = await supabase
    .from("traites")
    .update(payload)
    .eq("id", traiteId)
    .eq("user_id", user.id)
    .select()
    .single();
  if (error) throw error;

  // Optionnel : mettre à jour le montant attendu des échéances futures NON payées.
  // Les paiements enregistrés et les échéances payées ne sont JAMAIS modifiés.
  if (updateUnpaidFutureAmount) {
    const todayIso = getTodayIso(getUserTimezone());
    await supabase
      .from("echeances")
      .update({ expected_amount: data.monthly_amount })
      .eq("traite_id", traiteId)
      .eq("user_id", user.id)
      .in("status", ["upcoming", "due"])
      .gte("due_date", todayIso);
  }

  if (data.status === "active") {
    await ensureEcheancesForTraite(data);
  }
  return data;
}

export async function setTraiteStatus(traiteId, status) {
  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");

  const { data, error } = await supabase
    .from("traites")
    .update({ status })
    .eq("id", traiteId)
    .eq("user_id", user.id)
    .select()
    .single();
  if (error) throw error;

  if (status === "active") {
    await ensureEcheancesForTraite(data);
  }
  return data;
}

export async function toggleTraiteNotifications(traiteId, enabled) {
  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");

  const { data, error } = await supabase
    .from("traites")
    .update({ notifications_enabled: Boolean(enabled) })
    .eq("id", traiteId)
    .eq("user_id", user.id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteTraite(traiteId) {
  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");

  // Grâce à ON DELETE SET NULL sur paiements.traite_id et aux snapshots,
  // tout l'historique des paiements est conservé définitivement.
  const { error } = await supabase
    .from("traites")
    .delete()
    .eq("id", traiteId)
    .eq("user_id", user.id);
  if (error) throw error;
}
