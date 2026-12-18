import Link from "next/link";
import type { Metadata } from "next";
import { CalendarCheck2, CalendarClock, CalendarPlus, ClipboardPen, MapPin, Phone, Video } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { refreshDailyTasks } from "@/lib/ops/refresh";
import { Avatar, Badge, EmptyState, PageHeader, Segmented } from "@/components/ui";
import { todayISO } from "@/lib/format";
import { isoToIst } from "@/lib/schedule";
import { RECOMMENDATIONS } from "@/lib/constants";

export const metadata: Metadata = { title: "Interviews" };

type InterviewListRow = {
  id: string;
  round_name: string;
  scheduled_start: string | null;
  scheduled_end: string | null;
  mode: string | null;
  status: "scheduled" | "completed" | "cancelled" | "rescheduled" | "no_show";
  feedback_submitted_at: string | null;
  feedback_due_at: string | null;
  recommendation: string | null;
  overall_rating: number | null;
  calendar_event_id: string | null;
  invite_sent_at: string | null;
  application: { id: string; candidate: { id: string; full_name: string } | null; job: { id: string; title: string } | null } | null;
};

const VIEWS = { upcoming: "Upcoming", today: "Today", feedback: "Needs feedback", past: "Past" } as const;
type View = keyof typeof VIEWS;


const MODE_ICON = { video: Video, in_person: MapPin, phone: Phone } as const;

function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const dayLabel = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" });
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default async function InterviewsPage({ searchParams }: PageProps<"/interviews">) {
  const sp = await searchParams;
  const view: View = typeof sp.view === "string" && sp.view in VIEWS ? (sp.view as View) : "upcoming";
  const profile = await getCurrentProfile();
  const supabase = await createClient();
  await refreshDailyTasks(supabase);
  const canAct = profile.role === "owner" || profile.role === "recruiter";
  const today = todayISO();
  const dayStart = `${today}T00:00:00+05:30`;
  const dayEnd = `${addDays(today, 1)}T00:00:00+05:30`;
  const nowIso = new Date().toISOString();

  const select =
    "id, round_name, scheduled_start, scheduled_end, mode, status, feedback_submitted_at, feedback_due_at, recommendation, overall_rating, calendar_event_id, invite_sent_at, application:applications(id, candidate:candidates(id, full_name), job:jobs(id, title))";
  const count = { count: "exact" as const, head: true };
  let q = supabase.from("interviews").select(select).limit(200);
  if (view === "upcoming") q = q.eq("status", "scheduled").gte("scheduled_start", dayStart).order("scheduled_start");
  if (view === "today") q = q.gte("scheduled_start", dayStart).lt("scheduled_start", dayEnd).order("scheduled_start");
  if (view === "feedback")
    q = q.or(`status.eq.completed,and(status.eq.scheduled,scheduled_start.lt.${nowIso})`).is("feedback_submitted_at", null).order("scheduled_start", { ascending: false });
  if (view === "past") q = q.lt("scheduled_start", dayStart).order("scheduled_start", { ascending: false });

  const [{ data }, todayCount, feedbackCount] = await Promise.all([
    q,
    supabase.from("interviews").select("id", count).eq("status", "scheduled").gte("scheduled_start", dayStart).lt("scheduled_start", dayEnd),
    supabase.from("interviews").select("id", count).or(`status.eq.completed,and(status.eq.scheduled,scheduled_start.lt.${nowIso})`).is("feedback_submitted_at", null),
  ]);
  const rows = ((data ?? []) as unknown as InterviewListRow[]).filter((r) => r.application?.candidate && r.application.job);

  // Group by IST day.
  const groups = new Map<string, InterviewListRow[]>();
  for (const r of rows) {
    const key = r.scheduled_start ? isoToIst(r.scheduled_start)!.date : "unscheduled";
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }

  return (
    <>
      <PageHeader
        eyebrow="Hiring"
        title="Interviews"
        description="Schedule, confirm, reschedule and collect structured feedback. Times are India time."
        actions={
          canAct ? (
            <Link href="/interviews/new" className="btn-primary">
              <CalendarPlus className="size-4" aria-hidden /> Schedule interview
            </Link>
          ) : null
        }
      />
      <div className="mb-4">
        <Segmented
          label="Interview views"
          items={(Object.keys(VIEWS) as View[]).map((v) => ({
            href: `/interviews?view=${v}`,
            active: v === view,
            label: (
              <>
                {VIEWS[v]}
                {v === "today" && (todayCount.count ?? 0) > 0 ? <span className="rounded-full bg-indigo-100 px-1.5 text-[11px] text-indigo-700 tabular-nums">{todayCount.count}</span> : null}
                {v === "feedback" && (feedbackCount.count ?? 0) > 0 ? <span className="rounded-full bg-amber-100 px-1.5 text-[11px] text-amber-800 tabular-nums">{feedbackCount.count}</span> : null}
              </>
            ),
          }))}
        />
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={CalendarClock} title={view === "feedback" ? "All feedback is in" : "No interviews here"}>
          {view === "upcoming" && canAct ? "Schedule one from here, or from a candidate's card in a vacancy pipeline." : null}
        </EmptyState>
      ) : (
        <div className="space-y-6">
          {Array.from(groups.entries()).map(([day, list]) => (
            <section key={day}>
              <h2 className="mb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">
                {day === "unscheduled" ? "No time set" : day === today ? `Today · ${dayLabel(list[0].scheduled_start!)}` : dayLabel(list[0].scheduled_start!)}
              </h2>
              <ul className="space-y-2">
                {list.map((r) => {
                  const Icon = MODE_ICON[(r.mode ?? "video") as keyof typeof MODE_ICON] ?? Video;
                  const awaiting = !r.feedback_submitted_at && (r.status === "completed" || (r.status === "scheduled" && r.scheduled_start && r.scheduled_start < nowIso));
                  const overdue = awaiting && r.feedback_due_at && r.feedback_due_at < nowIso;
                  return (
                    <li key={r.id}>
                      <Link href={`/interviews/${r.id}`} className={`card flex flex-wrap items-center gap-3 p-4 transition hover:shadow-lift ${r.status === "cancelled" ? "opacity-60" : ""}`}>
                        <div className="w-16 shrink-0 text-center">
                          <p className="text-sm font-semibold text-slate-900 tabular-nums">{r.scheduled_start ? timeLabel(r.scheduled_start) : "—"}</p>
                          <Icon className="mx-auto mt-1 size-4 text-slate-400" aria-hidden />
                        </div>
                        <Avatar name={r.application!.candidate!.full_name} />
                        <div className="min-w-0 flex-1 basis-40">
                          <p className="font-medium text-slate-900">{r.application!.candidate!.full_name}</p>
                          <p className="truncate text-sm text-slate-500">
                            {r.round_name} · {r.application!.job!.title}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {r.status === "cancelled" ? <Badge tone="slate">Cancelled</Badge> : null}
                          {r.status === "no_show" ? <Badge tone="red">No-show</Badge> : null}
                          {r.status === "scheduled" && r.invite_sent_at ? <Badge tone="green" dot>Invited</Badge> : null}
                          {r.status === "scheduled" && r.calendar_event_id && !r.invite_sent_at ? <Badge tone="blue" dot>On calendar</Badge> : null}
                          {awaiting ? (
                            <Badge tone={overdue ? "red" : "amber"}>
                              <ClipboardPen className="size-3" aria-hidden /> {overdue ? "Feedback overdue" : "Feedback due"}
                            </Badge>
                          ) : null}
                          {r.recommendation ? (
                            <Badge tone={RECOMMENDATIONS[r.recommendation]?.tone ?? "slate"}>
                              <CalendarCheck2 className="size-3" aria-hidden /> {RECOMMENDATIONS[r.recommendation]?.label}
                              {r.overall_rating ? ` · ${r.overall_rating}/5` : ""}
                            </Badge>
                          ) : null}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
