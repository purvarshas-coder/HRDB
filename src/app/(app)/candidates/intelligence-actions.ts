"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { friendlyError, text } from "@/lib/forms";
import { DOCUMENT_BUCKET, RECORD_SOURCES } from "@/lib/constants";
import { AI_MODEL, aiEnabled } from "@/lib/ai/client";
import { parseResumeWithAi, type ParsedResume } from "@/lib/ai/resume";
import { assessMatchWithAi } from "@/lib/ai/match";
import { extractText, fileKind, findContacts } from "@/lib/resume/text";
import { planResumeUpdate, sourceOf, type Conflict } from "@/lib/resume/apply";
import { scoreByRules, type MatchCandidate, type MatchResult } from "@/lib/matching/rules";
import type { Candidate, Job } from "@/lib/types";
import { MERGE_FIELDS } from "@/lib/resume/merge-fields";

type Supabase = Awaited<ReturnType<typeof createClient>>;

const MATCH_COLUMNS =
  "id, full_name, location, current_title, current_employer, total_experience_years, skills, education, department, job_family, expected_ctc, ctc_unit, ctc_currency, notice_period_days, summary, work_history, resume_text, consent_status, retention_until";

/** Run async work with a small concurrency limit. */
async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

// -----------------------------------------------------------------------------
// Resume parsing
// -----------------------------------------------------------------------------

export type ParseResult = { error?: string; status?: string; conflicts?: number; note?: string };

/**
 * Read a stored resume, fill the candidate's empty fields with labelled values,
 * check for duplicates and refresh matches. Values a person entered are kept.
 */
export async function parseDocument(documentId: string): Promise<ParseResult> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const { data: doc } = await supabase
    .from("documents")
    .select("id, candidate_id, storage_path, file_name, mime_type, kind")
    .eq("id", documentId)
    .maybeSingle();
  if (!doc) return { error: "Document not found." };

  const fail = async (status: "failed" | "unsupported", message: string) => {
    await supabase.from("documents").update({ parse_status: status, parse_error: message }).eq("id", doc.id);
    revalidatePath(`/candidates/${doc.candidate_id}`);
    return { error: message, status };
  };

  const kind = fileKind(doc.file_name, doc.mime_type);
  if (kind === "unsupported") return fail("unsupported", "This file type can't be read. Upload the resume as PDF, Word (.docx), text or an image.");

  await supabase.from("documents").update({ parse_status: "processing", parse_error: null }).eq("id", doc.id);
  const { data: blob, error: dlError } = await supabase.storage.from(DOCUMENT_BUCKET).download(doc.storage_path);
  if (dlError || !blob) return fail("failed", `Could not open the stored file: ${dlError?.message ?? "not found"}`);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const plain = await extractText(kind, bytes);

  const { data: cand } = await supabase.from("candidates").select("*").eq("id", doc.candidate_id).single();
  if (!cand) return fail("failed", "Candidate not found.");
  const candidate = cand as Candidate;

  let parsed: ParsedResume | null = null;
  let aiError: string | undefined;
  if (aiEnabled()) {
    try {
      parsed = await parseResumeWithAi({ kind, bytes, text: plain, mime: doc.mime_type });
    } catch (e) {
      aiError = e instanceof Error ? e.message : String(e);
    }
  }

  let update: Record<string, unknown>;
  let conflicts: Conflict[] = [];
  if (parsed) {
    ({ update, conflicts } = planResumeUpdate(candidate, parsed));
  } else {
    if (!plain) {
      return fail(
        "failed",
        aiError ?? (aiEnabled() ? "No text found in this file." : "AI reading is off and this file has no text layer (scanned PDF or image). Add ANTHROPIC_API_KEY to read it."),
      );
    }
    // Without AI: only contact details, which can be read reliably.
    const found = findContacts(plain);
    const contacts: ParsedResume = {
      full_name: null, email: found.email, phone: found.phone, location: null, current_title: null, current_employer: null,
      total_experience_years: null, total_experience_basis: "unknown", skills: [], education: null, work_history: [],
      department: null, job_family: null, current_ctc: null, expected_ctc: null, ctc_unit: null, ctc_currency: null,
      notice_period_days: null, available_from: null, summary: "",
    };
    ({ update, conflicts } = planResumeUpdate(candidate, contacts));
    // A name guessed from the first line only replaces a placeholder, and is labelled as inferred.
    if (found.name && sourceOf(candidate, "full_name", candidate.full_name) === "unknown") {
      update.full_name = found.name;
      update.field_sources = { ...(update.field_sources as object), full_name: "inferred" };
    }
  }
  if (plain && doc.kind === "resume") update.resume_text = plain;

  if (doc.kind === "resume" || parsed) {
    const { error: upError } = await supabase.from("candidates").update(update).eq("id", candidate.id);
    if (upError) return fail("failed", `Could not update the profile: ${friendlyError(upError.message)}`);
  }

  const note = parsed
    ? undefined
    : aiError
      ? `AI reading failed (${aiError}). Only the text and contact details were read.`
      : "AI reading is off (no ANTHROPIC_API_KEY). Only the text and contact details were read; fill in the rest by hand.";
  await supabase
    .from("documents")
    .update({
      parse_status: parsed ? "parsed" : "text_only",
      parse_error: null,
      parsed_text: plain,
      extracted_at: new Date().toISOString(),
      parse_model: parsed ? AI_MODEL : "text-extraction",
      parsed_data: { conflicts, note, extracted: parsed },
    })
    .eq("id", doc.id);

  await supabase.rpc("detect_candidate_duplicates", { p_candidate: candidate.id });

  // Parsed applications are ready for a person to review, with a fresh match.
  const { data: apps } = await supabase.from("applications").select("id, job_id, stage").eq("candidate_id", candidate.id);
  if (apps?.length) {
    await pool(apps, 3, async (a) => {
      const res = await matchOne(supabase, a.job_id, candidate.id);
      const patch: Record<string, unknown> = {};
      if (res.result) {
        patch.match_score = res.result.score;
        patch.match_explanation = res.result.summary;
      }
      if (parsed && a.stage === "new") patch.stage = "ai_review_ready";
      if (Object.keys(patch).length) await supabase.from("applications").update(patch).eq("id", a.id);
    });
  }

  revalidatePath(`/candidates/${candidate.id}`);
  revalidatePath("/candidates");
  return { status: parsed ? "parsed" : "text_only", conflicts: conflicts.length, note };
}

/** Create an empty profile for "add from resume"; the browser then uploads the file and parsing fills it in. */
export async function createCandidateFromResume(fd: FormData): Promise<{ error?: string; id?: string }> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const source = text(fd, "source") ?? "manual";
  const { data, error } = await supabase
    .from("candidates")
    .insert({
      full_name: `New candidate from ${text(fd, "file_name")?.slice(0, 80) ?? "resume"}`,
      source: source in RECORD_SOURCES ? source : "manual",
      source_detail: text(fd, "source_detail"),
      field_sources: { full_name: "unknown" },
    })
    .select("id")
    .single();
  if (error) return { error: friendlyError(error.message) };
  const jobId = text(fd, "job_id");
  if (jobId) await supabase.from("applications").insert({ candidate_id: data.id, job_id: jobId, source });
  revalidatePath("/candidates");
  return { id: data.id };
}

/** Accept the resume's value for a field that a person had entered differently. */
export async function acceptResumeValue(documentId: string, field: string) {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const { data: doc } = await supabase.from("documents").select("candidate_id, parsed_data").eq("id", documentId).single();
  const conflicts = (doc?.parsed_data?.conflicts ?? []) as Conflict[];
  const c = conflicts.find((x) => x.field === field);
  if (!doc || !c) return;
  const { data: cand } = await supabase.from("candidates").select("field_sources").eq("id", doc.candidate_id).single();
  const patch: Record<string, unknown> = { [field]: c.resume };
  if (field === "current_ctc" || field === "expected_ctc") patch.ctc_source = "resume_extracted";
  else if (field === "notice_period_days") patch.notice_source = "resume_extracted";
  else patch.field_sources = { ...(cand?.field_sources ?? {}), [field]: "resume_extracted" };
  await supabase.from("candidates").update(patch).eq("id", doc.candidate_id);
  await supabase
    .from("documents")
    .update({ parsed_data: { ...doc.parsed_data, conflicts: conflicts.filter((x) => x.field !== field) } })
    .eq("id", documentId);
  revalidatePath(`/candidates/${doc.candidate_id}`);
}

// -----------------------------------------------------------------------------
// Duplicates
// -----------------------------------------------------------------------------

export async function dismissDuplicate(id: string, fd: FormData) {
  const profile = await requireRole("owner", "recruiter");
  const supabase = await createClient();
  await supabase
    .from("candidate_duplicates")
    .update({ status: "dismissed", decided_by: profile.id, decided_at: new Date().toISOString(), decision_note: text(fd, "note") })
    .eq("id", id);
  revalidatePath("/candidates/duplicates");
}

export async function mergeDuplicate(fd: FormData) {
  await requireRole("owner", "recruiter");
  const a = text(fd, "a");
  const b = text(fd, "b");
  const side = text(fd, "keep");
  if (!a || !b || (side !== "a" && side !== "b")) throw new Error("Choose which record to keep.");
  if (fd.get("confirm") !== "yes") throw new Error("Tick the box to confirm the merge.");
  const [keep, remove] = side === "a" ? [a, b] : [b, a];
  // Fields where the person picked the value of the record being removed.
  const take = MERGE_FIELDS.filter((f) => {
    const pick = text(fd, `f_${f}`);
    return pick !== null && pick !== side;
  });
  const supabase = await createClient();
  const { error } = await supabase.rpc("merge_candidates", {
    p_keep: keep,
    p_remove: remove,
    p_take_fields: take,
    p_note: text(fd, "note"),
  });
  if (error) throw new Error(friendlyError(error.message));
  revalidatePath("/candidates");
  revalidatePath("/candidates/duplicates");
  redirect(`/candidates/${keep}?notice=${encodeURIComponent("Records merged. The removed record is kept in the merge history.")}`);
}

// -----------------------------------------------------------------------------
// Matching
// -----------------------------------------------------------------------------

function usable(c: { consent_status: string; retention_until: string | null }) {
  const today = new Date().toISOString().slice(0, 10);
  return c.consent_status !== "withdrawn" && (c.retention_until === null || c.retention_until >= today);
}

async function saveMatch(supabase: Supabase, jobId: string, candidateId: string, r: MatchResult, method: "ai" | "rules") {
  await supabase.from("candidate_job_matches").upsert(
    { candidate_id: candidateId, job_id: jobId, ...r, method, model: method === "ai" ? AI_MODEL : null },
    { onConflict: "candidate_id,job_id" },
  );
}

async function assess(job: Job, c: MatchCandidate): Promise<{ result: MatchResult; method: "ai" | "rules"; error?: string }> {
  if (aiEnabled()) {
    try {
      return { result: await assessMatchWithAi(job, c), method: "ai" };
    } catch (e) {
      return { result: scoreByRules(job, c), method: "rules", error: e instanceof Error ? e.message : String(e) };
    }
  }
  return { result: scoreByRules(job, c), method: "rules" };
}

async function matchOne(
  supabase: Supabase,
  jobId: string,
  candidateId: string,
): Promise<{ result?: MatchResult; method?: "ai" | "rules"; error?: string }> {
  const [{ data: job }, { data: cand }] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", jobId).maybeSingle(),
    supabase.from("candidates").select(MATCH_COLUMNS).eq("id", candidateId).maybeSingle(),
  ]);
  if (!job || !cand) return {};
  const out = await assess(job as Job, cand as unknown as MatchCandidate);
  await saveMatch(supabase, jobId, candidateId, out.result, out.method);
  return out;
}

export type MatchRunResult = { error?: string; reviewed?: number; method?: "ai" | "rules"; note?: string };

/** Search the talent pool for a vacancy: rules shortlist everyone, then AI explains the best few. */
export async function findMatchesForJob(jobId: string): Promise<MatchRunResult> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const { data: job } = await supabase.from("jobs").select("*").eq("id", jobId).maybeSingle();
  if (!job) return { error: "Vacancy not found." };

  const [{ data: pool_ }, { data: apps }] = await Promise.all([
    supabase.from("candidates").select(MATCH_COLUMNS).order("updated_at", { ascending: false }).limit(1000),
    supabase.from("applications").select("candidate_id").eq("job_id", jobId),
  ]);
  const inPipeline = new Set((apps ?? []).map((a) => a.candidate_id));
  const all = (pool_ ?? []) as unknown as (MatchCandidate & { consent_status: string; retention_until: string | null })[];
  const eligible = all.filter((c) => !inPipeline.has(c.id) && usable(c));
  const excluded = all.filter((c) => !inPipeline.has(c.id) && !usable(c)).length;

  const ranked = eligible
    .map((c) => ({ c, r: scoreByRules(job as Job, c) }))
    .sort((a, b) => b.r.score - a.r.score)
    .slice(0, aiEnabled() ? 10 : 25);

  const results = await pool(ranked, 4, async ({ c, r }) => {
    const out = aiEnabled() ? await assess(job as Job, c) : { result: r, method: "rules" as const };
    return { c, ...out };
  });

  // Replace earlier suggestions for people not in the pipeline.
  const keepIds = results.map((x) => x.c.id);
  let del = supabase.from("candidate_job_matches").delete().eq("job_id", jobId);
  if (keepIds.length) del = del.not("candidate_id", "in", `(${keepIds.join(",")})`);
  if (inPipeline.size) del = del.not("candidate_id", "in", `(${[...inPipeline].join(",")})`);
  await del;
  for (const x of results) await saveMatch(supabase, jobId, x.c.id, x.result, x.method);

  const failed = results.filter((x) => "error" in x && x.error).length;
  revalidatePath(`/jobs/${jobId}`);
  return {
    reviewed: results.length,
    method: aiEnabled() && failed < results.length ? "ai" : "rules",
    note: [
      excluded ? `${excluded} profile${excluded === 1 ? "" : "s"} skipped: consent withdrawn or retention date passed.` : "",
      failed ? `${failed} AI review${failed === 1 ? "" : "s"} failed; keyword scores shown instead.` : "",
    ].filter(Boolean).join(" ") || undefined,
  };
}

/** Check one candidate against open vacancies. */
export async function matchCandidateToOpenJobs(candidateId: string): Promise<MatchRunResult> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const { data: jobs } = await supabase.from("jobs").select("id").eq("status", "open").order("updated_at", { ascending: false }).limit(10);
  if (!jobs?.length) return { error: "There are no open vacancies to compare with." };
  const outs = await pool(jobs, 4, (j) => matchOne(supabase, j.id, candidateId));
  revalidatePath(`/candidates/${candidateId}`);
  const failed = outs.filter((o) => o.error).length;
  return { reviewed: jobs.length, method: aiEnabled() ? "ai" : "rules", note: failed ? `${failed} AI review(s) failed; keyword scores shown instead.` : undefined };
}

/** A person decides to move a suggested candidate into the vacancy's pipeline. */
export async function addMatchToPipeline(matchId: string) {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const { data: m } = await supabase.from("candidate_job_matches").select("candidate_id, job_id, score, summary").eq("id", matchId).single();
  if (!m) return;
  const { error } = await supabase.from("applications").insert({
    candidate_id: m.candidate_id,
    job_id: m.job_id,
    source: "other",
    match_score: m.score,
    match_explanation: m.summary,
  });
  if (error) throw new Error(friendlyError(error.message));
  revalidatePath(`/jobs/${m.job_id}`);
}
