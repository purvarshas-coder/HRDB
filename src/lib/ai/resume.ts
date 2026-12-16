import "server-only";
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import { FAIRNESS_RULES, structuredCall } from "./client";
import type { FileKind } from "@/lib/resume/text";

// Structured outputs allow only a few nullable fields, so text fields use "" for "not stated"
// and are turned into null below.
const Text = (d?: string) => (d ? z.string().describe(`${d}. Empty string if not stated`) : z.string().describe("Empty string if not stated"));

const RawResumeSchema = z.object({
  full_name: Text(),
  email: Text(),
  phone: Text(),
  location: Text("Current city, and state or country if given"),
  current_title: Text(),
  current_employer: Text(),
  total_experience_years: z.number().nullable(),
  total_experience_basis: z.enum(["stated", "calculated", "unknown"]).describe(
    "stated: the resume states it; calculated: you added up the dated roles; unknown: neither",
  ),
  skills: z.array(z.string()).describe("Distinct skills, tools and certifications, short names, most relevant first, at most 30"),
  education: Text("Highest qualifications, one line each, newest first"),
  work_history: z.array(
    z.object({
      employer: z.string(),
      title: Text(),
      start: Text("YYYY-MM or YYYY"),
      end: Text("YYYY-MM, YYYY, or 'present'"),
      description: Text("One or two plain sentences"),
    }),
  ),
  department: Text("Best-fit department, e.g. Finance, Sales, Engineering, Operations, HR"),
  job_family: Text("Best-fit job family, e.g. Accounts & Audit, Inside Sales, Backend Engineering"),
  current_ctc: z.number().nullable().describe("Only if the resume states it explicitly"),
  expected_ctc: z.number().nullable().describe("Only if the resume states it explicitly"),
  ctc_unit: z.enum(["LPA", "annual", "monthly", "not_stated"]),
  ctc_currency: Text("ISO code such as INR"),
  notice_period_days: z.number().nullable().describe("Only if stated; convert months to days (1 month = 30)"),
  available_from: Text("YYYY-MM-DD, only if stated"),
  summary: z.string().describe("Two or three neutral sentences on experience and strengths, based only on the resume"),
});

const n = (v: string) => (v.trim() ? v.trim() : null);

function normalize(r: z.infer<typeof RawResumeSchema>) {
  return {
    ...r,
    full_name: n(r.full_name),
    email: n(r.email),
    phone: n(r.phone),
    location: n(r.location),
    current_title: n(r.current_title),
    current_employer: n(r.current_employer),
    education: n(r.education),
    department: n(r.department),
    job_family: n(r.job_family),
    ctc_unit: r.ctc_unit === "not_stated" ? null : r.ctc_unit,
    ctc_currency: n(r.ctc_currency),
    available_from: n(r.available_from),
    work_history: r.work_history.map((w) => ({
      employer: w.employer,
      title: n(w.title),
      start: n(w.start),
      end: n(w.end),
      description: n(w.description),
    })),
  };
}
export type ParsedResume = ReturnType<typeof normalize>;

const SYSTEM = `You extract structured data from a candidate's resume for a recruitment database used by an Indian business.
Fill each field only from what the resume says. Salaries are often written in LPA (lakhs per annum): keep that unit.
Leave current/expected CTC, notice period and availability empty unless the resume states them explicitly.
Department and job family are a classification you make from the resume; keep them short.
${FAIRNESS_RULES}`;

export async function parseResumeWithAi(input: { kind: FileKind; bytes: Uint8Array; text: string | null; mime: string | null }) {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  const b64 = () => Buffer.from(input.bytes).toString("base64");
  if (input.kind === "pdf") {
    content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: b64() } });
  } else if (input.kind === "image") {
    const media = input.mime === "image/png" ? "image/png" : "image/jpeg";
    content.push({ type: "image", source: { type: "base64", media_type: media, data: b64() } });
  } else if (input.text) {
    content.push({ type: "text", text: `<resume>\n${input.text}\n</resume>` });
  } else {
    throw new Error("No readable content in this file.");
  }
  content.push({ type: "text", text: "Extract this resume." });
  return normalize(await structuredCall({ schema: RawResumeSchema, system: SYSTEM, content, effort: "low" }));
}
