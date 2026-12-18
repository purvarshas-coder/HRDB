"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { linkLeadToJob, setLeadStatus, syncOutlook, type SyncResult } from "./actions";

function describe(r: SyncResult) {
  const parts = [];
  if (r.fetched) parts.push(`${r.fetched} new email${r.fetched === 1 ? "" : "s"}`);
  if (r.processed) parts.push(`${r.processed} lead${r.processed === 1 ? "" : "s"} processed`);
  if (r.remaining) parts.push(`${r.remaining} still queued`);
  return parts.join(" · ") || "Up to date";
}

/**
 * Fetches new Outlook mail and works through queued leads while someone has
 * this page open, a few at a time (reading resumes takes a while).
 */
export function LeadSync({ auto, outlookReady }: { auto: boolean; outlookReady: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>();
  const ran = useRef(false);

  const run = () =>
    start(async () => {
      setMsg({ ok: outlookReady ? "Checking the inbox…" : "Processing queued leads…" });
      try {
        let r = await syncOutlook();
        let rounds = 0;
        let processed = r.processed ?? 0;
        while (!r.error && (r.remaining ?? 0) > 0 && rounds < 6 && (r.processed ?? 0) > 0) {
          setMsg({ ok: `${describe({ ...r, processed })}…` });
          router.refresh();
          r = await syncOutlook();
          processed += r.processed ?? 0;
          rounds++;
        }
        setMsg(r.error ? { error: r.error } : { ok: describe({ ...r, processed }) });
      } catch (e) {
        setMsg({ error: e instanceof Error ? e.message : "Sync failed." });
      }
      router.refresh();
    });

  useEffect(() => {
    if (auto && !ran.current) {
      ran.current = true;
      run();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="btn-secondary" disabled={pending} onClick={run}>
        <RefreshCw className={`size-4 ${pending ? "animate-spin" : ""}`} aria-hidden />
        {pending ? "Working…" : outlookReady ? "Check inbox now" : "Process queued leads"}
      </button>
      {msg?.ok ? <span className="text-sm text-slate-600">{msg.ok}</span> : null}
      {msg?.error ? <span role="alert" className="text-sm text-red-600">{msg.error}</span> : null}
    </div>
  );
}

export function LinkLead({ id, jobs, current }: { id: string; jobs: { id: string; title: string; reference_code: string }[]; current: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  return (
    <form
      className="flex min-w-0 flex-1 flex-wrap gap-1.5 sm:flex-none"
      action={(fd) =>
        start(async () => {
          setError(undefined);
          const r = await linkLeadToJob(id, fd);
          if (r.error) setError(r.error);
          router.refresh();
        })
      }
    >
      <label htmlFor={`job-${id}`} className="sr-only">Vacancy</label>
      <select id={`job-${id}`} name="job_id" className="input min-w-0 flex-1 py-1 text-xs sm:w-52 sm:flex-none" defaultValue={current ?? ""}>
        <option value="">Choose vacancy…</option>
        {jobs.map((j) => (
          <option key={j.id} value={j.id}>{j.title} ({j.reference_code})</option>
        ))}
      </select>
      <button type="submit" className="btn-secondary px-2 py-1 text-xs" disabled={pending}>Link</button>
      {error ? <span role="alert" className="basis-full text-xs text-red-600">{error}</span> : null}
    </form>
  );
}

export function LeadStatusButton({ id, to, label }: { id: string; to: "ignored" | "new"; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className="btn-ghost px-2 py-1 text-xs"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await setLeadStatus(id, to);
          router.refresh();
        })
      }
    >
      {label}
    </button>
  );
}
