import "server-only";
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import { FAIRNESS_RULES, structuredCall } from "./client";
import type { FileKind } from "@/lib/resume/text";

export const ResumeSchema = z.object({
  full_name: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  location: z.string().nullable().describe("Current city, and state or country if given"),
  current_title: z.string().nullable(),
  current_employer: z.string().nullable(),
  total_experience_years: z.number().nullable(),
  total_experience_basis: z.enum(["stated", "calculated", "unknown"]).describe(
    "stated: the resume states it; calculated: you added up the dated roles; unknown: neither",
  ),
  skills: z.array(z.string()).describe("Distinct skills, tools and certifications, short names, most relevant first, at most 30"),
  education: z.string().nullable().describe("Highest qualifications, one line each, newest first"),
  work_history: z.array(
    z.object({
      employer: z.string(),
      title: z.string().nullable(),
      start: z.string().nullable().describe("YYYY-MM or YYYY"),
      end: z.string().nullable().describe("YYYY-MM, YYYY, or 'present'"),
      description: z.string().nullable().describe("One or two plain sentences"),
    }),
  ),
  department: z.string().nullable().describe("Best-fit department, e.g. Finance, Sales, Engineering, Operations, HR"),
  job_family: z.string().nullable().describe("Best-fit job family, e.g. Accounts & Audit, Inside Sales, Backend Engineering"),
  current_ctc: z.number().nullable().describe("Only if the resume states it explicitly"),
  expected_ctc: z.number().nullable().describe("Only if the resume states it explicitly"),
  ctc_unit: z.enum(["LPA", "annual", "monthly"]).nullable(),
  ctc_currency: z.string().nullable().describe("ISO code such as INR"),
  notice_period_days: z.number().nullable().describe("Only if stated; convert months to days (1 month = 30)"),
  available_from: z.string().nullable().describe("YYYY-MM-DD, only if stated"),
  summary: z.string().describe("Two or three neutral sentences on experience and strengths, based only on the resume"),
});
export type ParsedResume = z.infer<typeof ResumeSchema>;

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
  return structuredCall({ schema: ResumeSchema, system: SYSTEM, content, effort: "low" });
}
