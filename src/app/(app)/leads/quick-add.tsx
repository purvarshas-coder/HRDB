"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Upload, UserPlus } from "lucide-react";
import { ACCEPTED_UPLOAD_TYPES, MAX_UPLOAD_BYTES } from "@/lib/constants";
import { uploadCandidateDocument } from "@/lib/upload";
import { finishQuickAdd, quickAddLead, type QuickAddResult } from "./quick-add-actions";

const SOURCES = [
  ["linkedin", "LinkedIn message"],
  ["whatsapp", "WhatsApp message"],
  ["referral", "Referral"],
  ["manual", "Other / by hand"],
] as const;

/**
 * Manual quick add. LinkedIn does not let apps read messages, so a recruiter
 * pastes the DM (or drops the resume the person sent) and the lead is filed
 * under the right source, with the candidate pulled out and the vacancy linked.
 */
export function QuickAdd({ jobs, aiOn, defaultSource = "linkedin" }: { jobs: { id: string; title: string; reference_code: string }[]; aiOn: boolean; defaultSource?: string }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [step, setStep] = useState<string>();
  const [fileName, setFileName] = useState<string>();
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<QuickAddResult & { name?: string }>();

  function run(fd: FormData) {
    const file = fileRef.current?.files?.[0];
    const message = String(fd.get("message") ?? "").trim();
    if (!message && !file) return setError("Paste the message or choose a resume file.");
    if (file && file.size > MAX_UPLOAD_BYTES) return setError("The file is larger than 10 MB.");
    start(async () => {
      setError(undefined);
      setDone(undefined);
      setStep(message ? "Reading the message…" : "Creating the profile…");
      if (file) fd.set("file_name", file.name);
      const r = await quickAddLead(fd);
      if (r.error || !r.leadId || !r.candidateId) {
        setStep(undefined);
        return setError(r.error ?? "Could not add the lead.");
      }
      let final = r;
      if (file) {
        setStep("Uploading the resume…");
        const up = await uploadCandidateDocument(r.candidateId, file, { kind: "resume", source: String(fd.get("source") ?? "manual") });
        setStep("Reading the resume…");
        const f = await finishQuickAdd(r.leadId, up.id ?? null, up.error).catch((e: Error) => ({ error: e.message }) as QuickAddResult);
        final = { ...r, note: [f.error, f.note].filter(Boolean).join(" ") || r.note };
      }
      setDone(final);
      setStep(undefined);
      setFileName(undefined);
      formRef.current?.reset();
      router.refresh();
    });
  }

  return (
    <form ref={formRef} action={run} className="space-y-3">
      <p className="text-sm text-slate-600">
        LinkedIn doesn&apos;t let apps read your messages, so paste the conversation here (or drop the resume they sent).{" "}
        {aiOn ? "The candidate's details are pulled out and the right vacancy is linked when the message makes it clear." : "AI is off, so only email and phone are read; fill in the rest on the profile."}
      </p>
      <div>
        <label htmlFor="qa-message" className="label">Message</label>
        <textarea
          id="qa-message"
          name="message"
          rows={5}
          maxLength={20000}
          className="input font-mono text-xs"
          placeholder={"Paste the LinkedIn DM, e.g.\nArun Kumar · Service Engineer at XYZ Motors\nHi, I saw your post for Field Service Engineer (J-7KQ4M) in Chennai. I have 4 years in EV servicing. Resume attached. arun.k@example.com, 98400 12345"}
        />
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <div>
          <label htmlFor="qa-file" className="label">Resume (optional)</label>
          <label htmlFor="qa-file" className="input flex cursor-pointer items-center gap-2 text-slate-600">
            <Upload className="size-4 shrink-0" aria-hidden />
            <span className="truncate">{fileName ?? "PDF, Word or image"}</span>
          </label>
          <input ref={fileRef} id="qa-file" type="file" accept={ACCEPTED_UPLOAD_TYPES} className="sr-only" onChange={(e) => setFileName(e.target.files?.[0]?.name)} />
        </div>
        <div>
          <label htmlFor="qa-source" className="label">Came from</label>
          <select id="qa-source" name="source" className="input" defaultValue={defaultSource}>
            {SOURCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="qa-job" className="label">Vacancy</label>
          <select id="qa-job" name="job_id" className="input" defaultValue="">
            <option value="">{aiOn ? "Work it out from the message" : "Match from the message"}</option>
            {jobs.map((j) => <option key={j.id} value={j.id}>{j.title} ({j.reference_code})</option>)}
          </select>
        </div>
      </div>
      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
      {done ? (
        <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          Added.{" "}
          <Link href={`/candidates/${done.candidateId}`} className="link">Open the profile</Link>
          {done.jobTitle ? ` · linked to ${done.jobTitle}` : " · not linked to a vacancy yet"}
          {done.jobReason && done.jobTitle ? ` (${done.jobReason})` : ""}.
          {done.note ? <span className="block text-xs text-emerald-800">{done.note}</span> : null}
        </p>
      ) : null}
      <button type="submit" className="btn-primary" disabled={pending}>
        <UserPlus className="size-4" aria-hidden /> {pending ? step ?? "Working…" : "Add lead"}
      </button>
    </form>
  );
}
