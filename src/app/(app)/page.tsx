import Link from "next/link";
import {
  ArrowUpRight,
  Briefcase,
  CalendarClock,
  ChartColumn,
  Clock,
  Handshake,
  Inbox,
  ListTodo,
  Plug,
  Plus,
  Sparkles,
  TrendingUp,
  UserPlus,
  Users,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { refreshDailyTasks } from "@/lib/ops/refresh";
import { getCurrentProfile } from "@/lib/auth";
import { Avatar, Card, EmptyState, JobStatusBadge, PriorityBadge, StageBadge, StatCard } from "@/components/ui";
import { BarList, Donut, Legend, Sparkline, StackedBar } from "@/components/charts";
import { ColumnChart } from "@/components/column-chart";
import { daysAgoISO, formatDate, todayISO } from "@/lib/format";
import { dayKey, daysBetween, groupCounts, lastDays, SERIES, STAGE_GROUPS } from "@/lib/pipeline";
import { RECORD_SOURCES, type JobStatus, type PipelineStage, type RecordSource, type TaskPriority } from "@/lib/constants";

function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function greeting() {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date()));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

export default async function OverviewPage() {
  const profile = await getCurrentProfile();
  const supabase = await createClient();
  await refreshDailyTasks(supabase);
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
    interviewsToday,
    interviewsWeek,
    followUpsDue,
    offersPending,
    joiningSoon,
    talentTotal,
    integrations,
    tasks,
    recentApps,
    allApps,
    newTalent,
    openJobs,
    followUpQueue,
  ] = await Promise.all([
    supabase.from("jobs").select("id", count).eq("status", "open"),
    supabase.from("interviews").select("id", count).eq("status", "scheduled").gte("scheduled_start", dayStart).lt("scheduled_start", dayEnd),
    supabase.from("interviews").select("id", count).eq("status", "scheduled").gte("scheduled_start", dayStart).lt("scheduled_start", weekEnd),
    supabase.from("tasks").select("id", count).in("status", ["open", "in_progress"]).lte("due_date", today),
    supabase.from("offers").select("id", count).eq("status", "pending_approval"),
    supabase.from("offers").select("id", count).eq("status", "accepted").gte("joining_date", today).lte("joining_date", addDays(today, 30)),
    supabase.from("candidates").select("id", count),
    supabase.from("integrations").select("status"),
    supabase
      .from("tasks")
      .select("id, title, reason, priority, due_date, job:jobs(id, title), candidate:candidates(id, full_name)")
      .in("status", ["open", "in_progress"])
      .or(`owner_id.eq.${profile.id},owner_id.is.null`)
      .lte("due_date", addDays(today, 1))
      .order("due_date", { ascending: true })
      .limit(6),
    supabase
      .from("applications")
      .select("id, stage, source, applied_at, candidate:candidates(id, full_name, current_title), job:jobs(id, title)")
      .order("applied_at", { ascending: false })
      .limit(6),
    supabase.from("applications").select("stage, source, applied_at").limit(5000),
    supabase.from("candidates").select("created_at").gte("created_at", monthAgo).limit(5000),
    supabase
      .from("jobs")
      .select("id, title, department, location, status, openings, created_at, applications(stage)")
      .in("status", ["open", "on_hold"])
      .order("created_at", { ascending: true })
      .limit(8),
    supabase.from("applications").select("id", count).in("stage", ["shortlisted", "contacting"]).lte("next_follow_up_on", today),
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
    candidate: { id: string; full_name: string; current_title: string | null } | null;
    job: { id: string; title: string } | null;
  };
  type JobRow = { id: string; title: string; department: string | null; location: string | null; status: JobStatus; openings: number; created_at: string; applications: { stage: PipelineStage }[] };

  const taskRows = (tasks.data ?? []) as unknown as TaskRow[];
  const appRows = (recentApps.data ?? []) as unknown as AppRow[];
  const apps = (allApps.data ?? []) as { stage: PipelineStage; source: RecordSource; applied_at: string }[];
  const jobs = (openJobs.data ?? []) as unknown as JobRow[];
  const firstName = (profile.full_name ?? "").split(" ")[0];
  const canCreate = profile.role === "owner" || profile.role === "recruiter";

  // Time series (India days)
  const days30 = lastDays(30);
  const appsPerDay = new Map<string, number>();
  for (const a of apps) appsPerDay.set(dayKey(a.applied_at), (appsPerDay.get(dayKey(a.applied_at)) ?? 0) + 1);
  const trend = days30.map((d) => ({
    key: d,
    label: new Date(`${d}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
    value: appsPerDay.get(d) ?? 0,
  }));
  const newApps7 = apps.filter((a) => a.applied_at >= weekAgo).length;
  const newApps30 = trend.reduce((s, d) => s + d.value, 0);
  const awaiting = apps.filter((a) => a.stage === "new" || a.stage === "ai_review_ready").length;

  const talentPerDay = new Map<string, number>();
  for (const c of (newTalent.data ?? []) as { created_at: string }[]) talentPerDay.set(dayKey(c.created_at), (talentPerDay.get(dayKey(c.created_at)) ?? 0) + 1);
  const talentNew = (newTalent.data ?? []).length;
  const base = (talentTotal.count ?? 0) - talentNew;
  const talentSpark = days30.map((_, i) => base + days30.slice(0, i + 1).reduce((s, d) => s + (talentPerDay.get(d) ?? 0), 0));

  // Funnel and sources
  const active = apps.filter((a) => !["rejected", "withdrawn", "on_hold"].includes(a.stage));
  const funnel = groupCounts(active.map((a) => a.stage));
  // A candidate further down the pipeline has passed the earlier phases too.
  const reached = funnel.map((g, i) => ({ ...g, reached: funnel.slice(i).reduce((s, x) => s + x.value, 0) }));
  const sourceCounts = Object.entries(
    apps.reduce<Record<string, number>>((acc, a) => ({ ...acc, [a.source]: (acc[a.source] ?? 0) + 1 }), {}),
  ).sort((a, b) => b[1] - a[1]);
  const topSources = sourceCounts.slice(0, 5);
  const other = sourceCounts.slice(5).reduce((s, [, v]) => s + v, 0);
  const sourceData = [
    ...topSources.map(([k, v], i) => ({ label: RECORD_SOURCES[k as RecordSource] ?? k, value: v, color: SERIES[i] })),
    ...(other ? [{ label: "Other sources", value: other, color: "var(--color-slate-400)" }] : []),
  ];

  const dateLine = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
  const overdue = taskRows.filter((t) => t.due_date !== null && t.due_date < today).length;

  return (
    <>
      {/* Hero */}
      <section className="relative mb-6 animate-fade-up overflow-hidden rounded-3xl bg-[#0b0f1c] px-6 py-7 text-[#ffffff] shadow-lift sm:px-8">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(600px_260px_at_10%_0%,rgb(99_102_241/0.45),transparent_70%),radial-gradient(500px_260px_at_95%_100%,rgb(217_70_239/0.35),transparent_70%)]" />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgb(255_255_255/0.04)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.04)_1px,transparent_1px)] bg-[size:28px_28px] [mask-image:linear-gradient(to_bottom,black,transparent)]" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="text-sm text-[#a5b4fc]">{dateLine}</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
              {greeting()}
              {firstName ? `, ${firstName}` : ""}
            </h1>
            <p className="mt-2 max-w-xl text-sm text-[#c7cfe0]">
              {awaiting > 0 ? (
                <>
                  <span className="font-semibold text-[#ffffff]">{awaiting}</span> application{awaiting === 1 ? "" : "s"} waiting for review
                </>
              ) : (
                "Review queue is clear"
              )}
              {" · "}
              <span className="font-semibold text-[#ffffff]">{followUpsDue.count ?? 0}</span> task{followUpsDue.count === 1 ? "" : "s"} due
              {overdue ? <span className="text-[#fca5a5]"> ({overdue} overdue)</span> : null}
              {" · "}
              <span className="font-semibold text-[#ffffff]">{activeJobs.count ?? 0}</span> open vacanc{activeJobs.count === 1 ? "y" : "ies"}
            </p>
          </div>
          {canCreate ? (
            <div className="flex flex-wrap gap-2">
              <Link href="/jobs/new" className="btn bg-[#ffffff] text-[#0b0f1c] shadow-sm hover:bg-[#eef1f7]">
                <Plus className="size-4" aria-hidden /> New vacancy
              </Link>
              <Link href="/candidates/new" className="btn border border-[#fff]/15 bg-[#fff]/10 text-[#ffffff] backdrop-blur hover:bg-[#fff]/15">
                <UserPlus className="size-4" aria-hidden /> Add candidate
              </Link>
              <Link href="/tasks" className="btn border border-[#fff]/15 bg-[#fff]/10 text-[#ffffff] backdrop-blur hover:bg-[#fff]/15">
                <ListTodo className="size-4" aria-hidden /> New task
              </Link>
            </div>
          ) : null}
        </div>
      </section>

      {/* Primary KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="New applications"
          value={newApps7}
          hint={`Last 7 days · ${newApps30} in 30 days`}
          href="/leads"
          icon={TrendingUp}
          trend={<Sparkline values={trend.map((d) => d.value)} label="Applications per day, last 30 days" />}
        />
        <StatCard
          label="Awaiting review"
          value={awaiting}
          hint="New and AI-review-ready"
          href="/leads"
          icon={Inbox}
          tone="violet"
          alert={awaiting > 0}
        />
        <StatCard
          label="Talent pool"
          value={talentTotal.count ?? 0}
          hint={`+${talentNew} in the last 30 days`}
          href="/candidates"
          icon={Users}
          tone="emerald"
          trend={<Sparkline values={talentSpark} color="var(--series-3)" label="Talent pool size, last 30 days" />}
        />
        <StatCard
          label="Follow-ups due"
          value={followUpQueue.count ?? 0}
          hint={`${followUpsDue.count ?? 0} task${followUpsDue.count === 1 ? "" : "s"} due today or overdue`}
          href="/follow-ups"
          icon={Clock}
          tone="amber"
          alert={(followUpQueue.count ?? 0) > 0}
        />
      </div>

      {/* Secondary KPIs */}
      <div className="mt-3 grid grid-cols-2 gap-3 sm:mt-4 md:grid-cols-5">
        {[
          { label: "Open vacancies", value: activeJobs.count ?? 0, href: "/jobs?status=open", icon: Briefcase },
          { label: "Interviews today / 7d", value: `${interviewsToday.count ?? 0} / ${interviewsWeek.count ?? 0}`, href: "/interviews", icon: CalendarClock },
          { label: "Offers awaiting approval", value: offersPending.count ?? 0, href: "/offers", icon: Handshake },
          { label: "Joining in 30 days", value: joiningSoon.count ?? 0, href: "/offers", icon: Sparkles },
          {
            label: failures ? "Integration failures" : "Channels connected",
            value: failures ? failures : `${connected} / ${integrationRows.length}`,
            href: "/settings",
            icon: Plug,
          },
        ].map((s) => (
          <Link key={s.label} href={s.href} className="card group flex items-center gap-3 px-4 py-3 transition hover:shadow-lift">
            <s.icon className="size-4 shrink-0 text-slate-400 transition group-hover:text-indigo-600" aria-hidden />
            <div className="min-w-0">
              <p className="text-lg leading-tight font-semibold text-slate-900 tabular-nums">{s.value}</p>
              <p className="text-xs leading-snug text-slate-500">{s.label}</p>
            </div>
          </Link>
        ))}
      </div>

      {/* Charts */}
      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card title="Applications over time" subtitle="Per day, last 30 days (India time)" icon={ChartColumn} className="xl:col-span-2">
          {newApps30 ? (
            <ColumnChart data={trend} label="Applications per day" unit={`application${newApps30 === 1 ? "" : "s"}`} />
          ) : (
            <EmptyState title="No applications in the last 30 days" icon={ChartColumn} />
          )}
        </Card>
        <Card title="Where candidates come from" subtitle={`${apps.length} application${apps.length === 1 ? "" : "s"} by source`} icon={Inbox}>
          {apps.length ? <Donut data={sourceData} centerValue={apps.length} centerLabel="applications" /> : <EmptyState title="No applications yet" />}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card title="Hiring funnel" subtitle="Active candidates who reached each phase" icon={TrendingUp}>
          <BarList
            rows={reached.map((g, i) => ({
              label: g.label,
              value: g.reached,
              hint: i > 0 && reached[i - 1].reached ? `${Math.round((g.reached / reached[i - 1].reached) * 100)}%` : undefined,
            }))}
          />
          <p className="mt-4 text-xs text-slate-500">Percentages show conversion from the previous phase. On hold, rejected and withdrawn are left out.</p>
        </Card>

        <Card
          title="Vacancy health"
          subtitle="Open and on-hold vacancies, oldest first"
          icon={Briefcase}
          className="xl:col-span-2"
          actions={<Link href="/jobs" className="link inline-flex items-center gap-1 text-sm">All vacancies <ArrowUpRight className="size-3.5" aria-hidden /></Link>}
        >
          {jobs.length === 0 ? (
            <EmptyState title="No open vacancies" icon={Briefcase}>Create a vacancy to start a pipeline.</EmptyState>
          ) : (
            <>
              <div className="mb-3">
                <Legend items={STAGE_GROUPS.map((g) => ({ label: g.label, color: g.color }))} />
              </div>
              <ul className="divide-y divide-slate-100">
                {jobs.map((j) => {
                  const parts = groupCounts(j.applications.map((a) => a.stage));
                  const age = daysBetween(j.created_at);
                  const inPlay = parts.reduce((s, p) => s + p.value, 0);
                  return (
                    <li key={j.id} className="grid grid-cols-1 items-center gap-2 py-3 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] sm:gap-5">
                      <div className="min-w-0">
                        <Link href={`/jobs/${j.id}`} className="block truncate text-sm font-medium text-slate-900 hover:text-indigo-700">{j.title}</Link>
                        <p className="truncate text-xs text-slate-500">{[j.department, j.location, `${j.openings} opening${j.openings === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</p>
                      </div>
                      <div>
                        <StackedBar parts={parts} />
                        <p className="mt-1 text-xs text-slate-500">{inPlay} in pipeline</p>
                      </div>
                      <div className="flex items-center gap-3 sm:justify-end">
                        <span className={`text-xs tabular-nums ${age > 45 ? "font-medium text-amber-700" : "text-slate-500"}`}>{age}d open</span>
                        <JobStatusBadge status={j.status} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Today's tasks" subtitle="Yours and unassigned, due by tomorrow" icon={ListTodo} actions={<Link href="/tasks" className="link text-sm">All tasks</Link>}>
          {taskRows.length === 0 ? (
            <EmptyState title="Nothing due today" icon={ListTodo}>Tasks assigned to you or unassigned appear here when due.</EmptyState>
          ) : (
            <ul className="space-y-2">
              {taskRows.map((t) => {
                const late = t.due_date !== null && t.due_date < today;
                return (
                  <li key={t.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 rounded-xl border border-slate-100 p-3 transition hover:border-slate-200 hover:bg-slate-50">
                    <span className={`mt-1.5 size-2 shrink-0 rounded-full ${late ? "bg-red-500" : "bg-indigo-500"}`} aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-slate-900">{t.title}</p>
                      {t.reason ? <p className="mt-0.5 text-xs text-slate-500">{t.reason}</p> : null}
                      <p className="mt-1 text-xs text-slate-500">
                        {t.job ? <Link className="link" href={`/jobs/${t.job.id}`}>{t.job.title}</Link> : null}
                        {t.job && t.candidate ? " · " : null}
                        {t.candidate ? <Link className="link" href={`/candidates/${t.candidate.id}`}>{t.candidate.full_name}</Link> : null}
                      </p>
                    </div>
                    <div className="ml-5 flex w-full items-center gap-2 sm:ml-0 sm:w-auto sm:shrink-0 sm:flex-col sm:items-end sm:gap-1">
                      <PriorityBadge priority={t.priority} />
                      <span className={`text-xs ${late ? "font-medium text-red-600" : "text-slate-500"}`}>
                        {late ? "Overdue · " : ""}
                        {formatDate(t.due_date)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Latest applications" subtitle="Most recent first" icon={Inbox} actions={<Link href="/leads" className="link text-sm">Incoming leads</Link>}>
          {appRows.length === 0 ? (
            <EmptyState title="No applications yet">Add a candidate to a vacancy to start a pipeline.</EmptyState>
          ) : (
            <ul className="divide-y divide-slate-100">
              {appRows.map((a) => (
                <li key={a.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <Avatar name={a.candidate?.full_name} />
                  <div className="min-w-0 flex-1">
                    {a.candidate ? (
                      <Link href={`/candidates/${a.candidate.id}`} className="block truncate text-sm font-medium text-slate-900 hover:text-indigo-700">
                        {a.candidate.full_name}
                      </Link>
                    ) : null}
                    <p className="truncate text-xs text-slate-500">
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
