import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { Badge, Card, DefinitionList, EmptyState, JobStatusBadge, PageHeader, PriorityBadge, StageBadge } from "@/components/ui";
import { StageMover } from "@/components/stage-mover";
import { AddToPipeline } from "@/components/add-to-pipeline";
import { SubmitButton } from "@/components/submit-button";
import { MatchDisclaimer, MatchList, type MatchRow } from "@/components/intelligence/match-list";
import { FindMatchesButton } from "@/components/intelligence/find-matches-button";
import { aiEnabled } from "@/lib/ai/client";
import { formatDate, formatExperience, formatSalaryRange } from "@/lib/format";
import {
  EMPLOYMENT_TYPES,
  JOB_STATUSES,
  JOB_STATUS_LABELS,
  PIPELINE_STAGES,
  RECORD_SOURCES,
  REASON_STAGES,
  ROLE_LABELS,
  STAGE_LABELS,
  WORK_ARRANGEMENTS,
  type PipelineStage,
  type RecordSource,
} from "@/lib/constants";
import type { Job, Profile, Task } from "@/lib/types";
import { setJobStatus, setJobTeam } from "../actions";

export const metadata: Metadata = { title: "Vacancy" };
// AI reading and matching run in server actions on this page and can take a while.
export const maxDuration = 300;

type AppRow = {
  id: string;
  stage: PipelineStage;
  stage_reason: string | null;
  source: RecordSource;
  applied_at: string;
  candidate: { id: string; full_name: string; current_title: string | null; total_experience_years: number | null; location: string | null } | null;
};

/** Deterministic checks for information the brief says must be flagged, not invented. */
function missingDetails(job: Job) {
  const missing: string[] = [];
  if (job.salary_min === null && job.salary_max === null) missing.push("Salary range");
  if (!job.location) missing.push("Location");
  if (job.experience_min === null && job.experience_max === null) missing.push("Experience range");
  if (!job.mandatory_requirements) missing.push("Mandatory requirements");
  if (!job.hiring_manager) missing.push("Hiring manager");
  if (!job.work_arrangement) missing.push("Work arrangement");
  return missing;
}

export default async function JobPage({ params }: PageProps<"/jobs/[id]">) {
  const { id } = await params;
  const profile = await getCurrentProfile();
  const supabase = await createClient();

  const { data: jobData } = await supabase.from("jobs").select("*").eq("id", id).maybeSingle();
  if (!jobData) notFound();
  const job = jobData as Job;

  const [{ data: apps }, { data: tasks }, { data: members }, { data: team }, { data: canEdit }] = await Promise.all([
    supabase
      .from("applications")
      .select("id, stage, stage_reason, source, applied_at, candidate:candidates(id, full_name, current_title, total_experience_years, location)")
      .eq("job_id", id)
      .order("applied_at", { ascending: false }),
    supabase.from("tasks").select("*").eq("job_id", id).in("status", ["open", "in_progress"]).order("due_date"),
    supabase.from("job_members").select("user_id").eq("job_id", id),
    profile.role === "owner"
      ? supabase.from("profiles").select("id, full_name, email, role, is_active").eq("is_active", true).order("full_name")
      : Promise.resolve({ data: [] as Profile[] }),
    supabase.rpc("can_edit_job", { p_job_id: id }),
  ]);

  const applications = (apps ?? []) as unknown as AppRow[];
  const memberIds = new Set((members ?? []).map((m) => m.user_id));
  const editable = Boolean(canEdit);
  const isRecruiter = profile.role === "owner" || profile.role === "recruiter";

  // Candidates not yet in this pipeline, for the "add" picker.
  let candidateOptions: { id: string; label: string }[] = [];
  if (isRecruiter) {
    const { data: cands } = await supabase.from("candidates").select("id, full_name, current_title").order("full_name").limit(500);
    const inPipeline = new Set(applications.map((a) => a.candidate?.id));
    candidateOptions = (cands ?? [])
      .filter((c) => !inPipeline.has(c.id))
      .map((c) => ({ id: c.id, label: c.current_title ? `${c.full_name} (${c.current_title})` : c.full_name }));
  }

  const board = PIPELINE_STAGES.filter((s) => !REASON_STAGES.includes(s));
  const closed = applications.filter((a) => REASON_STAGES.includes(a.stage));
  const missing = missingDetails(job);

  // Talent pool suggestions (Phase 2).
  const { data: matchRows } = await supabase
    .from("candidate_job_matches")
    .select("*, candidate:candidates(id, full_name, current_title, location)")
    .eq("job_id", id)
    .order("score", { ascending: false })
    .limit(25);
  const inPipelineIds = new Set(applications.map((a) => a.candidate?.id).filter((x): x is string => Boolean(x)));
  const suggestions = ((matchRows ?? []) as MatchRow[]).filter((m) => !inPipelineIds.has(m.candidate_id));

  return (
    <>
      <div className="mb-2 text-sm">
        <Link href="/jobs" className="link">← Jobs</Link>
      </div>
      <PageHeader
        title={job.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <JobStatusBadge status={job.status} />
            <span>{[job.department, job.location, job.openings ? `${job.openings} opening${job.openings === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ")}</span>
          </span>
        }
        actions={
          editable ? (
            <>
              <form action={setJobStatus.bind(null, id)} className="flex gap-2">
                <label htmlFor="quick-status" className="sr-only">Status</label>
                <select id="quick-status" name="status" defaultValue={job.status} className="input w-36">
                  {JOB_STATUSES.map((s) => (
                    <option key={s} value={s}>{JOB_STATUS_LABELS[s]}</option>
                  ))}
                </select>
                <SubmitButton className="btn-secondary">Update</SubmitButton>
              </form>
              <Link href={`/jobs/${id}/edit`} className="btn-secondary">Edit</Link>
            </>
          ) : null
        }
      />

      {missing.length ? (
        <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="font-semibold">Missing details:</span> {missing.join(", ")}. Confirm these before publishing.
        </div>
      ) : null}

      <Card title={`Pipeline (${applications.length})`} className="mb-6">
        {applications.length === 0 ? (
          <EmptyState title="No candidates in this pipeline yet">Add one from the Talent Database below.</EmptyState>
        ) : (
          <div className="-mx-4 overflow-x-auto px-4 pb-2">
            <div className="flex gap-3">
              {board.map((stage) => {
                const items = applications.filter((a) => a.stage === stage);
                return (
                  <div key={stage} className="w-60 shrink-0 rounded-lg bg-slate-50 p-2">
                    <div className="mb-2 flex items-center justify-between px-1">
                      <span className="text-xs font-semibold text-slate-700">{STAGE_LABELS[stage]}</span>
                      <span className="text-xs text-slate-500 tabular-nums">{items.length}</span>
                    </div>
                    <ul className="space-y-2">
                      {items.map((a) => (
                        <li key={a.id} className="rounded-md border border-slate-200 bg-white p-2.5">
                          {a.candidate ? (
                            <Link href={`/candidates/${a.candidate.id}`} className="text-sm font-medium text-slate-900 hover:underline">
                              {a.candidate.full_name}
                            </Link>
                          ) : null}
                          <p className="text-xs text-slate-500">
                            {[a.candidate?.current_title, a.candidate?.total_experience_years != null ? `${a.candidate.total_experience_years} yrs` : null].filter(Boolean).join(" · ") || "—"}
                          </p>
                          <p className="mb-2 text-xs text-slate-400">{RECORD_SOURCES[a.source]} · {formatDate(a.applied_at)}</p>
                          {editable ? <StageMover applicationId={a.id} stage={a.stage} /> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {closed.length ? (
          <div className="mt-4 border-t border-slate-100 pt-4">
            <h3 className="mb-2 text-xs font-semibold text-slate-700 uppercase">On hold / closed</h3>
            <ul className="space-y-2">
              {closed.map((a) => (
                <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 text-sm">
                  <div>
                    {a.candidate ? <Link href={`/candidates/${a.candidate.id}`} className="font-medium hover:underline">{a.candidate.full_name}</Link> : null}
                    <span className="ml-2"><StageBadge stage={a.stage} /></span>
                    {a.stage_reason ? <p className="text-xs text-slate-500">Reason: {a.stage_reason}</p> : null}
                  </div>
                  {editable ? <div className="w-64"><StageMover applicationId={a.id} stage={a.stage} /></div> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Card>

      <Card
        title={`Suggested from the Talent Database${suggestions.length ? ` (${suggestions.length})` : ""}`}
        className="mb-6"
        actions={isRecruiter ? <FindMatchesButton jobId={id} again={suggestions.length > 0} /> : null}
      >
        {suggestions.length ? (
          <div className="space-y-3">
            <MatchList matches={suggestions} showAdd={isRecruiter} inPipeline={inPipelineIds} />
            <MatchDisclaimer />
          </div>
        ) : (
          <p className="text-sm text-slate-500">
            Search stored candidates before paying for advertising.{" "}
            {aiEnabled() ? "The best keyword matches are reviewed by AI, with reasons." : "AI is off, so candidates are compared by keywords, experience, location and budget."}
          </p>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Requirement">
            <DefinitionList
              items={[
                { label: "Hiring manager", value: job.hiring_manager ?? "—" },
                { label: "Employment type", value: EMPLOYMENT_TYPES[job.employment_type as keyof typeof EMPLOYMENT_TYPES] ?? job.employment_type },
                { label: "Work arrangement", value: job.work_arrangement ? WORK_ARRANGEMENTS[job.work_arrangement] : "—" },
                { label: "Experience", value: formatExperience(job.experience_min, job.experience_max) },
                { label: "Salary", value: formatSalaryRange(job) },
                { label: "Notice period preference", value: job.notice_period_preference ?? "—" },
                { label: "Target joining date", value: formatDate(job.target_joining_date) },
                { label: "Created", value: formatDate(job.created_at) },
              ]}
            />
            {[
              ["Role summary", job.summary],
              ["Responsibilities", job.responsibilities],
              ["Mandatory requirements", job.mandatory_requirements],
              ["Preferred skills", job.preferred_skills],
              ["Qualifications", job.qualifications],
              ["Screening questions", job.screening_questions],
              ["Interview criteria", job.interview_criteria],
            ]
              .filter(([, value]) => value)
              .map(([label, value]) => (
                <div key={label} className="mt-4 border-t border-slate-100 pt-4">
                  <h3 className="text-xs font-medium text-slate-500">{label}</h3>
                  <p className="mt-1 text-sm whitespace-pre-line text-slate-900">{value}</p>
                </div>
              ))}
          </Card>
        </div>

        <div className="space-y-6">
          {isRecruiter ? (
            <Card title="Add a candidate">
              <AddToPipeline jobId={id} options={candidateOptions} pickLabel="Candidate from Talent Database" />
              <p className="mt-3 text-xs text-slate-500">
                Not in the database yet? <Link href={`/candidates/new?job=${id}`} className="link">Add a candidate</Link> first.
              </p>
            </Card>
          ) : null}

          <Card title="Open tasks" actions={<Link href={`/tasks?job=${id}`} className="link text-sm">Add task</Link>}>
            {(tasks ?? []).length === 0 ? (
              <p className="text-sm text-slate-500">No open tasks for this vacancy.</p>
            ) : (
              <ul className="space-y-2">
                {(tasks as Task[]).map((t) => (
                  <li key={t.id} className="flex items-start justify-between gap-2 text-sm">
                    <span>{t.title}</span>
                    <PriorityBadge priority={t.priority} />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {profile.role === "owner" ? (
            <Card title="Team">
              <form action={setJobTeam.bind(null, id)} className="space-y-3">
                <div>
                  <label htmlFor="owner_id" className="label">Vacancy owner</label>
                  <select id="owner_id" name="owner_id" defaultValue={job.owner_id ?? ""} className="input">
                    <option value="">Unassigned</option>
                    {(team ?? []).filter((p) => p.role === "owner" || p.role === "recruiter").map((p) => (
                      <option key={p.id} value={p.id}>{p.full_name ?? p.email}</option>
                    ))}
                  </select>
                </div>
                <fieldset>
                  <legend className="label">Assigned people</legend>
                  <p className="mb-2 text-xs text-slate-500">Recruiters assigned here can manage this pipeline. Viewers can only see vacancies assigned to them.</p>
                  <div className="space-y-1.5">
                    {(team ?? []).filter((p) => p.role !== "owner").map((p) => (
                      <label key={p.id} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" name="members" value={p.id} defaultChecked={memberIds.has(p.id)} />
                        <span>{p.full_name ?? p.email}</span>
                        <Badge>{ROLE_LABELS[p.role as Profile["role"]].split(" /")[0]}</Badge>
                      </label>
                    ))}
                    {(team ?? []).filter((p) => p.role !== "owner").length === 0 ? (
                      <p className="text-sm text-slate-500">No other team members yet.</p>
                    ) : null}
                  </div>
                </fieldset>
                <SubmitButton className="btn-secondary">Save team</SubmitButton>
              </form>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
