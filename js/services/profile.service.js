/**
 * Service profil utilisateur (devise, fuseau horaire, nom, heure par défaut).
 */

import { getSupabase } from "../supabase.js";
import { getState, setState } from "../store.js";

export async function fetchProfile(userId) {
  const supabase = await getSupabase();
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;

  if (!data) {
    // Crée le profil s'il n'existait pas encore (ex: trigger absent avant import SQL)
    const user = getState().user;
    const { data: created, error: insertErr } = await supabase
      .from("profiles")
      .insert({
        id: userId,
        email: user?.email || "",
        full_name: user?.user_metadata?.full_name || "",
      })
      .select()
      .single();
    if (insertErr) throw insertErr;
    return created;
  }
  return data;
}

export async function updateProfile(patch) {
  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");

  const { data, error } = await supabase
    .from("profiles")
    .update({
      full_name: patch.full_name ?? undefined,
      currency: patch.currency ?? undefined,
      timezone: patch.timezone ?? undefined,
      default_notification_time: patch.default_notification_time ?? undefined,
    })
    .eq("id", user.id)
    .select()
    .single();
  if (error) throw error;
  setState({ profile: data });
  return data;
}
