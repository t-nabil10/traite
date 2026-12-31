/**
 * Vues d'authentification et de configuration initiale Supabase.
 * Aucune donnée fictive ni base locale de simulation.
 */

import { getConfig, saveRuntimeConfig } from "../config.js";
import { resetSupabaseClient, testSupabaseConnection } from "../supabase.js";
import {
  requestPasswordReset,
  signInWithEmail,
  signUpWithEmail,
  updateUserPassword,
} from "../auth.js";
import { escapeHtml, showToast } from "../utils/dom.js";
import { icon } from "../utils/icons.js";
import { validateSupabaseConfig } from "../utils/validators.js";

function renderAuthShell(cardHtml, wide = false) {
  return `
    <div class="auth-page">
      <section class="auth-hero">
        <div class="auth-hero__brand">
          <img src="./assets/icons/icon-128.png" alt="Gestion Pro" />
          <div>
            <div class="auth-hero__brand-name">Gestion Pro</div>
            <div class="auth-hero__brand-sub">Traites &amp; Échéances</div>
          </div>
        </div>

        <div class="auth-hero__content">
          <h1 class="auth-hero__title">Pilotez vos engagements mensuels en toute sérénité.</h1>
          <p class="auth-hero__text">
            Un espace personnel clair, sécurisé et synchronisé sur tous vos appareils pour suivre chaque traite, échéance, paiement et rappel push.
          </p>
          <div class="auth-features">
            <div class="auth-feature">
              <span class="auth-feature__icon">${icon("calendar", 16)}</span>
              <span>Échéances générées automatiquement sans doublon (gestion 28, 29, 30 et 31 jours).</span>
            </div>
            <div class="auth-feature">
              <span class="auth-feature__icon">${icon("shield", 16)}</span>
              <span>Historique permanent des paiements avec traçabilité complète et sécurité RLS Supabase.</span>
            </div>
            <div class="auth-feature">
              <span class="auth-feature__icon">${icon("bell", 16)}</span>
              <span>Rappels push personnalisables par traite via Firebase Cloud Messaging &amp; Supabase Cron.</span>
            </div>
          </div>
        </div>

        <div class="auth-hero__footer">
          Données hébergées dans votre propre instance Supabase PostgreSQL · PWA installable Android &amp; iOS
        </div>
      </section>

      <main class="auth-panel">
        <div class="auth-card ${wide ? "auth-card--wide" : ""} animate-fade-up">
          <div class="auth-card__mobile-brand">
            <img src="./assets/icons/icon-96.png" alt="Gestion Pro" />
            <div>
              <div class="fw-700 text-navy">Gestion Pro</div>
              <div class="text-xs text-teal fw-500">Traites &amp; Échéances</div>
            </div>
          </div>
          ${cardHtml}
        </div>
      </main>
    </div>
  `;
}

/**
 * Écran affiché lorsque `config/config.js` n'a pas encore de vraies clés Supabase.
 */
export function renderSetupConfigView(root, onConfigured) {
  const cfg = getConfig();
  root.innerHTML = renderAuthShell(
    `
    <div class="auth-card__header">
      <h1>Connexion à Supabase</h1>
      <p>Renseignez l'URL et la clé publique <code>anon</code> de votre projet Supabase (protégée par RLS) pour démarrer. Aucune clé <code>service_role</code> n'est requise côté frontend.</p>
    </div>

    <div class="alert alert--info mb-4">
      ${icon("info", 17)}
      <span>Exécutez d'abord le fichier <strong>supabase/schema.sql</strong> dans le SQL Editor de Supabase. Vous pouvez aussi renseigner ces valeurs directement dans <code>config/config.js</code>.</span>
    </div>

    <form id="setup-form" class="form-grid" novalidate>
      <div class="field">
        <label class="field__label" for="cfg-sb-url">URL du projet Supabase <span class="req">*</span></label>
        <input id="cfg-sb-url" class="input" type="url" placeholder="https://xxxxxxxxxxxx.supabase.co" value="${escapeHtml(cfg.supabase.url)}" required />
      </div>
      <div class="field">
        <label class="field__label" for="cfg-sb-key">Clé publique Supabase (anon key) <span class="req">*</span></label>
        <textarea id="cfg-sb-key" class="textarea" style="min-height:76px;resize:none;font-family:monospace;font-size:0.78rem;" placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6..." required>${escapeHtml(cfg.supabase.anonKey)}</textarea>
      </div>
      <button type="submit" class="btn btn--teal btn--block" id="cfg-submit-btn">
        ${icon("check", 17)}
        <span>Tester et enregistrer la connexion</span>
      </button>
    </form>
  `,
    true,
  );

  root.querySelector("#setup-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const url = root.querySelector("#cfg-sb-url").value.trim().replace(/\/+$/, "");
    const anonKey = root.querySelector("#cfg-sb-key").value.trim();

    if (!validateSupabaseConfig(url, anonKey)) {
      showToast("Veuillez saisir une URL Supabase valide et une clé anon complète.", "error");
      return;
    }

    const btn = root.querySelector("#cfg-submit-btn");
    btn.disabled = true;
    try {
      await testSupabaseConnection(url, anonKey);
      saveRuntimeConfig({ supabase: { url, anonKey } });
      resetSupabaseClient();
      showToast("Connexion à Supabase vérifiée avec succès.", "success");
      if (onConfigured) await onConfigured();
    } catch (err) {
      showToast(err.message || "Impossible de se connecter à Supabase.", "error");
    } finally {
      btn.disabled = false;
    }
  });
}

export function renderAuthView(root, mode = "login", { onModeChange, onAuthenticated } = {}) {
  let content = "";

  if (mode === "register") {
    content = `
      <div class="auth-card__header">
        <h1>Créer un compte</h1>
        <p>Vos traites et paiements sont strictement privés et isolés via RLS.</p>
      </div>
      <form id="auth-form" class="form-grid" novalidate>
        <div class="field">
          <label class="field__label" for="auth-name">Nom complet</label>
          <input id="auth-name" class="input" type="text" placeholder="Votre nom" autocomplete="name" />
        </div>
        <div class="field">
          <label class="field__label" for="auth-email">Adresse e-mail <span class="req">*</span></label>
          <input id="auth-email" class="input" type="email" placeholder="exemple@domaine.com" autocomplete="email" required />
        </div>
        <div class="field">
          <label class="field__label" for="auth-password">Mot de passe <span class="req">*</span></label>
          <input id="auth-password" class="input" type="password" placeholder="6 caractères minimum" autocomplete="new-password" minlength="6" required />
        </div>
        <button type="submit" class="btn btn--teal btn--block" id="auth-submit-btn">Créer mon espace sécurisé</button>
      </form>
      <div class="auth-links">
        <span class="text-muted">Déjà un compte ?</span>
        <button type="button" class="fw-600 text-teal" data-auth-mode="login">Se connecter</button>
      </div>
    `;
  } else if (mode === "forgot") {
    content = `
      <div class="auth-card__header">
        <h1>Mot de passe oublié</h1>
        <p>Saisissez votre adresse e-mail pour recevoir un lien sécurisé de réinitialisation.</p>
      </div>
      <form id="auth-form" class="form-grid" novalidate>
        <div class="field">
          <label class="field__label" for="auth-email">Adresse e-mail <span class="req">*</span></label>
          <input id="auth-email" class="input" type="email" placeholder="exemple@domaine.com" autocomplete="email" required />
        </div>
        <button type="submit" class="btn btn--primary btn--block" id="auth-submit-btn">Envoyer le lien de récupération</button>
      </form>
      <div class="auth-links">
        <button type="button" class="fw-600 text-teal" data-auth-mode="login">← Retour à la connexion</button>
      </div>
    `;
  } else if (mode === "reset-password") {
    content = `
      <div class="auth-card__header">
        <h1>Nouveau mot de passe</h1>
        <p>Choisissez un nouveau mot de passe sécurisé pour votre compte.</p>
      </div>
      <form id="auth-form" class="form-grid" novalidate>
        <div class="field">
          <label class="field__label" for="auth-password">Nouveau mot de passe <span class="req">*</span></label>
          <input id="auth-password" class="input" type="password" placeholder="6 caractères minimum" autocomplete="new-password" minlength="6" required />
        </div>
        <button type="submit" class="btn btn--teal btn--block" id="auth-submit-btn">Mettre à jour le mot de passe</button>
      </form>
    `;
  } else {
    content = `
      <div class="auth-card__header">
        <h1>Connexion</h1>
        <p>Accédez à votre tableau de bord personnel de traites et d'échéances.</p>
      </div>
      <form id="auth-form" class="form-grid" novalidate>
        <div class="field">
          <label class="field__label" for="auth-email">Adresse e-mail <span class="req">*</span></label>
          <input id="auth-email" class="input" type="email" placeholder="exemple@domaine.com" autocomplete="email" required />
        </div>
        <div class="field">
          <label class="field__label" for="auth-password">Mot de passe <span class="req">*</span></label>
          <input id="auth-password" class="input" type="password" placeholder="••••••••" autocomplete="current-password" required />
        </div>
        <button type="submit" class="btn btn--primary btn--block" id="auth-submit-btn">Se connecter</button>
      </form>
      <div class="auth-links">
        <button type="button" class="text-muted fw-500" data-auth-mode="forgot">Mot de passe oublié ?</button>
        <button type="button" class="fw-600 text-teal" data-auth-mode="register">Créer un compte</button>
      </div>
    `;
  }

  root.innerHTML = renderAuthShell(content);

  root.querySelectorAll("[data-auth-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (onModeChange) onModeChange(btn.dataset.authMode);
    });
  });

  root.querySelector("#auth-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = root.querySelector("#auth-submit-btn");
    btn.disabled = true;
    try {
      if (mode === "login") {
        const email = root.querySelector("#auth-email").value;
        const password = root.querySelector("#auth-password").value;
        if (!email || !password) throw new Error("Veuillez renseigner votre e-mail et votre mot de passe.");
        await signInWithEmail(email, password);
        showToast("Connexion réussie.", "success");
        if (onAuthenticated) await onAuthenticated();
      } else if (mode === "register") {
        const fullName = root.querySelector("#auth-name").value;
        const email = root.querySelector("#auth-email").value;
        const password = root.querySelector("#auth-password").value;
        if (!email || password.length < 6) {
          throw new Error("Saisissez un e-mail valide et un mot de passe d'au moins 6 caractères.");
        }
        const res = await signUpWithEmail(email, password, fullName);
        if (res.session) {
          showToast("Compte créé et connecté !", "success");
          if (onAuthenticated) await onAuthenticated();
        } else {
          showToast("Compte créé ! Vérifiez votre boîte mail pour confirmer votre adresse.", "info", 7000);
          if (onModeChange) onModeChange("login");
        }
      } else if (mode === "forgot") {
        const email = root.querySelector("#auth-email").value;
        if (!email) throw new Error("Veuillez saisir votre adresse e-mail.");
        await requestPasswordReset(email);
        showToast("Si un compte existe avec cet e-mail, un lien de réinitialisation a été envoyé.", "success", 6500);
        if (onModeChange) onModeChange("login");
      } else if (mode === "reset-password") {
        const password = root.querySelector("#auth-password").value;
        if (password.length < 6) throw new Error("Le mot de passe doit contenir au moins 6 caractères.");
        await updateUserPassword(password);
        showToast("Mot de passe mis à jour avec succès.", "success");
        window.location.hash = "#/dashboard";
      }
    } catch (err) {
      showToast(err.message || "Une erreur est survenue.", "error");
    } finally {
      btn.disabled = false;
    }
  });
}
