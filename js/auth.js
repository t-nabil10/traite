/**
 * Authentification Supabase Auth (Connexion, Inscription, Déconnexion, Mot de passe oublié).
 */

import { getSupabase } from "./supabase.js";
import { clearOfflineSnapshot } from "./store.js";

function translateAuthError(error) {
  const msg = String(error?.message || error || "").toLowerCase();
  if (msg.includes("invalid login credentials")) {
    return "Adresse e-mail ou mot de passe incorrect.";
  }
  if (msg.includes("email not confirmed")) {
    return "Votre adresse e-mail n'est pas encore confirmée. Vérifiez votre boîte mail.";
  }
  if (msg.includes("user already registered")) {
    return "Un compte existe déjà avec cette adresse e-mail.";
  }
  if (msg.includes("password should be at least")) {
    return "Le mot de passe doit contenir au moins 6 caractères.";
  }
  if (msg.includes("rate limit")) {
    return "Trop de tentatives. Veuillez patienter quelques instants.";
  }
  if (msg.includes("network") || msg.includes("fetch")) {
    return "Impossible de contacter le serveur. Vérifiez votre connexion Internet.";
  }
  return error?.message || "Erreur d'authentification.";
}

export async function signInWithEmail(email, password) {
  const supabase = await getSupabase();
  if (!supabase) throw new Error("Supabase n'est pas encore configuré.");
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw new Error(translateAuthError(error));
  return data;
}

export async function signUpWithEmail(email, password, fullName = "") {
  const supabase = await getSupabase();
  if (!supabase) throw new Error("Supabase n'est pas encore configuré.");
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: { full_name: fullName.trim() },
      emailRedirectTo: `${window.location.origin}${window.location.pathname}#/dashboard`,
    },
  });
  if (error) throw new Error(translateAuthError(error));
  return data;
}

export async function requestPasswordReset(email) {
  const supabase = await getSupabase();
  if (!supabase) throw new Error("Supabase n'est pas encore configuré.");
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: `${window.location.origin}${window.location.pathname}#/reset-password`,
  });
  if (error) throw new Error(translateAuthError(error));
}

export async function updateUserPassword(newPassword) {
  const supabase = await getSupabase();
  if (!supabase) throw new Error("Supabase n'est pas encore configuré.");
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) throw new Error(translateAuthError(error));
}

export async function signOutUser(userId) {
  const supabase = await getSupabase();
  if (userId) {
    await clearOfflineSnapshot(userId);
  }
  if (supabase) {
    await supabase.auth.signOut();
  }
}
