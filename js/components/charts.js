/**
 * Graphiques SVG purs, responsives et nets (zéro dépendance externe).
 */

import { getMonthShortLabelFr } from "../utils/dates.js";
import { escapeHtml } from "../utils/dom.js";
import { formatMoney, formatMoneyCompact } from "../utils/money.js";

/**
 * Histogramme vertical SVG pour l'évolution mensuelle des paiements réellement effectués.
 */
export function renderMonthlyBarChart(series, currency = "MAD") {
  if (!series || series.length === 0) {
    return `<p class="text-sm text-muted" style="padding:1.5rem 0;text-align:center;">Aucun paiement enregistré sur cette période.</p>`;
  }

  const maxVal = Math.max(...series.map((d) => d.total), 1);
  const w = Math.max(540, series.length * 64);
  const h = 230;
  const padLeft = 64;
  const padRight = 18;
  const padTop = 26;
  const padBottom = 42;
  const chartW = w - padLeft - padRight;
  const chartH = h - padTop - padBottom;
  const slotW = chartW / series.length;
  const barW = Math.min(38, Math.max(18, slotW * 0.56));

  const gridLines = [0, 0.25, 0.5, 0.75, 1]
    .map((ratio) => {
      const y = padTop + chartH * (1 - ratio);
      const val = maxVal * ratio;
      return `
        <line x1="${padLeft}" y1="${y}" x2="${w - padRight}" y2="${y}" stroke="#E2E8F0" stroke-dasharray="${ratio === 0 ? "0" : "4 4"}" />
        <text x="${padLeft - 8}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="#64748B" font-family="Inter, sans-serif">${escapeHtml(formatMoneyCompact(val, currency))}</text>
      `;
    })
    .join("");

  const bars = series
    .map((d, idx) => {
      const barH = Math.max(2, (d.total / maxVal) * chartH);
      const x = padLeft + idx * slotW + (slotW - barW) / 2;
      const y = padTop + chartH - barH;
      const monthNum = Number(d.ym.slice(5, 7));
      const shortYear = d.ym.slice(2, 4);
      const label = `${getMonthShortLabelFr(monthNum)} ${shortYear}`;
      return `
        <g>
          <title>${escapeHtml(label)} : ${escapeHtml(formatMoney(d.total, currency))}</title>
          <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="6" fill="url(#gpBarGrad)" />
          <text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" font-size="10" font-weight="600" fill="#0B1F3A" font-family="Inter, sans-serif">${escapeHtml(formatMoneyCompact(d.total, currency))}</text>
          <text x="${x + barW / 2}" y="${h - 16}" text-anchor="middle" font-size="10.5" fill="#475569" font-family="Inter, sans-serif">${escapeHtml(label)}</text>
        </g>
      `;
    })
    .join("");

  return `
    <div class="chart-box">
      <svg class="chart-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Évolution mensuelle des paiements enregistrés">
        <defs>
          <linearGradient id="gpBarGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#14B8A6"/>
            <stop offset="100%" stop-color="#0B1F3A"/>
          </linearGradient>
        </defs>
        ${gridLines}
        ${bars}
      </svg>
    </div>
  `;
}

/**
 * Barres horizontales de répartition des paiements par traite.
 */
export function renderHorizontalBreakdown(items, currency = "MAD") {
  if (!items || items.length === 0) {
    return `<p class="text-sm text-muted" style="padding:1rem 0;">Aucun paiement confirmé à répartir.</p>`;
  }
  const totalAll = items.reduce((acc, it) => acc + it.total, 0) || 1;
  return `
    <div class="hbar-list">
      ${items
        .map((it) => {
          const pct = Math.round((it.total / totalAll) * 100);
          return `
          <div class="hbar-item">
            <div class="hbar-item__top">
              <span class="fw-600 text-navy truncate" style="flex:1;">${escapeHtml(it.name)} <span class="text-xs text-muted fw-500">(${it.count} paiement${it.count > 1 ? "s" : ""})</span></span>
              <span class="fw-700 tabular text-navy" style="white-space:nowrap;">${escapeHtml(formatMoney(it.total, currency))} <span class="text-xs text-muted fw-500">· ${pct}%</span></span>
            </div>
            <div class="hbar-item__track">
              <div class="hbar-item__fill" style="width:${Math.max(2, pct)}%;"></div>
            </div>
          </div>`;
        })
        .join("")}
    </div>
  `;
}
