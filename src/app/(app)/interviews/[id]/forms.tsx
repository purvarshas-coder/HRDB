"use client";

import { useActionState } from "react";
import { Field, FormMessage } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { rescheduleInterview, submitFeedback } from "../actions";

export function RescheduleForm({ id, date, time, duration }: { id: string; date: string; time: string; duration: number }) {
  const [state, action] = useActionState(rescheduleInterview.bind(null, id), undefined);
  return (
    <form action={action} className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="New date" htmlFor="r-date">
          <input id="r-date" name="date" type="date" className="input" defaultValue={date} required />
        </Field>
        <Field label="Start" htmlFor="r-time">
          <input id="r-time" name="time" type="time" className="input" defaultValue={time} required step={900} />
        </Field>
        <Field label="Length" htmlFor="r-duration" className="col-span-2 sm:col-span-1">
          <select id="r-duration" name="duration" className="input" defaultValue={String(duration)}>
            {[30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} min</option>)}
          </select>
        </Field>
      </div>
      <Field label="Reason (optional)" htmlFor="r-reason">
        <input id="r-reason" name="reason" className="input" placeholder="e.g. Candidate asked for a later slot" />
      </Field>
      <FormMessage state={state} />
      <SubmitButton className="btn-secondary" pendingText="Moving…">Reschedule</SubmitButton>
    </form>
  );
}

type Crit = { criterion: string; rating: number | null; note: string | null };

export function FeedbackForm({
  id,
  criteria,
  existing,
}: {
  id: string;
  criteria: string[];
  existing: { scorecard: Crit[]; overall: number | null; recommendation: string | null; feedback: string | null } | null;
}) {
  const [state, action] = useActionState(submitFeedback.bind(null, id), undefined);
  const rows: Crit[] = existing?.scorecard.length ? existing.scorecard : criteria.map((c) => ({ criterion: c, rating: null, note: null }));
  return (
    <form action={action} className="space-y-4">
      <div className="space-y-3">
        {rows.map((c, n) => (
          <fieldset key={n} className="rounded-xl border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-800">{c.criterion}</legend>
            <input type="hidden" name={`crit_${n}_name`} value={c.criterion} />
            <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label={`${c.criterion} rating`}>
              {[1, 2, 3, 4, 5].map((r) => (
                <label key={r} className="cursor-pointer">
                  <input type="radio" name={`crit_${n}_rating`} value={r} defaultChecked={c.rating === r} className="peer sr-only" />
                  <span className="flex size-9 items-center justify-center rounded-lg border border-slate-200 text-sm font-medium text-slate-600 peer-checked:border-indigo-500 peer-checked:bg-indigo-600 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-400">
                    {r}
                  </span>
                </label>
              ))}
              <span className="ml-1 text-xs text-slate-500">1 weak · 5 excellent</span>
            </div>
            <label className="sr-only" htmlFor={`crit_${n}_note`}>Evidence for {c.criterion}</label>
            <input id={`crit_${n}_note`} name={`crit_${n}_note`} className="input mt-2 text-sm" placeholder="Evidence: what they said or did" defaultValue={c.note ?? ""} />
          </fieldset>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Overall rating *" htmlFor="overall_rating">
          <select id="overall_rating" name="overall_rating" className="input" defaultValue={existing?.overall ? String(existing.overall) : ""} required>
            <option value="">Choose…</option>
            <option value="5">5 · Excellent</option>
            <option value="4">4 · Good</option>
            <option value="3">3 · Mixed</option>
            <option value="2">2 · Weak</option>
            <option value="1">1 · Poor</option>
          </select>
        </Field>
        <Field label="Recommendation *" htmlFor="recommendation">
          <select id="recommendation" name="recommendation" className="input" defaultValue={existing?.recommendation ?? ""} required>
            <option value="">Choose…</option>
            <option value="strong_yes">Strong yes</option>
            <option value="yes">Yes</option>
            <option value="undecided">Undecided</option>
            <option value="no">No</option>
            <option value="strong_no">Strong no</option>
          </select>
        </Field>
      </div>
      <Field label="Summary" htmlFor="feedback" hint="Stick to job-related evidence. Don't note age, family, religion, caste, health or appearance.">
        <textarea id="feedback" name="feedback" rows={4} className="input" defaultValue={existing?.feedback ?? ""} />
      </Field>
      <FormMessage state={state} />
      <SubmitButton pendingText="Saving…">{existing ? "Update feedback" : "Save feedback"}</SubmitButton>
    </form>
  );
}
