"use client";

import { useActionState } from "react";
import { Field, FormMessage } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { saveTemplate } from "../actions";

type T = { id: string; name: string; purpose: string; channel: string; subject: string | null; body: string };

export function TemplateForm({ template }: { template?: T }) {
  const [state, action] = useActionState(saveTemplate.bind(null, template?.id ?? null), undefined);
  const k = template?.id ?? "new";
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Name" htmlFor={`name-${k}`}>
          <input id={`name-${k}`} name="name" className="input" defaultValue={template?.name} required />
        </Field>
        <Field label="Used for" htmlFor={`purpose-${k}`}>
          <select id={`purpose-${k}`} name="purpose" className="input" defaultValue={template?.purpose ?? "follow_up"}>
            <option value="first_contact">First contact</option>
            <option value="follow_up">Follow-up</option>
            <option value="interview">Interview</option>
            <option value="other">Other</option>
          </select>
        </Field>
        <Field label="Channel" htmlFor={`channel-${k}`}>
          <select id={`channel-${k}`} name="channel" className="input" defaultValue={template?.channel ?? "email"}>
            <option value="email">Email</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="linkedin">LinkedIn</option>
            <option value="sms">SMS</option>
          </select>
        </Field>
      </div>
      <Field label="Subject (email)" htmlFor={`subject-${k}`}>
        <input id={`subject-${k}`} name="subject" className="input" defaultValue={template?.subject ?? ""} />
      </Field>
      <Field label="Message" htmlFor={`body-${k}`} hint="Placeholders: {{first_name}} {{candidate_name}} {{job_title}} {{location}} {{company}} {{recruiter_name}} {{interview_time}}">
        <textarea id={`body-${k}`} name="body" rows={7} className="input" defaultValue={template?.body} required />
      </Field>
      <FormMessage state={state} />
      <SubmitButton className={template ? "btn-secondary" : "btn-primary"}>{template ? "Save" : "Add template"}</SubmitButton>
    </form>
  );
}
