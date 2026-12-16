/** Helpers to turn FormData into clean database values. */
export function text(fd: FormData, key: string): string | null {
  const v = fd.get(key);
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length ? t : null;
}

export function number(fd: FormData, key: string): number | null {
  const t = text(fd, key);
  if (t === null) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function int(fd: FormData, key: string): number | null {
  const n = number(fd, key);
  return n === null ? null : Math.round(n);
}

export function list(fd: FormData, key: string): string[] {
  const t = text(fd, key);
  if (!t) return [];
  return Array.from(new Set(t.split(/[,\n]/).map((s) => s.trim()).filter(Boolean)));
}

export type FormState = { error?: string; ok?: string } | undefined;

/** Turn a Supabase/Postgres error into something a recruiter can act on. */
export function friendlyError(message: string) {
  if (message.includes("row-level security")) return "You do not have permission to make this change.";
  if (message.includes("applications_reason_required")) return "Please give a reason when putting an application on hold, rejecting it or marking it withdrawn.";
  if (message.includes("tasks_linked_record")) return "Link the task to a job or a candidate.";
  if (message.includes("jobs_salary_range")) return "Minimum salary must not be higher than maximum salary.";
  if (message.includes("jobs_experience_range")) return "Minimum experience must not be higher than maximum experience.";
  if (message.includes("applications_candidate_id_job_id_key")) return "This candidate is already in that job's pipeline.";
  return message;
}
