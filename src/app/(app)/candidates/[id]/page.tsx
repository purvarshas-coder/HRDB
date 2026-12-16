import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { Badge, Card, DefinitionList, PageHeader, PriorityBadge, StageBadge } from "@/components/ui";
import { StageMover } from "@/components/stage-mover";
import { AddToPipeline } from "@/components/add-to-pipeline";
import { ResumeUpload } from "@/components/resume-upload";
import { SubmitButton } from "@/components/submit-button";
import { formatBytes, formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { CONSENT_STATUSES, RECORD_SOURCES, STAGE_LABELS, VALUE_SOURCES, type PipelineStage, type RecordSource } from "@/lib/constants";
import type { Candidate, DocumentRow, Task } from "@/lib/types";
import { deleteCandidate } from "../actions";

export const metadata: Metadata = { title: "Candidate" };

type AppRow = {
  id: string;
  stage: PipelineStage;
  stage_reason: string | null;
  source: RecordSource;
  applied_at: string;
  job: { id: string; title: string; status: string } | null;
  application_stage_history: { id: number; from_stage: PipelineStage | null; to_stage: PipelineStage; reason: string | null; changed_at: string }[];
};

function SourceTag({ source }: { source: string }) {
  if (source === "unknown") return null;
  return <span className="ml-1 text-xs text-slate-500">({VALUE_SOURCES[source as keyof typeof VALUE_SOURCES] ?? source})</span>;
}

export default async function CandidatePage({ params, searchParams }: PageProps<"/candidates/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const notice = typeof sp.notice === "string" ? sp.notice : null;
  const profile = await getCurrentProfile();
  const supabase = await createClient();

  const { data } = await supabase.from("candidates").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const c = data as Candidate;
  const isRecruiter = profile.role === "owner" || profile.role === "recruiter";

  const [{ data: apps }, { data: docs }, { data: tasks }, { data: jobs }] = await Promise.all([
    supabase
      .from("applications")
      .select("id, stage, stage_reason, source, applied_at, job:jobs(id, title, status), application_stage_history(id, from_stage, to_stage, reason, changed_at)")
      .eq("candidate_id", id)
      .order("applied_at", { ascending: false }),
    supabase.from("documents").select("*").eq("candidate_id", id).order("created_at", { ascending: false }),
    supabase.from("tasks").select("*").eq("candidate_id", id).in("status", ["open", "in_progress"]).order("due_date"),
    isRecruiter ? supabase.from("jobs").select("id, title").in("status", ["open", "draft", "on_hold"]).order("title") : Promise.resolve({ data: [] }),
  ]);

  const applications = (apps ?? []) as unknown as AppRow[];
  const documents = (docs ?? []) as DocumentRow[];
  const inJobs = new Set(applications.map((a) => a.job?.id));
  const jobOptions = (jobs ?? []).filter((j) => !inJobs.has(j.id)).map((j) => ({ id: j.id, label: j.title }));

  const retentionPassed = c.retention_until !== null && c.retention_until < new Date().toISOString().slice(0, 10);

  return (
    <>
      <div className="mb-2 text-sm">
        <Link href="/candidates" className="link">← Talent Database</Link>
      </div>
      <PageHeader
        title={c.full_name}
        description={[c.current_title, c.current_employer, c.location].filter(Boolean).join(" · ") || undefined}
        actions={isRecruiter ? <Link href={`/candidates/${id}/edit`} className="btn-secondary">Edit profile</Link> : null}
      />

      {notice ? <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{notice}</div> : null}
      {retentionPassed ? (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          The retention date ({formatDate(c.retention_until)}) has passed. Review whether to extend with a valid reason or delete this profile.
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Profile">
            <DefinitionList
              items={[
                { label: "Email", value: c.email ? <a className="link" href={`mailto:${c.email}`}>{c.email}</a> : "—" },
                { label: "Phone", value: c.phone ?? "—" },
                { label: "Total experience", value: c.total_experience_years != null ? `${c.total_experience_years} years` : "Unknown" },
                { label: "Education", value: c.education ?? "—" },
                {
                  label: "Current CTC",
                  value: (
                    <>
                      {formatMoney(c.current_ctc, c.ctc_currency, c.ctc_unit) ?? "Unknown"}
                      {c.current_ctc != null ? <SourceTag source={c.ctc_source} /> : null}
                    </>
                  ),
                },
                {
                  label: "Expected CTC",
                  value: (
                    <>
                      {formatMoney(c.expected_ctc, c.ctc_currency, c.ctc_unit) ?? "Unknown"}
                      {c.expected_ctc != null ? <SourceTag source={c.ctc_source} /> : null}
                    </>
                  ),
                },
                {
                  label: "Notice period",
                  value: (
                    <>
                      {c.notice_period_days != null ? `${c.notice_period_days} days` : "Unknown"}
                      {c.notice_period_days != null ? <SourceTag source={c.notice_source} /> : null}
                    </>
                  ),
                },
                { label: "Available from", value: formatDate(c.available_from) },
                { label: "Department / job family", value: [c.department, c.job_family].filter(Boolean).join(" / ") || "—" },
                { label: "Source", value: `${RECORD_SOURCES[c.source]}${c.source_detail ? ` · ${c.source_detail}` : ""}` },
              ]}
            />
            {c.skills.length ? (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <h3 className="text-xs font-medium text-slate-500">Skills</h3>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {c.skills.map((s) => (
                    <Badge key={s} tone="indigo">{s}</Badge>
                  ))}
                </div>
              </div>
            ) : null}
            {c.notes ? (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <h3 className="text-xs font-medium text-slate-500">Recruiter notes</h3>
                <p className="mt-1 text-sm whitespace-pre-line">{c.notes}</p>
              </div>
            ) : null}
          </Card>

          <Card title={`Applications (${applications.length})`}>
            {applications.length === 0 ? (
              <p className="text-sm text-slate-500">In the talent pool, not linked to a vacancy.</p>
            ) : (
              <ul className="space-y-5">
                {applications.map((a) => (
                  <li key={a.id} className="rounded-md border border-slate-200 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        {a.job ? <Link href={`/jobs/${a.job.id}`} className="font-medium text-slate-900 hover:underline">{a.job.title}</Link> : null}
                        <p className="text-xs text-slate-500">{RECORD_SOURCES[a.source]} · applied {formatDate(a.applied_at)}</p>
                        <div className="mt-1.5"><StageBadge stage={a.stage} /></div>
                        {a.stage_reason ? <p className="mt-1 text-xs text-slate-500">Reason: {a.stage_reason}</p> : null}
                      </div>
                      {isRecruiter ? <div className="w-64"><StageMover applicationId={a.id} stage={a.stage} /></div> : null}
                    </div>
                    <details className="mt-3">
                      <summary className="cursor-pointer text-xs font-medium text-slate-600">Status history</summary>
                      <ol className="mt-2 space-y-1 border-l border-slate-200 pl-3">
                        {[...a.application_stage_history]
                          .sort((x, y) => x.id - y.id)
                          .map((h) => (
                            <li key={h.id} className="text-xs text-slate-600">
                              <span className="text-slate-400">{formatDateTime(h.changed_at)}</span>{" "}
                              {h.from_stage ? `${STAGE_LABELS[h.from_stage]} → ` : "Added as "}
                              <span className="font-medium text-slate-800">{STAGE_LABELS[h.to_stage]}</span>
                              {h.reason ? ` (${h.reason})` : ""}
                            </li>
                          ))}
                      </ol>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          {profile.role !== "viewer" ? (
            <Card title="Resume and documents">
              {documents.length === 0 ? (
                <p className="mb-4 text-sm text-slate-500">No files yet.</p>
              ) : (
                <ul className="mb-4 divide-y divide-slate-100">
                  {documents.map((d) => (
                    <li key={d.id} className="py-2 first:pt-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <a href={`/documents/${d.id}`} target="_blank" rel="noreferrer" className="link block truncate text-sm">{d.file_name}</a>
                          <p className="text-xs text-slate-500">
                            {d.kind.replace("_", " ")} v{d.version} · {formatBytes(d.size_bytes)} · {formatDate(d.created_at)}
                          </p>
                        </div>
                        <a href={`/documents/${d.id}?download=1`} className="btn-ghost px-2 py-1 text-xs">Download</a>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {isRecruiter ? <ResumeUpload candidateId={id} /> : null}
            </Card>
          ) : null}

          {isRecruiter ? (
            <Card title="Add to a vacancy">
              <AddToPipeline candidateId={id} options={jobOptions} pickLabel="Vacancy" />
            </Card>
          ) : null}

          <Card title="Open tasks" actions={<Link href={`/tasks?candidate=${id}`} className="link text-sm">Add task</Link>}>
            {(tasks ?? []).length === 0 ? (
              <p className="text-sm text-slate-500">No open tasks.</p>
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

          <Card title="Consent and retention">
            <DefinitionList
              items={[
                { label: "Consent", value: CONSENT_STATUSES[c.consent_status as keyof typeof CONSENT_STATUSES] ?? c.consent_status },
                { label: "Keep until", value: formatDate(c.retention_until) },
                { label: "Legal basis", value: c.legal_basis ?? "—" },
                { label: "Added", value: formatDate(c.created_at) },
              ]}
            />
          </Card>

          {profile.role === "owner" ? (
            <Card title="Delete candidate">
              <form action={deleteCandidate.bind(null, id)} className="space-y-3">
                <p className="text-sm text-slate-600">Permanently deletes this profile, its applications and stored files. The deletion is recorded in the audit log.</p>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="confirm" required /> I understand this cannot be undone
                </label>
                <SubmitButton className="btn-danger" pendingText="Deleting…">Delete candidate</SubmitButton>
              </form>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
