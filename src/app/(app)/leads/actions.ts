"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { friendlyError } from "@/lib/forms";
import { DOCUMENT_BUCKET, MAX_UPLOAD_BYTES } from "@/lib/constants";
import { checkMailbox, downloadAttachment, GraphError, listAttachments, listInbox, type GraphMessage } from "@/lib/outlook/graph";
import { outlookConfig } from "@/lib/outlook/signin";
import { matchJob, type OpenJob } from "@/lib/leads/match-job";
import { classifyEmail, resumeAttachments } from "@/lib/outlook/classify";
import { triageEmailWithAi } from "@/lib/ai/leads";
import { parseDocument } from "@/app/(app)/candidates/intelligence-actions";
import type { InboundMessage } from "@/lib/types";

type Supabase = Awaited<ReturnType<typeof createClient>>;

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

export type SyncResult = { error?: string; fetched?: number; skipped?: number; processed?: number; remaining?: number; note?: string; replies?: number };

/** Check that the app can read the mailbox, and record the result. */
export async function testOutlookConnection(): Promise<SyncResult> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const cfg = await outlookConfig(supabase);
  if (!cfg) return { error: "Outlook is not connected yet (see Settings)." };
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

/**
 * Fetch new inbox messages and keep only job applications (resumes and apply
 * emails) in the leads queue, then process a few. Everything else is skipped
 * and not stored; only a count by reason is kept.
 */
export async function syncOutlook(): Promise<SyncResult> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const cfg = await outlookConfig(supabase);
  let fetched = 0;
  let skipped = 0;
  let replies = 0;
  if (cfg) {
    const { data: row } = await supabase.from("integrations").select("config").eq("provider", "outlook").single();
    const prev = (row?.config ?? {}) as { cursor?: string; filter?: { skipped?: number; kept?: number; reasons?: Record<string, number> } };
    const since = prev.cursor ?? new Date(Date.now() - 7 * 864e5).toISOString();
    try {
      const messages = (await listInbox(cfg, since, 25)).filter((m) => m.receivedDateTime);
      const { data: jobRows } = await supabase.from("jobs").select("id, title, reference_code").eq("status", "open");
      const jobs = (jobRows ?? []) as OpenJob[];
      const { data: known } = messages.length
        ? await supabase.from("inbound_messages").select("external_id").eq("provider", "outlook").in("external_id", messages.map((m) => m.id))
        : { data: [] };
      const seen = new Set((known ?? []).map((k) => k.external_id));

      // Replies from candidates we have written to go on their conversation
      // timeline (and open a "Reply from" task) instead of the leads queue.
      const replyOf = await findReplies(supabase, messages);
      if (replyOf.size) {
        const rows = messages
          .filter((m) => replyOf.has(m.id))
          .map((m) => {
            const r = replyOf.get(m.id)!;
            return {
              candidate_id: r.candidateId,
              application_id: r.applicationId,
              job_id: r.jobId,
              channel: "email",
              direction: "inbound",
              external_ref: m.id,
              conversation_id: m.conversationId ?? null,
              subject: m.subject?.slice(0, 500) ?? null,
              body: (m.body?.content ?? m.bodyPreview ?? "").slice(0, 20000),
              body_preview: (m.body?.content ?? m.bodyPreview ?? "").slice(0, 1000),
              occurred_at: m.receivedDateTime,
              sent_via: "import",
              status: "received",
            };
          });
        const { error: replyErr } = await supabase.from("communications").insert(rows);
        if (!replyErr) replies = rows.length;
      }

      const keep: { m: (typeof messages)[number]; source: string; reason: string; senderIsApplicant: boolean; names: string[] }[] = [];
      const reasons: Record<string, number> = {};
      for (const m of messages) {
        if (seen.has(m.id)) continue;
        if (replyOf.has(m.id) && !m.hasAttachments) continue;
        const body = m.body?.content ?? m.bodyPreview ?? "";
        const attachments = m.attachments ?? (m.hasAttachments ? await listAttachments(cfg, m.id) : []);
        const v = classifyEmail({
          subject: m.subject,
          body,
          fromAddress: m.from?.emailAddress.address ?? null,
          fromName: m.from?.emailAddress.name ?? null,
          mailbox: cfg.mailbox,
          headers: m.internetMessageHeaders ?? null,
          attachments,
          inference: m.inferenceClassification ?? null,
          namesVacancy: Boolean(matchJob(m.subject ?? "", body, jobs).job),
        });
        let decision = v.decision;
        let reason = v.reason;
        if (decision === "unsure") {
          const ai = await triageEmailWithAi({ subject: m.subject, body, from: m.from?.emailAddress.address ?? null, attachments: attachments.map((a) => a.name) });
          if (ai) {
            decision = ai.is_application ? "application" : "skip";
            reason = `AI: ${ai.reason}`;
          } else {
            // Without AI, a person decides.
            decision = "application";
            reason = `${v.reason}; check it`;
          }
        }
        if (decision === "application") keep.push({ m, source: v.source, reason, senderIsApplicant: v.senderIsApplicant, names: attachments.map((a) => a.name) });
        else {
          skipped++;
          reasons[reason] = (reasons[reason] ?? 0) + 1;
        }
      }

      if (keep.length) {
        const { data: inserted, error } = await supabase
          .from("inbound_messages")
          .upsert(
            keep.map(({ m, source, reason, senderIsApplicant }) => ({
              provider: "outlook",
              source,
              intake_reason: reason.slice(0, 200),
              sender_is_applicant: senderIsApplicant,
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
      const latest = messages.at(-1)?.receivedDateTime ?? since;
      const merged = { ...(prev.filter?.reasons ?? {}) };
      for (const [k, n] of Object.entries(reasons)) merged[k] = (merged[k] ?? 0) + n;
      await setStatus(supabase, "connected", null, true, {
        mailbox: cfg.mailbox,
        cursor: latest,
        filter: {
          kept: (prev.filter?.kept ?? 0) + fetched,
          skipped: (prev.filter?.skipped ?? 0) + skipped,
          reasons: merged,
          last_run: { at: new Date().toISOString(), kept: fetched, skipped },
        },
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await setStatus(supabase, e instanceof GraphError && e.kind === "consent" ? "not_connected" : "error", msg, false, { mailbox: cfg.mailbox });
      const queued = await processInbound();
      return { ...queued, error: msg };
    }
  }
  const out = await processInbound();
  if (replies) revalidatePath("/follow-ups");
  return { ...out, fetched, skipped, replies };
}

/**
 * Messages that are replies from candidates we contacted: same Outlook thread
 * as a message we sent, or from the address of a candidate we wrote to in the
 * last 90 days. Already recorded messages are left out.
 */
async function findReplies(supabase: Supabase, messages: GraphMessage[]) {
  const out = new Map<string, { candidateId: string; applicationId: string | null; jobId: string | null }>();
  if (!messages.length) return out;
  const { data: done } = await supabase.from("communications").select("external_ref").in("external_ref", messages.map((m) => m.id));
  const recorded = new Set((done ?? []).map((d) => d.external_ref));
  const fresh = messages.filter((m) => !recorded.has(m.id));
  const convIds = Array.from(new Set(fresh.map((m) => m.conversationId).filter((x): x is string => Boolean(x))));
  const froms = Array.from(new Set(fresh.map((m) => m.from?.emailAddress.address?.toLowerCase()).filter((x): x is string => Boolean(x))));
  if (!convIds.length && !froms.length) return out;
  const since = new Date(Date.now() - 90 * 864e5).toISOString();
  const [byThread, byAddress] = await Promise.all([
    convIds.length
      ? supabase.from("communications").select("candidate_id, application_id, job_id, conversation_id").eq("direction", "outbound").in("conversation_id", convIds)
      : Promise.resolve({ data: [] as { candidate_id: string; application_id: string | null; job_id: string | null; conversation_id: string | null }[] }),
    froms.length
      ? supabase
          .from("communications")
          .select("candidate_id, application_id, job_id, to_address, occurred_at")
          .eq("direction", "outbound")
          .eq("channel", "email")
          .gte("occurred_at", since)
          .in("to_address", froms)
          .order("occurred_at", { ascending: false })
      : Promise.resolve({ data: [] as { candidate_id: string; application_id: string | null; job_id: string | null; to_address: string | null }[] }),
  ]);
  const threads = new Map((byThread.data ?? []).map((r) => [r.conversation_id, r]));
  const addresses = new Map<string, (typeof byAddress.data & object)[number]>();
  for (const r of byAddress.data ?? []) if (r.to_address && !addresses.has(r.to_address)) addresses.set(r.to_address, r);
  for (const m of fresh) {
    const hit = (m.conversationId && threads.get(m.conversationId)) || addresses.get(m.from?.emailAddress.address?.toLowerCase() ?? "");
    if (hit) out.set(m.id, { candidateId: hit.candidate_id, applicationId: hit.application_id, jobId: hit.job_id });
  }
  return out;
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
  const cfg = await outlookConfig(supabase);
  if (!cfg) throw new Error("Outlook is not connected.");
  const email = m.from_email?.toLowerCase().trim() || null;
  const { job, reason } = matchJob(m.subject ?? "", m.body_preview ?? "", jobs);
  const notes: string[] = [];

  // Attachments that look like resumes.
  const source = m.source ?? "outlook";
  const attachments = m.has_attachments
    ? resumeAttachments({ attachments: await listAttachments(cfg, m.external_id) }).filter((a) => a.size <= MAX_UPLOAD_BYTES)
    : [];
  // A job portal or a colleague sent it: the applicant is whoever the resume says.
  const senderIsApplicant = m.sender_is_applicant !== false;
  if (!senderIsApplicant && !attachments.length) {
    await supabase.from("inbound_messages").update({
      status: "needs_review",
      status_note: "Forwarded without a readable resume. Open the email in Outlook.",
      job_id: job?.id ?? null,
      job_match_reason: reason,
      processed_at: new Date().toISOString(),
    }).eq("id", m.id);
    return;
  }
  if (!email && senderIsApplicant) {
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
  const { data: existing } = senderIsApplicant && email
    ? await supabase.from("candidates").select("id").ilike("email", email.replace(/[\\%_]/g, (c) => `\\${c}`)).order("created_at").limit(1)
    : { data: [] as { id: string }[] };
  if (!senderIsApplicant) {
    const via = source === "linkedin" ? "LinkedIn" : source === "job_portal" ? `a job portal (${email ?? "unknown"})` : `a colleague (${email ?? "unknown"})`;
    const { data: c, error } = await supabase
      .from("candidates")
      .insert({
        full_name: `New candidate from ${attachments[0].name}`.slice(0, 120),
        source,
        source_detail: `Resume emailed by ${via}: ${m.subject ?? "(no subject)"}`.slice(0, 300),
        legal_basis: "Applied through a job portal or was referred",
        field_sources: { full_name: "unknown" },
      })
      .select("id")
      .single();
    if (error) throw new Error(friendlyError(error.message));
    candidateId = c.id;
    isNew = true;
  } else if (existing?.length) {
    candidateId = existing[0].id;
    notes.push("Matched an existing profile by email.");
  } else {
    const addr = email ?? "";
    const name = (m.from_name?.trim() && !m.from_name.includes("@") ? m.from_name.trim() : null) ?? addr.split("@")[0];
    const { data: c, error } = await supabase
      .from("candidates")
      .insert({
        full_name: name.slice(0, 120),
        email: addr,
        source,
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
        .insert({ candidate_id: candidateId, job_id: job.id, source })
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
        source,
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
  const name = cand?.full_name ?? email ?? "new applicant";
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
      .insert({ candidate_id: m.candidate_id, job_id: jobId, source: m.source ?? (m.provider === "outlook" ? "outlook" : m.provider === "careers_page" ? "careers_page" : "manual") })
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
