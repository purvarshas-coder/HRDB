"use client";

import { useActionState, useState, useTransition } from "react";
import { Send, Sparkles, NotebookPen } from "lucide-react";
import { Field, FormMessage } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { fillTemplate } from "@/lib/schedule";
import { draftFollowUp, sendFollowUp } from "./actions";

type Template = { id: string; name: string; purpose: string; channel: string; subject: string | null; body: string };
type Purpose = "first_contact" | "follow_up" | "interview" | "reply";

const PURPOSES: Record<Purpose, string> = {
  first_contact: "First contact",
  follow_up: "Follow-up",
  interview: "About the interview",
  reply: "Reply to their message",
};
const CHANNELS = { email: "Email", whatsapp: "WhatsApp", linkedin: "LinkedIn message", phone: "Phone call", sms: "SMS", in_person: "In person", other: "Other" } as const;

export function Composer({
  applicationId,
  defaultPurpose,
  templates,
  values,
  canSendOutlook,
  outlookNote,
  hasEmail,
}: {
  applicationId: string;
  defaultPurpose: Purpose;
  templates: Template[];
  values: Record<string, string | null>;
  canSendOutlook: boolean;
  outlookNote: string | null;
  hasEmail: boolean;
}) {
  const [purpose, setPurpose] = useState<Purpose>(defaultPurpose);
  const [channel, setChannel] = useState<keyof typeof CHANNELS>(hasEmail ? "email" : "whatsapp");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [note, setNote] = useState("");
  const [checks, setChecks] = useState<string[]>([]);
  const [aiError, setAiError] = useState<string | null>(null);
  const [drafting, startDraft] = useTransition();
  const [state, action] = useActionState(sendFollowUp.bind(null, applicationId), undefined);

  const applyTemplate = (id: string) => {
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    setSubject(fillTemplate(t.subject ?? "", values));
    setBody(fillTemplate(t.body, values));
    setChecks(/\{\{/.test(t.body + (t.subject ?? "")) ? ["Some {{placeholders}} had no value: fill them in."] : []);
  };

  const draft = () =>
    startDraft(async () => {
      setAiError(null);
      const aiChannel = channel === "whatsapp" || channel === "linkedin" || channel === "sms" ? channel : "email";
      const r = await draftFollowUp(applicationId, purpose, aiChannel, note);
      if (r.error) setAiError(r.error);
      else {
        setSubject(r.subject ?? "");
        setBody(r.body ?? "");
        setChecks(r.check ?? []);
      }
    });

  const sent = Boolean(state?.ok);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="What for" htmlFor="purpose">
          <select id="purpose" className="input" value={purpose} onChange={(e) => setPurpose(e.target.value as Purpose)}>
            {Object.entries(PURPOSES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label="Channel" htmlFor="channel-pick">
          <select id="channel-pick" className="input" value={channel} onChange={(e) => setChannel(e.target.value as keyof typeof CHANNELS)}>
            {Object.entries(CHANNELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label="Start from a template" htmlFor="template">
          <select id="template" className="input" defaultValue="" onChange={(e) => applyTemplate(e.target.value)}>
            <option value="">Choose…</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
      </div>

      <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3">
        <Field label="Or let AI draft it (optional note)" htmlFor="note" hint="For example: ask about notice period; mention the role is in Chennai.">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input id="note" className="input flex-1" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything to include" />
            <button type="button" onClick={draft} disabled={drafting} className="btn-secondary shrink-0">
              <Sparkles className="size-4" aria-hidden /> {drafting ? "Drafting…" : "Draft with AI"}
            </button>
          </div>
        </Field>
        {aiError ? <p className="mt-2 text-sm text-red-600">{aiError}</p> : null}
      </div>

      <form action={action} className="space-y-3">
        <input type="hidden" name="channel" value={channel} />
        {channel === "email" ? (
          <Field label="Subject" htmlFor="subject">
            <input id="subject" name="subject" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </Field>
        ) : (
          <input type="hidden" name="subject" value={subject} />
        )}
        <Field label={channel === "phone" || channel === "in_person" ? "What was said" : "Message"} htmlFor="body">
          <textarea id="body" name="body" rows={10} className="input font-[inherit]" value={body} onChange={(e) => setBody(e.target.value)} />
        </Field>
        {checks.length ? (
          <ul className="list-disc space-y-0.5 rounded-lg bg-amber-50 py-2 pr-3 pl-7 text-sm text-amber-900">
            {checks.map((c) => <li key={c}>{c}</li>)}
          </ul>
        ) : null}
        <FormMessage state={state} />
        {!sent ? (
          <div className="flex flex-wrap gap-2">
            {channel === "email" ? (
              canSendOutlook && hasEmail ? (
                <SubmitButtonNamed mode="outlook" className="btn-primary" pendingText="Sending…">
                  <Send className="size-4" aria-hidden /> Send from Outlook
                </SubmitButtonNamed>
              ) : (
                <p className="w-full text-xs text-slate-500">{!hasEmail ? "No email address on file." : outlookNote}</p>
              )
            ) : null}
            <SubmitButtonNamed mode="log" className={channel === "email" && canSendOutlook && hasEmail ? "btn-ghost" : "btn-primary"} pendingText="Saving…">
              <NotebookPen className="size-4" aria-hidden /> {channel === "phone" || channel === "in_person" ? "Log this conversation" : "I sent it myself: log it"}
            </SubmitButtonNamed>
          </div>
        ) : null}
      </form>
    </div>
  );
}

function SubmitButtonNamed({ mode, children, className, pendingText }: { mode: "outlook" | "log"; children: React.ReactNode; className: string; pendingText: string }) {
  return (
    <SubmitButton className={className} pendingText={pendingText} name="mode" value={mode}>
      {children}
    </SubmitButton>
  );
}
