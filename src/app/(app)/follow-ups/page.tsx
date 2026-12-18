import Link from "next/link";
import type { Metadata } from "next";
import { BellRing, FileText, MessageSquareReply, PhoneCall, Repeat } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { refreshDailyTasks } from "@/lib/ops/refresh";
import { Avatar, Badge, EmptyState, PageHeader, Segmented, StageBadge } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { formatDate, todayISO } from "@/lib/format";
import type { PipelineStage } from "@/lib/constants";
import { setNextFollowUp } from "./actions";

export const metadata: Metadata = { title: "Follow-ups" };

type Row = {
  id: string;
  stage: PipelineStage;
  last_contact_at: string | null;
  last_reply_at: string | null;
  next_follow_up_on: string | null;
  next_action: string | null;
  unanswered_count: number;
  candidate: { id: string; full_name: string; email: string | null; phone: string | null; contact_opt_out: boolean } | null;
  job: { id: string; title: string } | null;
};

const VIEWS = {
  due: "Due now",
  upcoming: "Coming up",
  no_reply: "No reply",
  all: "All in contact",
} as const;
type View = keyof typeof VIEWS;

export default async function FollowUpsPage({ searchParams }: PageProps<"/follow-ups">) {
  const sp = await searchParams;
  const view: View = typeof sp.view === "string" && sp.view in VIEWS ? (sp.view as View) : "due";
  const profile = await getCurrentProfile();
  const supabase = await createClient();
  await refreshDailyTasks(supabase);
  const today = todayISO();
  const canAct = profile.role === "owner" || profile.role === "recruiter";

  const { data } = await supabase
    .from("applications")
    .select(
      "id, stage, last_contact_at, last_reply_at, next_follow_up_on, next_action, unanswered_count, candidate:candidates(id, full_name, email, phone, contact_opt_out), job:jobs(id, title)",
    )
    .or("stage.in.(shortlisted,contacting),next_follow_up_on.not.is.null")
    .not("stage", "in", "(rejected,withdrawn,joined)")
    .order("next_follow_up_on", { ascending: true, nullsFirst: false })
    .limit(300);
  const all = ((data ?? []) as unknown as Row[]).filter((r) => r.candidate && r.job);

  const isDue = (r: Row) => r.next_follow_up_on !== null && r.next_follow_up_on <= today && !r.candidate!.contact_opt_out;
  const noReply = (r: Row) => r.unanswered_count >= 2 && !r.candidate!.contact_opt_out;
  const counts: Record<View, number> = {
    due: all.filter(isDue).length,
    upcoming: all.filter((r) => r.next_follow_up_on !== null && r.next_follow_up_on > today).length,
    no_reply: all.filter(noReply).length,
    all: all.length,
  };
  const rows =
    view === "due" ? all.filter(isDue) : view === "upcoming" ? all.filter((r) => r.next_follow_up_on !== null && r.next_follow_up_on > today) : view === "no_reply" ? all.filter(noReply) : all;

  return (
    <>
      <PageHeader
        eyebrow="Hiring"
        title="Follow-ups"
        description="Who to contact next, when you last spoke, and what happens next. Drafts are suggestions: nothing is sent until you press Send."
        actions={
          canAct ? (
            <Link href="/follow-ups/templates" className="btn-secondary">
              <FileText className="size-4" aria-hidden /> Templates
            </Link>
          ) : null
        }
      />
      <div className="mb-4">
        <Segmented
          label="Follow-up views"
          items={(Object.keys(VIEWS) as View[]).map((v) => ({
            href: `/follow-ups?view=${v}`,
            active: v === view,
            label: (
              <>
                {VIEWS[v]}
                <span className="rounded-full bg-slate-200/70 px-1.5 text-[11px] tabular-nums">{counts[v]}</span>
              </>
            ),
          }))}
        />
      </div>

      {view === "no_reply" && rows.length > 0 ? (
        <p className="mb-3 text-sm text-slate-600">
          These candidates have had two messages without replying. The dashboard stops suggesting more messages: call once if they look promising, or put them on hold.
        </p>
      ) : null}

      {rows.length === 0 ? (
        <EmptyState icon={Repeat} title={view === "due" ? "No follow-ups due" : "Nothing here"}>
          {view === "due" ? "Shortlist a candidate from a vacancy pipeline and they appear here with a first-contact date." : null}
        </EmptyState>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => {
            const c = r.candidate!;
            const overdue = r.next_follow_up_on !== null && r.next_follow_up_on < today;
            return (
              <li key={r.id} className={`card p-4 ${overdue && !c.contact_opt_out ? "border-l-4 border-l-amber-400" : ""}`}>
                <div className="flex flex-wrap items-start gap-3">
                  <Avatar name={c.full_name} />
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/candidates/${c.id}`} className="font-medium text-slate-900 hover:underline">{c.full_name}</Link>
                      <StageBadge stage={r.stage} />
                      {c.contact_opt_out ? <Badge tone="red">Opted out</Badge> : null}
                      {r.unanswered_count >= 2 && !c.contact_opt_out ? (
                        <Badge tone="amber"><PhoneCall className="size-3" aria-hidden /> {r.unanswered_count} without reply</Badge>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-sm text-slate-600">
                      <Link href={`/jobs/${r.job!.id}`} className="link">{r.job!.title}</Link>
                    </p>
                    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-slate-500 sm:grid-cols-4">
                      <div><dt className="inline">Last contact: </dt><dd className="inline text-slate-700">{r.last_contact_at ? formatDate(r.last_contact_at) : "Not yet"}</dd></div>
                      <div><dt className="inline">Last reply: </dt><dd className="inline text-slate-700">{r.last_reply_at ? formatDate(r.last_reply_at) : "None"}</dd></div>
                      <div>
                        <dt className="inline">Next: </dt>
                        <dd className={`inline ${overdue ? "font-medium text-amber-700" : "text-slate-700"}`}>
                          {r.next_follow_up_on ? `${formatDate(r.next_follow_up_on)}${overdue ? " (overdue)" : ""}` : "No date"}
                        </dd>
                      </div>
                      <div className="col-span-2 sm:col-span-1"><dt className="inline">Action: </dt><dd className="inline text-slate-700">{r.next_action ?? "—"}</dd></div>
                    </dl>
                  </div>
                  {canAct ? (
                    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                      {!c.contact_opt_out ? (
                        <Link href={`/follow-ups/${r.id}`} className="btn-primary px-3 py-1.5 text-sm">
                          {r.last_reply_at && (!r.last_contact_at || r.last_reply_at > r.last_contact_at) ? (
                            <><MessageSquareReply className="size-4" aria-hidden /> Reply</>
                          ) : (
                            <><BellRing className="size-4" aria-hidden /> {r.last_contact_at ? "Follow up" : "First message"}</>
                          )}
                        </Link>
                      ) : (
                        <Link href={`/follow-ups/${r.id}`} className="btn-ghost px-3 py-1.5 text-sm">Open</Link>
                      )}
                      <form action={setNextFollowUp.bind(null, r.id)} className="flex items-center gap-1">
                        <label className="sr-only" htmlFor={`next-${r.id}`}>Next follow-up</label>
                        <input id={`next-${r.id}`} name="next_follow_up_on" type="date" defaultValue={r.next_follow_up_on ?? ""} className="input w-36 py-1 text-xs" />
                        <input type="hidden" name="next_action" value={r.next_action ?? ""} />
                        <SubmitButton className="btn-ghost px-2 py-1 text-xs" pendingText="…">Set date</SubmitButton>
                      </form>
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
