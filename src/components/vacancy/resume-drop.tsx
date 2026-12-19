"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck, FileUp, Inbox, LoaderCircle, TriangleExclamationPoint } from "lucide-react";
import { ACCEPTED_UPLOAD_TYPES } from "@/lib/constants";
import { uploadCandidateDocument } from "@/lib/upload";
import { createCandidateFromResume, parseDocument } from "@/app/(app)/candidates/intelligence-actions";
import { readWaitingApplications } from "@/app/(app)/jobs/vacancy-actions";

type Row = { name: string; state: "waiting" | "working" | "done" | "error"; step?: string; candidateId?: string; message?: string };

/**
 * Upload one or more resumes straight into this vacancy: each becomes a candidate
 * in the Talent Database, is read by AI, and is added to this pipeline.
 */
export function VacancyResumeDrop({ jobId, aiOn, waiting }: { jobId: string; aiOn: boolean; waiting: number }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string>();
  const [readNote, setReadNote] = useState<string>();

  const patch = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));

  function upload() {
    const files = Array.from(fileRef.current?.files ?? []);
    if (!files.length) return setError("Choose one or more resume files first.");
    setError(undefined);
    setRows(files.map((f) => ({ name: f.name, state: "waiting" })));
    start(async () => {
      for (const [i, file] of files.entries()) {
        patch(i, { state: "working", step: "Creating profile…" });
        const fd = new FormData();
        fd.set("file_name", file.name);
        fd.set("source", "manual");
        fd.set("job_id", jobId);
        const created = await createCandidateFromResume(fd).catch((e: Error) => ({ error: e.message, id: undefined }));
        if (!created.id) {
          patch(i, { state: "error", message: created.error ?? "Could not create the profile." });
          continue;
        }
        patch(i, { step: "Uploading…", candidateId: created.id });
        const up = await uploadCandidateDocument(created.id, file, { source: "manual" });
        if (up.error || !up.id) {
          patch(i, { state: "error", message: `Not stored: ${up.error}` });
          continue;
        }
        patch(i, { step: aiOn ? "AI is reading the resume…" : "Reading the resume…" });
        const parsed = await parseDocument(up.id).catch((e: Error) => ({ error: e.message, note: undefined }));
        patch(i, parsed.error ? { state: "error", message: `Stored, but not read: ${parsed.error}` } : { state: "done", message: parsed.note });
      }
      if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    });
  }

  function readWaiting() {
    start(async () => {
      setReadNote(undefined);
      const r = await readWaitingApplications(jobId);
      setReadNote(r.error ?? `${r.processed ?? 0} application${r.processed === 1 ? "" : "s"} read.`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        {aiOn
          ? "Each resume becomes a candidate in the Talent Database. AI reads it (name, contact, experience, skills, salary, notice) and the candidate is added to this pipeline."
          : "Each resume becomes a candidate and is added to this pipeline. AI reading is off, so only contact details and text are read."}
      </p>
      <div>
        <label htmlFor="vacancy-resumes" className="label">Resume files (PDF, Word, RTF or text, up to 10 MB each)</label>
        <input
          ref={fileRef}
          id="vacancy-resumes"
          type="file"
          multiple
          accept={ACCEPTED_UPLOAD_TYPES}
          className="input file:mr-3 file:rounded file:border-0 file:bg-slate-100 file:px-2 file:py-1 file:text-sm"
        />
      </div>
      <button type="button" className="btn-primary" disabled={pending} onClick={upload}>
        <FileUp className="size-4" aria-hidden /> {pending && rows.some((r) => r.state === "working") ? "Working…" : "Upload and read"}
      </button>
      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      {rows.length ? (
        <ul className="space-y-1.5 text-sm">
          {rows.map((r, i) => (
            <li key={i} className="flex items-start gap-2">
              {r.state === "done" ? (
                <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
              ) : r.state === "error" ? (
                <TriangleExclamationPoint className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
              ) : (
                <LoaderCircle className={`mt-0.5 size-4 shrink-0 text-slate-400 ${r.state === "working" ? "animate-spin" : ""}`} aria-hidden />
              )}
              <div className="min-w-0">
                <p className="truncate text-slate-800">
                  {r.candidateId && r.state !== "working" ? <Link href={`/candidates/${r.candidateId}`} className="link">{r.name}</Link> : r.name}
                </p>
                <p className="text-xs text-slate-500">{r.state === "working" ? r.step : r.state === "waiting" ? "Waiting…" : r.message ?? "Added to the pipeline."}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {waiting > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
          <Inbox className="size-4 text-amber-700" aria-hidden />
          <span className="flex-1 text-slate-700">{waiting} application{waiting === 1 ? "" : "s"} from the apply link waiting to be read.</span>
          <button type="button" className="btn-secondary px-2.5 py-1.5 text-xs" disabled={pending} onClick={readWaiting}>Read now</button>
        </div>
      ) : null}
      {readNote ? <p className="text-sm text-slate-600">{readNote}</p> : null}
    </div>
  );
}
