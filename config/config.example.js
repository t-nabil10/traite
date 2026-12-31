/**
 * CONFIGURATION PUBLIQUE FRONTEND (Gestion Pro – Traites & Échéances)
 *
 * IMPORTANT :
 * - Ne placez JAMAIS votre clé `SERVICE_ROLE` Supabase ici.
 * - Seule la clé publique `anon` (protégée par Row Level Security) doit figurer côté client.
 * - Copiez ce fichier vers `config/config.js` et renseignez vos vraies clés.
 */

window.GESTION_PRO_CONFIG = {
  supabase: {
    url: "https://VOTRE-PROJET.supabase.co",
    anonKey: "VOTRE_CLE_PUBLIQUE_ANON_SUPABASE",
  },
  firebase: {
    apiKey: "",
    authDomain: "",
    projectId: "",
    storageBucket: "",
    messagingSenderId: "",
    appId: "",
    vapidKey: "",
  },
  app: {
    name: "Gestion Pro – Traites & Échéances",
    defaultCurrency: "MAD",
    defaultTimezone: "Africa/Casablanca",
    monthsAheadToGenerate: 12,
  },
};
