import type { Candidate } from "@/lib/types";
import type { ParsedResume } from "@/lib/ai/resume";

export type ValueSource = "unknown" | "resume_extracted" | "candidate_confirmed" | "recruiter_entered" | "inferred";

/** Profile fields that carry their own source label in candidates.field_sources. */
export const LABELLED_FIELDS = [
  "full_name", "email", "phone", "location", "current_title", "current_employer",
  "total_experience_years", "education", "department", "job_family", "summary", "available_from",
] as const;
type LabelledField = (typeof LABELLED_FIELDS)[number];

export type Conflict = { field: string; current: unknown; resume: unknown };

const PROTECTED: ValueSource[] = ["candidate_confirmed", "recruiter_entered"];

function empty(v: unknown) {
  return v === null || v === undefined || (typeof v === "string" && v.trim() === "");
}

function same(a: unknown, b: unknown) {
  if (typeof a === "string" && typeof b === "string") return a.trim().toLowerCase() === b.trim().toLowerCase();
  return Number(a) === Number(b) || a === b;
}

/** Source of a field's current value. A value with no label was typed in by a person. */
export function sourceOf(c: Pick<Candidate, "field_sources">, field: string, value: unknown): ValueSource {
  const s = c.field_sources?.[field] as ValueSource | undefined;
  if (s) return s;
  return empty(value) ? "unknown" : "recruiter_entered";
}

/**
 * Decide what a parsed resume may change. Values people entered or confirmed
 * are never overwritten: differences come back as conflicts to review.
 */
export function planResumeUpdate(c: Candidate, p: ParsedResume) {
  const update: Record<string, unknown> = {};
  const sources: Record<string, ValueSource> = { ...(c.field_sources ?? {}) } as Record<string, ValueSource>;
  const conflicts: Conflict[] = [];

  const incoming: Partial<Record<LabelledField, { value: unknown; source: ValueSource }>> = {
    full_name: { value: p.full_name, source: "resume_extracted" },
    email: { value: p.email?.toLowerCase() ?? null, source: "resume_extracted" },
    phone: { value: p.phone, source: "resume_extracted" },
    location: { value: p.location, source: "resume_extracted" },
    current_title: { value: p.current_title, source: "resume_extracted" },
    current_employer: { value: p.current_employer, source: "resume_extracted" },
    total_experience_years: {
      value: p.total_experience_years != null ? Math.round(p.total_experience_years * 10) / 10 : null,
      source: p.total_experience_basis === "stated" ? "resume_extracted" : "inferred",
    },
    education: { value: p.education, source: "resume_extracted" },
    department: { value: p.department, source: "inferred" },
    job_family: { value: p.job_family, source: "inferred" },
    summary: { value: p.summary, source: "inferred" },
    available_from: { value: /^\d{4}-\d{2}-\d{2}$/.test(p.available_from ?? "") ? p.available_from : null, source: "resume_extracted" },
  };

  for (const field of LABELLED_FIELDS) {
    const next = incoming[field];
    if (!next || empty(next.value)) continue;
    const current = (c as Record<string, unknown>)[field];
    const currentSource = sourceOf(c, field, current);
    if (!empty(current) && same(current, next.value)) {
      if (currentSource === "unknown") sources[field] = next.source;
      continue;
    }
    if (!empty(current) && PROTECTED.includes(currentSource)) {
      conflicts.push({ field, current, resume: next.value });
      continue;
    }
    update[field] = next.value;
    sources[field] = next.source;
  }

  // Skills: add new ones, never remove.
  const have = new Set(c.skills.map((s) => s.toLowerCase()));
  const added = p.skills.map((s) => s.trim()).filter((s) => s && !have.has(s.toLowerCase()));
  if (added.length) update.skills = [...c.skills, ...added].slice(0, 60);

  // Work history: replace only if nobody curated it.
  if (p.work_history.length && (!c.work_history?.length || sources.work_history !== "recruiter_entered")) {
    update.work_history = p.work_history;
    sources.work_history = "resume_extracted";
  }

  // Salary and notice share one source label each (existing columns).
  if (p.current_ctc != null || p.expected_ctc != null) {
    const hasCtc = c.current_ctc != null || c.expected_ctc != null;
    if (hasCtc && PROTECTED.includes(c.ctc_source as ValueSource)) {
      if (p.current_ctc != null && !same(c.current_ctc, p.current_ctc)) conflicts.push({ field: "current_ctc", current: c.current_ctc, resume: p.current_ctc });
      if (p.expected_ctc != null && !same(c.expected_ctc, p.expected_ctc)) conflicts.push({ field: "expected_ctc", current: c.expected_ctc, resume: p.expected_ctc });
    } else {
      if (p.current_ctc != null) update.current_ctc = p.current_ctc;
      if (p.expected_ctc != null) update.expected_ctc = p.expected_ctc;
      if (p.ctc_unit) update.ctc_unit = p.ctc_unit;
      if (p.ctc_currency && /^[A-Z]{3}$/i.test(p.ctc_currency)) update.ctc_currency = p.ctc_currency.toUpperCase();
      update.ctc_source = "resume_extracted";
    }
  }
  if (p.notice_period_days != null) {
    if (c.notice_period_days != null && PROTECTED.includes(c.notice_source as ValueSource)) {
      if (!same(c.notice_period_days, p.notice_period_days)) conflicts.push({ field: "notice_period_days", current: c.notice_period_days, resume: p.notice_period_days });
    } else {
      update.notice_period_days = Math.round(p.notice_period_days);
      update.notice_source = "resume_extracted";
    }
  }

  update.field_sources = sources;
  return { update, conflicts };
}

/** Field sources for values a person typed into the candidate form. */
export function markEntered(
  before: Partial<Candidate> | null,
  after: Record<string, unknown>,
  existing: Record<string, string> = {},
) {
  const sources: Record<string, string> = { ...existing };
  for (const field of LABELLED_FIELDS) {
    if (!(field in after)) continue;
    const next = after[field];
    const prev = before ? (before as Record<string, unknown>)[field] : null;
    if (before && (prev ?? null) === (next ?? null)) continue;
    sources[field] = empty(next) ? "unknown" : "recruiter_entered";
  }
  return sources;
}
