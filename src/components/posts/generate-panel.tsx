"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { Badge } from "@/components/ui";
import { applyJdToJob, generateJobPosts, type GenerateResult } from "@/app/(app)/jobs/posts-actions";

export function GeneratePanel({ jobId, hasPosts, hasSalary, aiOn }: { jobId: string; hasPosts: boolean; hasSalary: boolean; aiOn: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [saving, startSave] = useTransition();
  const [res, setRes] = useState<GenerateResult>();
  const [saved, setSaved] = useState<string>();

  return (
    <div className="space-y-4">
      <form
        action={(fd) =>
          start(async () => {
            setSaved(undefined);
            try {
              setRes(await generateJobPosts(jobId, fd));
            } catch (e) {
              setRes({ error: e instanceof Error ? e.message : "Something went wrong." });
            }
            router.refresh();
          })
        }
        className="grid gap-3 sm:grid-cols-2"
      >
        <div>
          <label htmlFor="tone" className="label">Tone</label>
          <select id="tone" name="tone" className="input" defaultValue="professional">
            <option value="professional">Professional</option>
            <option value="friendly">Friendly</option>
            <option value="concise">Concise</option>
          </select>
        </div>
        <div>
          <label htmlFor="length" className="label">Length</label>
          <select id="length" name="length" className="input" defaultValue="standard">
            <option value="short">Short</option>
            <option value="standard">Standard</option>
            <option value="detailed">Detailed</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="disclosures" className="label">Required disclosures (optional)</label>
          <textarea
            id="disclosures"
            name="disclosures"
            rows={2}
            className="input"
            placeholder="Included word for word, e.g. “We are an equal opportunity employer…”"
          />
        </div>
        <label className={`flex items-center gap-2 text-sm sm:col-span-2 ${hasSalary ? "text-slate-700" : "text-slate-400"}`}>
          <input type="checkbox" name="show_salary" disabled={!hasSalary} defaultChecked={hasSalary} />
          Show the salary range in posts {hasSalary ? "" : "(no salary on the vacancy, so none will be shown)"}
        </label>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button type="submit" className="btn-primary" disabled={pending}>
            <Sparkles className="size-4" aria-hidden />
            {pending ? "Writing…" : hasPosts ? "Write again" : aiOn ? "Write JD and posts" : "Fill posts from template"}
          </button>
          <p className="text-xs text-slate-500">
            {aiOn ? "Uses only the vacancy's details. Salary, benefits and company facts are never made up." : "AI is off: posts are filled from the vacancy's own details."}
            {hasPosts ? " Posts that are published or in approval are not changed." : ""}
          </p>
        </div>
      </form>

      {res?.error ? <p role="alert" className="text-sm text-red-600">{res.error}</p> : null}
      {res?.note ? <p className="text-sm text-amber-700">{res.note}</p> : null}
      {res?.jd ? (
        <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-4 text-sm">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="font-semibold text-slate-900">Drafted job description</p>
            <Badge tone={res.jd.method === "ai" ? "violet" : "slate"}>{res.jd.method === "ai" ? "AI draft" : "Template"}</Badge>
          </div>
          <p className="text-slate-700">{res.jd.summary}</p>
          {res.jd.responsibilities.length ? (
            <ul className="mt-2 list-disc space-y-0.5 pl-5 text-slate-700">
              {res.jd.responsibilities.map((r) => <li key={r}>{r}</li>)}
            </ul>
          ) : null}
          {res.jd.suggested_screening_questions.length ? (
            <>
              <p className="mt-3 text-xs font-semibold tracking-wider text-slate-500 uppercase">Suggested screening questions</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-700">
                {res.jd.suggested_screening_questions.map((q) => <li key={q}>{q}</li>)}
              </ul>
            </>
          ) : null}
          {res.jd.notes.length ? (
            <ul className="mt-3 space-y-0.5 text-xs text-slate-500">
              {res.jd.notes.map((n) => <li key={n}>Note: {n}</li>)}
            </ul>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="btn-secondary"
              disabled={saving}
              onClick={() =>
                startSave(async () => {
                  const r = await applyJdToJob(jobId, {
                    summary: res.jd!.summary,
                    responsibilities: res.jd!.responsibilities,
                    screening: res.jd!.suggested_screening_questions,
                  });
                  setSaved(r.error ?? r.ok);
                  router.refresh();
                })
              }
            >
              {saving ? "Saving…" : "Save summary, responsibilities and questions to the vacancy"}
            </button>
            {saved ? <span className="text-xs text-slate-600">{saved}</span> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
