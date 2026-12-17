import type { Job } from "./types";

// The client is in India; render dates the same on the server (UTC on Vercel) and in the browser.
const TZ = "Asia/Kolkata";

const UNIT_SUFFIX: Record<string, string> = { LPA: " LPA", annual: " / year", monthly: " / month" };
const CURRENCY_SYMBOL: Record<string, string> = { INR: "₹", USD: "$", EUR: "€", GBP: "£", AED: "AED " };

function num(n: number) {
  return Number.isInteger(n) ? n.toString() : n.toFixed(1).replace(/\.0$/, "");
}

export function formatMoney(amount: number | null, currency = "INR", unit = "LPA") {
  if (amount === null || amount === undefined) return null;
  const symbol = CURRENCY_SYMBOL[currency] ?? `${currency} `;
  const value = unit === "LPA" ? num(Number(amount)) : Number(amount).toLocaleString("en-IN");
  return `${symbol}${value}${UNIT_SUFFIX[unit] ?? ""}`;
}

export function formatSalaryRange(job: Pick<Job, "salary_min" | "salary_max" | "salary_currency" | "salary_unit">) {
  const { salary_min: min, salary_max: max, salary_currency: cur, salary_unit: unit } = job;
  if (min === null && max === null) return "Not specified";
  const symbol = CURRENCY_SYMBOL[cur] ?? `${cur} `;
  const fmt = (n: number) => (unit === "LPA" ? num(Number(n)) : Number(n).toLocaleString("en-IN"));
  if (min !== null && max !== null) return `${symbol}${fmt(min)}–${fmt(max)}${UNIT_SUFFIX[unit] ?? ""}`;
  return min !== null ? `From ${formatMoney(min, cur, unit)}` : `Up to ${formatMoney(max, cur, unit)}`;
}

export function formatExperience(min: number | null, max: number | null) {
  if (min === null && max === null) return "Not specified";
  if (min !== null && max !== null) return `${num(Number(min))}–${num(Number(max))} yrs`;
  return min !== null ? `${num(Number(min))}+ yrs` : `Up to ${num(Number(max))} yrs`;
}

export function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const d = value.length === 10 ? new Date(`${value}T12:00:00Z`) : new Date(value);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: TZ });
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: TZ,
  });
}

export function formatBytes(bytes: number | null) {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Today's date (YYYY-MM-DD) in India time, used for due-date logic. */
export function todayISO() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

/** ISO timestamp for `days` days before now. */
export function daysAgoISO(days: number) {
  return new Date(Date.now() - days * 864e5).toISOString();
}

/** A one-off amount such as a cost: ₹5,000. */
export function formatAmount(amount: number | null | undefined, currency = "INR") {
  if (amount === null || amount === undefined) return null;
  const symbol = CURRENCY_SYMBOL[currency] ?? `${currency} `;
  return `${symbol}${Number(amount).toLocaleString("en-IN")}`;
}

/** True when the timestamp is older than `minutes` (or missing). */
export function olderThan(value: string | null | undefined, minutes: number) {
  return !value || Date.now() - new Date(value).getTime() > minutes * 60_000;
}

/** True when the time has passed (or is missing). */
export function isPast(value: string | null | undefined) {
  return !value || new Date(value).getTime() <= Date.now();
}
