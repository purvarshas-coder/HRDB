import Link from "next/link";
import type { CandidateJobMatch } from "@/lib/types";
import { formatDateTime } from "@/lib/format";
import { addMatchToPipeline } from "@/app/(app)/candidates/intelligence-actions";
import { SubmitButton } from "@/components/submit-button";
import { FitBadge } from "./labels";

export type MatchRow = CandidateJobMatch & {
  candidate?: { id: string; full_name: string; current_title: string | null; location: string | null } | null;
  job?: { id: string; title: string } | null;
};

const CHECK_LABEL = { met: "Met", partly_met: "Partly", not_met: "Not met", unknown: "Unknown" } as const;
const CHECK_TONE = { met: "text-emerald-700", partly_met: "text-amber-700", not_met: "text-red-700", unknown: "text-slate-500" } as const;

/** Match suggestions with their reasons. Suggestions only: a person decides. */
export function MatchList({ matches, showAdd, inPipeline = new Set<string>() }: { matches: MatchRow[]; showAdd?: boolean; inPipeline?: Set<string> }) {
  if (!matches.length) return null;
  return (
    <ul className="space-y-3">
      {matches.map((m) => {
        const title = m.candidate ? (
          <Link href={`/candidates/${m.candidate.id}`} className="font-medium text-slate-900 hover:underline">{m.candidate.full_name}</Link>
        ) : m.job ? (
          <Link href={`/jobs/${m.job.id}`} className="font-medium text-slate-900 hover:underline">{m.job.title}</Link>
        ) : null;
        return (
          <li key={m.id} className="rounded-md border border-slate-200 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                {title}
                {m.candidate ? (
                  <p className="text-xs text-slate-500">{[m.candidate.current_title, m.candidate.location].filter(Boolean).join(" · ") || "—"}</p>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <FitBadge fit={m.fit} score={m.score} />
                {showAdd && m.candidate && !inPipeline.has(m.candidate.id) ? (
                  <form action={addMatchToPipeline.bind(null, m.id)}>
                    <SubmitButton className="btn-secondary px-2 py-1 text-xs" pendingText="Adding…">Add to pipeline</SubmitButton>
                  </form>
                ) : null}
              </div>
            </div>
            <p className="mt-2 text-sm text-slate-700">{m.summary}</p>
            <details className="mt-2">
              <summary className="cursor-pointer text-xs font-medium text-slate-600">Strengths, gaps and evidence</summary>
              <div className="mt-2 grid gap-3 text-xs sm:grid-cols-2">
                {m.strengths.length ? (
                  <div>
                    <h4 className="font-medium text-emerald-700">Strengths</h4>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-700">
                      {m.strengths.map((s, i) => (
                        <li key={i}>{s.point}<span className="block text-slate-500">{s.evidence}</span></li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {m.gaps.length ? (
                  <div>
                    <h4 className="font-medium text-amber-700">Gaps</h4>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-700">
                      {m.gaps.map((s, i) => (
                        <li key={i}>{s.point}<span className="block text-slate-500">{s.evidence}</span></li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {m.missing_information.length ? (
                  <div>
                    <h4 className="font-medium text-slate-700">Missing information (ask the candidate)</h4>
                    <p className="mt-1 text-slate-600">{m.missing_information.join(", ")}</p>
                  </div>
                ) : null}
                {m.concerns.length ? (
                  <div>
                    <h4 className="font-medium text-slate-700">To check</h4>
                    <ul className="mt-1 list-disc pl-4 text-slate-600">{m.concerns.map((c, i) => <li key={i}>{c}</li>)}</ul>
                  </div>
                ) : null}
              </div>
              {m.requirement_checks.length ? (
                <table className="mt-3 w-full text-xs">
                  <thead className="text-left text-slate-500">
                    <tr><th className="py-1 pr-2 font-medium">Requirement</th><th className="py-1 pr-2 font-medium">Status</th><th className="py-1 font-medium">Evidence</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {m.requirement_checks.map((r, i) => (
                      <tr key={i} className="align-top">
                        <td className="py-1 pr-2 text-slate-700">{r.requirement}</td>
                        <td className={`py-1 pr-2 font-medium ${CHECK_TONE[r.status]}`}>{CHECK_LABEL[r.status]}</td>
                        <td className="py-1 text-slate-500">{r.evidence}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
              <p className="mt-2 text-[11px] text-slate-400">
                {m.method === "ai" ? `AI assessment (${m.model})` : "Keyword and range check"} · {formatDateTime(m.updated_at)}
              </p>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

export function MatchDisclaimer() {
  return (
    <p className="text-xs text-slate-500">
      Suggestions with reasons, to help you decide. Scores never reject anyone; check the evidence and ask about missing information.
    </p>
  );
}
