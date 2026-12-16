"use client";

import { useActionState } from "react";
import { addApplication } from "@/app/(app)/jobs/actions";
import { RECORD_SOURCES } from "@/lib/constants";
import { FormMessage } from "./ui";
import { SubmitButton } from "./submit-button";

type Option = { id: string; label: string };

/** Add a candidate to a vacancy. Fix one side (job or candidate) and pick the other. */
export function AddToPipeline({
  jobId,
  candidateId,
  options,
  pickLabel,
}: {
  jobId?: string;
  candidateId?: string;
  options: Option[];
  pickLabel: string;
}) {
  const [state, action] = useActionState(addApplication, undefined);
  const pickName = jobId ? "candidate_id" : "job_id";

  if (options.length === 0) {
    return <p className="text-sm text-slate-500">Nothing available to add.</p>;
  }

  return (
    <form action={action} className="space-y-3">
      {jobId ? <input type="hidden" name="job_id" value={jobId} /> : null}
      {candidateId ? <input type="hidden" name="candidate_id" value={candidateId} /> : null}
      <div>
        <label htmlFor={`pick-${pickName}`} className="label">{pickLabel}</label>
        <select id={`pick-${pickName}`} name={pickName} className="input" required defaultValue="">
          <option value="" disabled>Choose…</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>{o.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="pipeline-source" className="label">Source</label>
        <select id="pipeline-source" name="source" className="input" defaultValue="manual">
          {Object.entries(RECORD_SOURCES).map(([k, l]) => (
            <option key={k} value={k}>{l}</option>
          ))}
        </select>
      </div>
      <FormMessage state={state} />
      <SubmitButton className="btn-secondary" pendingText="Adding…">Add to pipeline</SubmitButton>
    </form>
  );
}
