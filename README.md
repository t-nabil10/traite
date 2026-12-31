# Gestion Pro – Traites & Échéances

Application web progressive (PWA) personnelle de gestion des traites, échéances mensuelles, paiements, statistiques et rappels push.

- **Frontend** : HTML5, CSS3, JavaScript Vanilla (ES Modules, sans build obligatoire)
- **Backend & Auth** : Supabase (PostgreSQL + Auth + Row Level Security)
- **Rappels Push en arrière-plan** : Firebase Cloud Messaging (FCM HTTP v1) + Supabase Edge Functions + Supabase Cron (`pg_cron` + `pg_net`)
- **Hébergement** : Cloudflare Pages ou GitHub Pages
- **Langue** : 100 % français, expérience mobile-first + interface desktop soignée

---

## 1. Structure du projet

```text
gestion-pro-traites/
├── index.html                        # Shell SPA + métadonnées PWA iOS/Android
├── manifest.json                     # Manifest Web App standalone
├── sw.js                             # Service Worker (cache versionné + push FCM arrière-plan)
├── _headers                          # En-têtes sécurité & cache Cloudflare Pages
├── _redirects                        # Fallback SPA Cloudflare Pages
├── config/
│   ├── config.example.js             # Modèle de configuration publique frontend
│   └── config.js                     # Configuration active (sans clé service_role !)
├── assets/
│   ├── favicon.svg
│   └── icons/                        # Icônes PNG 72 à 512, maskable, Apple 180 et badge 72
├── css/
│   ├── variables.css                 # Palette Navy / Blanc / Gris / Turquoise
│   ├── base.css                      # Reset, typographie, animations légères
│   ├── layout.css                    # Sidebar desktop, header & nav basse mobile
│   ├── components.css                # Cartes, KPIs, modales, tables, calendrier, graphiques SVG
│   └── pages.css                     # Styles Auth, Traites, Notifications, PWA
├── js/
│   ├── app.js                        # Orchestrateur SPA, auth, sync, retry réseau, routeur
│   ├── config.js                     # Chargement/validation configuration publique
│   ├── supabase.js                   # Client Supabase JS v2
│   ├── auth.js                       # Connexion, inscription, déconnexion, mot de passe oublié
│   ├── store.js                      # Store réactif + cache IndexedDB lecture seule hors ligne
│   ├── utils/                        # dates, money, echeance-generator, validators, icons, dom
│   ├── services/                     # profile, traites, echeances, paiements, notifications, pwa
│   ├── components/                   # sidebar, calendar, charts, modals, install-banner
│   └── views/                        # auth, dashboard, traites, paiements, stats, notifications, settings
├── supabase/
│   ├── schema.sql                    # Schéma PostgreSQL complet (7 tables, RLS, triggers, RPC, Cron)
│   ├── config.toml                   # Config Edge Function
│   └── functions/
│       ├── send-reminders/index.ts   # Edge Function d'envoi des rappels & tests manuels
│       └── _shared/                  # cors.ts & client FCM HTTP v1 natif Web Crypto
├── scripts/
│   └── generate-icons.py             # Régénération des icônes PWA
└── tests/
    ├── core.test.mjs                 # Tests unitaires Node (dates, fins de mois, non-duplication, stats)
    └── rls-checklist.sql             # Vérifications SQL RLS & intégrité après déploiement
```

---

## 2. Configuration manuelle de Supabase

1. Créez un projet sur [Supabase](https://supabase.com).
2. Ouvrez **SQL Editor** → collez et exécutez l'intégralité de [`supabase/schema.sql`](supabase/schema.sql).
   - Cela crée les 7 tables demandées : `profiles`, `traites`, `echeances`, `paiements`, `notification_settings`, `notification_devices`, `notification_logs`.
   - Active **Row Level Security (RLS)** sur toutes les tables.
   - Crée les triggers d'audit immuable sur `paiements`, la protection contre le `DELETE` physique d'un paiement, les snapshots (`traite_name_snapshot`, `beneficiary_snapshot`) et les fonctions RPC de génération mensuelle (`generate_echeances_for_traite`, `refresh_echeance_statuses`, `sync_all_user_echeances`).
3. Dans **Authentication → URL Configuration**, ajoutez l'URL finale de votre site (ex. `https://gestion-pro.pages.dev`) dans *Site URL* et *Redirect URLs*.
4. Dans **Project Settings → API**, récupérez :
   - `Project URL`
   - `anon public key` *(NE JAMAIS copier `service_role` dans le frontend !)*

---

## 3. Configuration de Firebase Cloud Messaging (FCM)

1. Créez un projet sur [Firebase Console](https://console.firebase.google.com).
2. Ajoutez une application **Web** et récupérez les paramètres publics :
   - `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`.
3. Allez dans **Paramètres du projet → Cloud Messaging → Certificats push Web** et générez une **paire de clés VAPID**. Copiez la clé publique (`vapidKey`).
4. Allez dans **Paramètres du projet → Comptes de service → Générer une nouvelle clé privée** (fichier JSON).
   - ⚠️ **Ne commitez jamais ce fichier JSON dans GitHub.** Il va uniquement dans les secrets backend Supabase.

---

## 4. Déploiement de l'Edge Function & Supabase Cron

Installez la [CLI Supabase](https://supabase.com/docs/guides/cli), connectez-vous et liez votre projet :

```bash
supabase login
supabase link --project-ref VOTRE_PROJECT_REF
```

Configurez les secrets serveur :

```bash
supabase secrets set CRON_SECRET="UNE_CHAINE_ALEATOIRE_TRES_LONGUE_64_CHARS"
supabase secrets set FIREBASE_SERVICE_ACCOUNT_JSON="$(cat chemin/vers/service-account.json)"
```

*(Les variables `SUPABASE_URL`, `SUPABASE_ANON_KEY` et `SUPABASE_SERVICE_ROLE_KEY` sont injectées automatiquement par Supabase.)*

Déployez la fonction `send-reminders` :

```bash
supabase functions deploy send-reminders --no-verify-jwt
```

Activez ensuite **pg_cron** et **pg_net** dans **Database → Extensions**, enregistrez vos secrets Vault et décommentez le bloc `cron.schedule(...)` en bas de `supabase/schema.sql` :

```sql
select vault.create_secret('https://VOTRE_PROJECT_REF.supabase.co', 'project_url');
select vault.create_secret('VOTRE_CRON_SECRET', 'cron_secret');
```

La tâche Cron vérifie toutes les **5 minutes** les rappels à envoyer selon l'heure exacte et le fuseau horaire de chaque utilisateur. Un paiement enregistré coupe immédiatement tout rappel futur sur l'échéance concernée.

---

## 5. Configuration frontend & déploiement

### Option A : `config/config.js`
Renseignez vos clés publiques Supabase et Firebase dans `config/config.js` (voir modèle `config/config.example.js`).

### Option B : Écran de configuration initiale
Si `config/config.js` reste vide, l'application affiche automatiquement un écran sécurisé permettant de tester et enregistrer l'URL et la clé `anon` Supabase dans le navigateur, puis la configuration Firebase publique dans **Paramètres & PWA**.

### Dépôt GitHub privé + Cloudflare Pages
1. Créez un dépôt privé GitHub et poussez le contenu de `gestion-pro-traites/`.
2. Dans **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
3. Sélectionnez votre dépôt privé :
   - **Framework preset** : `None`
   - **Build command** : *(laisser vide)*
   - **Build output directory** : `/` (ou `.`)
4. Déployez ! Les fichiers `_headers` et `_redirects` sont appliqués automatiquement.

*(Compatible également avec GitHub Pages en activant Pages sur la branche `main`, dossier `/root`.)*

---

## 6. Installation PWA (Android & iOS)

- **Android (Chrome)** : ouvrez l'URL HTTPS → menu `⋮` → *Installer l'application*.
- **iPhone / iPad (Safari, iOS 16.4+)** : ouvrez l'URL HTTPS dans Safari → bouton **Partager** → *Sur l'écran d'accueil* → lancez l'application depuis l'icône installée pour activer les notifications Push.

---

## 7. Lancer les tests locaux

Tests unitaires automatisés (logique de dates, 28/29/30/31 jours, années bissextiles, non-duplication, statistiques basées uniquement sur les paiements confirmés, validation) :

```bash
node --test tests/core.test.mjs
```

Après déploiement sur Supabase, exécutez également [`tests/rls-checklist.sql`](tests/rls-checklist.sql) dans le SQL Editor pour vérifier l'isolation RLS, les contraintes d'unicité et les calculs PostgreSQL.

---

## 8. État honnête des tests réalisés vs validations manuelles requises

**Testé automatiquement en local (dans cet environnement)** :
- Génération d'échéances sur plusieurs années, années bissextiles, fins de mois (28, 29, 30, 31)
- Idempotence / absence de doublons d'échéances
- Respect strict de `end_date` et `total_installments`
- Arithmétique monétaire exacte en centimes et séparation prévisionnel vs réellement payé
- Statistiques filtrées (mois, année, traite, statut) ignorant les paiements annulés
- Validation des formulaires et rendu UI dans un navigateur réel

**Nécessite vos vrais identifiants et appareils physiques (non simulés)** :
1. Exécution réelle de `supabase/schema.sql` et test d'isolation RLS entre 2 comptes réels Supabase.
2. Synchronisation temps réel entre deux appareils physiques connectés au même projet Supabase.
3. Déploiement de l'Edge Function `send-reminders` + activation de `pg_cron` avec votre compte de service Firebase.
4. Réception réelle des notifications Push FCM (application fermée) sur un téléphone **Android** et un **iPhone (iOS 16.4+)** après installation PWA.
5. Vérification finale de l'installation « Ajouter à l'écran d'accueil » sur Android et iOS.
