/**
 * CONFIGURATION ACTIVE FRONTEND
 * Renseignez vos identifiants Supabase et Firebase ici, ou configurez-les depuis
 * l'écran de première connexion de l'application (enregistrés uniquement dans le
 * navigateur courant pour faciliter le déploiement initial sur Cloudflare Pages).
 *
 * SÉCURITÉ : Ne jamais insérer la clé SERVICE_ROLE Supabase dans le frontend.
 */

window.GESTION_PRO_CONFIG = {
  supabase: {
    url: "",
    anonKey: "",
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
