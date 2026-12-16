import Link from "next/link";
import type { Metadata } from "next";
import { Briefcase, CalendarDays, IndianRupee, LayoutGrid, List, MapPin, Plus, Search, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { EmptyState, JobStatusBadge, PageHeader, Segmented } from "@/components/ui";
import { Legend, StackedBar } from "@/components/charts";
import { formatDate, formatExperience, formatSalaryRange } from "@/lib/format";
import { daysBetween, groupCounts, STAGE_GROUPS } from "@/lib/pipeline";
import { JOB_STATUSES, JOB_STATUS_LABELS, type JobStatus, type PipelineStage } from "@/lib/constants";
import type { Job } from "@/lib/types";

export const metadata: Metadata = { title: "Jobs / Vacancies" };

const SORTS = {
  newest: "Newest first",
  oldest: "Oldest first",
  applicants: "Most candidates",
  title: "Title A–Z",
} as const;
type Sort = keyof typeof SORTS;

export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const sp = await searchParams;
  const status = typeof sp.status === "string" && (JOB_STATUSES as readonly string[]).includes(sp.status) ? (sp.status as JobStatus) : null;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const view = sp.view === "table" ? "table" : "grid";
  const sort: Sort = typeof sp.sort === "string" && sp.sort in SORTS ? (sp.sort as Sort) : "newest";

  const profile = await getCurrentProfile();
  const supabase = await createClient();
  let query = supabase
    .from("jobs")
    .select("*, applications(stage)")
    .order("created_at", { ascending: sort === "oldest" });
  if (status) query = query.eq("status", status);
  if (q) {
    const safe = q.replace(/[%,()]/g, " ");
    query = query.or(`title.ilike.%${safe}%,department.ilike.%${safe}%,location.ilike.%${safe}%`);
  }
  const [{ data, error }, { data: statusRows }] = await Promise.all([query, supabase.from("jobs").select("status")]);
  const jobs = (data ?? []) as (Job & { applications: { stage: PipelineStage }[] })[];
  if (sort === "applicants") jobs.sort((a, b) => b.applications.length - a.applications.length);
  if (sort === "title") jobs.sort((a, b) => a.title.localeCompare(b.title));

  const statusCount = (s: JobStatus | null) => (statusRows ?? []).filter((r) => !s || r.status === s).length;
  const href = (over: Record<string, string | null>) => {
    const params = new URLSearchParams();
    const merged = { status, q: q || null, view: view === "grid" ? null : view, sort: sort === "newest" ? null : sort, ...over };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const s = params.toString();
    return `/jobs${s ? `?${s}` : ""}`;
  };
  const canCreate = profile.role === "owner" || profile.role === "recruiter";

  return (
    <>
      <PageHeader
        eyebrow="Hiring"
        title="Jobs / Vacancies"
        description="Hiring requirements, their status and how each pipeline is moving."
        actions={canCreate ? <Link href="/jobs/new" className="btn-primary"><Plus className="size-4" aria-hidden /> New vacancy</Link> : null}
      />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <nav className="flex flex-wrap gap-1.5" aria-label="Filter by status">
          {[null, ...JOB_STATUSES].map((s) => (
            <Link key={s ?? "all"} href={href({ status: s })} className={s === status ? "chip-on" : "chip-off"}>
              {s ? JOB_STATUS_LABELS[s] : "All"}
              <span className={`text-xs tabular-nums ${s === status ? "opacity-70" : "text-slate-400"}`}>{statusCount(s)}</span>
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <form className="relative" action="/jobs">
            {status ? <input type="hidden" name="status" value={status} /> : null}
            {view !== "grid" ? <input type="hidden" name="view" value={view} /> : null}
            {sort !== "newest" ? <input type="hidden" name="sort" value={sort} /> : null}
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <label htmlFor="job-search" className="sr-only">Search vacancies</label>
            <input id="job-search" name="q" defaultValue={q} placeholder="Search title, department, location" className="input w-64 pl-9" />
          </form>
          <form action="/jobs" className="flex items-center gap-2">
            {status ? <input type="hidden" name="status" value={status} /> : null}
            {q ? <input type="hidden" name="q" value={q} /> : null}
            {view !== "grid" ? <input type="hidden" name="view" value={view} /> : null}
            <label htmlFor="job-sort" className="sr-only">Sort</label>
            <select id="job-sort" name="sort" defaultValue={sort} className="input w-40">
              {Object.entries(SORTS).map(([k, l]) => (
                <option key={k} value={k}>{l}</option>
              ))}
            </select>
            <button type="submit" className="btn-secondary">Sort</button>
          </form>
          <Segmented
            label="View"
            items={[
              { href: href({ view: null }), label: <><LayoutGrid className="size-4" aria-hidden /><span className="sr-only">Cards</span></>, active: view === "grid" },
              { href: href({ view: "table" }), label: <><List className="size-4" aria-hidden /><span className="sr-only">Table</span></>, active: view === "table" },
            ]}
          />
        </div>
      </div>

      {error ? <p className="text-sm text-red-600">{error.message}</p> : null}

      {jobs.length === 0 ? (
        <EmptyState title="No vacancies found" icon={Briefcase}>
          {status || q ? "Try a different filter." : "Create your first vacancy to start building a pipeline."}
        </EmptyState>
      ) : view === "grid" ? (
        <>
          <div className="mb-3"><Legend items={STAGE_GROUPS.map((g) => ({ label: g.label, color: g.color }))} /></div>
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {jobs.map((job) => {
              const parts = groupCounts(job.applications.map((a) => a.stage));
              const inPlay = parts.reduce((s, p) => s + p.value, 0);
              const fresh = job.applications.filter((a) => a.stage === "new").length;
              return (
                <Link key={job.id} href={`/jobs/${job.id}`} className="card group flex min-w-0 flex-col p-5 transition duration-200 hover:-translate-y-0.5 hover:shadow-lift">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-500">{job.department ?? "No department"}</p>
                      <h2 className="mt-0.5 truncate text-base font-semibold text-slate-900 group-hover:text-indigo-700">{job.title}</h2>
                    </div>
                    <JobStatusBadge status={job.status} />
                  </div>
                  <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs text-slate-600">
                    <li className="flex items-center gap-1.5 truncate"><MapPin className="size-3.5 shrink-0 text-slate-400" aria-hidden />{job.location ?? "Location not set"}</li>
                    <li className="flex items-center gap-1.5 truncate"><Briefcase className="size-3.5 shrink-0 text-slate-400" aria-hidden />{formatExperience(job.experience_min, job.experience_max)}</li>
                    <li className="flex items-center gap-1.5 truncate"><IndianRupee className="size-3.5 shrink-0 text-slate-400" aria-hidden />{formatSalaryRange(job)}</li>
                    <li className="flex items-center gap-1.5 truncate"><Users className="size-3.5 shrink-0 text-slate-400" aria-hidden />{job.openings} opening{job.openings === 1 ? "" : "s"}</li>
                  </ul>
                  <div className="mt-auto pt-5">
                    <StackedBar parts={parts} height="h-2.5" />
                    <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                      <span>
                        <span className="font-semibold text-slate-900 tabular-nums">{inPlay}</span> in pipeline
                        {fresh ? <span className="ml-1.5 rounded-full bg-sky-50 px-1.5 py-px font-medium text-sky-700">{fresh} new</span> : null}
                      </span>
                      <span className="inline-flex items-center gap-1"><CalendarDays className="size-3.5" aria-hidden />{daysBetween(job.created_at)}d open</span>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </>
      ) : (
        <div className="card scroll-thin overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="border-b border-slate-100 text-left text-xs font-medium text-slate-500">
              <tr>
                <th className="px-5 py-3">Vacancy</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Experience</th>
                <th className="px-4 py-3">Salary</th>
                <th className="w-48 px-4 py-3">Pipeline</th>
                <th className="px-4 py-3">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {jobs.map((job) => {
                const parts = groupCounts(job.applications.map((a) => a.stage));
                const inPlay = parts.reduce((s, p) => s + p.value, 0);
                return (
                  <tr key={job.id} className="transition hover:bg-slate-50">
                    <td className="px-5 py-3">
                      <Link href={`/jobs/${job.id}`} className="font-medium text-slate-900 hover:text-indigo-700">{job.title}</Link>
                      <p className="text-xs text-slate-500">{job.department ?? "No department"} · {job.openings} opening{job.openings === 1 ? "" : "s"}</p>
                    </td>
                    <td className="px-4 py-3"><JobStatusBadge status={job.status} /></td>
                    <td className="px-4 py-3 text-slate-600">{job.location ?? "—"}</td>
                    <td className="px-4 py-3 text-slate-600">{formatExperience(job.experience_min, job.experience_max)}</td>
                    <td className="px-4 py-3 text-slate-600">{formatSalaryRange(job)}</td>
                    <td className="px-4 py-3">
                      <StackedBar parts={parts} />
                      <p className="mt-1 text-xs text-slate-500 tabular-nums">{inPlay} in pipeline</p>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{formatDate(job.created_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
