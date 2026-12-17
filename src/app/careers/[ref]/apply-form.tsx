"use client";

import { useState } from "react";
import { CircleCheck, Upload } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { DOCUMENT_BUCKET, MAX_UPLOAD_BYTES } from "@/lib/constants";

const ACCEPT = ".pdf,.doc,.docx,.rtf,.txt";
const MIME_OK = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/rtf",
  "text/plain",
]);

const num = (v: FormDataEntryValue | null) => {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
/** Where the applicant came from: ?src= or utm_source= on the link, else the referring site. */
function originOf(): string | null {
  const q = new URLSearchParams(window.location.search);
  const tag = (q.get("src") ?? q.get("utm_source") ?? q.get("source") ?? "").toLowerCase();
  const ref = document.referrer.toLowerCase();
  if (/^(linkedin|li|lnkd)/.test(tag) || /linkedin\.com|lnkd\.in/.test(ref)) return "linkedin";
  if (/^(whatsapp|wa)$/.test(tag) || /whatsapp\.com|wa\.me/.test(ref)) return "whatsapp";
  if (/^(naukri|indeed|foundit|monster|shine|instahyre|iimjobs|hirist|apna|internshala|job_?portal)/.test(tag)) return "job_portal";
  if (/^referr?al/.test(tag)) return "referral";
  return null;
}

const str = (v: FormDataEntryValue | null) => (typeof v === "string" && v.trim() ? v.trim() : null);

export function ApplyForm({ reference, title }: { reference: string; title: string }) {
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string>();
  const [fileName, setFileName] = useState<string>();

  async function submit(fd: FormData) {
    setError(undefined);
    // Bots fill in the hidden field; people never see it.
    if (str(fd.get("website"))) {
      setState("done");
      return;
    }
    const file = fd.get("resume");
    if (!(file instanceof File) || file.size === 0) return setError("Please attach your resume.");
    if (file.size > MAX_UPLOAD_BYTES) return setError("The resume must be 10 MB or smaller.");
    const ext = file.name.toLowerCase().split(".").pop() ?? "";
    if (!["pdf", "doc", "docx", "rtf", "txt"].includes(ext)) return setError("Attach the resume as PDF, Word, RTF or text.");
    if (fd.get("consent") !== "on") return setError("Please agree to the privacy notice to apply.");

    setState("sending");
    const supabase = createClient();
    const safe = file.name.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(-100);
    const path = `careers/${crypto.randomUUID()}/${safe}`;
    const type = MIME_OK.has(file.type) ? file.type : ext === "pdf" ? "application/pdf" : ext === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : ext === "doc" ? "application/msword" : ext === "rtf" ? "application/rtf" : "text/plain";
    const { error: upErr } = await supabase.storage.from(DOCUMENT_BUCKET).upload(path, file, { contentType: type, upsert: false });
    if (upErr) {
      setState("idle");
      return setError("The resume could not be uploaded. Please try again.");
    }
    const { error: rpcErr } = await supabase.rpc("submit_careers_application", {
      p_reference_code: reference,
      p_full_name: str(fd.get("full_name")) ?? "",
      p_email: str(fd.get("email")) ?? "",
      p_phone: str(fd.get("phone")),
      p_location: str(fd.get("location")),
      p_experience: num(fd.get("experience")),
      p_notice_days: num(fd.get("notice_days")),
      p_expected_ctc: num(fd.get("expected_ctc")),
      p_message: str(fd.get("message")),
      p_consent: true,
      p_file_path: path,
      p_file_name: file.name,
      p_mime_type: type,
      p_size_bytes: file.size,
      p_source: originOf(),
    });
    if (rpcErr) {
      setState("idle");
      // Messages raised by the database are written for applicants.
      return setError(rpcErr.message.startsWith("Please") || rpcErr.message.startsWith("This") || rpcErr.message.startsWith("Too many") || rpcErr.message.startsWith("We are") || rpcErr.message.startsWith("The resume") ? rpcErr.message : "Your application could not be sent. Please try again.");
    }
    setState("done");
  }

  if (state === "done") {
    return (
      <div className="card p-6 text-center">
        <CircleCheck className="mx-auto size-10 text-emerald-600" aria-hidden />
        <h2 className="mt-3 text-lg font-semibold text-slate-900">Application received</h2>
        <p className="mt-1 text-sm text-slate-600">Thank you for applying for {title}. The hiring team will review it and get in touch if your profile fits.</p>
      </div>
    );
  }

  return (
    <form action={submit} className="card space-y-3 p-5">
      <h2 className="text-base font-semibold text-slate-900">Apply for this role</h2>
      <div>
        <label htmlFor="full_name" className="label">Full name *</label>
        <input id="full_name" name="full_name" className="input" required maxLength={120} autoComplete="name" />
      </div>
      <div>
        <label htmlFor="email" className="label">Email *</label>
        <input id="email" name="email" type="email" className="input" required maxLength={200} autoComplete="email" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="phone" className="label">Phone</label>
          <input id="phone" name="phone" type="tel" className="input" maxLength={40} autoComplete="tel" />
        </div>
        <div>
          <label htmlFor="location" className="label">Current city</label>
          <input id="location" name="location" className="input" maxLength={120} />
        </div>
        <div>
          <label htmlFor="experience" className="label">Experience (yrs)</label>
          <input id="experience" name="experience" type="number" min={0} max={60} step="0.5" className="input" />
        </div>
        <div>
          <label htmlFor="notice_days" className="label">Notice (days)</label>
          <input id="notice_days" name="notice_days" type="number" min={0} max={365} className="input" />
        </div>
      </div>
      <div>
        <label htmlFor="expected_ctc" className="label">Expected salary (LPA)</label>
        <input id="expected_ctc" name="expected_ctc" type="number" min={0} step="0.1" className="input" />
      </div>
      <div>
        <label htmlFor="resume" className="label">Resume *</label>
        <label htmlFor="resume" className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-3 text-sm text-slate-600 hover:border-indigo-400 hover:bg-indigo-50/40">
          <Upload className="size-4 shrink-0" aria-hidden />
          <span className="truncate">{fileName ?? "PDF or Word, up to 10 MB"}</span>
        </label>
        <input id="resume" name="resume" type="file" accept={ACCEPT} required className="sr-only" onChange={(e) => setFileName(e.target.files?.[0]?.name)} />
      </div>
      <div>
        <label htmlFor="message" className="label">Anything you&apos;d like to add</label>
        <textarea id="message" name="message" rows={3} maxLength={2000} className="input" />
      </div>
      <div className="hidden" aria-hidden>
        <label htmlFor="website">Website</label>
        <input id="website" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      <label className="flex items-start gap-2 text-xs text-slate-600">
        <input type="checkbox" name="consent" className="mt-0.5" required />
        <span>I agree that my application and resume are stored and used to consider me for this and future suitable roles. I can ask for them to be deleted at any time.</span>
      </label>
      {error ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      <button type="submit" className="btn-primary w-full" disabled={state === "sending"}>
        {state === "sending" ? "Sending…" : "Submit application"}
      </button>
    </form>
  );
}
