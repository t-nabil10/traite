/**
 * Guide d'installation PWA adapté à Android, iOS (Safari) et Desktop.
 */

import { getState } from "../store.js";
import { isStandaloneMode, triggerAndroidInstall } from "../services/pwa.service.js";
import { icon } from "../utils/icons.js";
import { openModal, showToast } from "../utils/dom.js";

export function renderInstallGuideHtml() {
  const standalone = isStandaloneMode();
  const hasPrompt = Boolean(getState().deferredInstallPrompt);

  if (standalone) {
    return `
      <div class="alert alert--success">
        ${icon("checkCircle", 18)}
        <span>L'application est déjà installée en mode <strong>standalone</strong> sur cet appareil.</span>
      </div>
    `;
  }

  return `
    ${
      hasPrompt
        ? `<div class="mb-4">
            <button type="button" class="btn btn--teal btn--block" id="pwa-install-native-btn">
              ${icon("download", 18)}
              <span>Installer Gestion Pro sur cet appareil</span>
            </button>
          </div>`
        : ""
    }

    <div class="grid-2">
      <div>
        <h4 class="mb-2" style="display:flex;align-items:center;gap:0.4rem;">
          ${icon("smartphone", 17)} Android (Chrome)
        </h4>
        <div class="install-steps">
          <div class="install-step">
            <div class="install-step__num">1</div>
            <p>Ouvrez l'application dans <strong>Google Chrome</strong>.</p>
          </div>
          <div class="install-step">
            <div class="install-step__num">2</div>
            <p>Touchez le menu <strong>⋮</strong> en haut à droite puis <strong>« Installer l'application »</strong> ou <strong>« Ajouter à l'écran d'accueil »</strong>.</p>
          </div>
          <div class="install-step">
            <div class="install-step__num">3</div>
            <p>Autorisez ensuite les notifications dans l'onglet <strong>Rappels</strong> pour recevoir vos alertes même app fermée.</p>
          </div>
        </div>
      </div>

      <div>
        <h4 class="mb-2" style="display:flex;align-items:center;gap:0.4rem;">
          ${icon("share", 17)} iPhone / iPad (Safari)
        </h4>
        <div class="install-steps">
          <div class="install-step">
            <div class="install-step__num">1</div>
            <p>Ouvrez l'application dans <strong>Safari</strong> (iOS 16.4 ou supérieur requis pour les notifications push).</p>
          </div>
          <div class="install-step">
            <div class="install-step__num">2</div>
            <p>Appuyez sur le bouton <strong>Partager</strong> puis choisissez <strong>« Sur l'écran d'accueil »</strong>.</p>
          </div>
          <div class="install-step">
            <div class="install-step__num">3</div>
            <p>Lancez l'icône <strong>Gestion Pro</strong> depuis l'écran d'accueil, connectez-vous et activez les notifications.</p>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function openInstallGuideModal() {
  openModal({
    title: "Installer l'application (PWA)",
    bodyHtml: renderInstallGuideHtml(),
    footerHtml: `<button type="button" class="btn btn--primary" data-close-modal>Compris</button>`,
    size: "lg",
    onMount(overlay, close) {
      overlay.querySelector("#pwa-install-native-btn")?.addEventListener("click", async () => {
        const res = await triggerAndroidInstall(getState().deferredInstallPrompt);
        if (res.outcome === "accepted") {
          showToast("Installation lancée !", "success");
          close();
        }
      });
    },
  });
}
