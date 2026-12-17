"use client";

import { useActionState } from "react";
import { Field, FormMessage } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { EMPLOYMENT_TYPES, JOB_STATUS_LABELS, SALARY_UNITS, WORK_ARRANGEMENTS } from "@/lib/constants";
import type { FormState } from "@/lib/forms";
import type { Job } from "@/lib/types";

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <fieldset className="card p-5">
      <legend className="sr-only">{title}</legend>
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      {description ? <p className="mt-0.5 text-xs text-slate-500">{description}</p> : null}
      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

export function JobForm({ action, job, submitLabel, children }: { action: Action; job?: Partial<Job>; submitLabel: string; children?: React.ReactNode }) {
  const [state, formAction] = useActionState(action, undefined);
  const v = (k: keyof Job) => (job?.[k] ?? "") as string | number;

  return (
    <form action={formAction} className="space-y-5">
      {children}
      <Section title="Role" description="Only enter facts you have. Leave a field empty rather than guessing.">
        <Field label="Job title *" htmlFor="title" className="sm:col-span-2">
          <input id="title" name="title" className="input" required defaultValue={v("title")} placeholder="e.g. Chartered Accountant" />
        </Field>
        <Field label="Department" htmlFor="department">
          <input id="department" name="department" className="input" defaultValue={v("department")} />
        </Field>
        <Field label="Hiring manager" htmlFor="hiring_manager">
          <input id="hiring_manager" name="hiring_manager" className="input" defaultValue={v("hiring_manager")} />
        </Field>
        <Field label="Number of openings" htmlFor="openings">
          <input id="openings" name="openings" type="number" min={1} className="input" defaultValue={v("openings") || 1} />
        </Field>
        <Field label="Status" htmlFor="status">
          <select id="status" name="status" className="input" defaultValue={job?.status ?? "draft"}>
            {Object.entries(JOB_STATUS_LABELS).map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </select>
        </Field>
      </Section>

      <Section title="Location and terms">
        <Field label="Location" htmlFor="location">
          <input id="location" name="location" className="input" defaultValue={v("location")} placeholder="e.g. Chennai" />
        </Field>
        <Field label="Work arrangement" htmlFor="work_arrangement">
          <select id="work_arrangement" name="work_arrangement" className="input" defaultValue={job?.work_arrangement ?? ""}>
            <option value="">Not specified</option>
            {Object.entries(WORK_ARRANGEMENTS).map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </select>
        </Field>
        <Field label="Employment type" htmlFor="employment_type">
          <select id="employment_type" name="employment_type" className="input" defaultValue={job?.employment_type ?? "full_time"}>
            {Object.entries(EMPLOYMENT_TYPES).map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </select>
        </Field>
        <Field label="Target joining date" htmlFor="target_joining_date">
          <input id="target_joining_date" name="target_joining_date" type="date" className="input" defaultValue={v("target_joining_date")} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Experience min (yrs)" htmlFor="experience_min">
            <input id="experience_min" name="experience_min" type="number" step="0.5" min={0} className="input" defaultValue={v("experience_min")} />
          </Field>
          <Field label="Experience max (yrs)" htmlFor="experience_max">
            <input id="experience_max" name="experience_max" type="number" step="0.5" min={0} className="input" defaultValue={v("experience_max")} />
          </Field>
        </div>
        <Field label="Notice period preference" htmlFor="notice_period_preference">
          <input id="notice_period_preference" name="notice_period_preference" className="input" defaultValue={v("notice_period_preference")} placeholder="e.g. Up to 30 days" />
        </Field>
        <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:grid-cols-4">
          <Field label="Salary min" htmlFor="salary_min">
            <input id="salary_min" name="salary_min" type="number" step="0.1" min={0} className="input" defaultValue={v("salary_min")} />
          </Field>
          <Field label="Salary max" htmlFor="salary_max">
            <input id="salary_max" name="salary_max" type="number" step="0.1" min={0} className="input" defaultValue={v("salary_max")} />
          </Field>
          <Field label="Currency" htmlFor="salary_currency">
            <input id="salary_currency" name="salary_currency" className="input uppercase" maxLength={3} defaultValue={job?.salary_currency ?? "INR"} />
          </Field>
          <Field label="Unit" htmlFor="salary_unit">
            <select id="salary_unit" name="salary_unit" className="input" defaultValue={job?.salary_unit ?? "LPA"}>
              {Object.entries(SALARY_UNITS).map(([k, l]) => (
                <option key={k} value={k}>{l}</option>
              ))}
            </select>
          </Field>
        </div>
      </Section>

      <Section title="Description and requirements" description="Write these yourself, or use “Advertise” on the vacancy to have AI draft the job description from the details above.">
        <Field label="Role summary" htmlFor="summary" className="sm:col-span-2">
          <textarea id="summary" name="summary" rows={3} className="input" defaultValue={v("summary")} />
        </Field>
        <Field label="Responsibilities" htmlFor="responsibilities" hint="One per line" className="sm:col-span-2">
          <textarea id="responsibilities" name="responsibilities" rows={4} className="input" defaultValue={v("responsibilities")} />
        </Field>
        <Field label="Mandatory requirements" htmlFor="mandatory_requirements" hint="Must-haves. One per line.">
          <textarea id="mandatory_requirements" name="mandatory_requirements" rows={4} className="input" defaultValue={v("mandatory_requirements")} />
        </Field>
        <Field label="Preferred skills" htmlFor="preferred_skills" hint="Nice-to-haves. One per line.">
          <textarea id="preferred_skills" name="preferred_skills" rows={4} className="input" defaultValue={v("preferred_skills")} />
        </Field>
        <Field label="Qualifications" htmlFor="qualifications" className="sm:col-span-2">
          <textarea id="qualifications" name="qualifications" rows={2} className="input" defaultValue={v("qualifications")} />
        </Field>
        <Field label="Screening questions" htmlFor="screening_questions">
          <textarea id="screening_questions" name="screening_questions" rows={3} className="input" defaultValue={v("screening_questions")} />
        </Field>
        <Field label="Interview criteria" htmlFor="interview_criteria">
          <textarea id="interview_criteria" name="interview_criteria" rows={3} className="input" defaultValue={v("interview_criteria")} />
        </Field>
      </Section>

      <FormMessage state={state} />
      <div className="flex gap-2">
        <SubmitButton>{submitLabel}</SubmitButton>
      </div>
    </form>
  );
}
