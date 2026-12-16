import { VALUE_SOURCES } from "@/lib/constants";

const TONE: Record<string, string> = {
  resume_extracted: "text-sky-700 bg-sky-50 ring-sky-200",
  candidate_confirmed: "text-emerald-700 bg-emerald-50 ring-emerald-200",
  recruiter_entered: "text-slate-600 bg-slate-50 ring-slate-200",
  inferred: "text-violet-700 bg-violet-50 ring-violet-200",
  unknown: "text-slate-400 bg-white ring-slate-200",
};

/** Small label saying where a value came from. */
export function SourceLabel({ source }: { source: string | undefined }) {
  const s = source ?? "unknown";
  return (
    <span className={`ml-1.5 inline-block rounded px-1.5 py-px align-middle text-[10px] font-medium ring-1 ring-inset ${TONE[s] ?? TONE.unknown}`}>
      {VALUE_SOURCES[s as keyof typeof VALUE_SOURCES] ?? s}
    </span>
  );
}

const FIT: Record<string, { label: string; cls: string }> = {
  strong: { label: "Strong match", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  good: { label: "Good match", cls: "bg-sky-50 text-sky-700 ring-sky-200" },
  partial: { label: "Partial match", cls: "bg-amber-50 text-amber-700 ring-amber-200" },
  weak: { label: "Weak match", cls: "bg-slate-50 text-slate-600 ring-slate-200" },
};

export function FitBadge({ fit, score }: { fit: string; score: number }) {
  const f = FIT[fit] ?? FIT.weak;
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${f.cls}`}>{f.label} · {score}</span>;
}
