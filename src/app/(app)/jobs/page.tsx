import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { EmptyState, JobStatusBadge, PageHeader } from "@/components/ui";
import { formatDate, formatExperience, formatSalaryRange } from "@/lib/format";
import { JOB_STATUSES, JOB_STATUS_LABELS, type JobStatus } from "@/lib/constants";
import type { Job } from "@/lib/types";

export const metadata: Metadata = { title: "Jobs / Vacancies" };

export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const sp = await searchParams;
  const status = typeof sp.status === "string" && (JOB_STATUSES as readonly string[]).includes(sp.status) ? (sp.status as JobStatus) : null;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";

  const profile = await getCurrentProfile();
  const supabase = await createClient();
  let query = supabase
    .from("jobs")
    .select("*, applications(stage)")
    .order("created_at", { ascending: false });
  if (status) query = query.eq("status", status);
  if (q) {
    const safe = q.replace(/[%,()]/g, " ");
    query = query.or(`title.ilike.%${safe}%,department.ilike.%${safe}%,location.ilike.%${safe}%`);
  }
  const { data, error } = await query;
  const jobs = (data ?? []) as (Job & { applications: { stage: string }[] })[];

  const filters: { label: string; value: JobStatus | null }[] = [
    { label: "All", value: null },
    ...JOB_STATUSES.map((s) => ({ label: JOB_STATUS_LABELS[s], value: s })),
  ];

  return (
    <>
      <PageHeader
        title="Jobs / Vacancies"
        description="Hiring requirements, their status and how many candidates are in each pipeline."
        actions={profile.role === "owner" || profile.role === "recruiter" ? <Link href="/jobs/new" className="btn-primary">New vacancy</Link> : null}
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-1" aria-label="Filter by status">
          {filters.map((f) => {
            const active = f.value === status;
            const href = f.value ? `/jobs?status=${f.value}${q ? `&q=${encodeURIComponent(q)}` : ""}` : `/jobs${q ? `?q=${encodeURIComponent(q)}` : ""}`;
            return (
              <Link
                key={f.label}
                href={href}
                className={`rounded-full px-3 py-1 text-sm ${active ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`}
              >
                {f.label}
              </Link>
            );
          })}
        </nav>
        <form className="flex gap-2" action="/jobs">
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <label htmlFor="job-search" className="sr-only">Search vacancies</label>
          <input id="job-search" name="q" defaultValue={q} placeholder="Search title, department, location" className="input w-72" />
          <button className="btn-secondary" type="submit">Search</button>
        </form>
      </div>

      {error ? <p className="text-sm text-red-600">{error.message}</p> : null}

      {jobs.length === 0 ? (
        <EmptyState title="No vacancies found">
          {status || q ? "Try a different filter." : "Create your first vacancy to start building a pipeline."}
        </EmptyState>
      ) : (
        <div className="card overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium tracking-wide text-slate-500 uppercase">
              <tr>
                <th className="px-4 py-3">Vacancy</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Experience</th>
                <th className="px-4 py-3">Salary</th>
                <th className="px-4 py-3 text-right">Pipeline</th>
                <th className="px-4 py-3">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {jobs.map((job) => {
                const active = job.applications.filter((a) => !["rejected", "withdrawn", "on_hold", "joined"].includes(a.stage)).length;
                const fresh = job.applications.filter((a) => a.stage === "new").length;
                return (
                  <tr key={job.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link href={`/jobs/${job.id}`} className="font-medium text-slate-900 hover:underline">{job.title}</Link>
                      <p className="text-xs text-slate-500">
                        {job.department ?? "No department"} · {job.openings} opening{job.openings === 1 ? "" : "s"}
                      </p>
                    </td>
                    <td className="px-4 py-3"><JobStatusBadge status={job.status} /></td>
                    <td className="px-4 py-3 text-slate-700">{job.location ?? "—"}</td>
                    <td className="px-4 py-3 text-slate-700">{formatExperience(job.experience_min, job.experience_max)}</td>
                    <td className="px-4 py-3 text-slate-700">{formatSalaryRange(job)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {active} active{fresh ? <span className="ml-1 text-xs text-sky-700">({fresh} new)</span> : null}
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
