"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { friendlyError } from "@/lib/forms";
import { DOCUMENT_BUCKET, MAX_UPLOAD_BYTES } from "@/lib/constants";
import { checkMailbox, downloadAttachment, GraphError, listAttachments, listInbox, outlookConfig } from "@/lib/outlook/graph";
import { matchJob, type OpenJob } from "@/lib/leads/match-job";
import { parseDocument } from "@/app/(app)/candidates/intelligence-actions";
import type { InboundMessage } from "@/lib/types";

type Supabase = Awaited<ReturnType<typeof createClient>>;

const RESUME_EXT = /\.(pdf|docx?|rtf|txt|png|jpe?g)$/i;
const MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  rtf: "application/rtf",
  txt: "text/plain",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};
const PER_RUN = 3; // messages fully processed per call; resume reading can take a while

function refresh() {
  revalidatePath("/leads");
  revalidatePath("/candidates");
  revalidatePath("/tasks");
  revalidatePath("/");
}

async function setStatus(supabase: Supabase, status: "connected" | "error" | "not_connected", error: string | null, synced = false, config?: Record<string, unknown>) {
  await supabase.rpc("record_integration_status", {
    p_provider: "outlook",
    p_status: status,
    p_error: error,
    p_synced: synced,
    p_config: config ?? null,
  });
}

export type SyncResult = { error?: string; fetched?: number; processed?: number; remaining?: number; note?: string };

/** Check that the app can read the mailbox, and record the result. */
export async function testOutlookConnection(): Promise<SyncResult> {
  await requireRole("owner", "recruiter");
  const cfg = outlookConfig();
  if (!cfg) return { error: "Outlook is not set up yet: the Microsoft 365 app details are missing (see Settings)." };
  const supabase = await createClient();
  try {
    await checkMailbox(cfg);
    await setStatus(supabase, "connected", null, false, { mailbox: cfg.mailbox });
    refresh();
    revalidatePath("/settings");
    return { note: `Connected to ${cfg.mailbox}.` };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await setStatus(supabase, e instanceof GraphError && e.kind === "consent" ? "not_connected" : "error", msg, false, { mailbox: cfg.mailbox });
    revalidatePath("/settings");
    return { error: msg };
  }
}

/** Fetch new inbox messages into the leads queue, then process a few. */
export async function syncOutlook(): Promise<SyncResult> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const cfg = outlookConfig();
  let fetched = 0;
  if (cfg) {
    const { data: row } = await supabase.from("integrations").select("config").eq("provider", "outlook").single();
    const cursor = (row?.config as { cursor?: string } | null)?.cursor;
    const since = cursor ?? new Date(Date.now() - 7 * 864e5).toISOString();
    try {
      const messages = await listInbox(cfg, since, 25);
      const fresh = messages.filter((m) => m.receivedDateTime);
      if (fresh.length) {
        const { data: inserted, error } = await supabase
          .from("inbound_messages")
          .upsert(
            fresh.map((m) => ({
              provider: "outlook",
              external_id: m.id,
              internet_message_id: m.internetMessageId,
              from_email: m.from?.emailAddress.address?.toLowerCase() ?? null,
              from_name: m.from?.emailAddress.name ?? null,
              subject: m.subject?.slice(0, 500) ?? null,
              body_preview: (m.body?.content ?? m.bodyPreview ?? "").slice(0, 4000),
              received_at: m.receivedDateTime,
              has_attachments: m.hasAttachments,
            })),
            { onConflict: "provider,external_id", ignoreDuplicates: true },
          )
          .select("id");
        if (error) return { error: friendlyError(error.message) };
        fetched = inserted?.length ?? 0;
      }
      const latest = fresh.at(-1)?.receivedDateTime ?? since;
      await setStatus(supabase, "connected", null, true, { mailbox: cfg.mailbox, cursor: latest });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await setStatus(supabase, e instanceof GraphError && e.kind === "consent" ? "not_connected" : "error", msg, false, { mailbox: cfg.mailbox });
      const queued = await processInbound();
      return { ...queued, error: msg };
    }
  }
  const out = await processInbound();
  return { ...out, fetched };
}

/** Work through queued leads: identify the person, keep the resume, link the vacancy, read the resume, add a task. */
export async function processInbound(): Promise<SyncResult> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("inbound_messages")
    .select("*")
    .eq("status", "new")
    .lt("attempts", 3)
    .order("received_at")
    .limit(PER_RUN);
  const queue = (rows ?? []) as InboundMessage[];
  const { data: jobRows } = await supabase.from("jobs").select("id, title, reference_code").eq("status", "open");
  const jobs = (jobRows ?? []) as OpenJob[];

  let processed = 0;
  for (const m of queue) {
    await supabase.from("inbound_messages").update({ attempts: m.attempts + 1 }).eq("id", m.id);
    try {
      if (m.provider === "outlook") await processEmail(supabase, m, jobs);
      else await processCareers(supabase, m);
      processed++;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await supabase
        .from("inbound_messages")
        .update({ status: m.attempts + 1 >= 3 ? "failed" : "new", status_note: msg.slice(0, 500) })
        .eq("id", m.id);
      if (e instanceof GraphError && e.kind === "consent") break;
    }
  }
  const { count } = await supabase.from("inbound_messages").select("id", { count: "exact", head: true }).eq("status", "new").lt("attempts", 3);
  refresh();
  return { processed, remaining: count ?? 0 };
}

/** Careers applications already created the candidate, application and task; read the resume. */
async function processCareers(supabase: Supabase, m: InboundMessage) {
  const notes: string[] = [];
  for (const docId of m.document_ids) {
    const r = await parseDocument(docId);
    if (r.error) notes.push(`Resume: ${r.error}`);
    else if (r.note) notes.push(r.note);
  }
  if (!m.document_ids.length) notes.push("No resume attached.");
  if (m.candidate_id) await supabase.rpc("detect_candidate_duplicates", { p_candidate: m.candidate_id });
  await supabase
    .from("inbound_messages")
    .update({ status: "processed", status_note: notes.join(" ").slice(0, 500) || null, processed_at: new Date().toISOString() })
    .eq("id", m.id);
}

async function processEmail(supabase: Supabase, m: InboundMessage, jobs: OpenJob[]) {
  const cfg = outlookConfig();
  if (!cfg) throw new Error("Outlook is not set up.");
  const email = m.from_email?.toLowerCase().trim() || null;
  const { job, reason } = matchJob(m.subject ?? "", m.body_preview ?? "", jobs);
  const notes: string[] = [];

  // Attachments that look like resumes.
  const attachments = m.has_attachments
    ? (await listAttachments(cfg, m.external_id)).filter((a) => RESUME_EXT.test(a.name) && a.size <= MAX_UPLOAD_BYTES)
    : [];
  if (!email) {
    await supabase.from("inbound_messages").update({
      status: "needs_review",
      status_note: "No sender address.",
      job_id: job?.id ?? null,
      job_match_reason: reason,
      attachment_names: attachments.map((a) => a.name),
      processed_at: new Date().toISOString(),
    }).eq("id", m.id);
    return;
  }
  // Emails without a resume and without a vacancy are usually not applications: leave them for a person.
  if (!attachments.length && !job) {
    await supabase.from("inbound_messages").update({
      status: "needs_review",
      status_note: "No resume attached and no vacancy named. Could be an enquiry.",
      job_match_reason: reason,
      processed_at: new Date().toISOString(),
    }).eq("id", m.id);
    return;
  }

  // Identify the candidate by email address; a new profile otherwise.
  let candidateId: string;
  let isNew = false;
  const { data: existing } = await supabase.from("candidates").select("id").ilike("email", email.replace(/[\\%_]/g, (c) => `\\${c}`)).order("created_at").limit(1);
  if (existing?.length) {
    candidateId = existing[0].id;
    notes.push("Matched an existing profile by email.");
  } else {
    const name = (m.from_name?.trim() && !m.from_name.includes("@") ? m.from_name.trim() : null) ?? email.split("@")[0];
    const { data: c, error } = await supabase
      .from("candidates")
      .insert({
        full_name: name.slice(0, 120),
        email,
        source: "outlook",
        source_detail: `Email: ${m.subject ?? "(no subject)"}`.slice(0, 300),
        legal_basis: "Applied by email",
        field_sources: { full_name: "inferred", email: "candidate_confirmed" },
      })
      .select("id")
      .single();
    if (error) throw new Error(friendlyError(error.message));
    candidateId = c.id;
    isNew = true;
  }

  // Application to the matched vacancy.
  let applicationId: string | null = null;
  if (job) {
    const { data: app } = await supabase.from("applications").select("id").eq("candidate_id", candidateId).eq("job_id", job.id).maybeSingle();
    if (app) applicationId = app.id;
    else {
      const { data: created, error } = await supabase
        .from("applications")
        .insert({ candidate_id: candidateId, job_id: job.id, source: "outlook" })
        .select("id")
        .single();
      if (error) throw new Error(friendlyError(error.message));
      applicationId = created.id;
    }
  }

  // Keep the original files in private storage, then read them.
  const docIds: string[] = [];
  for (const a of attachments) {
    const { data: already } = await supabase
      .from("documents")
      .select("id")
      .like("storage_path", `${candidateId}/outlook-${m.id}-${a.id.slice(-12).replace(/[^a-zA-Z0-9]/g, "")}%`)
      .maybeSingle();
    if (already) {
      docIds.push(already.id);
      continue;
    }
    const bytes = await downloadAttachment(cfg, m.external_id, a.id);
    const safe = a.name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-100);
    const path = `${candidateId}/outlook-${m.id}-${a.id.slice(-12).replace(/[^a-zA-Z0-9]/g, "")}-${safe}`;
    const ext = a.name.toLowerCase().split(".").pop() ?? "";
    const mime = MIME_BY_EXT[ext] ?? a.contentType ?? "application/octet-stream";
    const { error: upErr } = await supabase.storage.from(DOCUMENT_BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
    if (upErr) throw new Error(`Could not store ${a.name}: ${upErr.message}`);
    const { data: doc, error } = await supabase
      .from("documents")
      .insert({
        candidate_id: candidateId,
        job_id: job?.id ?? null,
        application_id: applicationId,
        kind: "resume",
        storage_path: path,
        file_name: a.name.slice(0, 255),
        mime_type: mime,
        size_bytes: bytes.byteLength,
        source: "outlook",
      })
      .select("id")
      .single();
    if (error) {
      await supabase.storage.from(DOCUMENT_BUCKET).remove([path]);
      throw new Error(friendlyError(error.message));
    }
    docIds.push(doc.id);
  }

  await supabase.from("communications").insert({
    candidate_id: candidateId,
    job_id: job?.id ?? null,
    channel: "email",
    direction: "inbound",
    external_ref: m.internet_message_id ?? m.external_id,
    subject: m.subject,
    body_preview: m.body_preview?.slice(0, 1000) ?? null,
    occurred_at: m.received_at,
  });

  for (const id of docIds) {
    const r = await parseDocument(id);
    if (r.error) notes.push(`Resume: ${r.error}`);
    else if (r.note) notes.push(r.note);
  }
  if (!isNew) await supabase.rpc("detect_candidate_duplicates", { p_candidate: candidateId });

  const { data: cand } = await supabase.from("candidates").select("full_name").eq("id", candidateId).single();
  const name = cand?.full_name ?? email;
  if (applicationId) {
    const { data: owner } = await supabase.from("jobs").select("owner_id").eq("id", job!.id).single();
    await supabase.from("tasks").insert({
      title: `Review application: ${name}`.slice(0, 200),
      reason: `New email application for ${job!.title}`,
      owner_id: owner?.owner_id ?? null,
      job_id: job!.id,
      candidate_id: candidateId,
      application_id: applicationId,
      priority: "medium",
      due_date: new Date(Date.now() + 864e5).toISOString().slice(0, 10),
      trigger: "new_application",
    });
  } else {
    await supabase.from("tasks").insert({
      title: `Link email applicant to a vacancy: ${name}`.slice(0, 200),
      reason: reason,
      candidate_id: candidateId,
      priority: "medium",
      due_date: new Date(Date.now() + 864e5).toISOString().slice(0, 10),
      trigger: "unassigned_lead",
    });
  }
  if (!attachments.length) notes.push("No resume attached.");

  await supabase
    .from("inbound_messages")
    .update({
      status: job && docIds.length ? "processed" : "needs_review",
      status_note: [job ? null : "Not linked to a vacancy yet.", ...notes].filter(Boolean).join(" ").slice(0, 500) || null,
      job_id: job?.id ?? null,
      job_match_reason: reason,
      candidate_id: candidateId,
      application_id: applicationId,
      document_ids: docIds,
      attachment_names: attachments.map((a) => a.name),
      processed_at: new Date().toISOString(),
    })
    .eq("id", m.id);
}

/** A person links a lead to a vacancy. */
export async function linkLeadToJob(id: string, fd: FormData): Promise<{ error?: string }> {
  await requireRole("owner", "recruiter");
  const jobId = fd.get("job_id");
  if (typeof jobId !== "string" || !jobId) return { error: "Choose a vacancy." };
  const supabase = await createClient();
  const { data: m } = await supabase.from("inbound_messages").select("*").eq("id", id).maybeSingle();
  if (!m) return { error: "Lead not found." };
  if (!m.candidate_id) return { error: "This lead has no candidate yet. Open it, add the person to the Talent Database, then link them." };
  let { data: app } = await supabase.from("applications").select("id").eq("candidate_id", m.candidate_id).eq("job_id", jobId).maybeSingle();
  if (!app) {
    const { data: created, error } = await supabase
      .from("applications")
      .insert({ candidate_id: m.candidate_id, job_id: jobId, source: m.provider === "outlook" ? "outlook" : "careers_page" })
      .select("id")
      .single();
    if (error) return { error: friendlyError(error.message) };
    app = created;
  }
  if (m.document_ids?.length) await supabase.from("documents").update({ job_id: jobId, application_id: app.id }).in("id", m.document_ids);
  await supabase
    .from("inbound_messages")
    .update({ job_id: jobId, application_id: app.id, job_match_reason: "Linked by a person", status: "processed", processed_at: new Date().toISOString() })
    .eq("id", id);
  refresh();
  return {};
}

export async function setLeadStatus(id: string, status: "ignored" | "new"): Promise<{ error?: string }> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const { error } = await supabase
    .from("inbound_messages")
    .update(status === "new" ? { status, attempts: 0, status_note: null } : { status })
    .eq("id", id);
  if (error) return { error: friendlyError(error.message) };
  refresh();
  return {};
}
