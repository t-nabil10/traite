/**
 * Arithmétique monétaire exacte (en centimes entiers) et formatage français.
 */

export const SUPPORTED_CURRENCIES = [
  { code: "MAD", label: "Dirham marocain (DH)", suffix: "DH" },
  { code: "EUR", label: "Euro (€)", suffix: "€" },
  { code: "USD", label: "Dollar américain ($)", suffix: "$" },
  { code: "CAD", label: "Dollar canadien (CA$)", suffix: "CA$" },
  { code: "CHF", label: "Franc suisse (CHF)", suffix: "CHF" },
  { code: "TND", label: "Dinar tunisien (DT)", suffix: "DT" },
  { code: "DZD", label: "Dinar algérien (DA)", suffix: "DA" },
  { code: "XOF", label: "Franc CFA (FCFA)", suffix: "FCFA" },
];

export function toCents(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function fromCents(cents) {
  return Math.round(cents) / 100;
}

export function sumAmounts(values) {
  let totalCents = 0;
  for (const v of values) {
    totalCents += toCents(v);
  }
  return fromCents(totalCents);
}

export function roundAmount(value) {
  return fromCents(toCents(value));
}

export function formatMoney(amount, currency = "MAD") {
  const safe = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  const numStr = new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
    .format(safe)
    .replace(/\u202f/g, " ");

  const entry = SUPPORTED_CURRENCIES.find((c) => c.code === currency);
  const suffix = entry ? entry.suffix : currency;
  return `${numStr} ${suffix}`;
}

export function formatMoneyCompact(amount, currency = "MAD") {
  const safe = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  const entry = SUPPORTED_CURRENCIES.find((c) => c.code === currency);
  const suffix = entry ? entry.suffix : currency;
  if (Math.abs(safe) >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(1).replace(".", ",")} M ${suffix}`;
  }
  if (Math.abs(safe) >= 1_000) {
    return `${(safe / 1_000).toFixed(1).replace(".", ",")} k ${suffix}`;
  }
  return `${Math.round(safe)} ${suffix}`;
}
