import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { CircleCheckBig, Plus, Sunset, Zap } from "lucide-react";
import { Badge, Card, EmptyState, PageHeader, PriorityBadge } from "@/components/ui";
import { refreshDailyTasks } from "@/lib/ops/refresh";
import { SubmitButton } from "@/components/submit-button";
import { formatDate, todayISO } from "@/lib/format";
import { TASK_STATUSES, type TaskPriority } from "@/lib/constants";
import { TaskForm } from "./task-form";
import { updateTask } from "./actions";

export const metadata: Metadata = { title: "Today's Tasks" };

type TaskRow = {
  id: string;
  title: string;
  reason: string | null;
  priority: TaskPriority;
  due_date: string | null;
  status: keyof typeof TASK_STATUSES;
  trigger: string;
  owner_id: string | null;
  completed_at: string | null;
  auto_key: string | null;
  closed_note: string | null;
  notes: string | null;
  interview_id: string | null;
  application_id: string | null;
  job: { id: string; title: string } | null;
  candidate: { id: string; full_name: string } | null;
  owner: { full_name: string | null; email: string | null } | null;
};

const VIEWS = {
  today: "Today & overdue",
  upcoming: "Upcoming",
  all: "All open",
  done: "Completed",
} as const;
type View = keyof typeof VIEWS;

const PRIORITY_ORDER: Record<TaskPriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

export default async function TasksPage({ searchParams }: PageProps<"/tasks">) {
  const sp = await searchParams;
  const view: View = typeof sp.view === "string" && sp.view in VIEWS ? (sp.view as View) : "today";
  const mine = sp.mine === "1";
  const profile = await getCurrentProfile();
  const supabase = await createClient();
  await refreshDailyTasks(supabase);
  const today = todayISO();
  const canCreate = profile.role !== "viewer";
  const dayStart = `${today}T00:00:00+05:30`;

  let query = supabase
    .from("tasks")
    .select("id, title, reason, priority, due_date, status, trigger, owner_id, completed_at, auto_key, closed_note, notes, interview_id, application_id, job:jobs(id, title), candidate:candidates(id, full_name), owner:profiles!tasks_owner_id_fkey(full_name, email)")
    .order("due_date", { ascending: true, nullsFirst: false })
    .limit(200);
  if (view === "done") query = query.eq("status", "done").order("completed_at", { ascending: false });
  else query = query.in("status", ["open", "in_progress"]);
  if (view === "today") query = query.lte("due_date", today);
  if (view === "upcoming") query = query.gt("due_date", today);
  if (mine) query = query.eq("owner_id", profile.id);

  const summaryScope = <T,>(q: T) => (mine ? (q as unknown as { eq: (c: string, v: string) => T }).eq("owner_id", profile.id) : q);
  const count = { count: "exact" as const, head: true };
  const [{ data, error }, jobs, candidates, people, doneToday, dueLeft, blockers] = await Promise.all([
    query,
    canCreate ? supabase.from("jobs").select("id, title").in("status", ["open", "draft", "on_hold"]).order("title") : Promise.resolve({ data: [] }),
    canCreate ? supabase.from("candidates").select("id, full_name").order("full_name").limit(500) : Promise.resolve({ data: [] }),
    canCreate ? supabase.from("profiles").select("id, full_name, email").eq("is_active", true).order("full_name") : Promise.resolve({ data: [] }),
    summaryScope(supabase.from("tasks").select("id", count).eq("status", "done").gte("completed_at", dayStart)),
    summaryScope(supabase.from("tasks").select("id", count).in("status", ["open", "in_progress"]).lte("due_date", today)),
    summaryScope(
      supabase
        .from("tasks")
        .select("id, title, due_date")
        .in("status", ["open", "in_progress"])
        .in("priority", ["urgent", "high"])
        .lt("due_date", today)
        .order("due_date")
        .limit(5),
    ),
  ]);
  const peopleOpts = (people.data ?? []).map((p) => ({ id: p.id, label: p.full_name ?? p.email ?? "Unnamed" }));

  const tasks = ((data ?? []) as unknown as TaskRow[]).sort((a, b) =>
    view === "done"
      ? 0
      : (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority],
  );
  const qs = (v: View, m: boolean) => `/tasks?view=${v}${m ? "&mine=1" : ""}`;

  return (
    <>
      <PageHeader
        eyebrow="Workspace"
        title="Today's Tasks"
        description="Every task links to a vacancy or candidate and says why it exists. Tasks marked Automatic open and close themselves as applications, messages and interviews change."
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <nav className="flex flex-wrap gap-1" aria-label="Task views">
              {(Object.keys(VIEWS) as View[]).map((v) => (
                <Link
                  key={v}
                  href={qs(v, mine)}
                  className={v === view ? "chip-on" : "chip-off"}
                >
                  {VIEWS[v]}
                </Link>
              ))}
            </nav>
            <Link href={qs(view, !mine)} className="btn-ghost text-sm">
              {mine ? "Showing mine · show everyone's" : "Showing everyone's · show only mine"}
            </Link>
          </div>
          {error ? <p className="text-sm text-red-600">{error.message}</p> : null}
          {tasks.length === 0 ? (
            <EmptyState icon={CircleCheckBig} title={view === "done" ? "Nothing completed yet" : "You're clear"}>
              {view === "today" ? "No tasks due today or overdue." : null}
            </EmptyState>
          ) : (
            <ul className="space-y-2">
              {tasks.map((t) => {
                const overdue = t.status !== "done" && t.due_date !== null && t.due_date < today;
                return (
                  <li key={t.id} className={`card p-4 transition hover:shadow-lift ${overdue ? "border-l-4 border-l-red-400" : ""}`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className={`text-sm font-medium ${t.status === "done" ? "text-slate-500 line-through" : "text-slate-900"}`}>{t.title}</p>
                          <PriorityBadge priority={t.priority} />
                          {t.auto_key ? <Badge tone="violet"><Zap className="size-3" aria-hidden /> Automatic</Badge> : null}
                        </div>
                        {t.reason ? <p className="mt-0.5 text-xs text-slate-600">{t.reason}</p> : null}
                        {t.status === "done" && t.closed_note ? <p className="mt-0.5 text-xs text-emerald-700">{t.closed_note}</p> : null}
                        <p className="mt-1 text-xs text-slate-500">
                          {t.job ? <Link className="link" href={`/jobs/${t.job.id}`}>{t.job.title}</Link> : null}
                          {t.job && t.candidate ? " · " : null}
                          {t.candidate ? <Link className="link" href={`/candidates/${t.candidate.id}`}>{t.candidate.full_name}</Link> : null}
                          {t.interview_id ? <>{" · "}<Link className="link" href={`/interviews/${t.interview_id}`}>Interview</Link></> : null}
                          {!t.interview_id && t.application_id && ["contact_candidate", "follow_up_due", "no_reply", "candidate_replied"].includes(t.trigger) ? (
                            <>{" · "}<Link className="link" href={`/follow-ups/${t.application_id}`}>Open conversation</Link></>
                          ) : null}
                          {" · "}
                          {t.owner ? (t.owner.full_name ?? t.owner.email) : "Unassigned"}
                          {" · "}
                          <span className={overdue ? "font-medium text-red-600" : ""}>
                            {t.status === "done" ? `Done ${formatDate(t.completed_at)}` : `${overdue ? "Overdue, was due" : "Due"} ${formatDate(t.due_date)}`}
                          </span>
                        </p>
                        {t.notes ? <p className="mt-1 rounded-md bg-slate-50 px-2 py-1 text-xs whitespace-pre-wrap text-slate-700">{t.notes}</p> : null}
                        {canCreate && t.status !== "done" ? (
                          <details className="mt-1">
                            <summary className="cursor-pointer text-xs text-indigo-700">Notes and hand over</summary>
                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                              <form action={updateTask.bind(null, t.id)} className="space-y-1">
                                <label className="sr-only" htmlFor={`notes-${t.id}`}>Notes</label>
                                <textarea id={`notes-${t.id}`} name="notes" rows={2} defaultValue={t.notes ?? ""} className="input text-xs" placeholder="Add a note" />
                                <SubmitButton className="btn-ghost px-2 py-1 text-xs" pendingText="…">Save note</SubmitButton>
                              </form>
                              <form action={updateTask.bind(null, t.id)} className="space-y-1">
                                <label className="sr-only" htmlFor={`owner-${t.id}`}>Hand over to</label>
                                <select id={`owner-${t.id}`} name="owner_id" defaultValue={t.owner_id ?? ""} className="input text-xs">
                                  <option value="">Unassigned</option>
                                  {peopleOpts.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                                </select>
                                <SubmitButton className="btn-ghost px-2 py-1 text-xs" pendingText="…">Hand over</SubmitButton>
                              </form>
                            </div>
                          </details>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {t.status !== "done" ? (
                          <>
                            <form action={updateTask.bind(null, t.id)} className="flex items-center gap-1">
                              <label className="sr-only" htmlFor={`due-${t.id}`}>Reschedule</label>
                              <input id={`due-${t.id}`} name="due_date" type="date" defaultValue={t.due_date ?? ""} className="input w-36 py-1 text-xs" />
                              <SubmitButton className="btn-ghost px-2 py-1 text-xs" pendingText="…">Reschedule</SubmitButton>
                            </form>
                            {!t.owner_id ? (
                              <form action={updateTask.bind(null, t.id)}>
                                <input type="hidden" name="owner_id" value={profile.id} />
                                <SubmitButton className="btn-ghost px-2 py-1 text-xs" pendingText="…">Take it</SubmitButton>
                              </form>
                            ) : null}
                            <form action={updateTask.bind(null, t.id)}>
                              <input type="hidden" name="status" value="done" />
                              <SubmitButton className="btn-secondary px-2.5 py-1 text-xs" pendingText="…">Mark done</SubmitButton>
                            </form>
                          </>
                        ) : (
                          <form action={updateTask.bind(null, t.id)}>
                            <input type="hidden" name="status" value="open" />
                            <SubmitButton className="btn-ghost px-2 py-1 text-xs" pendingText="…">Reopen</SubmitButton>
                          </form>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="space-y-6 lg:sticky lg:top-6 lg:h-fit">
        <Card title={mine ? "Your day so far" : "Today so far"} icon={Sunset} subtitle="End-of-day summary">
          <dl className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-emerald-50 p-2">
              <dt className="text-[11px] text-emerald-800">Done today</dt>
              <dd className="text-xl font-semibold text-emerald-900 tabular-nums">{doneToday.count ?? 0}</dd>
            </div>
            <div className="rounded-lg bg-slate-100 p-2">
              <dt className="text-[11px] text-slate-600">Still due</dt>
              <dd className="text-xl font-semibold text-slate-900 tabular-nums">{dueLeft.count ?? 0}</dd>
            </div>
            <div className="rounded-lg bg-red-50 p-2">
              <dt className="text-[11px] text-red-700">Blockers</dt>
              <dd className="text-xl font-semibold text-red-800 tabular-nums">{(blockers.data ?? []).length}</dd>
            </div>
          </dl>
          {(blockers.data ?? []).length ? (
            <ul className="mt-3 space-y-1 text-xs text-slate-600">
              {(blockers.data ?? []).map((b) => (
                <li key={b.id} className="flex justify-between gap-2"><span className="truncate">{b.title}</span><span className="shrink-0 text-red-600">since {formatDate(b.due_date)}</span></li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-xs text-slate-500">No overdue high-priority work.</p>
          )}
          <p className="mt-2 text-[11px] text-slate-500">Unfinished tasks carry over to tomorrow automatically and show as overdue.</p>
        </Card>
        {canCreate ? (
          <Card title="New task" icon={Plus} className="h-fit">
            <TaskForm
              me={profile.id}
              jobs={(jobs.data ?? []).map((j) => ({ id: j.id, label: j.title }))}
              candidates={(candidates.data ?? []).map((c) => ({ id: c.id, label: c.full_name }))}
              people={peopleOpts}
              defaultJob={typeof sp.job === "string" ? sp.job : undefined}
              defaultCandidate={typeof sp.candidate === "string" ? sp.candidate : undefined}
            />
          </Card>
        ) : null}
        </div>
      </div>
    </>
  );
}
