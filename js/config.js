/**
 * Chargeur de configuration publique (Supabase URL/Anon Key & Firebase Web).
 * Les données métier sont TOUJOURS stockées dans Supabase PostgreSQL.
 * Un utilisateur peut optionnellement renseigner ses identifiants publics depuis
 * l'écran de configuration initiale (pratique lors d'un déploiement statique).
 */

import { isFirebaseConfigured, validateSupabaseConfig } from "./utils/validators.js";

const OVERRIDE_KEY = "gestion_pro_public_runtime_cfg_v1";

function readRuntimeOverride() {
  try {
    const raw = localStorage.getItem(OVERRIDE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function getConfig() {
  const base = window.GESTION_PRO_CONFIG || {};
  const override = readRuntimeOverride() || {};

  const supabase = {
    url: (override.supabase?.url || base.supabase?.url || "").trim().replace(/\/+$/, ""),
    anonKey: (override.supabase?.anonKey || base.supabase?.anonKey || "").trim(),
  };

  const firebase = {
    apiKey: (override.firebase?.apiKey ?? base.firebase?.apiKey ?? "").trim(),
    authDomain: (override.firebase?.authDomain ?? base.firebase?.authDomain ?? "").trim(),
    projectId: (override.firebase?.projectId ?? base.firebase?.projectId ?? "").trim(),
    storageBucket: (override.firebase?.storageBucket ?? base.firebase?.storageBucket ?? "").trim(),
    messagingSenderId: (override.firebase?.messagingSenderId ?? base.firebase?.messagingSenderId ?? "").trim(),
    appId: (override.firebase?.appId ?? base.firebase?.appId ?? "").trim(),
    vapidKey: (override.firebase?.vapidKey ?? base.firebase?.vapidKey ?? "").trim(),
  };

  const app = {
    name: base.app?.name || "Gestion Pro – Traites & Échéances",
    defaultCurrency: base.app?.defaultCurrency || "MAD",
    defaultTimezone: base.app?.defaultTimezone || "Africa/Casablanca",
    monthsAheadToGenerate: Number(base.app?.monthsAheadToGenerate) || 12,
  };

  return {
    supabase,
    firebase,
    app,
    hasSupabase: validateSupabaseConfig(supabase.url, supabase.anonKey),
    hasFirebase: isFirebaseConfigured(firebase),
    hasOverride: Boolean(override.supabase?.url || override.firebase?.apiKey),
  };
}

export function saveRuntimeConfig(partial) {
  const current = readRuntimeOverride() || {};
  const merged = {
    supabase: { ...(current.supabase || {}), ...(partial.supabase || {}) },
    firebase: { ...(current.firebase || {}), ...(partial.firebase || {}) },
  };
  localStorage.setItem(OVERRIDE_KEY, JSON.stringify(merged));
}

export function clearRuntimeConfig() {
  localStorage.removeItem(OVERRIDE_KEY);
}
