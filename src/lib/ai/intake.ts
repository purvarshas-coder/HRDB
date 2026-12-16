import "server-only";
import { z } from "zod";
import { aiEnabled, FAIRNESS_RULES, structuredCall } from "./client";
import { interpretByRules } from "./search";
import type { IntakeFlag } from "@/lib/types";

/** The structured job a requirement turns into. Empty means "not stated". */
export type JobDraft = {
  title: string;
  department: string | null;
  hiring_manager: string | null;
  openings: number;
  location: string | null;
  work_arrangement: "onsite" | "hybrid" | "remote" | null;
  employment_type: "full_time" | "part_time" | "contract" | "internship" | "temporary";
  experience_min: number | null;
  experience_max: number | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string;
  salary_unit: "LPA" | "annual" | "monthly";
  mandatory_requirements: string | null;
  preferred_skills: string | null;
  qualifications: string | null;
  notice_period_preference: string | null;
  target_joining_date: string | null;
  screening_questions: string | null;
  interview_criteria: string | null;
};

export type IntakeResult = {
  draft: JobDraft;
  flags: IntakeFlag[];
  questions: string[];
  method: "ai" | "rules";
  error?: string;
};

const Text = (d: string) => z.string().describe(`${d}. Empty string if the requirement does not say`);

const IntakeSchema = z.object({
  title: z.string().describe("Job title. Use the role the requirement names, e.g. 'Chartered Accountant'"),
  department: Text("Department or team, e.g. 'Accounts' for 'the accounting team'"),
  hiring_manager: Text("Person or role the hire reports to, only if named"),
  openings: z.number().nullable().describe("Number of people to hire, only if stated; 'a' or 'an' means 1"),
  location: Text("City or cities"),
  work_arrangement: z.enum(["onsite", "hybrid", "remote", "not_stated"]),
  employment_type: z.enum(["full_time", "part_time", "contract", "internship", "temporary", "not_stated"]),
  experience_min: z.number().nullable().describe("Minimum years of experience, only if stated"),
  experience_max: z.number().nullable().describe("Maximum years of experience, only if stated"),
  salary_min: z.number().nullable().describe("Lower end of the salary or budget, exactly as stated, in salary_unit. Never estimate"),
  salary_max: z.number().nullable().describe("Upper end of the salary or budget, exactly as stated. Never estimate"),
  salary_unit: z.enum(["LPA", "annual", "monthly", "not_stated"]).describe("LPA for lakhs per annum"),
  salary_currency: Text("ISO currency code; INR when rupees, lakhs or ₹ are used"),
  mandatory_requirements: z.array(z.string()).describe("Must-haves the requirement states: qualifications, experience areas, skills marked as required"),
  preferred_skills: z.array(z.string()).describe("Nice-to-haves the requirement states as preferred, plus or optional"),
  qualifications: z.array(z.string()).describe("Degrees or certifications the requirement states, e.g. 'CA (ICAI)'. Never add ones it does not state"),
  notice_period_preference: Text("e.g. 'Up to 30 days'"),
  target_joining_date: Text("YYYY-MM-DD, only if a date is given"),
  screening_questions: z.array(z.string()).describe("Only screening questions the requirement itself gives"),
  interview_criteria: Text("Only if the requirement gives interview criteria or rounds"),
  flags: z.array(
    z.object({
      type: z.enum(["missing", "contradiction", "ambiguity"]),
      field: z.string().describe("Field name, e.g. salary, location, experience"),
      message: z.string().describe("One plain sentence for the recruiter"),
    }),
  ).describe("Essential details missing, details that contradict each other, or wording that could be read two ways"),
  inferred: z.array(z.string()).describe("Field names you filled by reasonable reading rather than explicit wording, e.g. department"),
  questions: z.array(z.string()).describe("At most 4 short questions for only the essential missing details"),
});

const SYSTEM = `You turn a hiring requirement, typed by a recruiter at an Indian business, into a structured vacancy.
Only record what the requirement states. Never invent salary, benefits, qualifications, company facts, hiring manager names or dates.
Separate must-haves from preferences: "must", "required", "mandatory" or the core qualification of the role are mandatory; "preferred", "nice to have", "plus", "ideally" are preferences.
Ranges like "3-5 yrs" give min 3 and max 5. "8-12 LPA" is salary_min 8, salary_max 12, unit LPA, INR.
Flag what is essential but missing (salary, location, experience, work arrangement, employment type) and anything contradictory, e.g. a minimum above a maximum, or a fresher role asking for 10 years.
${FAIRNESS_RULES} If the requirement asks for a protected characteristic (age, gender, religion, caste, marital status and so on), do not record it and flag it as an ambiguity explaining it cannot be used.`;

const n = (v: string) => (v.trim() ? v.trim() : null);
const lines = (xs: string[]) => (xs.length ? xs.map((x) => x.trim()).filter(Boolean).join("\n") : null);

/** Every number in the text, including Indian-format and "12L"-style amounts. */
function numbersIn(text: string) {
  const out = new Set<number>();
  for (const m of text.replace(/(\d),(\d)/g, "$1$2").matchAll(/\d+(?:\.\d+)?/g)) out.add(Number(m[0]));
  return out;
}

/** A stated number appears in the text as itself, or as a full rupee amount (8 LPA = 8,00,000). */
function stated(value: number | null, nums: Set<number>) {
  if (value === null) return true;
  return nums.has(value) || nums.has(value * 100000) || nums.has(value / 100000) || nums.has(value * 1000) || nums.has(value / 1000);
}

/** Checks done in code whatever the AI says, so nothing invented gets through. */
function verify(text: string, d: JobDraft, flags: IntakeFlag[]) {
  const nums = numbersIn(text);
  for (const k of ["salary_min", "salary_max", "experience_min", "experience_max"] as const) {
    if (!stated(d[k], nums)) {
      flags.push({ type: "removed", field: k, message: `${k.replace("_", " ")} (${d[k]}) was not in the requirement, so it was left empty.` });
      d[k] = null;
    }
  }
  if (d.target_joining_date && !/^\d{4}-\d{2}-\d{2}$/.test(d.target_joining_date)) d.target_joining_date = null;

  const has = (field: string) => flags.some((f) => f.field.toLowerCase().includes(field));
  const add = (field: string, message: string, type: IntakeFlag["type"] = "missing") => {
    if (!has(field)) flags.push({ type, field, message });
  };
  if (d.salary_min === null && d.salary_max === null) add("salary", "No salary or budget given. It will show as not specified until you add it.");
  if (!d.location) add("location", "No location given.");
  if (d.experience_min === null && d.experience_max === null) add("experience", "No experience range given.");
  if (!d.work_arrangement) add("work_arrangement", "Not stated whether the role is on-site, hybrid or remote.");
  if (!d.mandatory_requirements) add("mandatory", "No must-have requirements stated, so candidates can't be checked against them.");
  if (d.experience_min !== null && d.experience_max !== null && d.experience_min > d.experience_max) {
    add("experience", `Minimum experience (${d.experience_min}) is above the maximum (${d.experience_max}).`, "contradiction");
    [d.experience_min, d.experience_max] = [d.experience_max, d.experience_min];
  }
  if (d.salary_min !== null && d.salary_max !== null && d.salary_min > d.salary_max) {
    add("salary", `Minimum salary (${d.salary_min}) is above the maximum (${d.salary_max}).`, "contradiction");
    [d.salary_min, d.salary_max] = [d.salary_max, d.salary_min];
  }
}

async function withAi(text: string): Promise<IntakeResult> {
  const r = await structuredCall({
    schema: IntakeSchema,
    system: SYSTEM,
    content: [{ type: "text", text: `<requirement>\n${text}\n</requirement>\nStructure this requirement.` }],
    effort: "low",
    maxTokens: 8000,
  });
  const draft: JobDraft = {
    title: r.title.trim() || "Untitled vacancy",
    department: n(r.department),
    hiring_manager: n(r.hiring_manager),
    openings: r.openings && r.openings > 0 ? Math.round(r.openings) : 1,
    location: n(r.location),
    work_arrangement: r.work_arrangement === "not_stated" ? null : r.work_arrangement,
    employment_type: r.employment_type === "not_stated" ? "full_time" : r.employment_type,
    experience_min: r.experience_min,
    experience_max: r.experience_max,
    salary_min: r.salary_min,
    salary_max: r.salary_max,
    salary_currency: (n(r.salary_currency) ?? "INR").toUpperCase().slice(0, 3),
    salary_unit: r.salary_unit === "not_stated" ? "LPA" : r.salary_unit,
    mandatory_requirements: lines(r.mandatory_requirements),
    preferred_skills: lines(r.preferred_skills),
    qualifications: lines(r.qualifications),
    notice_period_preference: n(r.notice_period_preference),
    target_joining_date: n(r.target_joining_date),
    screening_questions: lines(r.screening_questions),
    interview_criteria: n(r.interview_criteria),
  };
  const flags: IntakeFlag[] = r.flags.map((f) => ({ ...f }));
  if (r.employment_type === "not_stated") flags.push({ type: "inferred", field: "employment_type", message: "Employment type not stated; set to full-time. Change it if needed." });
  for (const f of r.inferred) {
    if (!flags.some((x) => x.field === f)) flags.push({ type: "inferred", field: f, message: `${f.replace(/_/g, " ")} was read from context, not stated outright. Please check it.` });
  }
  verify(text, draft, flags);
  return { draft, flags, questions: r.questions.slice(0, 4), method: "ai" };
}

/** Pattern-based reading used when AI is off: picks out experience, salary and location only. */
export function intakeByRules(text: string): IntakeResult {
  const f = interpretByRules(text);
  const t = text.replace(/[₹,]/g, " ");
  const sal = t.match(/(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)\s*(lpa|lakhs?|l\b)/i) ?? t.match(/(?:salary|ctc|budget)[^\d]{0,20}(\d+(?:\.\d+)?)\s*(lpa|lakhs?)/i);
  let salary_min: number | null = null;
  let salary_max: number | null = null;
  if (sal) {
    if (sal.length === 4) {
      salary_min = Number(sal[1]);
      salary_max = Number(sal[2]);
    } else salary_max = Number(sal[1]);
  }
  const title =
    text.match(/\b(?:hire|hiring|need|looking for|recruit)\s+(?:an?\s+|\d+\s+)?([A-Za-z][A-Za-z /&.-]{2,60}?)(?=\s+(?:for|in|with|at|who|having|,)|[.,]|$)/i)?.[1]?.trim() ??
    text.split(/[,.\n]/)[0].slice(0, 80).trim();
  const lower = text.toLowerCase();
  const draft: JobDraft = {
    title: title ? title.replace(/^\w/, (c) => c.toUpperCase()) : "Untitled vacancy",
    department: null,
    hiring_manager: null,
    openings: 1,
    location: f.location,
    work_arrangement: /\bremote\b/.test(lower) ? "remote" : /\bhybrid\b/.test(lower) ? "hybrid" : /\b(on-?site|in office|office-based)\b/.test(lower) ? "onsite" : null,
    employment_type: /\bcontract\b/.test(lower) ? "contract" : /\bintern(ship)?\b/.test(lower) ? "internship" : /\bpart[- ]time\b/.test(lower) ? "part_time" : "full_time",
    experience_min: f.min_exp,
    experience_max: f.max_exp,
    salary_min,
    salary_max,
    salary_currency: "INR",
    salary_unit: "LPA",
    mandatory_requirements: null,
    preferred_skills: null,
    qualifications: null,
    notice_period_preference: null,
    target_joining_date: null,
    screening_questions: null,
    interview_criteria: null,
  };
  const flags: IntakeFlag[] = [
    { type: "ambiguity", field: "all", message: "AI is off, so only the title, experience, salary and location were picked out by simple rules. Check every field." },
  ];
  verify(text, draft, flags);
  return { draft, flags, questions: [], method: "rules" };
}

export async function structureRequirement(text: string): Promise<IntakeResult> {
  if (!aiEnabled()) return intakeByRules(text);
  try {
    return await withAi(text);
  } catch (e) {
    return { ...intakeByRules(text), error: e instanceof Error ? e.message : String(e) };
  }
}
