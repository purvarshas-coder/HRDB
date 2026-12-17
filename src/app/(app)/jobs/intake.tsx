"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { CircleHelp, ListChecks, Sparkles, TriangleExclamationPoint, Users, Wand } from "lucide-react";
import { Avatar, Badge } from "@/components/ui";
import type { IntakeFlag, Job } from "@/lib/types";
import { JobForm } from "./job-form";
import { createJob } from "./actions";
import { analyzeRequirement, type AnalyzeResult } from "./intake-actions";

const EXAMPLES = [
  "Hire a Chartered Accountant for the accounting team in Chennai, with 3–5 years of relevant experience and expected salary of ₹8–12 LPA.",
  "Need 2 inside sales executives in Bengaluru, hybrid, 1-3 yrs B2B SaaS calling experience. Tamil and English must. CRM experience preferred.",
];

const FLAG_STYLE: Record<IntakeFlag["type"], { label: string; tone: "amber" | "red" | "violet" | "slate" }> = {
  missing: { label: "Missing", tone: "amber" },
  contradiction: { label: "Contradiction", tone: "red" },
  ambiguity: { label: "Check", tone: "violet" },
  removed: { label: "Not invented", tone: "red" },
  inferred: { label: "Inferred", tone: "slate" },
};

export function RequirementIntake() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<AnalyzeResult>();
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const [run, setRun] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const [analyzed, setAnalyzed] = useState("");

  const analyze = () =>
    start(async () => {
      setError(undefined);
      // Read the box itself too, in case text was entered before the page finished loading.
      const value = box.current?.value ?? text;
      if (value !== text) setText(value);
      try {
        const r = await analyzeRequirement(value);
        if ("error" in r && !("draft" in r)) setError(r.error);
        else {
          setResult(r as AnalyzeResult);
          setAnalyzed(value);
          setRun((n) => n + 1);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong.");
      }
    });

  return (
    <div className="space-y-6">
      <section className="card overflow-hidden">
        <div className="border-b border-slate-100 bg-linear-to-r from-indigo-50 to-violet-50 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-white text-indigo-600 shadow-xs">
              <Wand className="size-4" aria-hidden />
            </span>
            <div>
              <h2 className="text-[15px] font-semibold text-slate-900">Describe the requirement</h2>
              <p className="text-xs text-slate-600">Type it the way you would tell a colleague. Nothing is saved until you create the vacancy.</p>
            </div>
          </div>
        </div>
        <div className="space-y-3 p-5">
          <label htmlFor="requirement" className="sr-only">Requirement</label>
          <textarea
            id="requirement"
            ref={box}
            rows={4}
            className="input text-[15px]"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="e.g. CA in Chennai, 3–5 yrs, 8–12 LPA, on-site, join within 30 days"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {EXAMPLES.map((ex, i) => (
                <button key={i} type="button" className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600 transition hover:bg-slate-200 hover:text-slate-900" onClick={() => setText(ex)}>
                  Example {i + 1}
                </button>
              ))}
            </div>
            <button type="button" className="btn-primary" disabled={pending} onClick={analyze}>
              <Sparkles className="size-4" aria-hidden /> {pending ? "Reading the requirement…" : result ? "Read again" : "Structure it"}
            </button>
          </div>
          {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
        </div>
      </section>

      {result ? (
        <>
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="card p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                  <ListChecks className="size-4 text-indigo-600" aria-hidden /> What needs your attention
                </h2>
                <Badge tone={result.method === "ai" ? "violet" : "slate"}>{result.method === "ai" ? "Read by AI" : "Read by rules"}</Badge>
              </div>
              {result.error ? <p className="mb-3 text-xs text-amber-700">AI reading failed ({result.error}); simple rules were used instead.</p> : null}
              {result.flags.length === 0 ? (
                <p className="text-sm text-slate-500">Nothing missing or contradictory found.</p>
              ) : (
                <ul className="space-y-2">
                  {result.flags.map((f, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm">
                      <Badge tone={FLAG_STYLE[f.type].tone}>{FLAG_STYLE[f.type].label}</Badge>
                      <span className="text-slate-700">{f.message}</span>
                    </li>
                  ))}
                </ul>
              )}
              {result.questions.length ? (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-slate-500 uppercase">
                    <CircleHelp className="size-3.5" aria-hidden /> Worth confirming
                  </h3>
                  <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
                    {result.questions.map((q) => <li key={q}>{q}</li>)}
                  </ul>
                </div>
              ) : null}
            </section>

            <section className="card p-5">
              <h2 className="mb-1 flex items-center gap-2 text-[15px] font-semibold text-slate-900">
                <Users className="size-4 text-indigo-600" aria-hidden /> Already in your Talent Database
              </h2>
              <p className="mb-3 text-xs text-slate-500">
                Checked {result.poolSize} stored profile{result.poolSize === 1 ? "" : "s"} before any advertising
                {result.excluded ? ` (${result.excluded} skipped: consent withdrawn or retention date passed)` : ""}.
              </p>
              {result.pool.length === 0 ? (
                <p className="text-sm text-slate-500">No close matches yet. Advertising is likely needed; you can still run a fuller AI search on the vacancy page.</p>
              ) : (
                <>
                  <p className="mb-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                    {result.pool.length} possible fit{result.pool.length === 1 ? "" : "s"}. Consider contacting them before paying for ads.
                  </p>
                  <ul className="divide-y divide-slate-100">
                    {result.pool.map((c) => (
                      <li key={c.id} className="flex items-center gap-3 py-2 text-sm">
                        <Avatar name={c.full_name} size="sm" />
                        <div className="min-w-0 flex-1">
                          <Link href={`/candidates/${c.id}`} target="_blank" className="font-medium text-slate-900 hover:text-indigo-700">{c.full_name}</Link>
                          <p className="truncate text-xs text-slate-500">
                            {[c.current_title, c.location, c.total_experience_years != null ? `${c.total_experience_years} yrs` : null].filter(Boolean).join(" · ")}
                          </p>
                        </div>
                        <Badge tone={c.fit === "strong" ? "green" : "indigo"}>{c.score}</Badge>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-slate-500">Keyword and range check only. After you create the vacancy, “Find matches” there reviews the best ones with reasons. A person decides.</p>
                </>
              )}
            </section>
          </div>

          <div>
            <div className="mb-3 flex items-center gap-2">
              <TriangleExclamationPoint className="size-4 text-amber-600" aria-hidden />
              <p className="text-sm text-slate-600">Review and edit the structured vacancy below. Empty fields were not in the requirement and were left empty on purpose.</p>
            </div>
            <JobForm key={run} action={createJob} job={{ ...result.draft, status: "draft" } as Partial<Job>} submitLabel="Create draft vacancy">
              <input type="hidden" name="requirement_text" value={analyzed} />
              <input type="hidden" name="intake_flags" value={JSON.stringify(result.flags)} />
              <input type="hidden" name="intake_method" value={result.method} />
            </JobForm>
          </div>
        </>
      ) : null}
    </div>
  );
}
