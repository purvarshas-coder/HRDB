"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { friendlyError } from "@/lib/forms";
import { extractLeadFromText } from "@/lib/ai/leads";
import { matchJob, type OpenJob } from "@/lib/leads/match-job";
import { parseDocument } from "@/app/(app)/candidates/intelligence-actions";

/** Sources a person can pick for a lead they add by hand. */
const QUICK_SOURCES = {
  linkedin: { label: "LinkedIn message", channel: "linkedin", basis: "Contacted us on LinkedIn" },
  whatsapp: { label: "WhatsApp message", channel: "whatsapp", basis: "Contacted us on WhatsApp" },
  referral: { label: "Referral", channel: "other", basis: "Referred to us" },
  manual: { label: "Added by hand", channel: "other", basis: "Shared their details with us" },
} as const;
type QuickSource = keyof typeof QUICK_SOURCES;

export type QuickAddResult = {
  error?: string;
  leadId?: string;
  candidateId?: string;
  jobTitle?: string | null;
  jobReason?: string;
  note?: string;
};

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" && v.trim() ? v.trim() : null;
};

/**
 * Step 1 of quick add: read the pasted message (LinkedIn DM, WhatsApp, a note),
 * create or find the candidate, link the vacancy and queue a review task.
 * The browser then uploads the resume, if any, and calls finishQuickAdd.
 */
export async function quickAddLead(fd: FormData): Promise<QuickAddResult> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const text = str(fd, "message")?.slice(0, 20000) ?? null;
  const fileName = str(fd, "file_name");
  const rawSource = str(fd, "source") ?? "linkedin";
  const source: QuickSource = rawSource in QUICK_SOURCES ? (rawSource as QuickSource) : "manual";
  const meta = QUICK_SOURCES[source];
  if (!text && !fileName) return { error: "Paste the message or choose a resume file." };

  const { data: jobRows } = await supabase.from("jobs").select("id, title, reference_code").eq("status", "open").order("title");
  const jobs = (jobRows ?? []) as OpenJob[];

  const lead = text ? await extractLeadFromText(text, jobs) : null;
  const notes: string[] = [];
  if (lead?.error) notes.push(`AI reading failed (${lead.error}); only contact details were read.`);
  else if (lead?.method === "rules") notes.push("AI is off, so only email and phone were read from the message.");

  // Vacancy: the one picked, else the one the message clearly names.
  let job: OpenJob | null = null;
  let jobReason = "Not linked to a vacancy yet";
  const picked = str(fd, "job_id");
  if (picked) {
    job = jobs.find((j) => j.id === picked) ?? null;
    if (!job) return { error: "That vacancy is not open any more." };
    jobReason = "Chosen when added";
  } else if (lead?.job_reference) {
    job = jobs.find((j) => j.reference_code === lead.job_reference) ?? null;
    if (job) jobReason = `AI: the message asks about ${lead.role_asked_about ? `“${lead.role_asked_about}”` : job.title}`;
  }
  if (!job && text) {
    const m = matchJob(lead?.role_asked_about ?? text.slice(0, 300), text, jobs);
    job = m.job;
    jobReason = m.job ? m.reason.replace("Subject mentions", "Message mentions").replace(" in the email", " in the message") : lead?.role_asked_about ? `Asks about “${lead.role_asked_about}”; no single open vacancy fits` : m.reason.replace(" in the subject or reference code", " in the message");
  }

  // Candidate: an existing profile with the same email, otherwise a new one.
  let candidateId: string | null = null;
  let isNew = false;
  if (lead?.email) {
    const { data: existing } = await supabase
      .from("candidates")
      .select("id")
      .ilike("email", lead.email.replace(/[\\%_]/g, (c) => `\\${c}`))
      .order("created_at")
      .limit(1);
    if (existing?.length) {
      candidateId = existing[0].id;
      notes.push("Matched an existing profile by email.");
    }
  }
  if (!candidateId) {
    const fields: Record<string, unknown> = {};
    const sources: Record<string, string> = {};
    const put = (k: string, v: unknown) => {
      if (v === null || v === undefined || v === "") return;
      fields[k] = v;
      sources[k] = "inferred";
    };
    put("email", lead?.email);
    put("phone", lead?.phone?.slice(0, 40));
    put("location", lead?.location?.slice(0, 120));
    put("current_title", lead?.current_title?.slice(0, 200));
    put("current_employer", lead?.current_employer?.slice(0, 200));
    put("total_experience_years", lead?.total_experience_years != null && lead.total_experience_years >= 0 && lead.total_experience_years <= 60 ? Math.round(lead.total_experience_years * 10) / 10 : null);
    const name = lead?.full_name?.slice(0, 120);
    const { data: c, error } = await supabase
      .from("candidates")
      .insert({
        ...fields,
        full_name: name ?? `New candidate from ${fileName ?? meta.label.toLowerCase()}`.slice(0, 120),
        source,
        source_detail: `${meta.label}, added from Incoming Leads${lead?.role_asked_about ? `: asked about ${lead.role_asked_about}` : ""}`.slice(0, 300),
        legal_basis: meta.basis,
        notes: [lead?.profile_url ? `Profile: ${lead.profile_url}` : null, lead?.summary].filter(Boolean).join("\n") || null,
        field_sources: { ...sources, full_name: name ? "inferred" : "unknown" },
      })
      .select("id")
      .single();
    if (error) return { error: friendlyError(error.message) };
    candidateId = c.id;
    isNew = true;
  }

  let applicationId: string | null = null;
  if (job) {
    const { data: app } = await supabase.from("applications").select("id").eq("candidate_id", candidateId).eq("job_id", job.id).maybeSingle();
    if (app) applicationId = app.id;
    else {
      const { data: created, error } = await supabase.from("applications").insert({ candidate_id: candidateId, job_id: job.id, source }).select("id").single();
      if (error) return { error: friendlyError(error.message) };
      applicationId = created.id;
    }
  }

  if (text) {
    await supabase.from("communications").insert({
      candidate_id: candidateId,
      job_id: job?.id ?? null,
      channel: meta.channel,
      direction: "inbound",
      subject: meta.label,
      body_preview: text.slice(0, 1000),
      occurred_at: new Date().toISOString(),
    });
  }

  const { data: cand } = await supabase.from("candidates").select("full_name").eq("id", candidateId).single();
  const who = cand?.full_name ?? "new candidate";
  if (job && applicationId) {
    const { data: owner } = await supabase.from("jobs").select("owner_id").eq("id", job.id).single();
    await supabase.from("tasks").insert({
      title: `Review application: ${who}`.slice(0, 200),
      reason: `${meta.label} about ${job.title}`,
      owner_id: owner?.owner_id ?? null,
      job_id: job.id,
      candidate_id: candidateId,
      application_id: applicationId,
      priority: "medium",
      due_date: new Date(Date.now() + 864e5).toISOString().slice(0, 10),
      trigger: "new_application",
    });
  } else {
    await supabase.from("tasks").insert({
      title: `Link to a vacancy: ${who}`.slice(0, 200),
      reason: `${meta.label}. ${jobReason}`.slice(0, 500),
      candidate_id: candidateId,
      priority: "medium",
      due_date: new Date(Date.now() + 864e5).toISOString().slice(0, 10),
      trigger: "unassigned_lead",
    });
  }
  if (!isNew) await supabase.rpc("detect_candidate_duplicates", { p_candidate: candidateId });

  const { data: row, error: leadErr } = await supabase
    .from("inbound_messages")
    .insert({
      provider: "manual",
      source,
      external_id: crypto.randomUUID(),
      intake_reason: meta.label,
      from_email: lead?.email ?? null,
      from_name: lead?.full_name ?? null,
      subject: lead?.role_asked_about ? `${meta.label}: ${lead.role_asked_about}`.slice(0, 500) : meta.label,
      body_preview: text?.slice(0, 4000) ?? null,
      has_attachments: Boolean(fileName),
      attachment_names: fileName ? [fileName.slice(0, 255)] : [],
      job_id: job?.id ?? null,
      job_match_reason: jobReason,
      candidate_id: candidateId,
      application_id: applicationId,
      status: fileName ? "new" : job ? "processed" : "needs_review",
      status_note: notes.join(" ").slice(0, 500) || null,
      processed_at: fileName ? null : new Date().toISOString(),
      // Nothing for the background queue to do; finishQuickAdd completes it.
      attempts: 3,
    })
    .select("id")
    .single();
  if (leadErr) return { error: friendlyError(leadErr.message) };

  refresh();
  return { leadId: row.id, candidateId: candidateId ?? undefined, jobTitle: job?.title ?? null, jobReason, note: notes.join(" ") || undefined };
}

/** Step 2: the resume is stored; link it, read it and finish the lead. */
export async function finishQuickAdd(leadId: string, documentId: string | null, uploadError?: string): Promise<QuickAddResult> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const { data: m } = await supabase.from("inbound_messages").select("*").eq("id", leadId).eq("provider", "manual").maybeSingle();
  if (!m) return { error: "Lead not found." };
  const notes: string[] = m.status_note ? [m.status_note] : [];

  if (documentId) {
    await supabase.from("documents").update({ job_id: m.job_id, application_id: m.application_id }).eq("id", documentId).eq("candidate_id", m.candidate_id);
    const r = await parseDocument(documentId);
    if (r.error) notes.push(`Resume: ${r.error}`);
    else if (r.note) notes.push(r.note);
  } else if (uploadError) {
    notes.push(`The resume was not stored: ${uploadError}`);
  }

  await supabase
    .from("inbound_messages")
    .update({
      status: m.job_id && documentId ? "processed" : "needs_review",
      status_note: [m.job_id ? null : "Not linked to a vacancy yet.", ...notes].filter(Boolean).join(" ").slice(0, 500) || null,
      document_ids: documentId ? [documentId] : [],
      processed_at: new Date().toISOString(),
    })
    .eq("id", leadId);

  refresh();
  return { leadId, candidateId: m.candidate_id, note: notes.join(" ") || undefined };
}

function refresh() {
  revalidatePath("/leads");
  revalidatePath("/candidates");
  revalidatePath("/tasks");
  revalidatePath("/");
}
