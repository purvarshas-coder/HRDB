import type { DocumentRow } from "@/lib/types";
import { acceptResumeValue } from "@/app/(app)/candidates/intelligence-actions";
import { SubmitButton } from "@/components/submit-button";
import { ReparseButton } from "./reparse-button";

const STATUS: Record<DocumentRow["parse_status"], { label: string; cls: string }> = {
  not_started: { label: "Not read yet", cls: "text-slate-500" },
  processing: { label: "Reading…", cls: "text-sky-700" },
  parsed: { label: "Read by AI", cls: "text-emerald-700" },
  text_only: { label: "Text only (AI off)", cls: "text-amber-700" },
  failed: { label: "Could not read", cls: "text-red-700" },
  unsupported: { label: "Format not readable", cls: "text-red-700" },
};

const FIELD_LABELS: Record<string, string> = {
  full_name: "Name", email: "Email", phone: "Phone", location: "Location", current_title: "Current title",
  current_employer: "Employer", total_experience_years: "Experience (years)", education: "Education",
  department: "Department", job_family: "Job family", summary: "Summary", available_from: "Available from",
  current_ctc: "Current CTC", expected_ctc: "Expected CTC", notice_period_days: "Notice period (days)",
};

/** Parsing state of one resume, and resume values that differ from what a person entered. */
export function ParsePanel({ doc, canEdit }: { doc: DocumentRow; canEdit: boolean }) {
  if (doc.kind !== "resume") return null;
  const s = STATUS[doc.parse_status] ?? STATUS.not_started;
  const conflicts = doc.parsed_data?.conflicts ?? [];
  return (
    <div className="mt-1 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`font-medium ${s.cls}`}>{s.label}</span>
        {canEdit && doc.parse_status !== "processing" ? (
          <ReparseButton documentId={doc.id} label={doc.parse_status === "not_started" ? "Read resume" : "Read again"} />
        ) : null}
      </div>
      {doc.parse_error ? <p className="text-red-600">{doc.parse_error}</p> : null}
      {doc.parsed_data?.note ? <p className="text-slate-500">{doc.parsed_data.note}</p> : null}
      {conflicts.length ? (
        <div className="mt-2 rounded border border-amber-200 bg-amber-50 p-2">
          <p className="font-medium text-amber-900">The resume differs from values entered by a person. Kept the entered values:</p>
          <ul className="mt-1 space-y-1">
            {conflicts.map((c) => (
              <li key={c.field} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-medium">{FIELD_LABELS[c.field] ?? c.field}:</span> {String(c.current ?? "—")} → resume says{" "}
                  <span className="font-medium">{String(c.resume)}</span>
                </span>
                {canEdit ? (
                  <form action={acceptResumeValue.bind(null, doc.id, c.field)}>
                    <SubmitButton className="btn-ghost px-2 py-0.5 text-xs" pendingText="Saving…">Use resume value</SubmitButton>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
