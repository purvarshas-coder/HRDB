import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { FileUp, Megaphone, Share2, Sparkles, Briefcase, CalendarDays, ClipboardList, IndianRupee, Kanban, ListTodo, MapPin, Pencil, TriangleExclamationPoint, UserPlus, Users } from "lucide-react";
import { Avatar, Badge, Callout, Card, DefinitionList, EmptyState, JobStatusBadge, PageHeader, PriorityBadge, StageBadge } from "@/components/ui";
import { PipelineBoard, type BoardApp } from "@/components/pipeline-board";
import { StackedBar } from "@/components/charts";
import { groupCounts, daysBetween } from "@/lib/pipeline";
import { StageMover } from "@/components/stage-mover";
import { AddToPipeline } from "@/components/add-to-pipeline";
import { SubmitButton } from "@/components/submit-button";
import { MatchDisclaimer, MatchList, type MatchRow } from "@/components/intelligence/match-list";
import { FindMatchesButton } from "@/components/intelligence/find-matches-button";
import { aiEnabled } from "@/lib/ai/client";
import { PostingStatusBadge } from "@/components/posts/publish-panel";
import { formatDate, formatExperience, formatSalaryRange } from "@/lib/format";
import {
  EMPLOYMENT_TYPES,
  JOB_STATUSES,
  JOB_STATUS_LABELS,
  PIPELINE_STAGES,
  POSTING_CHANNELS,
  REASON_STAGES,
  ROLE_LABELS,
  WORK_ARRANGEMENTS,
} from "@/lib/constants";
import type { Job, Profile, Task } from "@/lib/types";
import { setJobStatus, setJobTeam } from "../actions";
import { siteOrigin } from "@/lib/site";
import { isPast } from "@/lib/format";
import { LinkedInPanel } from "@/components/vacancy/linkedin-panel";
import { VacancyResumeDrop } from "@/components/vacancy/resume-drop";

export const metadata: Metadata = { title: "Vacancy" };
// AI reading and matching run in server actions on this page and can take a while.
export const maxDuration = 300;

type AppRow = BoardApp & { stage_reason: string | null };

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
      .select("id, stage, stage_reason, stage_changed_at, source, applied_at, candidate:candidates(id, full_name, current_title, total_experience_years, location)")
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
  const { data: postRows } = await supabase.from("job_postings").select("id, channel, platform_name, status, external_url").eq("job_id", id);
  const posts = postRows ?? [];

  // LinkedIn post (draft → approve → post) and resume intake on this page.
  const [{ data: liPost }, { data: liRow }, { count: waitingCount }] = await Promise.all([
    supabase.from("job_postings").select("id, status, body, external_url, last_error, is_paid").eq("job_id", id).eq("channel", "linkedin").maybeSingle(),
    supabase.from("integrations").select("status, config").eq("provider", "linkedin").maybeSingle(),
    supabase.from("inbound_messages").select("id", { count: "exact", head: true }).eq("job_id", id).eq("provider", "careers_page").eq("status", "new").lt("attempts", 3),
  ]);
  const liConfig = (liRow?.config ?? {}) as { member_name?: string; expires_at?: string };
  const linkedin =
    liRow?.status === "connected" && liConfig.expires_at ? { name: liConfig.member_name ?? null, expired: isPast(liConfig.expires_at) } : null;
  const applyUrl = `${await siteOrigin()}/careers/${job.reference_code}?src=linkedin`;
  const groups = groupCounts(applications.map((a) => a.stage));
  const facts = [
    { icon: MapPin, label: [job.location, job.work_arrangement ? WORK_ARRANGEMENTS[job.work_arrangement] : null].filter(Boolean).join(" · ") || "Location not set" },
    { icon: Briefcase, label: formatExperience(job.experience_min, job.experience_max) },
    { icon: IndianRupee, label: formatSalaryRange(job) },
    { icon: Users, label: `${job.openings} opening${job.openings === 1 ? "" : "s"}` },
    { icon: CalendarDays, label: `Open ${daysBetween(job.created_at)} days` },
  ];

  return (
    <>
      <PageHeader
        back={{ href: "/jobs", label: "Jobs / Vacancies" }}
        eyebrow={`${job.department ?? "Vacancy"} · ${job.reference_code}`}
        title={<span className="flex flex-wrap items-center gap-3">{job.title} <JobStatusBadge status={job.status} /></span>}
        description={
          <span className="mt-1 flex flex-wrap gap-x-4 gap-y-1.5">
            {facts.map((f) => (
              <span key={f.label} className="inline-flex items-center gap-1.5">
                <f.icon className="size-3.5 text-slate-400" aria-hidden /> {f.label}
              </span>
            ))}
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
              <Link href={`/jobs/${id}/edit`} className="btn-secondary"><Pencil className="size-4" aria-hidden /> Edit</Link>
              <Link href={`/jobs/${id}/posts`} className="btn-primary"><Megaphone className="size-4" aria-hidden /> Advertise</Link>
            </>
          ) : (
            <Link href={`/jobs/${id}/posts`} className="btn-secondary"><Megaphone className="size-4" aria-hidden /> Job posts</Link>
          )
        }
      />

      {missing.length ? (
        <Callout icon={TriangleExclamationPoint}>
          <span className="font-semibold">Missing details:</span> {missing.join(", ")}. Confirm these before publishing; posts leave them out rather than guess.
        </Callout>
      ) : null}

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        {groups.map((g) => (
          <div key={g.key} className="card px-4 py-3">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="size-2 rounded-sm" style={{ background: g.color }} aria-hidden />
              {g.label}
            </div>
            <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums">{g.value}</p>
          </div>
        ))}
      </div>

      {isRecruiter ? (
        <div className="mb-6 grid gap-6 lg:grid-cols-2">
          <Card title="Post on LinkedIn" subtitle="Draft, approve, then post with the apply link" icon={Share2}>
            <LinkedInPanel
              key={`${liPost?.id ?? "none"}-${liPost?.status ?? ""}`}
              jobId={id}
              post={liPost ?? null}
              isOwner={profile.role === "owner"}
              jobOpen={job.status === "open"}
              linkedin={linkedin}
              applyUrl={applyUrl}
              aiOn={aiEnabled()}
            />
          </Card>
          <Card title="Upload resumes for this vacancy" subtitle="AI reads each one into the Talent Database" icon={FileUp}>
            <VacancyResumeDrop jobId={id} aiOn={aiEnabled()} waiting={waitingCount ?? 0} />
          </Card>
        </div>
      ) : null}

      <Card
        title={`Compare with resumes in the database${suggestions.length ? ` (${suggestions.length})` : ""}`}
        subtitle="Existing candidates who fit this vacancy, before you advertise"
        icon={Sparkles}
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

      <Card
        title="Pipeline"
        subtitle={`${applications.length} candidate${applications.length === 1 ? "" : "s"} · ${closed.length} on hold or closed`}
        icon={Kanban}
        className="mb-6"
        actions={applications.length ? <div className="hidden w-48 sm:block"><StackedBar parts={groups} /></div> : null}
      >
        {applications.length === 0 ? (
          <EmptyState title="No candidates in this pipeline yet" icon={UserPlus}>Add one from the Talent Database on the right.</EmptyState>
        ) : (
          <PipelineBoard apps={applications.filter((a) => !REASON_STAGES.includes(a.stage))} columns={board} editable={editable} />
        )}
        {closed.length ? (
          <div className="mt-5 border-t border-slate-100 pt-4">
            <h3 className="mb-3 text-xs font-semibold tracking-wider text-slate-500 uppercase">On hold / closed</h3>
            <ul className="grid gap-2 md:grid-cols-2">
              {closed.map((a) => (
                <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-100 p-3 text-sm">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <Avatar name={a.candidate?.full_name} size="sm" />
                    <div className="min-w-0">
                      {a.candidate ? <Link href={`/candidates/${a.candidate.id}`} className="font-medium text-slate-900 hover:text-indigo-700">{a.candidate.full_name}</Link> : null}
                      <div className="mt-1"><StageBadge stage={a.stage} /></div>
                      {a.stage_reason ? <p className="mt-1 text-xs text-slate-500">Reason: {a.stage_reason}</p> : null}
                    </div>
                  </div>
                  {editable ? <div className="w-full sm:w-56"><StageMover applicationId={a.id} stage={a.stage} /></div> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Card>


      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Requirement" icon={ClipboardList}>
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
            {job.requirement_text ? (
              <details className="mt-4 border-t border-slate-100 pt-4 text-sm">
                <summary className="cursor-pointer text-xs font-medium text-slate-500">
                  Original requirement{job.intake_method ? ` (structured by ${job.intake_method === "ai" ? "AI" : "rules"})` : ""}
                </summary>
                <p className="mt-2 rounded-lg bg-slate-50 p-3 whitespace-pre-line text-slate-700">{job.requirement_text}</p>
                {job.intake_flags?.length ? (
                  <ul className="mt-2 space-y-1 text-xs text-slate-600">
                    {job.intake_flags.map((f, i) => <li key={i}>• {f.message}</li>)}
                  </ul>
                ) : null}
              </details>
            ) : null}
          </Card>
        </div>

        <div className="space-y-6">
          {isRecruiter ? (
            <Card title="Add a candidate" icon={UserPlus}>
              <AddToPipeline jobId={id} options={candidateOptions} pickLabel="Candidate from Talent Database" />
              <p className="mt-3 text-xs text-slate-500">
                Not in the database yet? <Link href={`/candidates/new?job=${id}`} className="link">Add a candidate</Link> first.
              </p>
            </Card>
          ) : null}

          <Card title="Job posts" icon={Megaphone} actions={<Link href={`/jobs/${id}/posts`} className="link text-sm">{posts.length ? "Manage" : "Create"}</Link>}>
            {posts.length === 0 ? (
              <p className="text-sm text-slate-500">No posts yet. Draft the job description and platform posts from “Advertise”.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {posts.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2">
                    <Link href={`/jobs/${id}/posts?p=${p.id}`} className="text-slate-700 hover:text-indigo-700">
                      {p.channel === "job_portal" ? p.platform_name ?? "Job portal" : POSTING_CHANNELS[p.channel as keyof typeof POSTING_CHANNELS]}
                    </Link>
                    <PostingStatusBadge status={p.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Open tasks" icon={ListTodo} actions={<Link href={`/tasks?job=${id}`} className="link text-sm">Add task</Link>}>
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
            <Card title="Team" icon={Users}>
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
