"use client";

import { useActionState } from "react";
import { Field, FormMessage } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { logCommunication } from "./actions";

type Opt = { id: string; label: string };

export function LogForm({ candidates, jobs, defaultCandidate }: { candidates: Opt[]; jobs: Opt[]; defaultCandidate?: string }) {
  const [state, action] = useActionState(logCommunication, undefined);
  return (
    <form action={action} className="space-y-3">
      <Field label="Candidate *" htmlFor="candidate_id">
        <select id="candidate_id" name="candidate_id" className="input" defaultValue={defaultCandidate ?? ""} required>
          <option value="">Choose…</option>
          {candidates.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </Field>
      <Field label="Vacancy" htmlFor="job_id">
        <select id="job_id" name="job_id" className="input" defaultValue="">
          <option value="">Not about a specific vacancy</option>
          {jobs.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Channel" htmlFor="channel">
          <select id="channel" name="channel" className="input" defaultValue="phone">
            <option value="phone">Phone</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="linkedin">LinkedIn</option>
            <option value="email">Email</option>
            <option value="sms">SMS</option>
            <option value="in_person">In person</option>
            <option value="other">Other</option>
          </select>
        </Field>
        <Field label="Direction" htmlFor="direction">
          <select id="direction" name="direction" className="input" defaultValue="outbound">
            <option value="outbound">We contacted them</option>
            <option value="inbound">They contacted us</option>
          </select>
        </Field>
        <Field label="Date (IST)" htmlFor="date">
          <input id="date" name="date" type="date" className="input" />
        </Field>
        <Field label="Time" htmlFor="time">
          <input id="time" name="time" type="time" className="input" />
        </Field>
      </div>
      <Field label="Subject" htmlFor="subject">
        <input id="subject" name="subject" className="input" />
      </Field>
      <Field label="What was said *" htmlFor="body">
        <textarea id="body" name="body" rows={3} className="input" required />
      </Field>
      <FormMessage state={state} />
      <SubmitButton>Log it</SubmitButton>
    </form>
  );
}
