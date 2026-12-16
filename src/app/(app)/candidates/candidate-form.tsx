"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Field, FormMessage } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { ACCEPTED_UPLOAD_TYPES, CONSENT_STATUSES, RECORD_SOURCES, SALARY_UNITS, VALUE_SOURCES } from "@/lib/constants";
import type { FormState } from "@/lib/forms";
import type { Candidate } from "@/lib/types";
import { uploadCandidateDocument } from "@/lib/upload";
import { createCandidate } from "./actions";
import { parseDocument } from "./intelligence-actions";

type UpdateAction = (prev: FormState, fd: FormData) => Promise<FormState>;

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

function Options({ map }: { map: Record<string, string> }) {
  return (
    <>
      {Object.entries(map).map(([k, l]) => (
        <option key={k} value={k}>{l}</option>
      ))}
    </>
  );
}

function Fields({ c, jobs, defaultJobId }: { c?: Candidate; jobs?: { id: string; title: string }[]; defaultJobId?: string }) {
  const v = (k: keyof Candidate) => {
    const val = c?.[k];
    if (Array.isArray(val)) return val.join(", ");
    return (val ?? "") as string | number;
  };
  return (
    <>
      <Section title="Contact">
        <Field label="Full name *" htmlFor="full_name" className="sm:col-span-2">
          <input id="full_name" name="full_name" className="input" required defaultValue={v("full_name")} />
        </Field>
        <Field label="Email" htmlFor="email">
          <input id="email" name="email" type="email" className="input" defaultValue={v("email")} />
        </Field>
        <Field label="Phone" htmlFor="phone">
          <input id="phone" name="phone" className="input" defaultValue={v("phone")} placeholder="+91 …" />
        </Field>
        <Field label="Location" htmlFor="location">
          <input id="location" name="location" className="input" defaultValue={v("location")} />
        </Field>
        <Field label="Source" htmlFor="source">
          <select id="source" name="source" className="input" defaultValue={c?.source ?? "manual"}>
            <Options map={RECORD_SOURCES} />
          </select>
        </Field>
        <Field label="Source detail" htmlFor="source_detail" hint="e.g. referred by, portal name, email subject" className="sm:col-span-2">
          <input id="source_detail" name="source_detail" className="input" defaultValue={v("source_detail")} />
        </Field>
      </Section>

      <Section title="Experience and skills">
        <Field label="Current title" htmlFor="current_title">
          <input id="current_title" name="current_title" className="input" defaultValue={v("current_title")} />
        </Field>
        <Field label="Current employer" htmlFor="current_employer">
          <input id="current_employer" name="current_employer" className="input" defaultValue={v("current_employer")} />
        </Field>
        <Field label="Total experience (years)" htmlFor="total_experience_years">
          <input id="total_experience_years" name="total_experience_years" type="number" step="0.5" min={0} className="input" defaultValue={v("total_experience_years")} />
        </Field>
        <Field label="Education" htmlFor="education">
          <input id="education" name="education" className="input" defaultValue={v("education")} />
        </Field>
        <Field label="Skills" htmlFor="skills" hint="Separate with commas" className="sm:col-span-2">
          <input id="skills" name="skills" className="input" defaultValue={v("skills")} placeholder="GST, TDS, Tally" />
        </Field>
        <Field label="Department" htmlFor="department">
          <input id="department" name="department" className="input" defaultValue={v("department")} />
        </Field>
        <Field label="Job family" htmlFor="job_family">
          <input id="job_family" name="job_family" className="input" defaultValue={v("job_family")} />
        </Field>
      </Section>

      <Section title="Compensation and availability" description="Only fill these when provided. Say where each value came from; leave empty if unknown.">
        <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:grid-cols-4">
          <Field label="Current CTC" htmlFor="current_ctc">
            <input id="current_ctc" name="current_ctc" type="number" step="0.1" min={0} className="input" defaultValue={v("current_ctc")} />
          </Field>
          <Field label="Expected CTC" htmlFor="expected_ctc">
            <input id="expected_ctc" name="expected_ctc" type="number" step="0.1" min={0} className="input" defaultValue={v("expected_ctc")} />
          </Field>
          <Field label="Currency" htmlFor="ctc_currency">
            <input id="ctc_currency" name="ctc_currency" className="input uppercase" maxLength={3} defaultValue={c?.ctc_currency ?? "INR"} />
          </Field>
          <Field label="Unit" htmlFor="ctc_unit">
            <select id="ctc_unit" name="ctc_unit" className="input" defaultValue={c?.ctc_unit ?? "LPA"}>
              <Options map={SALARY_UNITS} />
            </select>
          </Field>
        </div>
        <Field label="CTC values came from" htmlFor="ctc_source">
          <select id="ctc_source" name="ctc_source" className="input" defaultValue={c?.ctc_source ?? "unknown"}>
            <Options map={VALUE_SOURCES} />
          </select>
        </Field>
        <div />
        <Field label="Notice period (days)" htmlFor="notice_period_days">
          <input id="notice_period_days" name="notice_period_days" type="number" min={0} className="input" defaultValue={v("notice_period_days")} />
        </Field>
        <Field label="Notice period came from" htmlFor="notice_source">
          <select id="notice_source" name="notice_source" className="input" defaultValue={c?.notice_source ?? "unknown"}>
            <Options map={VALUE_SOURCES} />
          </select>
        </Field>
        <Field label="Available from" htmlFor="available_from">
          <input id="available_from" name="available_from" type="date" className="input" defaultValue={v("available_from")} />
        </Field>
      </Section>

      <Section title="Consent and retention" description="Record the basis for keeping this profile. Profiles are not kept indefinitely by default (24 months).">
        <Field label="Consent" htmlFor="consent_status">
          <select id="consent_status" name="consent_status" className="input" defaultValue={c?.consent_status ?? "unknown"}>
            <Options map={CONSENT_STATUSES} />
          </select>
        </Field>
        <Field label="Keep until" htmlFor="retention_until" hint={c ? undefined : "Leave empty for the 24-month default"}>
          <input id="retention_until" name="retention_until" type="date" className="input" defaultValue={v("retention_until")} />
        </Field>
        <Field label="Legal basis / note" htmlFor="legal_basis" className="sm:col-span-2">
          <input id="legal_basis" name="legal_basis" className="input" defaultValue={v("legal_basis")} placeholder="e.g. Applied for vacancy; consented to talent pool" />
        </Field>
        <Field label="Recruiter notes" htmlFor="notes" className="sm:col-span-2">
          <textarea id="notes" name="notes" rows={3} className="input" defaultValue={v("notes")} />
        </Field>
      </Section>

      {jobs ? (
        <Section title="Resume and vacancy">
          <Field label="Resume" htmlFor="resume" hint="PDF, Word, RTF, text or image. Max 10 MB. Stored privately.">
            <input id="resume" name="resume" type="file" accept={ACCEPTED_UPLOAD_TYPES} className="input file:mr-3 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-sm" />
          </Field>
          <Field label="Add to vacancy (optional)" htmlFor="job_id">
            <select id="job_id" name="job_id" className="input" defaultValue={defaultJobId ?? ""}>
              <option value="">Talent pool only</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>{j.title}</option>
              ))}
            </select>
          </Field>
        </Section>
      ) : null}
    </>
  );
}

export function NewCandidateForm({ jobs, defaultJobId }: { jobs: { id: string; title: string }[]; defaultJobId?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const [status, setStatus] = useState<string>();
  const [duplicates, setDuplicates] = useState<{ id: string; full_name: string }[]>([]);

  async function submit(fd: FormData) {
    setError(undefined);
    const file = fd.get("resume");
    fd.delete("resume");
    if (duplicates.length) fd.set("confirm_duplicate", "yes");

    setStatus("Saving candidate…");
    const result = await createCandidate(fd);
    if (result.duplicates?.length) {
      setDuplicates(result.duplicates);
      setStatus(undefined);
      return;
    }
    if (!result.id) {
      setError(result.error ?? "Could not save the candidate.");
      setStatus(undefined);
      return;
    }

    let note = result.error;
    if (file instanceof File && file.size > 0) {
      setStatus("Uploading resume…");
      const up = await uploadCandidateDocument(result.id, file, { source: String(fd.get("source") ?? "manual") });
      if (up.error) note = `Candidate saved, but the resume was not stored: ${up.error}`;
      else if (up.id) {
        setStatus("Reading resume…");
        const parsed = await parseDocument(up.id).catch((e: Error) => ({ error: e.message, note: undefined }));
        if (parsed.error) note = `Candidate saved; the resume could not be read: ${parsed.error}`;
        else if (parsed.note) note = parsed.note;
      }
    }
    router.push(`/candidates/${result.id}${note ? `?notice=${encodeURIComponent(note)}` : ""}`);
  }

  return (
    <form
      action={(fd) => startTransition(() => submit(fd))}
      className="space-y-5"
    >
      <Fields jobs={jobs} defaultJobId={defaultJobId} />
      {duplicates.length ? (
        <div role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-medium">Possible duplicate: a candidate with the same email or phone already exists.</p>
          <ul className="mt-1 list-disc pl-5">
            {duplicates.map((d) => (
              <li key={d.id}>
                <Link href={`/candidates/${d.id}`} className="link" target="_blank">{d.full_name}</Link>
              </li>
            ))}
          </ul>
          <p className="mt-1">Open the existing profile, or save again to create a separate record anyway.</p>
        </div>
      ) : null}
      <FormMessage state={error ? { error } : undefined} />
      <button type="submit" className="btn-primary" disabled={pending}>
        {pending ? status ?? "Saving…" : duplicates.length ? "Save as a new candidate anyway" : "Save candidate"}
      </button>
    </form>
  );
}

export function EditCandidateForm({ action, candidate }: { action: UpdateAction; candidate: Candidate }) {
  const [state, formAction] = useActionState(action, undefined);
  return (
    <form action={formAction} className="space-y-5">
      <Fields c={candidate} />
      <FormMessage state={state} />
      <SubmitButton>Save changes</SubmitButton>
    </form>
  );
}
