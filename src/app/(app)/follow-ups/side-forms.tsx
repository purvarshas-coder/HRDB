"use client";

import { useActionState } from "react";
import { Field, FormMessage } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { logReply } from "./actions";

export function ReplyForm({ applicationId }: { applicationId: string }) {
  const [state, action] = useActionState(logReply.bind(null, applicationId), undefined);
  return (
    <form action={action} className="space-y-3">
      <Field label="How they replied" htmlFor="reply-channel">
        <select id="reply-channel" name="channel" className="input" defaultValue="phone">
          <option value="phone">Phone call</option>
          <option value="whatsapp">WhatsApp</option>
          <option value="linkedin">LinkedIn</option>
          <option value="email">Email (not in the connected mailbox)</option>
          <option value="sms">SMS</option>
          <option value="in_person">In person</option>
        </select>
      </Field>
      <Field label="What they said" htmlFor="summary">
        <textarea id="summary" name="summary" rows={3} className="input" placeholder="e.g. Interested; notice period 30 days; free Tuesday afternoon" />
      </Field>
      <FormMessage state={state} />
      <SubmitButton className="btn-secondary">Record reply</SubmitButton>
    </form>
  );
}
