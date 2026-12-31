/**
 * Initialisation du client Supabase JS v2 (CDN ESM stable).
 * N'utilise QUE la clé publique anon protégée par Row Level Security.
 */

import { getConfig } from "./config.js";

const SUPABASE_CDN = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.1/+esm";

let clientInstance = null;
let loadedUrl = "";
let loadedKey = "";

export async function getSupabase() {
  const cfg = getConfig();
  if (!cfg.hasSupabase) {
    return null;
  }

  if (clientInstance && loadedUrl === cfg.supabase.url && loadedKey === cfg.supabase.anonKey) {
    return clientInstance;
  }

  const { createClient } = await import(SUPABASE_CDN);
  clientInstance = createClient(cfg.supabase.url, cfg.supabase.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storage: window.localStorage,
      storageKey: "gestion-pro-auth-session",
    },
    global: {
      headers: {
        "x-client-info": "gestion-pro-traites-pwa/1.0",
      },
    },
  });

  loadedUrl = cfg.supabase.url;
  loadedKey = cfg.supabase.anonKey;
  return clientInstance;
}

export function resetSupabaseClient() {
  clientInstance = null;
  loadedUrl = "";
  loadedKey = "";
}

/**
 * Teste la joignabilité réelle de l'API Supabase avec la clé anon.
 */
export async function testSupabaseConnection(url, anonKey) {
  const cleanUrl = (url || "").trim().replace(/\/+$/, "");
  const cleanKey = (anonKey || "").trim();
  const res = await fetch(`${cleanUrl}/auth/v1/settings`, {
    method: "GET",
    headers: {
      apikey: cleanKey,
      Authorization: `Bearer ${cleanKey}`,
    },
  });
  if (!res.ok) {
    throw new Error(`Impossible de joindre Supabase (HTTP ${res.status}). Vérifiez l'URL et la clé anon.`);
  }
  return true;
}
