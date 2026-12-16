"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ACCEPTED_UPLOAD_TYPES, RECORD_SOURCES } from "@/lib/constants";
import { uploadCandidateDocument } from "@/lib/upload";
import { createCandidateFromResume, parseDocument } from "@/app/(app)/candidates/intelligence-actions";

/** Fastest intake: drop a resume, the profile is filled from it, then review. */
export function AddFromResume({ jobs, defaultJobId, aiOn }: { jobs: { id: string; title: string }[]; defaultJobId?: string; aiOn: boolean }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [step, setStep] = useState<string>();
  const [error, setError] = useState<string>();

  function run(fd: FormData) {
    const file = fileRef.current?.files?.[0];
    if (!file) return setError("Choose a resume file first.");
    start(async () => {
      setError(undefined);
      setStep("Creating profile…");
      fd.set("file_name", file.name);
      const created = await createCandidateFromResume(fd);
      if (!created.id) {
        setError(created.error ?? "Could not create the profile.");
        return setStep(undefined);
      }
      setStep("Uploading…");
      const up = await uploadCandidateDocument(created.id, file, { source: String(fd.get("source") ?? "manual") });
      let note: string | undefined;
      if (up.error || !up.id) note = `The resume was not stored: ${up.error}. Fill in the profile by hand.`;
      else {
        setStep("Reading resume…");
        const parsed = await parseDocument(up.id).catch((e: Error) => ({ error: e.message, note: undefined }));
        note = parsed.error ? `The resume could not be read: ${parsed.error}` : (parsed.note ?? "Profile filled from the resume. Check the values and their source labels.");
      }
      router.push(`/candidates/${created.id}?notice=${encodeURIComponent(note)}`);
    });
  }

  return (
    <form action={run} className="card mb-6 space-y-3 p-4">
      <div>
        <h2 className="text-sm font-semibold text-slate-900">Add from a resume</h2>
        <p className="text-sm text-slate-600">
          {aiOn
            ? "Upload the resume and the profile is filled in from it. Every value is labelled with where it came from, and you can correct anything."
            : "AI reading is off, so only contact details and the text are read from the resume. Use the full form below to fill in the rest."}
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        <div className="md:col-span-2">
          <label htmlFor="quick-file" className="label">Resume file</label>
          <input ref={fileRef} id="quick-file" type="file" accept={ACCEPTED_UPLOAD_TYPES} className="input file:mr-3 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-sm" />
        </div>
        <div>
          <label htmlFor="quick-source" className="label">Source</label>
          <select id="quick-source" name="source" className="input" defaultValue="manual">
            {Object.entries(RECORD_SOURCES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="quick-job" className="label">Vacancy (optional)</label>
          <select id="quick-job" name="job_id" className="input" defaultValue={defaultJobId ?? ""}>
            <option value="">Talent pool only</option>
            {jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
          </select>
        </div>
      </div>
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      <button type="submit" className="btn-primary" disabled={pending}>{pending ? step ?? "Working…" : "Add from resume"}</button>
    </form>
  );
}
