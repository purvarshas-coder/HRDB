import type { Candidate, Job, MatchPoint, RequirementCheck } from "@/lib/types";

export type MatchResult = {
  score: number;
  fit: "strong" | "good" | "partial" | "weak";
  summary: string;
  strengths: MatchPoint[];
  gaps: MatchPoint[];
  missing_information: string[];
  concerns: string[];
  requirement_checks: RequirementCheck[];
};

export type MatchCandidate = Pick<
  Candidate,
  | "id" | "full_name" | "location" | "current_title" | "current_employer" | "total_experience_years" | "skills"
  | "education" | "department" | "job_family" | "expected_ctc" | "ctc_unit" | "ctc_currency" | "notice_period_days"
  | "summary" | "work_history"
> & { resume_text?: string | null };

export function fitFor(score: number): MatchResult["fit"] {
  if (score >= 75) return "strong";
  if (score >= 55) return "good";
  if (score >= 35) return "partial";
  return "weak";
}

/** Split a free-text requirements box into individual requirements. */
export function requirementLines(text: string | null) {
  if (!text) return [];
  return text
    .split(/\n|;|•|•|,(?![^()]*\))/)
    .map((s) => s.replace(/^\s*(?:[-*]|\d+[.)])\s+/, "").trim())
    .filter((s) => s.length > 1 && s.length < 200);
}

const STOP = new Set(["and", "or", "the", "with", "of", "in", "a", "an", "to", "for", "on", "experience", "knowledge", "good", "strong", "years", "year", "must", "should", "skills", "skill", "ability", "working"]);
function words(s: string) {
  return s.toLowerCase().split(/[^a-z0-9+#.]+/).filter((w) => w.length > 1 && !STOP.has(w));
}

function haystack(c: MatchCandidate): Set<string> {
  const text = [
    c.current_title, c.current_employer, c.department, c.job_family, c.education, c.summary, c.skills.join(" "),
    ...(c.work_history ?? []).map((w) => `${w.title ?? ""} ${w.employer} ${w.description ?? ""}`),
    c.resume_text?.slice(0, 50000),
  ].filter(Boolean).join(" ").toLowerCase();
  const set = new Set<string>();
  for (const w of text.split(/[^a-z0-9+#.]+/)) {
    const t = w.replace(/\.+$/, "");
    if (t) set.add(t);
  }
  return set;
}

const has = (set: Set<string>, w: string) => set.has(w) || set.has(`${w}s`) || (w.endsWith("s") && set.has(w.slice(0, -1)));

function check(requirement: string, c: MatchCandidate, text: Set<string>): RequirementCheck {
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const skill = c.skills.find((s) => s.length > 1 && new RegExp(`(^|[^a-z0-9])${esc(s.toLowerCase())}($|[^a-z0-9])`).test(requirement.toLowerCase()));
  if (skill) return { requirement, status: "met", evidence: `Skill listed: ${skill}` };
  const ws = words(requirement);
  if (!ws.length) return { requirement, status: "unknown", evidence: "Could not check automatically." };
  const hits = ws.filter((w) => has(text, w));
  if (hits.length === ws.length) return { requirement, status: "met", evidence: `Mentioned in profile/resume: ${hits.join(", ")}` };
  if (hits.length / ws.length >= 0.5) return { requirement, status: "partly_met", evidence: `Partly mentioned: ${hits.join(", ")}` };
  return { requirement, status: "unknown", evidence: "Not found in the profile or resume; ask the candidate." };
}

/** Transparent keyword and range scoring, used when AI is off and to pick who the AI reviews. */
export function scoreByRules(job: Job, c: MatchCandidate): MatchResult {
  const text = haystack(c);
  const strengths: MatchPoint[] = [];
  const gaps: MatchPoint[] = [];
  const missing: string[] = [];
  const concerns: string[] = [];

  const mandatory = requirementLines(job.mandatory_requirements).map((r) => check(r, c, text));
  const preferred = requirementLines(job.preferred_skills).map((r) => check(r, c, text));
  const ratio = (xs: RequirementCheck[]) =>
    xs.length ? xs.reduce((n, x) => n + (x.status === "met" ? 1 : x.status === "partly_met" ? 0.5 : 0), 0) / xs.length : 0.5;

  let score = 40 * ratio(mandatory) + 20 * ratio(preferred);
  for (const m of mandatory) {
    if (m.status === "met") strengths.push({ point: `Meets: ${m.requirement}`, evidence: m.evidence });
    else gaps.push({ point: `Not shown: ${m.requirement}`, evidence: m.evidence });
  }
  const prefMet = preferred.filter((p) => p.status === "met");
  if (prefMet.length) strengths.push({ point: `${prefMet.length} of ${preferred.length} preferred skills`, evidence: prefMet.map((p) => p.requirement).join(", ") });

  // Experience
  const exp = c.total_experience_years;
  if (exp == null) {
    score += 10;
    missing.push("Total experience");
  } else {
    const min = job.experience_min ?? 0;
    const max = job.experience_max ?? Infinity;
    if (exp >= min && exp <= max) {
      score += 20;
      strengths.push({ point: `${exp} years of experience`, evidence: `Vacancy asks for ${min}${Number.isFinite(max) ? `–${max}` : "+"} years` });
    } else if (exp >= min - 1 && exp <= max + 2) {
      score += 12;
      gaps.push({ point: `${exp} years of experience, close to the range`, evidence: `Vacancy asks for ${min}${Number.isFinite(max) ? `–${max}` : "+"} years` });
    } else {
      score += 3;
      gaps.push({ point: `${exp} years of experience`, evidence: `Vacancy asks for ${min}${Number.isFinite(max) ? `–${max}` : "+"} years` });
    }
  }

  // Location
  if (job.work_arrangement === "remote") score += 10;
  else if (!c.location || !job.location) {
    score += 5;
    if (!c.location) missing.push("Current location");
  } else if (words(job.location).some((w) => c.location!.toLowerCase().includes(w))) {
    score += 10;
    strengths.push({ point: `Based in ${c.location}`, evidence: `Vacancy location: ${job.location}` });
  } else {
    score += 2;
    concerns.push(`Based in ${c.location}; vacancy is in ${job.location}. Check willingness to relocate.`);
  }

  // Salary
  if (c.expected_ctc == null) {
    score += 5;
    missing.push("Expected CTC");
  } else if (job.salary_max == null || job.salary_unit !== c.ctc_unit || job.salary_currency !== c.ctc_currency) {
    score += 5;
  } else if (c.expected_ctc <= job.salary_max) {
    score += 10;
    strengths.push({ point: `Expected CTC ${c.expected_ctc} ${c.ctc_unit} is within budget`, evidence: `Budget up to ${job.salary_max} ${job.salary_unit}` });
  } else {
    concerns.push(`Expected CTC ${c.expected_ctc} ${c.ctc_unit} is above the budget of ${job.salary_max} ${job.salary_unit}.`);
  }
  if (c.notice_period_days == null) missing.push("Notice period");

  const final = Math.max(0, Math.min(100, Math.round(score)));
  const summary = `Keyword and range check: ${mandatory.filter((m) => m.status === "met").length} of ${mandatory.length} mandatory and ${prefMet.length} of ${preferred.length} preferred requirements found in the profile${missing.length ? `; missing ${missing.join(", ").toLowerCase()}` : ""}.`;
  return {
    score: final,
    fit: fitFor(final),
    summary,
    strengths,
    gaps,
    missing_information: missing,
    concerns,
    requirement_checks: [...mandatory, ...preferred],
  };
}
