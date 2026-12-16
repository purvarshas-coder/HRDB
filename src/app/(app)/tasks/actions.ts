"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { friendlyError, text, type FormState } from "@/lib/forms";
import { TASK_PRIORITIES, TASK_STATUSES } from "@/lib/constants";

export async function createTask(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("owner", "recruiter", "approver");
  const title = text(fd, "title");
  if (!title) return { error: "Give the task a title." };
  const jobId = text(fd, "job_id");
  const candidateId = text(fd, "candidate_id");
  if (!jobId && !candidateId) return { error: "Link the task to a job or a candidate." };
  const priority = text(fd, "priority") ?? "medium";

  const supabase = await createClient();
  const { error } = await supabase.from("tasks").insert({
    title,
    reason: text(fd, "reason"),
    priority: priority in TASK_PRIORITIES ? priority : "medium",
    due_date: text(fd, "due_date"),
    owner_id: text(fd, "owner_id"),
    job_id: jobId,
    candidate_id: candidateId,
    trigger: "manual",
  });
  if (error) return { error: friendlyError(error.message) };
  revalidatePath("/tasks");
  revalidatePath("/");
  return { ok: "Task added." };
}

export async function updateTask(id: string, fd: FormData) {
  const supabase = await createClient();
  const patch: Record<string, unknown> = {};
  const status = text(fd, "status");
  if (status && status in TASK_STATUSES) patch.status = status;
  if (fd.has("due_date")) patch.due_date = text(fd, "due_date");
  if (fd.has("owner_id")) patch.owner_id = text(fd, "owner_id");
  if (fd.has("notes")) patch.notes = text(fd, "notes");
  if (Object.keys(patch).length === 0) return;
  await supabase.from("tasks").update(patch).eq("id", id);
  revalidatePath("/tasks");
  revalidatePath("/");
}
