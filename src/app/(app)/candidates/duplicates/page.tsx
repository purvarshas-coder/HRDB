import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { requirePageRole } from "@/lib/auth";
import { EmptyState, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { formatDate } from "@/lib/format";
import { MERGE_FIELDS, MERGE_FIELD_LABELS } from "@/lib/resume/merge-fields";
import { dismissDuplicate, mergeDuplicate } from "../intelligence-actions";
import type { Candidate } from "@/lib/types";

export const metadata: Metadata = { title: "Possible duplicates" };

type Pair = {
  id: string;
  reasons: string[];
  confidence: number;
  created_at: string;
  a: Candidate & { applications: { id: string }[]; documents: { id: string }[] };
  b: Candidate & { applications: { id: string }[]; documents: { id: string }[] };
};

const show = (v: unknown) => (v === null || v === undefined || v === "" ? <span className="text-slate-400">—</span> : String(v));

export default async function DuplicatesPage({ searchParams }: PageProps<"/candidates/duplicates">) {
  const profile = await requirePageRole("owner", "recruiter", "approver");
  const canDecide = profile.role !== "approver";
  const sp = await searchParams;
  const only = typeof sp.candidate === "string" ? sp.candidate : null;
  const supabase = await createClient();

  const cols = "*, applications(id), documents(id)";
  let q = supabase
    .from("candidate_duplicates")
    .select(`id, reasons, confidence, created_at, a:candidates!candidate_duplicates_candidate_a_fkey(${cols}), b:candidates!candidate_duplicates_candidate_b_fkey(${cols})`)
    .eq("status", "open")
    .order("confidence", { ascending: false })
    .limit(50);
  if (only && /^[0-9a-f-]{36}$/i.test(only)) q = q.or(`candidate_a.eq.${only},candidate_b.eq.${only}`);
  const { data, error } = await q;
  const pairs = (data ?? []) as unknown as Pair[];

  return (
    <>
      <div className="mb-2 text-sm">
        <Link href="/candidates" className="link">← Talent Database</Link>
      </div>
      <PageHeader
        title="Possible duplicates"
        description="Records that may be the same person. Nothing is merged until someone here confirms it, and the removed record is kept in the merge history."
        actions={only ? <Link href="/candidates/duplicates" className="btn-ghost">Show all</Link> : null}
      />
      {error ? <p className="text-sm text-red-600">{error.message}</p> : null}
      {pairs.length === 0 ? (
        <EmptyState title="No open duplicate suggestions">Duplicates are checked whenever a candidate is added, edited or a resume is read.</EmptyState>
      ) : (
        <div className="space-y-6">
          {pairs.map((p) => {
            const older = p.a.created_at <= p.b.created_at ? "a" : "b";
            return (
              <section key={p.id} className="card p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm">
                    <span className="font-medium text-slate-900">{Math.round(p.confidence * 100)}% likely</span>
                    <span className="text-slate-500"> · {p.reasons.join(", ")} · flagged {formatDate(p.created_at)}</span>
                  </p>
                </div>
                <form action={mergeDuplicate} className="space-y-3">
                  <input type="hidden" name="a" value={p.a.id} />
                  <input type="hidden" name="b" value={p.b.id} />
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                      <thead className="text-left text-xs text-slate-500">
                        <tr>
                          <th className="py-1.5 pr-3 font-medium">Field</th>
                          {(["a", "b"] as const).map((side) => (
                            <th key={side} className="py-1.5 pr-3 font-medium">
                              <Link href={`/candidates/${p[side].id}`} className="link" target="_blank">{p[side].full_name}</Link>
                              <span className="block font-normal">
                                Added {formatDate(p[side].created_at)} · {p[side].applications.length} application(s) · {p[side].documents.length} file(s)
                              </span>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        <tr>
                          <td className="py-1.5 pr-3 font-medium text-slate-700">Keep this record</td>
                          {(["a", "b"] as const).map((side) => (
                            <td key={side} className="py-1.5 pr-3">
                              <label className="flex items-center gap-1.5">
                                <input type="radio" name="keep" value={side} defaultChecked={side === older} disabled={!canDecide} /> Keep
                              </label>
                            </td>
                          ))}
                        </tr>
                        {MERGE_FIELDS.map((f) => {
                          const va = p.a[f as keyof Candidate];
                          const vb = p.b[f as keyof Candidate];
                          const differ = String(va ?? "") !== String(vb ?? "");
                          const def = va === null || va === "" ? "b" : vb === null || vb === "" ? "a" : older;
                          return (
                            <tr key={f} className={differ ? "" : "text-slate-500"}>
                              <td className="py-1.5 pr-3">{MERGE_FIELD_LABELS[f]}</td>
                              {(["a", "b"] as const).map((side) => (
                                <td key={side} className="max-w-xs py-1.5 pr-3 align-top">
                                  {differ && canDecide ? (
                                    <label className="flex items-start gap-1.5">
                                      <input type="radio" name={`f_${f}`} value={side} defaultChecked={side === def} className="mt-1" />
                                      <span className="line-clamp-3">{show(p[side][f as keyof Candidate])}</span>
                                    </label>
                                  ) : (
                                    <span className="line-clamp-3">{show(p[side][f as keyof Candidate])}</span>
                                  )}
                                </td>
                              ))}
                            </tr>
                          );
                        })}
                        <tr>
                          <td className="py-1.5 pr-3">Skills</td>
                          <td colSpan={2} className="py-1.5 text-slate-600">Combined from both records.</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  {canDecide ? (
                    <>
                      <p className="text-xs text-slate-500">
                        Applications, files, tasks and messages move to the kept record. If both are in the same vacancy, the kept record&apos;s application stays.
                      </p>
                      <div className="flex flex-wrap items-end gap-3">
                        <div className="min-w-64 flex-1">
                          <label htmlFor={`note-${p.id}`} className="label">Note (optional)</label>
                          <input id={`note-${p.id}`} name="note" className="input" placeholder="e.g. Same person, confirmed by phone" />
                        </div>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="confirm" value="yes" required /> I confirm these are the same person
                        </label>
                        <SubmitButton pendingText="Merging…">Merge records</SubmitButton>
                      </div>
                    </>
                  ) : null}
                </form>
                {canDecide ? (
                  <form action={dismissDuplicate.bind(null, p.id)} className="mt-3 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
                    <input name="note" className="input max-w-sm" placeholder="Why they are different people (optional)" aria-label="Reason" />
                    <SubmitButton className="btn-secondary" pendingText="Saving…">Not the same person</SubmitButton>
                  </form>
                ) : null}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
