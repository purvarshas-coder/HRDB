import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { Inbox, Link2, Plug, UserSearch } from "lucide-react";
import { Avatar, Card, EmptyState, PageHeader, StageBadge } from "@/components/ui";
import { StageMover } from "@/components/stage-mover";
import { daysAgoISO, formatDate } from "@/lib/format";
import { RECORD_SOURCES, type PipelineStage, type RecordSource } from "@/lib/constants";

export const metadata: Metadata = { title: "Incoming Leads" };

type LeadRow = {
  id: string;
  stage: PipelineStage;
  source: RecordSource;
  applied_at: string;
  candidate: { id: string; full_name: string; current_title: string | null; location: string | null; total_experience_years: number | null } | null;
  job: { id: string; title: string } | null;
};

export default async function LeadsPage() {
  const profile = await getCurrentProfile();
  const supabase = await createClient();
  const twoWeeksAgo = daysAgoISO(14);

  const [{ data: leads }, { data: unlinked }, { data: integrations }] = await Promise.all([
    supabase
      .from("applications")
      .select("id, stage, source, applied_at, candidate:candidates(id, full_name, current_title, location, total_experience_years), job:jobs(id, title)")
      .in("stage", ["new", "ai_review_ready"])
      .order("applied_at", { ascending: false }),
    profile.role === "viewer"
      ? Promise.resolve({ data: [] })
      : supabase
          .from("candidates")
          .select("id, full_name, current_title, source, created_at, applications(id)")
          .gte("created_at", twoWeeksAgo)
          .order("created_at", { ascending: false }),
    supabase.from("integrations").select("provider, display_name, status, planned_phase").order("planned_phase"),
  ]);

  const rows = (leads ?? []) as unknown as LeadRow[];
  const unassigned = ((unlinked ?? []) as { id: string; full_name: string; current_title: string | null; source: RecordSource; created_at: string; applications: { id: string }[] }[]).filter(
    (c) => c.applications.length === 0,
  );
  const canMove = profile.role === "owner" || profile.role === "recruiter";
  const intake = (integrations ?? []).filter((i) => ["linkedin", "outlook", "whatsapp", "careers_page"].includes(i.provider));

  return (
    <>
      <PageHeader
        title="Incoming Leads"
        eyebrow="Hiring"
        description="Applications waiting for a first review, and new talent-pool candidates not yet linked to a vacancy."
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {intake.map((i) => {
          const on = i.status === "connected";
          const err = i.status === "error";
          return (
            <div key={i.provider} className="card flex min-w-0 items-center gap-3 px-4 py-3">
              <span className={`flex size-9 items-center justify-center rounded-lg ${on ? "bg-emerald-50 text-emerald-700" : err ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-500"}`}>
                <Plug className="size-4" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-900">{i.display_name}</p>
                <p className={`text-xs ${on ? "text-emerald-700" : err ? "text-red-700" : "text-slate-500"}`}>
                  {i.status === "not_connected" ? `Not connected · Phase ${i.planned_phase}` : i.status.replace("_", " ")}
                </p>
              </div>
            </div>
          );
        })}
      </div>
      <p className="-mt-3 mb-6 text-xs text-slate-500">Until channels are connected, leads come from manual entry and resume uploads.</p>

      <Card title="Awaiting review" subtitle={`${rows.length} application${rows.length === 1 ? "" : "s"} need a first look`} icon={Inbox} className="mb-6">
        {rows.length === 0 ? (
          <EmptyState title="No applications waiting for review" icon={Inbox}>New applications appear here first.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="border-b border-slate-100 text-left text-xs font-medium text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Candidate</th>
                  <th className="py-2 pr-4">Vacancy</th>
                  <th className="py-2 pr-4">Source</th>
                  <th className="py-2 pr-4">Received</th>
                  <th className="py-2 pr-4">Stage</th>
                  {canMove ? <th className="py-2">Action</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-3">
                        <Avatar name={r.candidate?.full_name} size="sm" />
                        <div className="min-w-0">
                          {r.candidate ? <Link href={`/candidates/${r.candidate.id}`} className="font-medium text-slate-900 hover:text-indigo-700">{r.candidate.full_name}</Link> : null}
                          <p className="text-xs text-slate-500">
                            {[r.candidate?.current_title, r.candidate?.location, r.candidate?.total_experience_years != null ? `${r.candidate.total_experience_years} yrs` : null].filter(Boolean).join(" · ")}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-4">{r.job ? <Link href={`/jobs/${r.job.id}`} className="link">{r.job.title}</Link> : "—"}</td>
                    <td className="py-3 pr-4 text-slate-700">{RECORD_SOURCES[r.source]}</td>
                    <td className="py-3 pr-4 text-slate-500">{formatDate(r.applied_at)}</td>
                    <td className="py-3 pr-4"><StageBadge stage={r.stage} /></td>
                    {canMove ? <td className="w-64 py-3"><StageMover applicationId={r.id} stage={r.stage} /></td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {profile.role !== "viewer" ? (
        <Card title="Unassigned review queue" subtitle={`${unassigned.length} new in the pool, not linked to a vacancy`} icon={UserSearch}>
          <p className="mb-3 text-xs text-slate-500">Candidates added in the last 14 days who are not linked to any vacancy yet.</p>
          {unassigned.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing unassigned.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {unassigned.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <Avatar name={c.full_name} size="sm" />
                  <span className="block min-w-0 flex-1 truncate">
                    <Link href={`/candidates/${c.id}`} className="font-medium text-slate-900 hover:text-indigo-700">{c.full_name}</Link>
                    <span className="text-slate-500"> · {c.current_title ?? "—"} · {RECORD_SOURCES[c.source]} · {formatDate(c.created_at)}</span>
                  </span>
                  <Link href={`/candidates/${c.id}`} className="btn-secondary px-2.5 py-1 text-xs"><Link2 className="size-3.5" aria-hidden /> Link to vacancy</Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}
    </>
  );
}
