"use server";

import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { structureRequirement, type IntakeResult, type JobDraft } from "@/lib/ai/intake";
import { scoreByRules, type MatchCandidate } from "@/lib/matching/rules";
import type { Job } from "@/lib/types";

export type PoolHit = {
  id: string;
  full_name: string;
  current_title: string | null;
  location: string | null;
  total_experience_years: number | null;
  score: number;
  fit: string;
  summary: string;
};

export type AnalyzeResult = IntakeResult & { pool: PoolHit[]; poolSize: number; excluded: number };

const POOL_COLUMNS =
  "id, full_name, location, current_title, current_employer, total_experience_years, skills, education, department, job_family, expected_ctc, ctc_unit, ctc_currency, notice_period_days, summary, work_history, resume_text, consent_status, retention_until";

/** Quick keyword check of the whole talent pool against a draft vacancy. */
async function searchPool(draft: JobDraft) {
  const supabase = await createClient();
  const { data } = await supabase.from("candidates").select(POOL_COLUMNS).order("updated_at", { ascending: false }).limit(1000);
  const today = new Date().toISOString().slice(0, 10);
  const all = (data ?? []) as unknown as (MatchCandidate & { consent_status: string; retention_until: string | null })[];
  const usable = all.filter((c) => c.consent_status !== "withdrawn" && (c.retention_until === null || c.retention_until >= today));
  // With no stated must-haves, the role title stands in for them, so a pool full of unrelated profiles doesn't score well.
  const job = {
    ...draft,
    mandatory_requirements: draft.mandatory_requirements ?? draft.title,
    salary_currency: draft.salary_currency,
  } as unknown as Job;
  const hits = usable
    .map((c) => ({ c, r: scoreByRules(job, c) }))
    .filter((x) => x.r.score >= 55)
    .sort((a, b) => b.r.score - a.r.score)
    .slice(0, 8)
    .map(({ c, r }) => ({
      id: c.id,
      full_name: c.full_name,
      current_title: c.current_title,
      location: c.location,
      total_experience_years: c.total_experience_years,
      score: r.score,
      fit: r.fit,
      summary: r.summary,
    }));
  return { pool: hits, poolSize: usable.length, excluded: all.length - usable.length };
}

export async function analyzeRequirement(text: string): Promise<AnalyzeResult | { error: string }> {
  await requireRole("owner", "recruiter");
  const t = text.trim();
  if (t.length < 10) return { error: "Describe the requirement in a sentence or two, e.g. “CA in Chennai, 3–5 yrs, 8–12 LPA”." };
  if (t.length > 8000) return { error: "That is too long. Keep the requirement under 8,000 characters." };
  const result = await structureRequirement(t);
  return { ...result, ...(await searchPool(result.draft)) };
}
