import "server-only";
import { z } from "zod";
import { aiEnabled, FAIRNESS_RULES, structuredCall } from "./client";
import { formatExperience, formatSalaryRange } from "@/lib/format";
import { EMPLOYMENT_TYPES, WORK_ARRANGEMENTS } from "@/lib/constants";
import type { Job } from "@/lib/types";

export type PostOptions = {
  tone: "professional" | "friendly" | "concise";
  length: "short" | "standard" | "detailed";
  disclosures: string | null;   // text the recruiter wants included word for word
  showSalary: boolean;
  companyName: string | null;
};

export type GeneratedPosts = {
  summary: string;
  responsibilities: string[];
  suggested_screening_questions: string[];
  posts: { careers_page: { title: string; body: string }; linkedin: { title: string; body: string }; job_portal: { title: string; body: string } };
  notes: string[];
  method: "ai" | "template";
  error?: string;
};

const Post = z.object({
  title: z.string(),
  body: z.string().describe("Plain text. Use '## ' for section headings and '- ' for bullets. No other markdown"),
});

const PostsSchema = z.object({
  summary: z.string().describe("Two or three sentence role summary"),
  responsibilities: z.array(z.string()).describe("5-8 typical responsibilities for this role, drawn from the title, department and stated requirements"),
  suggested_screening_questions: z.array(z.string()).describe("3-5 job-related screening questions"),
  careers_page: Post.describe("Full job description for the company careers page"),
  linkedin: Post.describe("LinkedIn job post: hook, short description, key requirements, how to apply. Under 1,300 characters"),
  job_portal: Post.describe("Version for job portals such as Naukri or Indeed: clear structure, keyword-rich title"),
  notes: z.array(z.string()).describe("Things you left out because they were not provided, e.g. 'No benefits were given, so none are listed'"),
});

const SYSTEM = `You write job descriptions and job ads for an Indian business, from a structured vacancy.
Use only the facts in the vacancy. Never invent salary, benefits, perks, qualifications, company facts, culture claims, awards, team size or office details. If something is not given, leave it out and say so in notes.
You may describe responsibilities that are typical for the role, as long as they are consistent with the stated title and requirements; keep them general.
Keep mandatory requirements and preferences clearly separate ("What you need" vs "Good to have").
Use inclusive, plain language. Do not mention or prefer age, gender, marital status, religion, caste, nationality, appearance or health.
When salary is to be shown, quote it exactly as given. When asked to include a disclosure, include it word for word at the end.
${FAIRNESS_RULES}`;

function describe(job: Job, o: PostOptions) {
  const salary = job.salary_min !== null || job.salary_max !== null ? formatSalaryRange(job) : null;
  return [
    o.companyName && `Company: ${o.companyName}`,
    `Title: ${job.title}`,
    job.department && `Department: ${job.department}`,
    job.location && `Location: ${job.location}`,
    job.work_arrangement && `Work arrangement: ${WORK_ARRANGEMENTS[job.work_arrangement]}`,
    `Employment type: ${EMPLOYMENT_TYPES[job.employment_type as keyof typeof EMPLOYMENT_TYPES] ?? job.employment_type}`,
    (job.experience_min !== null || job.experience_max !== null) && `Experience: ${formatExperience(job.experience_min, job.experience_max)}`,
    salary && (o.showSalary ? `Salary (show exactly): ${salary}` : "Salary: do not mention salary"),
    !salary && "Salary: not given (do not mention a figure)",
    job.openings > 1 && `Openings: ${job.openings}`,
    job.notice_period_preference && `Notice period preference: ${job.notice_period_preference}`,
    job.summary && `Existing summary: ${job.summary}`,
    job.responsibilities && `Responsibilities given:\n${job.responsibilities}`,
    job.mandatory_requirements && `Mandatory requirements:\n${job.mandatory_requirements}`,
    job.preferred_skills && `Preferred:\n${job.preferred_skills}`,
    job.qualifications && `Qualifications:\n${job.qualifications}`,
    `Reference code for applications: ${job.reference_code}`,
  ].filter(Boolean).join("\n");
}

const bullets = (s: string | null) => (s ? s.split(/\n+/).map((l) => l.replace(/^\s*[-*•]\s*/, "").trim()).filter(Boolean) : []);

/** Plain template used when AI is off: only the facts on the vacancy, nothing added. */
export function templatePosts(job: Job, o: PostOptions): GeneratedPosts {
  const salary = o.showSalary && (job.salary_min !== null || job.salary_max !== null) ? formatSalaryRange(job) : null;
  const facts = [
    job.location && `Location: ${job.location}${job.work_arrangement ? ` (${WORK_ARRANGEMENTS[job.work_arrangement]})` : ""}`,
    (job.experience_min !== null || job.experience_max !== null) && `Experience: ${formatExperience(job.experience_min, job.experience_max)}`,
    `Type: ${EMPLOYMENT_TYPES[job.employment_type as keyof typeof EMPLOYMENT_TYPES] ?? job.employment_type}`,
    salary && `Salary: ${salary}`,
  ].filter(Boolean) as string[];
  const section = (h: string, xs: string[]) => (xs.length ? `## ${h}\n${xs.map((x) => `- ${x}`).join("\n")}` : "");
  const intro = job.summary ?? `${o.companyName ?? "We"} ${o.companyName ? "is" : "are"} hiring a ${job.title}${job.department ? ` for the ${job.department} team` : ""}${job.location ? ` in ${job.location}` : ""}.`;
  const full = [
    intro,
    section("About the role", facts),
    section("What you will do", bullets(job.responsibilities)),
    section("What you need", [...bullets(job.mandatory_requirements), ...bullets(job.qualifications)]),
    section("Good to have", bullets(job.preferred_skills)),
    `## How to apply\nApply on our careers page, or email your resume with ${job.reference_code} in the subject line.`,
    o.disclosures,
  ].filter(Boolean).join("\n\n");
  const short = [
    `We're hiring: ${job.title}${job.location ? ` · ${job.location}` : ""}`,
    facts.map((f) => `- ${f}`).join("\n"),
    section("What you need", bullets(job.mandatory_requirements).slice(0, 5)),
    `Apply via our careers page or email your resume with ${job.reference_code} in the subject.`,
    o.disclosures,
  ].filter(Boolean).join("\n\n");
  return {
    summary: intro,
    responsibilities: bullets(job.responsibilities),
    suggested_screening_questions: [],
    posts: {
      careers_page: { title: job.title, body: full },
      linkedin: { title: `${job.title}${job.location ? ` – ${job.location}` : ""}`, body: short },
      job_portal: { title: `${job.title}${job.location ? ` | ${job.location}` : ""}${job.experience_min !== null ? ` | ${formatExperience(job.experience_min, job.experience_max)}` : ""}`, body: full },
    },
    notes: ["AI is off, so these posts are a plain template filled with the vacancy's own details. Add responsibilities and requirements on the vacancy for fuller posts."],
    method: "template",
  };
}

export async function generatePosts(job: Job, o: PostOptions): Promise<GeneratedPosts> {
  if (!aiEnabled()) return templatePosts(job, o);
  try {
    const r = await structuredCall({
      schema: PostsSchema,
      system: SYSTEM,
      content: [
        {
          type: "text",
          text: `<vacancy>\n${describe(job, o)}\n</vacancy>\nTone: ${o.tone}. Length: ${o.length}.${
            o.disclosures ? `\nInclude this disclosure word for word at the end of every post:\n<disclosure>${o.disclosures}</disclosure>` : ""
          }\nWrite the job description and the three post versions. Ask candidates to quote ${job.reference_code} when applying by email.`,
        },
      ],
      effort: "medium",
    });
    return {
      summary: r.summary,
      responsibilities: r.responsibilities,
      suggested_screening_questions: r.suggested_screening_questions,
      posts: { careers_page: r.careers_page, linkedin: r.linkedin, job_portal: r.job_portal },
      notes: r.notes,
      method: "ai",
    };
  } catch (e) {
    return { ...templatePosts(job, o), error: e instanceof Error ? e.message : String(e) };
  }
}
