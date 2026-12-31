/**
 * Utilitaires de dates déterministes (sans décalage UTC involontaire).
 * Toutes les dates métier sont manipulées au format ISO local `YYYY-MM-DD`.
 */

const MONTHS_FR = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

const MONTHS_SHORT_FR = [
  "janv.", "févr.", "mars", "avr.", "mai", "juin",
  "juil.", "août", "sept.", "oct.", "nov.", "déc.",
];

export function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function getDaysInMonth(year, month1to12) {
  if (month1to12 === 2) return isLeapYear(year) ? 29 : 28;
  if ([4, 6, 9, 11].includes(month1to12)) return 30;
  return 31;
}

export function pad2(n) {
  return String(n).padStart(2, "0");
}

/**
 * Construit `YYYY-MM-DD` en ajustant le jour demandé (ex: 31 -> 28/29/30).
 */
export function computeMonthlyDueDate(year, month1to12, paymentDay) {
  const maxDay = getDaysInMonth(year, month1to12);
  const clampedDay = Math.max(1, Math.min(Number(paymentDay) || 1, maxDay));
  return `${year}-${pad2(month1to12)}-${pad2(clampedDay)}`;
}

export function parseIsoDate(iso) {
  if (!iso || typeof iso !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return null;
  const maxDay = getDaysInMonth(year, month);
  if (day < 1 || day > maxDay) return null;
  return { year, month, day };
}

export function getTodayIso(timeZone = undefined) {
  try {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || undefined,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const parts = fmt.formatToParts(new Date());
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback horloge locale
  }
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function addMonthsToYm(year, month1to12, offset) {
  const total = year * 12 + (month1to12 - 1) + offset;
  return {
    year: Math.floor(total / 12),
    month: (total % 12) + 1,
  };
}

export function compareIsoDates(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function diffDaysIso(targetIso, fromIso) {
  const t = parseIsoDate(targetIso);
  const f = parseIsoDate(fromIso);
  if (!t || !f) return 0;
  const tUtc = Date.UTC(t.year, t.month - 1, t.day);
  const fUtc = Date.UTC(f.year, f.month - 1, f.day);
  return Math.round((tUtc - fUtc) / 86_400_000);
}

export function formatDateFr(iso) {
  const p = parseIsoDate(iso);
  if (!p) return "—";
  return `${pad2(p.day)} ${MONTHS_FR[p.month - 1]} ${p.year}`;
}

export function formatDateShortFr(iso) {
  const p = parseIsoDate(iso);
  if (!p) return "—";
  return `${pad2(p.day)}/${pad2(p.month)}/${p.year}`;
}

export function formatDateTimeFr(timestamp) {
  if (!timestamp) return "—";
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function getMonthLabelFr(year, month1to12) {
  return `${MONTHS_FR[month1to12 - 1]} ${year}`;
}

export function getMonthShortLabelFr(month1to12) {
  return MONTHS_SHORT_FR[month1to12 - 1] || "";
}

export function getDayAndShortMonth(iso) {
  const p = parseIsoDate(iso);
  if (!p) return { day: "--", month: "---" };
  return {
    day: pad2(p.day),
    month: MONTHS_SHORT_FR[p.month - 1],
  };
}

export function getYearMonthKey(iso) {
  const p = parseIsoDate(iso);
  if (!p) return "";
  return `${p.year}-${pad2(p.month)}`;
}

export function relativeDueLabel(dueIso, todayIso) {
  const diff = diffDaysIso(dueIso, todayIso);
  if (diff === 0) return "Aujourd'hui";
  if (diff === 1) return "Demain";
  if (diff > 1) return `Dans ${diff} j`;
  if (diff === -1) return "En retard de 1 j";
  return `En retard de ${Math.abs(diff)} j`;
}

export { MONTHS_FR, MONTHS_SHORT_FR };
