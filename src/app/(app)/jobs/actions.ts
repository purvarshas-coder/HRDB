"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { friendlyError, int, number, text, type FormState } from "@/lib/forms";
import { JOB_STATUSES, PIPELINE_STAGES, REASON_STAGES, type PipelineStage } from "@/lib/constants";

function jobFields(fd: FormData) {
  const status = text(fd, "status") ?? "draft";
  return {
    title: text(fd, "title"),
    department: text(fd, "department"),
    hiring_manager: text(fd, "hiring_manager"),
    openings: int(fd, "openings") ?? 1,
    location: text(fd, "location"),
    work_arrangement: text(fd, "work_arrangement"),
    employment_type: text(fd, "employment_type") ?? "full_time",
    experience_min: number(fd, "experience_min"),
    experience_max: number(fd, "experience_max"),
    salary_min: number(fd, "salary_min"),
    salary_max: number(fd, "salary_max"),
    salary_currency: (text(fd, "salary_currency") ?? "INR").toUpperCase(),
    salary_unit: text(fd, "salary_unit") ?? "LPA",
    summary: text(fd, "summary"),
    responsibilities: text(fd, "responsibilities"),
    qualifications: text(fd, "qualifications"),
    mandatory_requirements: text(fd, "mandatory_requirements"),
    preferred_skills: text(fd, "preferred_skills"),
    notice_period_preference: text(fd, "notice_period_preference"),
    target_joining_date: text(fd, "target_joining_date"),
    screening_questions: text(fd, "screening_questions"),
    interview_criteria: text(fd, "interview_criteria"),
    status: (JOB_STATUSES as readonly string[]).includes(status) ? status : "draft",
  };
}

export async function createJob(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("owner", "recruiter");
  const fields = jobFields(fd);
  if (!fields.title) return { error: "Job title is required." };

  // From the requirement intake: keep what was typed and what was flagged.
  const intake: Record<string, unknown> = {};
  const requirement = text(fd, "requirement_text");
  if (requirement) {
    let flags: unknown = [];
    try {
      flags = JSON.parse(text(fd, "intake_flags") ?? "[]");
    } catch {}
    const method = text(fd, "intake_method");
    Object.assign(intake, {
      requirement_text: requirement.slice(0, 8000),
      intake_flags: Array.isArray(flags) ? flags.slice(0, 40) : [],
      intake_method: method === "ai" || method === "rules" ? method : null,
    });
  }

  const supabase = await createClient();
  const { data, error } = await supabase.from("jobs").insert({ ...fields, ...intake }).select("id").single();
  if (error) return { error: friendlyError(error.message) };

  revalidatePath("/jobs");
  redirect(`/jobs/${data.id}`);
}

export async function updateJob(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("owner", "recruiter");
  const fields = jobFields(fd);
  if (!fields.title) return { error: "Job title is required." };

  const supabase = await createClient();
  const { data, error } = await supabase.from("jobs").update(fields).eq("id", id).select("id");
  if (error) return { error: friendlyError(error.message) };
  if (!data?.length) return { error: "You can only edit vacancies you own or are assigned to." };

  revalidatePath("/jobs");
  revalidatePath(`/jobs/${id}`);
  redirect(`/jobs/${id}`);
}

export async function setJobStatus(id: string, fd: FormData) {
  await requireRole("owner", "recruiter");
  const status = text(fd, "status");
  if (!status || !(JOB_STATUSES as readonly string[]).includes(status)) return;
  const supabase = await createClient();
  await supabase.from("jobs").update({ status }).eq("id", id);
  revalidatePath(`/jobs/${id}`);
  revalidatePath("/jobs");
}

export async function setJobTeam(id: string, fd: FormData) {
  await requireRole("owner");
  const supabase = await createClient();
  const ownerId = text(fd, "owner_id");
  await supabase.from("jobs").update({ owner_id: ownerId }).eq("id", id);

  const members = fd.getAll("members").filter((v): v is string => typeof v === "string" && v.length > 0);
  await supabase.from("job_members").delete().eq("job_id", id);
  if (members.length) {
    await supabase.from("job_members").insert(members.map((user_id) => ({ job_id: id, user_id })));
  }
  revalidatePath(`/jobs/${id}`);
}

export async function addApplication(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("owner", "recruiter");
  const jobId = text(fd, "job_id");
  const candidateId = text(fd, "candidate_id");
  if (!jobId || !candidateId) return { error: "Choose both a candidate and a vacancy." };

  const supabase = await createClient();
  const { error } = await supabase.from("applications").insert({
    job_id: jobId,
    candidate_id: candidateId,
    source: text(fd, "source") ?? "manual",
  });
  if (error) return { error: friendlyError(error.message) };

  revalidatePath(`/jobs/${jobId}`);
  revalidatePath(`/candidates/${candidateId}`);
  revalidatePath("/leads");
  return { ok: "Added to the pipeline." };
}

export async function moveApplication(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("owner", "recruiter");
  const id = text(fd, "application_id");
  const stage = text(fd, "stage") as PipelineStage | null;
  const reason = text(fd, "reason");
  if (!id || !stage || !PIPELINE_STAGES.includes(stage)) return { error: "Choose a stage." };
  if (REASON_STAGES.includes(stage) && !reason) {
    return { error: "A reason is required for On Hold, Rejected and Withdrawn." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("applications")
    .update({ stage, stage_reason: reason, reviewer_id: (await supabase.auth.getUser()).data.user?.id })
    .eq("id", id)
    .select("job_id, candidate_id");
  if (error) return { error: friendlyError(error.message) };
  if (!data?.length) return { error: "You can only move candidates on vacancies you own or are assigned to." };

  revalidatePath(`/jobs/${data[0].job_id}`);
  revalidatePath(`/candidates/${data[0].candidate_id}`);
  revalidatePath("/leads");
  revalidatePath("/");
  return { ok: "Stage updated." };
}
