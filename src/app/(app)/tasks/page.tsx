import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { CircleCheckBig, Plus } from "lucide-react";
import { Card, EmptyState, PageHeader, PriorityBadge } from "@/components/ui";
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
  const today = todayISO();
  const canCreate = profile.role !== "viewer";

  let query = supabase
    .from("tasks")
    .select("id, title, reason, priority, due_date, status, trigger, owner_id, completed_at, job:jobs(id, title), candidate:candidates(id, full_name), owner:profiles!tasks_owner_id_fkey(full_name, email)")
    .order("due_date", { ascending: true, nullsFirst: false })
    .limit(200);
  if (view === "done") query = query.eq("status", "done").order("completed_at", { ascending: false });
  else query = query.in("status", ["open", "in_progress"]);
  if (view === "today") query = query.lte("due_date", today);
  if (view === "upcoming") query = query.gt("due_date", today);
  if (mine) query = query.eq("owner_id", profile.id);

  const [{ data, error }, jobs, candidates, people] = await Promise.all([
    query,
    canCreate ? supabase.from("jobs").select("id, title").in("status", ["open", "draft", "on_hold"]).order("title") : Promise.resolve({ data: [] }),
    canCreate ? supabase.from("candidates").select("id, full_name").order("full_name").limit(500) : Promise.resolve({ data: [] }),
    canCreate ? supabase.from("profiles").select("id, full_name, email").eq("is_active", true).order("full_name") : Promise.resolve({ data: [] }),
  ]);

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
        description="Every task links to a vacancy or candidate and says why it exists. Automatic task creation from hiring events arrives in Phase 4."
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
                        </div>
                        {t.reason ? <p className="mt-0.5 text-xs text-slate-600">{t.reason}</p> : null}
                        <p className="mt-1 text-xs text-slate-500">
                          {t.job ? <Link className="link" href={`/jobs/${t.job.id}`}>{t.job.title}</Link> : null}
                          {t.job && t.candidate ? " · " : null}
                          {t.candidate ? <Link className="link" href={`/candidates/${t.candidate.id}`}>{t.candidate.full_name}</Link> : null}
                          {" · "}
                          {t.owner ? (t.owner.full_name ?? t.owner.email) : "Unassigned"}
                          {" · "}
                          <span className={overdue ? "font-medium text-red-600" : ""}>
                            {t.status === "done" ? `Done ${formatDate(t.completed_at)}` : `${overdue ? "Overdue, was due" : "Due"} ${formatDate(t.due_date)}`}
                          </span>
                        </p>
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

        {canCreate ? (
          <Card title="New task" icon={Plus} className="h-fit lg:sticky lg:top-6">
            <TaskForm
              me={profile.id}
              jobs={(jobs.data ?? []).map((j) => ({ id: j.id, label: j.title }))}
              candidates={(candidates.data ?? []).map((c) => ({ id: c.id, label: c.full_name }))}
              people={(people.data ?? []).map((p) => ({ id: p.id, label: p.full_name ?? p.email ?? "Unnamed" }))}
              defaultJob={typeof sp.job === "string" ? sp.job : undefined}
              defaultCandidate={typeof sp.candidate === "string" ? sp.candidate : undefined}
            />
          </Card>
        ) : null}
      </div>
    </>
  );
}
