import type { PipelineStage } from "./constants";

/** Pipeline stages rolled up into the five phases shown in charts. Colors are fixed chart slots, in order. */
export const STAGE_GROUPS: { key: string; label: string; color: string; stages: PipelineStage[] }[] = [
  { key: "review", label: "Review", color: "var(--series-1)", stages: ["new", "ai_review_ready"] },
  { key: "shortlist", label: "Shortlist", color: "var(--series-2)", stages: ["shortlisted", "contacting"] },
  { key: "interview", label: "Interview", color: "var(--series-3)", stages: ["interview_scheduled", "interview_completed"] },
  { key: "offer", label: "Offer", color: "var(--series-4)", stages: ["selected", "offer_released", "offer_accepted"] },
  { key: "joined", label: "Joined", color: "var(--series-5)", stages: ["joined"] },
];

export const SERIES = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)", "var(--series-6)", "var(--series-7)", "var(--series-8)"];

export function groupCounts(stages: PipelineStage[]) {
  return STAGE_GROUPS.map((g) => ({ ...g, value: stages.filter((s) => g.stages.includes(s)).length }));
}

/** Last `n` days as YYYY-MM-DD in India time, oldest first. */
export function lastDays(n: number) {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });
  return Array.from({ length: n }, (_, i) => fmt.format(new Date(Date.now() - (n - 1 - i) * 864e5)));
}

export function dayKey(ts: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(ts));
}

export function daysBetween(fromISO: string, to = new Date()) {
  return Math.max(0, Math.floor((to.getTime() - new Date(fromISO).getTime()) / 864e5));
}
