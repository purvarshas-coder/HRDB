import "server-only";
import { z } from "zod";
import { aiEnabled, AiError, FAIRNESS_RULES, structuredCall } from "./client";

export type DraftPurpose = "first_contact" | "follow_up" | "interview" | "reply";

export type DraftInput = {
  purpose: DraftPurpose;
  channel: "email" | "whatsapp" | "linkedin" | "sms";
  candidateName: string;
  candidateTitle: string | null;
  jobTitle: string;
  jobLocation: string | null;
  jobSummary: string | null;
  company: string | null;
  recruiterName: string | null;
  stage: string;
  lastMessages: { direction: "inbound" | "outbound"; when: string; subject: string | null; text: string | null }[];
  interviewTime: string | null;
  recruiterNote: string | null;
};

const Schema = z.object({
  subject: z.string().describe("Email subject line. Empty string for WhatsApp, LinkedIn or SMS"),
  body: z.string().describe("The message, plain text, ready to send after review. No placeholders in brackets"),
  check: z.array(z.string()).describe("Anything the recruiter should check or fill in before sending; empty if nothing"),
});

const SYSTEM = `You draft short recruiter messages to job candidates for an Indian business. A recruiter reviews and edits every draft before anything is sent.
- Be warm, clear and brief: under 120 words for email, under 60 for WhatsApp, LinkedIn or SMS.
- Use only facts given to you: the role, company, location, interview time and earlier messages. Never invent salary, benefits, dates, deadlines, interview panels or promises.
- Ask at most two questions. Do not ask for sensitive personal information (age, religion, caste, marital status, health, photo).
- Every first contact and follow-up ends by saying they can reply to stop being contacted about this role.
- A follow-up refers to the earlier message politely and does not pressure.
- Sign off with the recruiter's name when given, otherwise "Recruitment team".
${FAIRNESS_RULES}`;

export async function draftMessage(input: DraftInput): Promise<{ subject: string; body: string; check: string[] }> {
  if (!aiEnabled()) throw new AiError("AI is not set up, so start from a template instead.");
  const history = input.lastMessages
    .slice(0, 6)
    .map((m) => `${m.direction === "outbound" ? "We sent" : "Candidate wrote"} (${m.when})${m.subject ? `, subject "${m.subject}"` : ""}: ${(m.text ?? "").slice(0, 600)}`)
    .join("\n");
  const facts = [
    `Purpose: ${input.purpose.replace("_", " ")}`,
    `Channel: ${input.channel}`,
    `Candidate: ${input.candidateName}${input.candidateTitle ? `, currently ${input.candidateTitle}` : ""}`,
    `Role: ${input.jobTitle}${input.jobLocation ? `, ${input.jobLocation}` : ""}`,
    input.company && `Company: ${input.company}`,
    input.jobSummary && `Role summary: ${input.jobSummary.slice(0, 600)}`,
    `Pipeline stage: ${input.stage}`,
    input.interviewTime && `Interview time (IST): ${input.interviewTime}`,
    input.recruiterName && `Recruiter: ${input.recruiterName}`,
    input.recruiterNote && `Recruiter's instructions: ${input.recruiterNote.slice(0, 500)}`,
    history ? `Earlier messages, newest first:\n${history}` : "No earlier messages.",
  ].filter(Boolean);
  return structuredCall({
    schema: Schema,
    system: SYSTEM,
    content: [{ type: "text", text: facts.join("\n") }],
    effort: "low",
    maxTokens: 4000,
  });
}
