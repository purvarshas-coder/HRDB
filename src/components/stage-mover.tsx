"use client";

import { useActionState, useState } from "react";
import { moveApplication } from "@/app/(app)/jobs/actions";
import { PIPELINE_STAGES, REASON_STAGES, STAGE_LABELS, type PipelineStage } from "@/lib/constants";
import { SubmitButton } from "./submit-button";

type Props = { applicationId: string; stage: PipelineStage };

/** Remounts when the stage changes so the picker always shows the saved stage. */
export function StageMover(props: Props) {
  return <StageMoverForm key={props.stage} {...props} />;
}

function StageMoverForm({ applicationId, stage }: Props) {
  const [state, action] = useActionState(moveApplication, undefined);
  const [next, setNext] = useState<PipelineStage>(stage);
  const needsReason = REASON_STAGES.includes(next);

  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="application_id" value={applicationId} />
      <div className="flex gap-2">
        <label className="sr-only" htmlFor={`stage-${applicationId}`}>Move to stage</label>
        <select
          id={`stage-${applicationId}`}
          name="stage"
          className="input py-1.5 text-xs"
          defaultValue={stage}
          onChange={(e) => setNext(e.target.value as PipelineStage)}
        >
          {PIPELINE_STAGES.map((s) => (
            <option key={s} value={s}>{STAGE_LABELS[s]}</option>
          ))}
        </select>
        <SubmitButton className="btn-secondary px-2.5 py-1.5 text-xs" pendingText="…">
          Move
        </SubmitButton>
      </div>
      {needsReason ? (
        <input name="reason" className="input py-1.5 text-xs" placeholder="Reason (required)" required />
      ) : null}
      {state?.error ? <p className="text-xs text-red-600">{state.error}</p> : null}
    </form>
  );
}
