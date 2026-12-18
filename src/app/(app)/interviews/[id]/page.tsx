import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { CalendarCheck2, CalendarClock, CalendarPlus, CalendarX2, ClipboardPen, Download, ExternalLink, Info, MessageSquare } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { outlookConfig } from "@/lib/outlook/signin";
import { Badge, Callout, Card, DefinitionList, Field, PageHeader, StageBadge } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { formatDateTime, isPast } from "@/lib/format";
import { isoToIst } from "@/lib/schedule";
import { DEFAULT_CRITERIA, RECOMMENDATIONS, type PipelineStage } from "@/lib/constants";
import { addToCalendar, cancelInterview, markCompleted, markNoShow } from "../actions";
import { FeedbackForm, RescheduleForm } from "./forms";

export const metadata: Metadata = { title: "Interview" };

type Row = {
  id: string;
  round_name: string;
  scheduled_start: string | null;
  scheduled_end: string | null;
  mode: string | null;
  meeting_link: string | null;
  location: string | null;
  interviewers: string | null;
  participants: { email: string }[];
  status: "scheduled" | "completed" | "cancelled" | "rescheduled" | "no_show";
  status_reason: string | null;
  scorecard: { criteria?: { criterion: string; rating: number | null; note: string | null }[] };
  overall_rating: number | null;
  recommendation: string | null;
  feedback: string | null;
  feedback_due_at: string | null;
  feedback_submitted_at: string | null;
  calendar_event_id: string | null;
  calendar_web_link: string | null;
  invite_sent_at: string | null;
  feedback_author: { full_name: string | null; email: string | null } | null;
  application: {
    id: string;
    stage: PipelineStage;
    candidate: { id: string; full_name: string; email: string | null; phone: string | null; contact_opt_out: boolean };
    job: { id: string; title: string; interview_criteria: string | null };
  };
};

const STATUS: Record<Row["status"], { label: string; tone: "indigo" | "green" | "slate" | "red" | "amber" }> = {
  scheduled: { label: "Scheduled", tone: "indigo" },
  completed: { label: "Completed", tone: "green" },
  cancelled: { label: "Cancelled", tone: "slate" },
  rescheduled: { label: "Rescheduled", tone: "amber" },
  no_show: { label: "No-show", tone: "red" },
};
const MODE: Record<string, string> = { video: "Video call", in_person: "In person", phone: "Phone" };

export default async function InterviewPage({ params, searchParams }: PageProps<"/interviews/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const profile = await getCurrentProfile();
  const canAct = profile.role === "owner" || profile.role === "recruiter";
  const supabase = await createClient();
  const { data } = await supabase
    .from("interviews")
    .select(
      "*, feedback_author:profiles!interviews_feedback_by_fkey(full_name, email), application:applications(id, stage, candidate:candidates(id, full_name, email, phone, contact_opt_out), job:jobs(id, title, interview_criteria))",
    )
    .eq("id", id)
    .maybeSingle();
  const i = data as unknown as Row | null;
  if (!i) notFound();
  const cfg = canAct ? await outlookConfig(supabase).catch(() => null) : null;
  const c = i.application.candidate;
  const start = i.scheduled_start ? isoToIst(i.scheduled_start) : null;
  const duration = i.scheduled_start && i.scheduled_end ? Math.round((Date.parse(i.scheduled_end) - Date.parse(i.scheduled_start)) / 60000) : 60;
  const passed = i.scheduled_start ? isPast(i.scheduled_start) : false;
  const criteria = (i.application.job.interview_criteria ?? "")
    .split(/\n|;/)
    .map((s) => s.replace(/^[-•*\d.)\s]+/, "").trim())
    .filter((s) => s.length > 2)
    .slice(0, 8);
  const awaitingFeedback = !i.feedback_submitted_at && (i.status === "completed" || (i.status === "scheduled" && passed));

  return (
    <>
      <PageHeader
        back={{ href: "/interviews", label: "Interviews" }}
        eyebrow={`${i.round_name} · ${i.application.job.title}`}
        title={c.full_name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS[i.status].tone}>{STATUS[i.status].label}</Badge>
            <StageBadge stage={i.application.stage} />
            <Link href={`/candidates/${c.id}`} className="link">Profile</Link>
            {canAct && !c.contact_opt_out ? <Link href={`/follow-ups/${i.application.id}`} className="link">Message</Link> : null}
          </span>
        }
      />

      {sp.saved ? <Callout tone="indigo" icon={CalendarCheck2}>Interview scheduled. A task to confirm it with the candidate and panel is on Today&apos;s Tasks.</Callout> : null}
      {typeof sp.invite === "string" ? <Callout tone="indigo" icon={CalendarCheck2}>Added to your Outlook calendar and the invitation went to {sp.invite} {sp.invite === "1" ? "person" : "people"}.</Callout> : null}
      {sp.calendar ? <Callout tone="indigo" icon={CalendarCheck2}>Added to your Outlook calendar. No invitations were sent.</Callout> : null}
      {sp.cancelled ? <Callout tone="indigo" icon={CalendarX2}>Interview cancelled.{i.calendar_event_id ? " Outlook sent the cancellation to everyone invited." : ""}</Callout> : null}
      {typeof sp.calendar_error === "string" ? <Callout tone="red" icon={Info}>Outlook: {sp.calendar_error}</Callout> : null}
      {awaitingFeedback && i.feedback_due_at && isPast(i.feedback_due_at) ? (
        <Callout tone="red" icon={ClipboardPen}>Feedback was due {formatDateTime(i.feedback_due_at)}. Record it below so the next decision can be made.</Callout>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          {canAct && (awaitingFeedback || i.feedback_submitted_at) ? (
            <Card title={i.feedback_submitted_at ? "Feedback" : "Record feedback"} icon={ClipboardPen} subtitle="Structured scorecard. The hiring decision stays with people.">
              {i.feedback_submitted_at ? (
                <p className="mb-3 text-xs text-slate-500">
                  Recorded {formatDateTime(i.feedback_submitted_at)}
                  {i.feedback_author ? ` by ${i.feedback_author.full_name ?? i.feedback_author.email}` : ""}. You can update it.
                </p>
              ) : null}
              <FeedbackForm
                id={i.id}
                criteria={criteria.length ? criteria : DEFAULT_CRITERIA}
                existing={
                  i.feedback_submitted_at
                    ? { scorecard: i.scorecard?.criteria ?? [], overall: i.overall_rating, recommendation: i.recommendation, feedback: i.feedback }
                    : null
                }
              />
            </Card>
          ) : i.feedback_submitted_at ? (
            <Card title="Feedback" icon={ClipboardPen}>
              <p className="text-sm">
                {i.recommendation ? <Badge tone={RECOMMENDATIONS[i.recommendation]?.tone ?? "slate"}>{RECOMMENDATIONS[i.recommendation]?.label}</Badge> : null} {i.overall_rating ? `${i.overall_rating}/5` : ""}
              </p>
              <ul className="mt-3 space-y-1 text-sm">
                {(i.scorecard?.criteria ?? []).map((s) => (
                  <li key={s.criterion}>
                    <span className="font-medium">{s.criterion}</span>: {s.rating ?? "—"}/5{s.note ? `, ${s.note}` : ""}
                  </li>
                ))}
              </ul>
              {i.feedback ? <p className="mt-3 text-sm whitespace-pre-wrap text-slate-700">{i.feedback}</p> : null}
            </Card>
          ) : null}

          {canAct && i.status === "scheduled" ? (
            <Card title="Reschedule" icon={CalendarClock} subtitle={i.calendar_event_id ? "The Outlook event moves too, and Outlook tells everyone invited." : "Tell the candidate and panel the new time."}>
              <RescheduleForm id={i.id} date={start?.date ?? ""} time={start?.time ?? ""} duration={duration} />
            </Card>
          ) : null}
        </div>

        <div className="space-y-6 lg:col-span-2">
          <Card title="Details" icon={CalendarClock}>
            <DefinitionList
              items={[
                { label: "When", value: i.scheduled_start ? `${formatDateTime(i.scheduled_start)} IST · ${duration} min` : "Not set" },
                { label: "Format", value: MODE[i.mode ?? ""] ?? "—" },
                ...(i.meeting_link ? [{ label: "Link", value: <a href={i.meeting_link} className="link break-all" target="_blank" rel="noreferrer">{i.meeting_link}</a> }] : []),
                ...(i.location ? [{ label: "Venue", value: i.location }] : []),
                { label: "Interviewers", value: i.interviewers ?? "—" },
                { label: "Panel emails", value: i.participants.length ? i.participants.map((p) => p.email).join(", ") : "—" },
                { label: "Candidate", value: [c.email, c.phone].filter(Boolean).join(" · ") || "No contact details" },
                ...(i.status_reason ? [{ label: "Note", value: i.status_reason }] : []),
              ]}
            />
            <div className="mt-4 flex flex-wrap gap-2">
              {i.calendar_web_link ? (
                <a href={i.calendar_web_link} target="_blank" rel="noreferrer" className="btn-ghost px-2 py-1 text-sm">
                  <ExternalLink className="size-4" aria-hidden /> Open in Outlook
                </a>
              ) : null}
              {i.scheduled_start ? (
                <a href={`/interviews/${i.id}/ics`} className="btn-ghost px-2 py-1 text-sm">
                  <Download className="size-4" aria-hidden /> Calendar file (.ics)
                </a>
              ) : null}
            </div>
          </Card>

          {canAct && i.status === "scheduled" ? (
            <Card title="Outlook calendar" icon={CalendarPlus}>
              {i.calendar_event_id ? (
                <p className="text-sm text-slate-600">
                  On your calendar{i.invite_sent_at ? `; invitation sent ${formatDateTime(i.invite_sent_at)}` : "; no invitations sent"}.
                </p>
              ) : cfg?.canCalendar ? (
                <div className="space-y-2">
                  <form action={addToCalendar.bind(null, i.id, true)}>
                    {i.mode === "video" && !i.meeting_link ? (
                      <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" name="teams" /> Create a Teams link</label>
                    ) : null}
                    <SubmitButton className="btn-primary" pendingText="Sending…">Add and send invitation</SubmitButton>
                  </form>
                  <form action={addToCalendar.bind(null, i.id, false)}>
                    <SubmitButton className="btn-ghost" pendingText="Adding…">Add to my calendar only</SubmitButton>
                  </form>
                  <p className="text-xs text-slate-500">The invitation goes to {c.contact_opt_out ? "the panel only (candidate opted out)" : c.email ?? "the panel (no candidate email)"}{i.participants.length && !c.contact_opt_out ? " and the panel" : ""}.</p>
                </div>
              ) : (
                <p className="text-sm text-slate-600">{!cfg ? "Outlook is not connected." : 'Calendar access is off. The Owner can turn it on in Settings ("Allow sending and calendar").'} Use the calendar file instead.</p>
              )}
            </Card>
          ) : null}

          {canAct && i.status === "scheduled" ? (
            <Card title="Outcome" icon={CalendarCheck2}>
              <div className="flex flex-wrap gap-2">
                {passed ? (
                  <>
                    <form action={markCompleted.bind(null, i.id)}>
                      <SubmitButton className="btn-secondary" pendingText="…">It took place</SubmitButton>
                    </form>
                    <form action={markNoShow.bind(null, i.id)}>
                      <SubmitButton className="btn-ghost text-red-700" pendingText="…">Candidate didn&apos;t attend</SubmitButton>
                    </form>
                  </>
                ) : (
                  <p className="text-sm text-slate-500">After the interview, record the outcome and feedback here.</p>
                )}
              </div>
              <details className="mt-4">
                <summary className="cursor-pointer text-sm text-red-700">Cancel the interview</summary>
                <form action={cancelInterview.bind(null, i.id)} className="mt-2 space-y-2">
                  <Field label="Reason (sent with the Outlook cancellation)" htmlFor="c-reason">
                    <input id="c-reason" name="reason" className="input" placeholder="e.g. Position on hold" required />
                  </Field>
                  <SubmitButton className="btn-ghost text-red-700" pendingText="Cancelling…">Cancel interview</SubmitButton>
                </form>
              </details>
            </Card>
          ) : null}

          {canAct && !c.contact_opt_out ? (
            <Link href={`/follow-ups/${i.application.id}`} className="card flex items-center gap-3 p-4 text-sm transition hover:shadow-lift">
              <MessageSquare className="size-4 text-indigo-600" aria-hidden /> Message {c.full_name.split(" ")[0]} about this interview
            </Link>
          ) : null}
        </div>
      </div>
    </>
  );
}
