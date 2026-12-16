import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { Card, EmptyState, PageHeader, PriorityBadge, StageBadge, StatCard } from "@/components/ui";
import { daysAgoISO, formatDate, todayISO } from "@/lib/format";
import { RECORD_SOURCES, type PipelineStage, type RecordSource, type TaskPriority } from "@/lib/constants";

function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export default async function OverviewPage() {
  const profile = await getCurrentProfile();
  const supabase = await createClient();
  const today = todayISO();
  const weekAgo = daysAgoISO(7);
  const monthAgo = daysAgoISO(30);
  // Interview windows in India time.
  const dayStart = `${today}T00:00:00+05:30`;
  const dayEnd = `${addDays(today, 1)}T00:00:00+05:30`;
  const weekEnd = `${addDays(today, 7)}T00:00:00+05:30`;

  const count = { count: "exact" as const, head: true };
  const [
    activeJobs,
    newApps,
    awaitingReview,
    interviewsToday,
    interviewsWeek,
    followUpsDue,
    offersPending,
    joiningSoon,
    talentTotal,
    talentNew,
    integrations,
    tasks,
    recentApps,
  ] = await Promise.all([
    supabase.from("jobs").select("id", count).eq("status", "open"),
    supabase.from("applications").select("id", count).gte("applied_at", weekAgo),
    supabase.from("applications").select("id", count).in("stage", ["new", "ai_review_ready"]),
    supabase.from("interviews").select("id", count).eq("status", "scheduled").gte("scheduled_start", dayStart).lt("scheduled_start", dayEnd),
    supabase.from("interviews").select("id", count).eq("status", "scheduled").gte("scheduled_start", dayStart).lt("scheduled_start", weekEnd),
    supabase.from("tasks").select("id", count).in("status", ["open", "in_progress"]).lte("due_date", today),
    supabase.from("offers").select("id", count).eq("status", "pending_approval"),
    supabase.from("offers").select("id", count).eq("status", "accepted").gte("joining_date", today).lte("joining_date", addDays(today, 30)),
    supabase.from("candidates").select("id", count),
    supabase.from("candidates").select("id", count).gte("created_at", monthAgo),
    supabase.from("integrations").select("status"),
    supabase
      .from("tasks")
      .select("id, title, reason, priority, due_date, job:jobs(id, title), candidate:candidates(id, full_name)")
      .in("status", ["open", "in_progress"])
      .or(`owner_id.eq.${profile.id},owner_id.is.null`)
      .lte("due_date", addDays(today, 1))
      .order("due_date", { ascending: true })
      .limit(8),
    supabase
      .from("applications")
      .select("id, stage, source, applied_at, candidate:candidates(id, full_name), job:jobs(id, title)")
      .order("applied_at", { ascending: false })
      .limit(6),
  ]);

  const integrationRows = integrations.data ?? [];
  const failures = integrationRows.filter((i) => i.status === "error").length;
  const connected = integrationRows.filter((i) => i.status === "connected").length;

  type TaskRow = {
    id: string;
    title: string;
    reason: string | null;
    priority: TaskPriority;
    due_date: string | null;
    job: { id: string; title: string } | null;
    candidate: { id: string; full_name: string } | null;
  };
  type AppRow = {
    id: string;
    stage: PipelineStage;
    source: RecordSource;
    applied_at: string;
    candidate: { id: string; full_name: string } | null;
    job: { id: string; title: string } | null;
  };
  const taskRows = (tasks.data ?? []) as unknown as TaskRow[];
  const appRows = (recentApps.data ?? []) as unknown as AppRow[];
  const firstName = (profile.full_name ?? "").split(" ")[0];

  return (
    <>
      <PageHeader
        title={firstName ? `Good to see you, ${firstName}` : "Overview"}
        description="Urgent work first: what is due today, what is waiting for review, and how each vacancy is moving."
        actions={
          profile.role === "owner" || profile.role === "recruiter" ? (
            <>
              <Link href="/jobs/new" className="btn-primary">New vacancy</Link>
              <Link href="/candidates/new" className="btn-secondary">Add candidate</Link>
            </>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Active vacancies" value={activeJobs.count ?? 0} href="/jobs?status=open" />
        <StatCard label="New applications" value={newApps.count ?? 0} hint="Last 7 days" href="/leads" />
        <StatCard label="Awaiting review" value={awaitingReview.count ?? 0} href="/leads" tone={(awaitingReview.count ?? 0) > 0 ? "warn" : "default"} />
        <StatCard label="Interviews" value={`${interviewsToday.count ?? 0} / ${interviewsWeek.count ?? 0}`} hint="Today / next 7 days" href="/interviews" />
        <StatCard label="Follow-ups due" value={followUpsDue.count ?? 0} hint="Tasks due today or overdue" href="/tasks" tone={(followUpsDue.count ?? 0) > 0 ? "warn" : "default"} />
        <StatCard label="Offers awaiting approval" value={offersPending.count ?? 0} href="/offers" />
        <StatCard label="Joining soon" value={joiningSoon.count ?? 0} hint="Next 30 days" href="/offers" />
        <StatCard label="Talent pool" value={talentTotal.count ?? 0} hint={`+${talentNew.count ?? 0} in the last 30 days`} href="/candidates" />
        <StatCard
          label="Integration failures"
          value={failures}
          hint={`${connected} of ${integrationRows.length} channels connected`}
          href="/settings"
          tone={failures > 0 ? "warn" : connected === 0 ? "muted" : "default"}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Today's tasks" actions={<Link href="/tasks" className="link text-sm">All tasks</Link>}>
          {taskRows.length === 0 ? (
            <EmptyState title="Nothing due today">Tasks assigned to you or unassigned appear here when due.</EmptyState>
          ) : (
            <ul className="divide-y divide-slate-100">
              {taskRows.map((t) => {
                const overdue = t.due_date !== null && t.due_date < today;
                return (
                  <li key={t.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900">{t.title}</p>
                        {t.reason ? <p className="mt-0.5 text-xs text-slate-500">{t.reason}</p> : null}
                        <p className="mt-1 text-xs text-slate-500">
                          {t.job ? <Link className="link" href={`/jobs/${t.job.id}`}>{t.job.title}</Link> : null}
                          {t.job && t.candidate ? " · " : null}
                          {t.candidate ? <Link className="link" href={`/candidates/${t.candidate.id}`}>{t.candidate.full_name}</Link> : null}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <PriorityBadge priority={t.priority} />
                        <span className={`text-xs ${overdue ? "font-medium text-red-600" : "text-slate-500"}`}>
                          {overdue ? "Overdue · " : ""}
                          {formatDate(t.due_date)}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Latest applications" actions={<Link href="/leads" className="link text-sm">Incoming leads</Link>}>
          {appRows.length === 0 ? (
            <EmptyState title="No applications yet">Add a candidate to a vacancy to start a pipeline.</EmptyState>
          ) : (
            <ul className="divide-y divide-slate-100">
              {appRows.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    {a.candidate ? (
                      <Link href={`/candidates/${a.candidate.id}`} className="text-sm font-medium text-slate-900 hover:underline">
                        {a.candidate.full_name}
                      </Link>
                    ) : null}
                    <p className="text-xs text-slate-500">
                      {a.job?.title} · {RECORD_SOURCES[a.source]} · {formatDate(a.applied_at)}
                    </p>
                  </div>
                  <StageBadge stage={a.stage} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
