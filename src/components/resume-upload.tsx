"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ACCEPTED_UPLOAD_TYPES } from "@/lib/constants";
import { uploadCandidateDocument } from "@/lib/upload";

export function ResumeUpload({ candidateId }: { candidateId: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ error?: string; ok?: string }>();
  const [kind, setKind] = useState("resume");

  function upload() {
    const file = inputRef.current?.files?.[0];
    if (!file) {
      setMessage({ error: "Choose a file first." });
      return;
    }
    startTransition(async () => {
      setMessage(undefined);
      const res = await uploadCandidateDocument(candidateId, file, { kind });
      if (res.error) setMessage({ error: res.error });
      else {
        setMessage({ ok: `${file.name} uploaded.` });
        if (inputRef.current) inputRef.current.value = "";
        router.refresh();
      }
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
          className="input min-w-0 flex-1 file:mr-3 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-sm"
        />
        <button type="button" onClick={upload} className="btn-secondary" disabled={pending}>
          {pending ? "Uploading…" : "Upload"}
        </button>
      </div>
      <p className="text-xs text-slate-500">Max 10 MB. A new file of the same type becomes the next version; earlier versions are kept.</p>
      {message?.error ? <p className="text-sm text-red-600">{message.error}</p> : null}
      {message?.ok ? <p className="text-sm text-emerald-700">{message.ok}</p> : null}
    </div>
  );
}
