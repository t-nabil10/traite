/**
 * Helpers DOM sécurisés (échappement XSS, toasts, modales, confirmation, drawers).
 */

import { icon } from "./icons.js";

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function statusLabelFr(status) {
  const map = {
    active: "Active",
    suspended: "Suspendue",
    completed: "Terminée",
    upcoming: "À venir",
    due: "À payer",
    paid: "Payée",
    overdue: "En retard",
    cancelled: "Annulée",
    confirmed: "Confirmé",
    sent: "Envoyée",
    failed: "Échec",
    skipped: "Ignorée",
    invalid_token: "Token invalide",
    before_due: "Avant échéance",
    due_day: "Jour J",
    daily_overdue: "Répétition retard",
    test: "Test",
  };
  return map[status] || status;
}

export function badge(status, labelOverride = null) {
  return `<span class="badge badge--${escapeHtml(status)}">${escapeHtml(labelOverride || statusLabelFr(status))}</span>`;
}

let toastContainer = null;

function ensureToastContainer() {
  if (!toastContainer) {
    toastContainer = document.createElement("div");
    toastContainer.className = "toast-container";
    toastContainer.setAttribute("aria-live", "polite");
    document.body.appendChild(toastContainer);
  }
  return toastContainer;
}

export function showToast(message, type = "info", duration = 4200) {
  const container = ensureToastContainer();
  const el = document.createElement("div");
  el.className = `toast toast--${type}`;
  const iconName =
    type === "success"
      ? "checkCircle"
      : type === "error"
      ? "alertTriangle"
      : type === "warning"
      ? "clock"
      : "info";

  el.innerHTML = `
    <span class="toast__icon">${icon(iconName, 18)}</span>
    <span style="flex:1;line-height:1.4;">${escapeHtml(message)}</span>
    <button class="toast__close" type="button" aria-label="Fermer">${icon("x", 16)}</button>
  `;

  const remove = () => {
    el.style.opacity = "0";
    el.style.transform = "translateY(-6px)";
    el.style.transition = "all 180ms ease";
    setTimeout(() => el.remove(), 190);
  };

  el.querySelector(".toast__close")?.addEventListener("click", remove);
  container.appendChild(el);
  if (duration > 0) {
    setTimeout(remove, duration);
  }
}

export function openModal({ title, bodyHtml, footerHtml = "", size = "", onMount = null }) {
  const overlay = document.createElement("div");
  overlay.className = "overlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");

  overlay.innerHTML = `
    <div class="modal ${size ? `modal--${size}` : ""}">
      <div class="modal__header">
        <h2>${escapeHtml(title)}</h2>
        <button type="button" class="btn btn--ghost btn--icon" data-close-modal aria-label="Fermer">
          ${icon("x", 20)}
        </button>
      </div>
      <div class="modal__body">${bodyHtml}</div>
      ${footerHtml ? `<div class="modal__footer">${footerHtml}</div>` : ""}
    </div>
  `;

  const close = () => {
    document.removeEventListener("keydown", onKeyDown);
    overlay.remove();
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape") close();
  };

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay || e.target.closest("[data-close-modal]")) {
      close();
    }
  });

  document.addEventListener("keydown", onKeyDown);
  document.body.appendChild(overlay);

  if (typeof onMount === "function") {
    onMount(overlay, close);
  }
  return { overlay, close };
}

export function openDrawer({ title, bodyHtml, footerHtml = "", onMount = null }) {
  const overlay = document.createElement("div");
  overlay.className = "overlay overlay--drawer";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");

  overlay.innerHTML = `
    <div class="drawer">
      <div class="modal__header">
        <h2>${escapeHtml(title)}</h2>
        <button type="button" class="btn btn--ghost btn--icon" data-close-drawer aria-label="Fermer">
          ${icon("x", 20)}
        </button>
      </div>
      <div class="modal__body">${bodyHtml}</div>
      ${footerHtml ? `<div class="modal__footer">${footerHtml}</div>` : ""}
    </div>
  `;

  const close = () => {
    document.removeEventListener("keydown", onKeyDown);
    overlay.remove();
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape") close();
  };

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay || e.target.closest("[data-close-drawer]")) {
      close();
    }
  });

  document.addEventListener("keydown", onKeyDown);
  document.body.appendChild(overlay);

  if (typeof onMount === "function") {
    onMount(overlay, close);
  }
  return { overlay, close };
}

export function confirmDialog({
  title,
  message,
  confirmLabel = "Confirmer",
  cancelLabel = "Annuler",
  danger = false,
  inputLabel = null,
  inputPlaceholder = "",
  inputRequired = false,
}) {
  return new Promise((resolve) => {
    const bodyHtml = `
      <p style="font-size:0.92rem;color:var(--text-secondary);line-height:1.55;">${escapeHtml(message)}</p>
      ${
        inputLabel
          ? `<div class="field mt-4">
              <label class="field__label" for="confirm-extra-input">${escapeHtml(inputLabel)}${inputRequired ? ' <span class="req">*</span>' : ""}</label>
              <input id="confirm-extra-input" class="input" type="text" placeholder="${escapeHtml(inputPlaceholder)}" ${inputRequired ? "required" : ""}/>
              <span class="field__error" id="confirm-extra-error" hidden></span>
            </div>`
          : ""
      }
    `;
    const footerHtml = `
      <button type="button" class="btn btn--secondary" data-close-modal>${escapeHtml(cancelLabel)}</button>
      <button type="button" class="btn ${danger ? "btn--danger" : "btn--primary"}" id="confirm-ok-btn">${escapeHtml(confirmLabel)}</button>
    `;

    let settled = false;
    const { overlay, close } = openModal({
      title,
      bodyHtml,
      footerHtml,
      size: "sm",
      onMount(el, closeFn) {
        const input = el.querySelector("#confirm-extra-input");
        const errEl = el.querySelector("#confirm-extra-error");
        el.querySelector("#confirm-ok-btn")?.addEventListener("click", () => {
          if (input && inputRequired && !input.value.trim()) {
            if (errEl) {
              errEl.textContent = "Ce champ est obligatoire.";
              errEl.hidden = false;
            }
            return;
          }
          settled = true;
          const result = inputLabel ? { confirmed: true, value: input?.value.trim() || "" } : true;
          closeFn();
          resolve(result);
        });
      },
    });

    const origRemove = overlay.remove.bind(overlay);
    overlay.remove = () => {
      origRemove();
      if (!settled) {
        settled = true;
        resolve(inputLabel ? { confirmed: false, value: "" } : false);
      }
    };
    void close;
  });
}

export function downloadCsv(filename, headers, rows) {
  const esc = (cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`;
  const lines = [
    headers.map(esc).join(";"),
    ...rows.map((r) => r.map(esc).join(";")),
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
