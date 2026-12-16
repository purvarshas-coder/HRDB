import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { Card, PageHeader, PhaseNotice } from "@/components/ui";
import { PIPELINE_STAGES, RECORD_SOURCES, STAGE_LABELS, type PipelineStage, type RecordSource } from "@/lib/constants";

export const metadata: Metadata = { title: "Analytics" };

function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[10rem_1fr_2.5rem] items-center gap-3 text-sm">
          <span className="truncate text-slate-700">{r.label}</span>
          <span className="h-2.5 rounded-full bg-slate-100">
            <span className="block h-2.5 rounded-full bg-indigo-500" style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="text-right text-slate-900 tabular-nums">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}

export default async function AnalyticsPage() {
  const supabase = await createClient();
  const { data } = await supabase.from("applications").select("stage, source");
  const apps = (data ?? []) as { stage: PipelineStage; source: RecordSource }[];

  const byStage = PIPELINE_STAGES.map((s) => ({ label: STAGE_LABELS[s], value: apps.filter((a) => a.stage === s).length }));
  const sources = Object.keys(RECORD_SOURCES) as RecordSource[];
  const bySource = sources
    .map((s) => ({ label: RECORD_SOURCES[s], value: apps.filter((a) => a.source === s).length }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value);

  return (
    <>
      <PageHeader title="Analytics" description={`Live counts from ${apps.length} application${apps.length === 1 ? "" : "s"}.`} />
      <div className="mb-6">
        <PhaseNotice phase={5}>Conversion rates, time to fill, cost per hire, vacancy ageing, recruiter workload, filters and exports.</PhaseNotice>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Applications by stage">
          <Bars rows={byStage} />
        </Card>
        <Card title="Applications by source">
          {bySource.length ? <Bars rows={bySource} /> : <p className="text-sm text-slate-500">No applications yet.</p>}
        </Card>
      </div>
    </>
  );
}
