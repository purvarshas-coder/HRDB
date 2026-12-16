"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { friendlyError, int, list, number, text, type FormState } from "@/lib/forms";
import { DOCUMENT_BUCKET, MAX_UPLOAD_BYTES, RECORD_SOURCES } from "@/lib/constants";
import { markEntered } from "@/lib/resume/apply";

function candidateFields(fd: FormData) {
  const consent = text(fd, "consent_status") ?? "unknown";
  return {
    full_name: text(fd, "full_name"),
    email: text(fd, "email")?.toLowerCase() ?? null,
    phone: text(fd, "phone"),
    location: text(fd, "location"),
    current_title: text(fd, "current_title"),
    current_employer: text(fd, "current_employer"),
    total_experience_years: number(fd, "total_experience_years"),
    skills: list(fd, "skills"),
    education: text(fd, "education"),
    department: text(fd, "department"),
    job_family: text(fd, "job_family"),
    current_ctc: number(fd, "current_ctc"),
    expected_ctc: number(fd, "expected_ctc"),
    ctc_currency: (text(fd, "ctc_currency") ?? "INR").toUpperCase(),
    ctc_unit: text(fd, "ctc_unit") ?? "LPA",
    ctc_source: text(fd, "ctc_source") ?? "unknown",
    notice_period_days: int(fd, "notice_period_days"),
    notice_source: text(fd, "notice_source") ?? "unknown",
    available_from: text(fd, "available_from"),
    source: text(fd, "source") ?? "manual",
    source_detail: text(fd, "source_detail"),
    consent_status: consent,
    legal_basis: text(fd, "legal_basis"),
    retention_until: text(fd, "retention_until"),
    notes: text(fd, "notes"),
  };
}

export type CreateCandidateResult = { error?: string; id?: string; duplicates?: { id: string; full_name: string }[] };

/** Called from the client form, which then uploads the resume directly to storage. */
export async function createCandidate(fd: FormData): Promise<CreateCandidateResult> {
  await requireRole("owner", "recruiter");
  const fields = candidateFields(fd);
  if (!fields.full_name) return { error: "Full name is required." };
  if (fields.consent_status === "granted") Object.assign(fields, { consent_recorded_at: new Date().toISOString() });
  if (!fields.retention_until) delete (fields as Partial<typeof fields>).retention_until; // use DB default

  const supabase = await createClient();

  // Possible duplicates are flagged, never merged automatically.
  const dupFilters = [
    fields.email ? `email.ilike.${fields.email.replace(/[%,()]/g, "")}` : null,
    fields.phone ? `phone.eq.${fields.phone.replace(/[%,()]/g, "")}` : null,
  ].filter(Boolean);
  let duplicates: { id: string; full_name: string }[] = [];
  if (dupFilters.length) {
    const { data } = await supabase.from("candidates").select("id, full_name").or(dupFilters.join(",")).limit(5);
    duplicates = data ?? [];
  }
  if (duplicates.length && fd.get("confirm_duplicate") !== "yes") {
    return { duplicates };
  }

  const { data, error } = await supabase
    .from("candidates")
    .insert({ ...fields, field_sources: markEntered(null, fields) })
    .select("id")
    .single();
  if (error) return { error: friendlyError(error.message) };
  await supabase.rpc("detect_candidate_duplicates", { p_candidate: data.id });

  const jobId = text(fd, "job_id");
  if (jobId) {
    const { error: appError } = await supabase
      .from("applications")
      .insert({ candidate_id: data.id, job_id: jobId, source: fields.source });
    if (appError) return { id: data.id, error: `Candidate saved, but not added to the vacancy: ${friendlyError(appError.message)}` };
  }

  revalidatePath("/candidates");
  revalidatePath("/leads");
  return { id: data.id };
}

export async function updateCandidate(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("owner", "recruiter");
  const fields = candidateFields(fd);
  if (!fields.full_name) return { error: "Full name is required." };

  const supabase = await createClient();
  const { data: existing } = await supabase.from("candidates").select("*").eq("id", id).maybeSingle();
  const update: Record<string, unknown> = { ...fields };
  if (existing) update.field_sources = markEntered(existing, fields, existing.field_sources ?? {});
  if (existing && existing.consent_status !== fields.consent_status) update.consent_recorded_at = new Date().toISOString();

  const { data, error } = await supabase.from("candidates").update(update).eq("id", id).select("id");
  if (error) return { error: friendlyError(error.message) };
  if (!data?.length) return { error: "You do not have permission to edit this candidate." };
  await supabase.rpc("detect_candidate_duplicates", { p_candidate: id });

  revalidatePath("/candidates");
  revalidatePath(`/candidates/${id}`);
  redirect(`/candidates/${id}`);
}

export async function deleteCandidate(id: string) {
  await requireRole("owner");
  const supabase = await createClient();
  const { data: docs } = await supabase.from("documents").select("storage_path").eq("candidate_id", id);
  if (docs?.length) await supabase.storage.from(DOCUMENT_BUCKET).remove(docs.map((d) => d.storage_path));
  await supabase.from("candidates").delete().eq("id", id);
  revalidatePath("/candidates");
  redirect("/candidates");
}

/** Record a file the browser already uploaded to storage. */
export async function recordDocument(input: {
  candidateId: string;
  storagePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind?: string;
  source?: string;
}): Promise<{ error?: string; id?: string }> {
  await requireRole("owner", "recruiter");
  if (!input.storagePath.startsWith(`${input.candidateId}/`)) return { error: "Invalid file path." };
  if (input.sizeBytes > MAX_UPLOAD_BYTES) return { error: "File is larger than 10 MB." };
  const source = input.source && input.source in RECORD_SOURCES ? input.source : "manual";

  const supabase = await createClient();
  const { data: doc, error } = await supabase.from("documents").insert({
    candidate_id: input.candidateId,
    storage_path: input.storagePath,
    file_name: input.fileName.slice(0, 255),
    mime_type: input.mimeType || null,
    size_bytes: input.sizeBytes,
    kind: input.kind ?? "resume",
    source,
  }).select("id").single();
  if (error) {
    // Do not leave an orphaned file behind.
    await supabase.storage.from(DOCUMENT_BUCKET).remove([input.storagePath]);
    return { error: friendlyError(error.message) };
  }
  revalidatePath(`/candidates/${input.candidateId}`);
  return { id: doc.id };
}
