"use client";

import { useActionState } from "react";
import { Field, FormMessage } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { updateWorkspaceSettings } from "./actions";

export function WorkspaceForm({
  companyName,
  intro,
  freePreapproved,
  followUpDays,
  feedbackHours,
}: {
  companyName: string;
  intro: string;
  freePreapproved: boolean;
  followUpDays: number;
  feedbackHours: number;
}) {
  const [state, action] = useActionState(updateWorkspaceSettings, undefined);
  return (
    <form action={action} className="space-y-3">
      <Field label="Company name" htmlFor="company_name" hint="Shown on the careers page and given to AI when writing posts. Leave empty to keep posts unbranded.">
        <input id="company_name" name="company_name" className="input" defaultValue={companyName} maxLength={120} />
      </Field>
      <Field label="Careers page introduction" htmlFor="careers_intro">
        <textarea id="careers_intro" name="careers_intro" rows={2} className="input" defaultValue={intro} maxLength={600} />
      </Field>
      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" name="free_posts_preapproved" defaultChecked={freePreapproved} className="mt-1" />
        <span>
          <span className="font-medium">Pre-approve free job posts.</span> Recruiters may publish free posts (careers page, free listings) without asking each time.
          Paid listings and promotions always need an approval.
        </span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Follow up after (days without a reply)" htmlFor="follow_up_after_days">
          <input id="follow_up_after_days" name="follow_up_after_days" type="number" min={1} max={30} className="input" defaultValue={followUpDays} />
        </Field>
        <Field label="Interview feedback due within (hours)" htmlFor="feedback_due_hours">
          <input id="feedback_due_hours" name="feedback_due_hours" type="number" min={1} max={168} className="input" defaultValue={feedbackHours} />
        </Field>
      </div>
      <FormMessage state={state} />
      <SubmitButton>Save</SubmitButton>
    </form>
  );
}
