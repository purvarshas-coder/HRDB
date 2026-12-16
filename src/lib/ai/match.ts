import "server-only";
import { z } from "zod";
import { FAIRNESS_RULES, structuredCall } from "./client";
import type { Job } from "@/lib/types";
import type { MatchCandidate, MatchResult } from "@/lib/matching/rules";
import { fitFor } from "@/lib/matching/rules";

const Point = z.object({ point: z.string(), evidence: z.string().describe("Quote or cite the profile/resume; for gaps say what was looked for") });

const MatchSchema = z.object({
  score: z.number().describe("0-100: how well the evidence supports the vacancy's criteria"),
  summary: z.string().describe("Two or three plain sentences for the recruiter"),
  strengths: z.array(Point),
  gaps: z.array(Point).describe("Criteria the evidence does not show"),
  missing_information: z.array(z.string()).describe("Facts to ask the candidate, e.g. expected CTC, notice period"),
  concerns: z.array(z.string()).describe("Job-related points to check; never protected characteristics"),
  requirement_checks: z.array(
    z.object({
      requirement: z.string(),
      status: z.enum(["met", "partly_met", "not_met", "unknown"]),
      evidence: z.string(),
    }),
  ).describe("One entry per mandatory requirement, then each preferred skill"),
});

const SYSTEM = `You help a recruiter compare a candidate with a vacancy. Assess only job-related evidence in the candidate profile and resume against the vacancy's mandatory and preferred criteria, experience, location and budget.
Use "unknown" when the resume is silent; do not treat silence as "not met". Salaries are usually in LPA (lakhs per annum).
Your assessment is a recommendation with reasons. A person makes every decision.
${FAIRNESS_RULES}`;

function describeJob(job: Job) {
  return [
    `Title: ${job.title}`,
    job.department && `Department: ${job.department}`,
    job.location && `Location: ${job.location}${job.work_arrangement ? ` (${job.work_arrangement})` : ""}`,
    (job.experience_min != null || job.experience_max != null) && `Experience: ${job.experience_min ?? 0}–${job.experience_max ?? "any"} years`,
    job.salary_max != null && `Budget: up to ${job.salary_max} ${job.salary_unit} ${job.salary_currency}`,
    job.notice_period_preference && `Notice period preference: ${job.notice_period_preference}`,
    job.summary && `Summary: ${job.summary}`,
    job.responsibilities && `Responsibilities:\n${job.responsibilities}`,
    job.mandatory_requirements && `Mandatory requirements:\n${job.mandatory_requirements}`,
    job.preferred_skills && `Preferred skills:\n${job.preferred_skills}`,
    job.qualifications && `Qualifications:\n${job.qualifications}`,
  ].filter(Boolean).join("\n");
}

function describeCandidate(c: MatchCandidate) {
  const history = (c.work_history ?? [])
    .map((w) => `- ${w.title ?? "Role"} at ${w.employer} (${w.start ?? "?"} to ${w.end ?? "?"})${w.description ? `: ${w.description}` : ""}`)
    .join("\n");
  return [
    `Current: ${[c.current_title, c.current_employer].filter(Boolean).join(" at ") || "unknown"}`,
    `Location: ${c.location ?? "unknown"}`,
    `Total experience: ${c.total_experience_years ?? "unknown"} years`,
    `Skills: ${c.skills.join(", ") || "none listed"}`,
    `Education: ${c.education ?? "unknown"}`,
    `Expected CTC: ${c.expected_ctc != null ? `${c.expected_ctc} ${c.ctc_unit} ${c.ctc_currency}` : "unknown"}`,
    `Notice period: ${c.notice_period_days != null ? `${c.notice_period_days} days` : "unknown"}`,
    c.summary && `Profile summary: ${c.summary}`,
    history && `Work history:\n${history}`,
    c.resume_text && `Resume text:\n${c.resume_text}`,
  ].filter(Boolean).join("\n");
}

export async function assessMatchWithAi(job: Job, c: MatchCandidate): Promise<MatchResult> {
  const out = await structuredCall({
    schema: MatchSchema,
    system: `${SYSTEM}\n\n<vacancy>\n${describeJob(job)}\n</vacancy>`,
    content: [{ type: "text", text: `<candidate>\n${describeCandidate(c)}\n</candidate>\n\nAssess this candidate against the vacancy.` }],
    effort: "medium",
  });
  const score = Math.max(0, Math.min(100, Math.round(out.score)));
  return { ...out, score, fit: fitFor(score) };
}
