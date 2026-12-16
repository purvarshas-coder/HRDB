import Link from "next/link";
import type { Metadata } from "next";
import { Briefcase, ChartColumn, CircleCheckBig, Clock, Inbox, Layers, Target, TrendingUp, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { Card, EmptyState, PageHeader, PhaseNotice, StatCard } from "@/components/ui";
import { BarList, Donut, Legend, StackedBar } from "@/components/charts";
import { ColumnChart } from "@/components/column-chart";
import { PIPELINE_STAGES, RECORD_SOURCES, STAGE_LABELS, type PipelineStage, type RecordSource } from "@/lib/constants";
import { dayKey, daysBetween, groupCounts, lastDays, SERIES, STAGE_GROUPS } from "@/lib/pipeline";

export const metadata: Metadata = { title: "Analytics" };

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

export default async function AnalyticsPage() {
  const supabase = await createClient();
  const [{ data }, { data: jobRows }] = await Promise.all([
    supabase.from("applications").select("stage, source, applied_at, job_id").limit(10000),
    supabase.from("jobs").select("id, title, status, created_at").order("created_at"),
  ]);
  const apps = (data ?? []) as { stage: PipelineStage; source: RecordSource; applied_at: string; job_id: string }[];
  const jobs = (jobRows ?? []) as { id: string; title: string; status: string; created_at: string }[];

  const closedStages: PipelineStage[] = ["on_hold", "rejected", "withdrawn"];
  const active = apps.filter((a) => !closedStages.includes(a.stage));
  const groups = groupCounts(active.map((a) => a.stage));
  const reachedShortlist = groups.slice(1).reduce((s, g) => s + g.value, 0);
  const reachedOffer = groups.slice(3).reduce((s, g) => s + g.value, 0);
  const joined = groups[4].value;
  const openJobs = jobs.filter((j) => j.status === "open");
  const avgAge = openJobs.length ? Math.round(openJobs.reduce((s, j) => s + daysBetween(j.created_at), 0) / openJobs.length) : 0;

  // 12 weeks of applications (weeks end today)
  const days = lastDays(84);
  const perDay = new Map<string, number>();
  for (const a of apps) perDay.set(dayKey(a.applied_at), (perDay.get(dayKey(a.applied_at)) ?? 0) + 1);
  const weeks = Array.from({ length: 12 }, (_, w) => {
    const slice = days.slice(w * 7, w * 7 + 7);
    const start = new Date(`${slice[0]}T12:00:00Z`);
    return {
      key: slice[0],
      label: `Week of ${start.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`,
      value: slice.reduce((s, d) => s + (perDay.get(d) ?? 0), 0),
    };
  });

  const byStage = PIPELINE_STAGES.map((s) => ({ label: STAGE_LABELS[s], value: apps.filter((a) => a.stage === s).length }));
  const sourceCounts = (Object.keys(RECORD_SOURCES) as RecordSource[])
    .map((s) => ({ key: s, label: RECORD_SOURCES[s], value: apps.filter((a) => a.source === s).length }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value);
  const sourceData = [
    ...sourceCounts.slice(0, 5).map((r, i) => ({ label: r.label, value: r.value, color: SERIES[i] })),
    ...(sourceCounts.length > 5 ? [{ label: "Other sources", value: sourceCounts.slice(5).reduce((s, r) => s + r.value, 0), color: "var(--color-slate-400)" }] : []),
  ];
  const sourceQuality = sourceCounts.map((r) => {
    const mine = apps.filter((a) => a.source === r.key);
    const progressed = mine.filter((a) => !["new", "ai_review_ready", ...closedStages].includes(a.stage)).length;
    return { label: r.label, value: progressed, hint: `of ${r.value} · ${pct(progressed, r.value)}` };
  });
  const outcomes = closedStages.map((s) => ({ label: STAGE_LABELS[s], value: apps.filter((a) => a.stage === s).length }));

  return (
    <>
      <PageHeader eyebrow="Insights" title="Analytics" description={`Live figures from ${apps.length} application${apps.length === 1 ? "" : "s"} across ${jobs.length} vacanc${jobs.length === 1 ? "y" : "ies"}.`} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Applications" value={apps.length} hint={`${active.length} still active`} icon={Inbox} />
        <StatCard label="Shortlist rate" value={pct(reachedShortlist, active.length)} hint="Active candidates past review" icon={Target} tone="violet" />
        <StatCard label="Offer stage or later" value={reachedOffer} hint={`${joined} joined`} icon={CircleCheckBig} tone="emerald" />
        <StatCard label="Average vacancy age" value={`${avgAge}d`} hint={`${openJobs.length} open vacanc${openJobs.length === 1 ? "y" : "ies"}`} icon={Clock} tone="amber" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card title="Applications per week" subtitle="Last 12 weeks" icon={ChartColumn} className="xl:col-span-2">
          {weeks.some((w) => w.value) ? <ColumnChart data={weeks} label="Applications per week" unit="applications" /> : <EmptyState title="No applications in the last 12 weeks" />}
        </Card>
        <Card title="Applications by source" icon={Users}>
          {apps.length ? <Donut data={sourceData} centerValue={apps.length} centerLabel="applications" /> : <EmptyState title="No applications yet" />}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Applications by stage" subtitle="Where every application sits now" icon={Layers}>
          <BarList rows={byStage} />
        </Card>
        <div className="space-y-6">
          <Card title="Source quality" subtitle="Applications that moved past review, by source" icon={TrendingUp}>
            {sourceQuality.length ? <BarList rows={sourceQuality} color="var(--series-3)" /> : <p className="text-sm text-slate-500">No applications yet.</p>}
          </Card>
          <Card title="Paused and closed" subtitle="On hold, rejected and withdrawn" icon={Briefcase}>
            <BarList rows={outcomes} color="var(--color-slate-400)" />
          </Card>
        </div>
      </div>

      <Card title="Pipeline by vacancy" subtitle="Active candidates in each phase" icon={Briefcase} className="mt-6">
        {jobs.length === 0 ? (
          <EmptyState title="No vacancies yet" />
        ) : (
          <>
            <div className="mb-3"><Legend items={STAGE_GROUPS.map((g) => ({ label: g.label, color: g.color }))} /></div>
            <div className="scroll-thin overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="border-b border-slate-100 text-left text-xs font-medium text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Vacancy</th>
                    {STAGE_GROUPS.map((g) => (
                      <th key={g.key} className="px-3 py-2 text-right">{g.label}</th>
                    ))}
                    <th className="w-56 px-3 py-2">Spread</th>
                    <th className="py-2 pl-3 text-right">Age</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {jobs.map((j) => {
                    const parts = groupCounts(active.filter((a) => a.job_id === j.id).map((a) => a.stage));
                    return (
                      <tr key={j.id}>
                        <td className="py-2.5 pr-4"><Link href={`/jobs/${j.id}`} className="font-medium text-slate-900 hover:text-indigo-700">{j.title}</Link></td>
                        {parts.map((p) => (
                          <td key={p.key} className="px-3 py-2.5 text-right text-slate-700 tabular-nums">{p.value}</td>
                        ))}
                        <td className="px-3 py-2.5"><StackedBar parts={parts} /></td>
                        <td className="py-2.5 pl-3 text-right text-slate-500 tabular-nums">{daysBetween(j.created_at)}d</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <div className="mt-6">
        <PhaseNotice phase={5}>Time to fill, cost per hire, recruiter workload, date filters and exports.</PhaseNotice>
      </div>
    </>
  );
}
