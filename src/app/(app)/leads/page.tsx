import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { Card, EmptyState, PageHeader, StageBadge } from "@/components/ui";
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
        description="Applications waiting for a first review, and new talent-pool candidates not yet linked to a vacancy."
      />

      <div className="mb-6 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
        <span className="font-medium">Intake channels:</span>{" "}
        {intake.map((i, n) => (
          <span key={i.provider}>
            {n ? " · " : ""}
            {i.display_name}{" "}
            <span className={i.status === "connected" ? "text-emerald-700" : i.status === "error" ? "text-red-700" : "text-slate-500"}>
              ({i.status === "not_connected" ? `not connected, Phase ${i.planned_phase}` : i.status.replace("_", " ")})
            </span>
          </span>
        ))}
        . Until channels are connected, leads come from manual entry and resume uploads.
      </div>

      <Card title={`Awaiting review (${rows.length})`} className="mb-6">
        {rows.length === 0 ? (
          <EmptyState title="No applications waiting for review" />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="text-left text-xs font-medium tracking-wide text-slate-500 uppercase">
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
                      {r.candidate ? <Link href={`/candidates/${r.candidate.id}`} className="font-medium text-slate-900 hover:underline">{r.candidate.full_name}</Link> : null}
                      <p className="text-xs text-slate-500">
                        {[r.candidate?.current_title, r.candidate?.location, r.candidate?.total_experience_years != null ? `${r.candidate.total_experience_years} yrs` : null].filter(Boolean).join(" · ")}
                      </p>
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
        <Card title={`Unassigned review queue (${unassigned.length})`}>
          <p className="mb-3 text-xs text-slate-500">Candidates added in the last 14 days who are not linked to any vacancy yet.</p>
          {unassigned.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing unassigned.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {unassigned.map((c) => (
                <li key={c.id} className="flex items-center justify-between py-2 text-sm">
                  <span>
                    <Link href={`/candidates/${c.id}`} className="font-medium hover:underline">{c.full_name}</Link>
                    <span className="text-slate-500"> · {c.current_title ?? "—"} · {RECORD_SOURCES[c.source]} · {formatDate(c.created_at)}</span>
                  </span>
                  <Link href={`/candidates/${c.id}`} className="link text-xs">Link to vacancy</Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}
    </>
  );
}
