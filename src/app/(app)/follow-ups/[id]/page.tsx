import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Ban, CalendarClock, History, MessageSquareReply, PenLine } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { requirePageRole } from "@/lib/auth";
import { outlookConfig } from "@/lib/outlook/signin";
import { Badge, Callout, Card, Field, PageHeader, StageBadge } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { COMM_SELECT, Timeline, type CommRow } from "@/components/timeline";
import { formatDate, formatDateTime } from "@/lib/format";
import type { PipelineStage } from "@/lib/constants";
import { Composer } from "../composer";
import { ReplyForm } from "../side-forms";
import { setNextFollowUp, setOptOut } from "../actions";

export const metadata: Metadata = { title: "Message candidate" };

type App = {
  id: string;
  stage: PipelineStage;
  last_contact_at: string | null;
  last_reply_at: string | null;
  next_follow_up_on: string | null;
  next_action: string | null;
  unanswered_count: number;
  candidate: { id: string; full_name: string; email: string | null; phone: string | null; contact_opt_out: boolean; opt_out_reason: string | null; opted_out_at: string | null };
  job: { id: string; title: string; location: string | null };
};

export default async function FollowUpPage({ params }: PageProps<"/follow-ups/[id]">) {
  const { id } = await params;
  const me = await requirePageRole("owner", "recruiter");
  const supabase = await createClient();
  const { data } = await supabase
    .from("applications")
    .select(
      "id, stage, last_contact_at, last_reply_at, next_follow_up_on, next_action, unanswered_count, candidate:candidates(id, full_name, email, phone, contact_opt_out, opt_out_reason, opted_out_at), job:jobs(id, title, location)",
    )
    .eq("id", id)
    .maybeSingle();
  const app = data as unknown as App | null;
  if (!app) notFound();
  const c = app.candidate;

  const [{ data: comms }, { data: templates }, { data: settings }, { data: interview }, cfg] = await Promise.all([
    supabase.from("communications").select(COMM_SELECT).eq("candidate_id", c.id).order("occurred_at", { ascending: false }).limit(50),
    supabase.from("message_templates").select("id, name, purpose, channel, subject, body").eq("is_active", true).order("name"),
    supabase.from("app_settings").select("company_name").maybeSingle(),
    supabase
      .from("interviews")
      .select("scheduled_start")
      .eq("application_id", id)
      .eq("status", "scheduled")
      .gte("scheduled_start", new Date().toISOString())
      .order("scheduled_start")
      .limit(1)
      .maybeSingle(),
    outlookConfig(supabase).catch(() => null),
  ]);

  const replied = app.last_reply_at && (!app.last_contact_at || app.last_reply_at > app.last_contact_at);
  const purpose = replied ? "reply" : interview ? "interview" : app.last_contact_at ? "follow_up" : "first_contact";
  const outlookNote = !cfg
    ? "Outlook is not connected, so send it yourself and log it."
    : !cfg.canSend
      ? 'Sending from Outlook is off. The Owner can turn it on in Settings ("Allow sending and calendar"). Until then, send it yourself and log it.'
      : null;

  return (
    <>
      <PageHeader
        back={{ href: "/follow-ups", label: "Follow-ups" }}
        eyebrow={app.job.title}
        title={c.full_name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StageBadge stage={app.stage} />
            {c.email ? <span>{c.email}</span> : null}
            {c.phone ? <span>· {c.phone}</span> : null}
            <Link href={`/candidates/${c.id}`} className="link">Profile</Link>
          </span>
        }
      />

      {c.contact_opt_out ? (
        <Callout tone="red" icon={Ban}>
          {c.full_name} opted out of contact{c.opted_out_at ? ` on ${formatDate(c.opted_out_at)}` : ""}{c.opt_out_reason ? ` (${c.opt_out_reason})` : ""}. Nothing can be sent or logged as sent until the opt-out is removed.
        </Callout>
      ) : app.unanswered_count >= 2 ? (
        <Callout tone="amber">
          {app.unanswered_count} messages without a reply. Rather than another message, call once if they look promising, or put the application on hold from the vacancy pipeline.
        </Callout>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          {!c.contact_opt_out ? (
            <Card title={replied ? "Reply" : "Write a message"} icon={PenLine} subtitle="Review before sending. Nothing goes out until you press Send.">
              <Composer
                applicationId={app.id}
                defaultPurpose={purpose}
                templates={templates ?? []}
                hasEmail={Boolean(c.email)}
                canSendOutlook={Boolean(cfg?.canSend)}
                outlookNote={outlookNote}
                values={{
                  first_name: c.full_name.split(" ")[0],
                  candidate_name: c.full_name,
                  job_title: app.job.title,
                  location: app.job.location,
                  company: settings?.company_name ?? null,
                  recruiter_name: me.full_name,
                  interview_time: interview?.scheduled_start ? `${formatDateTime(interview.scheduled_start)} IST` : null,
                }}
              />
            </Card>
          ) : null}
          <Card title="Conversation" icon={History} subtitle="Every channel, newest first">
            <Timeline rows={(comms ?? []) as unknown as CommRow[]} />
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <Card title="Next follow-up" icon={CalendarClock}>
            <form action={setNextFollowUp.bind(null, app.id)} className="space-y-3">
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <dt className="text-slate-500">Last contact</dt>
                <dd>{app.last_contact_at ? formatDateTime(app.last_contact_at) : "Not yet"}</dd>
                <dt className="text-slate-500">Last reply</dt>
                <dd>{app.last_reply_at ? formatDateTime(app.last_reply_at) : "None"}</dd>
                <dt className="text-slate-500">Without reply</dt>
                <dd>{app.unanswered_count}</dd>
              </dl>
              <Field label="Follow up on" htmlFor="next_follow_up_on">
                <input id="next_follow_up_on" name="next_follow_up_on" type="date" className="input" defaultValue={app.next_follow_up_on ?? ""} />
              </Field>
              <Field label="Next action" htmlFor="next_action">
                <input id="next_action" name="next_action" className="input" defaultValue={app.next_action ?? ""} placeholder="e.g. Confirm notice period" />
              </Field>
              <SubmitButton className="btn-secondary">Save</SubmitButton>
            </form>
          </Card>
          <Card title="They replied another way" icon={MessageSquareReply}>
            <ReplyForm applicationId={app.id} />
          </Card>
          <Card title="Contact preference" icon={Ban} actions={c.contact_opt_out ? <Badge tone="red">Opted out</Badge> : <Badge tone="green">Can be contacted</Badge>}>
            {c.contact_opt_out ? (
              <form action={setOptOut.bind(null, c.id, false)} className="space-y-2 text-sm">
                <p className="text-slate-600">Remove the opt-out only if the candidate asked to be contacted again.</p>
                <SubmitButton className="btn-ghost">Remove opt-out</SubmitButton>
              </form>
            ) : (
              <form action={setOptOut.bind(null, c.id, true)} className="space-y-2">
                <Field label="Reason" htmlFor="reason">
                  <input id="reason" name="reason" className="input" placeholder="e.g. Replied: not interested" />
                </Field>
                <SubmitButton className="btn-ghost text-red-700">Mark as opted out</SubmitButton>
              </form>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
