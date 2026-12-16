"use client";

import { useActionState } from "react";
import { Field, FormMessage } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { TASK_PRIORITIES } from "@/lib/constants";
import { createTask } from "./actions";

type Opt = { id: string; label: string };

export function TaskForm({
  jobs,
  candidates,
  people,
  me,
  defaultJob,
  defaultCandidate,
}: {
  jobs: Opt[];
  candidates: Opt[];
  people: Opt[];
  me: string;
  defaultJob?: string;
  defaultCandidate?: string;
}) {
  const [state, action] = useActionState(createTask, undefined);
  return (
    <form action={action} className="space-y-3">
      <Field label="Task *" htmlFor="title">
        <input id="title" name="title" className="input" required placeholder="e.g. Call candidate about notice period" />
      </Field>
      <Field label="Why it exists" htmlFor="reason">
        <input id="reason" name="reason" className="input" placeholder="Context for whoever picks it up" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Priority" htmlFor="priority">
          <select id="priority" name="priority" className="input" defaultValue="medium">
            {Object.entries(TASK_PRIORITIES).map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </select>
        </Field>
        <Field label="Due" htmlFor="due_date">
          <input id="due_date" name="due_date" type="date" className="input" />
        </Field>
      </div>
      <Field label="Owner" htmlFor="owner_id">
        <select id="owner_id" name="owner_id" className="input" defaultValue={me}>
          <option value="">Unassigned</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
        </select>
      </Field>
      <Field label="Vacancy" htmlFor="job_id">
        <select id="job_id" name="job_id" className="input" defaultValue={defaultJob ?? ""}>
          <option value="">None</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>{j.label}</option>
          ))}
        </select>
      </Field>
      <Field label="Candidate" htmlFor="candidate_id" hint="Link at least a vacancy or a candidate.">
        <select id="candidate_id" name="candidate_id" className="input" defaultValue={defaultCandidate ?? ""}>
          <option value="">None</option>
          {candidates.map((c) => (
            <option key={c.id} value={c.id}>{c.label}</option>
          ))}
        </select>
      </Field>
      <FormMessage state={state} />
      <SubmitButton>Add task</SubmitButton>
    </form>
  );
}
