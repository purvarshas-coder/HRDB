"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ACCEPTED_UPLOAD_TYPES } from "@/lib/constants";
import { uploadCandidateDocument } from "@/lib/upload";
import { parseDocument } from "@/app/(app)/candidates/intelligence-actions";

export function ResumeUpload({ candidateId }: { candidateId: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ error?: string; ok?: string }>();
  const [kind, setKind] = useState("resume");
  const [step, setStep] = useState<string>();

  function upload() {
    const file = inputRef.current?.files?.[0];
    if (!file) {
      setMessage({ error: "Choose a file first." });
      return;
    }
    startTransition(async () => {
      setMessage(undefined);
      setStep("Uploading…");
      const res = await uploadCandidateDocument(candidateId, file, { kind });
      if (res.error || !res.id) {
        setMessage({ error: res.error ?? "Upload failed." });
        setStep(undefined);
        return;
      }
      if (inputRef.current) inputRef.current.value = "";
      if (kind === "resume") {
        setStep("Reading resume…");
        router.refresh();
        const parsed = await parseDocument(res.id).catch((e: Error) => ({ error: e.message, note: undefined }));
        setMessage(
          parsed.error
            ? { error: `${file.name} uploaded, but it could not be read: ${parsed.error}` }
            : { ok: `${file.name} uploaded and read.${parsed.note ? ` ${parsed.note}` : ""}` },
        );
      } else {
        setMessage({ ok: `${file.name} uploaded.` });
      }
      setStep(undefined);
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <label htmlFor="doc-kind" className="sr-only">Document type</label>
        <select id="doc-kind" value={kind} onChange={(e) => setKind(e.target.value)} className="input w-36">
          <option value="resume">Resume</option>
          <option value="cover_letter">Cover letter</option>
          <option value="other">Other</option>
        </select>
        <label htmlFor="doc-file" className="sr-only">File</label>
        <input
          ref={inputRef}
          id="doc-file"
          type="file"
          accept={ACCEPTED_UPLOAD_TYPES}
          className="input min-w-0 flex-1 basis-full sm:basis-0 file:mr-3 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-sm"
        />
        <button type="button" onClick={upload} className="btn-secondary" disabled={pending}>
          {pending ? step ?? "Uploading…" : "Upload"}
        </button>
      </div>
      <p className="text-xs text-slate-500">Max 10 MB. A new file of the same type becomes the next version; earlier versions are kept. Resumes are read automatically to fill empty profile fields.</p>
      {message?.error ? <p className="text-sm text-red-600">{message.error}</p> : null}
      {message?.ok ? <p className="text-sm text-emerald-700">{message.ok}</p> : null}
    </div>
  );
}
