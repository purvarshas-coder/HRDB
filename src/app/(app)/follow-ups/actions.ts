"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { friendlyError, text, type FormState } from "@/lib/forms";
import { outlookConfig } from "@/lib/outlook/signin";
import { sendMail } from "@/lib/outlook/send";
import { draftMessage, type DraftPurpose } from "@/lib/ai/outreach";
import { AiError } from "@/lib/ai/client";
import { formatDateTime } from "@/lib/format";
import { STAGE_LABELS, type PipelineStage } from "@/lib/constants";

const CHANNELS = ["email", "whatsapp", "linkedin", "phone", "sms", "in_person", "other"] as const;
type Channel = (typeof CHANNELS)[number];

function refresh(candidateId?: string) {
  revalidatePath("/follow-ups");
  revalidatePath("/tasks");
  revalidatePath("/communications");
  revalidatePath("/");
  if (candidateId) revalidatePath(`/candidates/${candidateId}`);
}

type AppContext = {
  id: string;
  stage: PipelineStage;
  candidate: { id: string; full_name: string; email: string | null; current_title: string | null; contact_opt_out: boolean };
  job: { id: string; title: string; location: string | null; summary: string | null };
};

async function loadApplication(supabase: Awaited<ReturnType<typeof createClient>>, id: string) {
  const { data } = await supabase
    .from("applications")
    .select("id, stage, candidate:candidates(id, full_name, email, current_title, contact_opt_out), job:jobs(id, title, location, summary)")
    .eq("id", id)
    .single();
  return data as unknown as AppContext | null;
}

export type DraftResult = { subject?: string; body?: string; check?: string[]; error?: string };

/** An AI draft for a person to review. Nothing is sent. */
export async function draftFollowUp(applicationId: string, purpose: DraftPurpose, channel: "email" | "whatsapp" | "linkedin" | "sms", note: string): Promise<DraftResult> {
  const me = await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const app = await loadApplication(supabase, applicationId);
  if (!app) return { error: "Application not found." };
  if (app.candidate.contact_opt_out) return { error: "This candidate opted out of contact." };
  const [{ data: msgs }, { data: settings }, { data: nextInterview }] = await Promise.all([
    supabase
      .from("communications")
      .select("direction, occurred_at, subject, body, body_preview")
      .eq("candidate_id", app.candidate.id)
      .order("occurred_at", { ascending: false })
      .limit(6),
    supabase.from("app_settings").select("company_name").maybeSingle(),
    supabase
      .from("interviews")
      .select("scheduled_start")
      .eq("application_id", applicationId)
      .eq("status", "scheduled")
      .gte("scheduled_start", new Date().toISOString())
      .order("scheduled_start")
      .limit(1)
      .maybeSingle(),
  ]);
  try {
    const d = await draftMessage({
      purpose,
      channel,
      candidateName: app.candidate.full_name,
      candidateTitle: app.candidate.current_title,
      jobTitle: app.job.title,
      jobLocation: app.job.location,
      jobSummary: app.job.summary,
      company: settings?.company_name ?? null,
      recruiterName: me.full_name,
      stage: STAGE_LABELS[app.stage],
      lastMessages: (msgs ?? []).map((m) => ({
        direction: m.direction,
        when: formatDateTime(m.occurred_at),
        subject: m.subject,
        text: m.body ?? m.body_preview,
      })),
      interviewTime: nextInterview?.scheduled_start ? `${formatDateTime(nextInterview.scheduled_start)} IST` : null,
      recruiterNote: note.trim() || null,
    });
    return { subject: d.subject, body: d.body, check: d.check };
  } catch (e) {
    return { error: e instanceof AiError ? e.message : "The draft could not be written. Start from a template instead." };
  }
}

/**
 * Sends a message the recruiter reviewed (Outlook), or records one they sent
 * themselves (WhatsApp, phone, LinkedIn...). Pressing the button is the
 * approval: nothing is ever sent automatically.
 */
export async function sendFollowUp(applicationId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const app = await loadApplication(supabase, applicationId);
  if (!app) return { error: "Application not found." };
  if (app.candidate.contact_opt_out) return { error: "This candidate opted out of contact. Nothing was sent." };

  const mode = text(fd, "mode") === "outlook" ? "outlook" : "log";
  const channel = (text(fd, "channel") ?? "email") as Channel;
  if (!CHANNELS.includes(channel)) return { error: "Choose how the message went out." };
  const subject = text(fd, "subject");
  const body = text(fd, "body");
  if (!body) return { error: "Write the message first." };

  let sent: { conversationId: string | null; internetMessageId: string | null; to: string } | null = null;
  if (mode === "outlook") {
    const to = app.candidate.email;
    if (!to) return { error: "This candidate has no email address. Add one on their profile, or send another way and log it." };
    if (!subject) return { error: "Add a subject." };
    const cfg = await outlookConfig(supabase);
    if (!cfg) return { error: "Outlook is not connected (see Settings)." };
    try {
      const r = await sendMail(cfg, { to, toName: app.candidate.full_name, subject, body });
      sent = { conversationId: r.conversationId, internetMessageId: r.internetMessageId, to };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Outlook did not send the message." };
    }
  }

  const { error } = await supabase.from("communications").insert({
    candidate_id: app.candidate.id,
    job_id: app.job.id,
    application_id: app.id,
    channel: mode === "outlook" ? "email" : channel,
    direction: "outbound",
    subject,
    body,
    body_preview: body.slice(0, 1000),
    to_address: sent?.to ?? null,
    sent_via: mode === "outlook" ? "outlook" : "manual",
    conversation_id: sent?.conversationId ?? null,
    external_ref: sent?.internetMessageId ?? null,
    status: mode === "outlook" ? "sent" : "logged",
  });
  if (error) {
    return { error: sent ? `The email was sent, but saving it failed: ${friendlyError(error.message)}` : friendlyError(error.message) };
  }
  refresh(app.candidate.id);
  return { ok: mode === "outlook" ? `Sent to ${sent!.to} from Outlook.` : "Logged. The follow-up date moved on." };
}

/** Records that the candidate replied outside Outlook (call, WhatsApp...). */
export async function logReply(applicationId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const app = await loadApplication(supabase, applicationId);
  if (!app) return { error: "Application not found." };
  const channel = (text(fd, "channel") ?? "phone") as Channel;
  const summary = text(fd, "summary");
  const { error } = await supabase.from("communications").insert({
    candidate_id: app.candidate.id,
    application_id: app.id,
    job_id: app.job.id,
    channel: CHANNELS.includes(channel) ? channel : "other",
    direction: "inbound",
    subject: "Reply",
    body: summary,
    body_preview: summary?.slice(0, 1000) ?? null,
    sent_via: "manual",
  });
  if (error) return { error: friendlyError(error.message) };
  refresh(app.candidate.id);
  return { ok: "Reply recorded." };
}

export async function setNextFollowUp(applicationId: string, fd: FormData) {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  await supabase
    .from("applications")
    .update({ next_follow_up_on: text(fd, "next_follow_up_on"), next_action: text(fd, "next_action") })
    .eq("id", applicationId);
  refresh();
}

export async function setOptOut(candidateId: string, optOut: boolean, fd: FormData) {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  await supabase
    .from("candidates")
    .update({ contact_opt_out: optOut, opt_out_reason: optOut ? (text(fd, "reason") ?? "Asked not to be contacted") : null })
    .eq("id", candidateId);
  refresh(candidateId);
}

export async function saveTemplate(id: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("owner", "recruiter");
  const name = text(fd, "name");
  const body = text(fd, "body");
  if (!name || !body) return { error: "A template needs a name and a message." };
  const purpose = text(fd, "purpose") ?? "follow_up";
  const row = {
    name,
    body,
    subject: text(fd, "subject"),
    purpose: ["first_contact", "follow_up", "interview", "other"].includes(purpose) ? purpose : "other",
    channel: (CHANNELS as readonly string[]).includes(text(fd, "channel") ?? "") ? text(fd, "channel") : "email",
  };
  const supabase = await createClient();
  const { error } = id ? await supabase.from("message_templates").update(row).eq("id", id) : await supabase.from("message_templates").insert(row);
  if (error) return { error: friendlyError(error.message) };
  revalidatePath("/follow-ups/templates");
  revalidatePath("/follow-ups");
  return { ok: id ? "Template saved." : "Template added." };
}

export async function archiveTemplate(id: string) {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  await supabase.from("message_templates").update({ is_active: false }).eq("id", id);
  revalidatePath("/follow-ups/templates");
}
