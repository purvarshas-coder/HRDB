"use client";

import Link from "next/link";
import { useMemo, useOptimistic, useState, useTransition } from "react";
import { GripVertical, Search } from "lucide-react";
import { moveApplication } from "@/app/(app)/jobs/actions";
import { RECORD_SOURCES, STAGE_LABELS, type PipelineStage, type RecordSource } from "@/lib/constants";
import { Avatar, STAGE_DOT } from "./ui";
import { StageMover } from "./stage-mover";

export type BoardApp = {
  id: string;
  stage: PipelineStage;
  source: RecordSource;
  applied_at: string;
  stage_changed_at: string;
  candidate: { id: string; full_name: string; current_title: string | null; total_experience_years: number | null; location: string | null } | null;
};

function daysSince(iso: string) {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 864e5));
}

export function PipelineBoard({ apps, columns, editable }: { apps: BoardApp[]; columns: PipelineStage[]; editable: boolean }) {
  const [optimistic, setOptimistic] = useOptimistic(apps, (state, move: { id: string; stage: PipelineStage }) =>
    state.map((a) => (a.id === move.id ? { ...a, stage: move.stage, stage_changed_at: new Date().toISOString() } : a)),
  );
  const [, startTransition] = useTransition();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<PipelineStage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [hideEmpty, setHideEmpty] = useState(false);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return optimistic;
    return optimistic.filter((a) =>
      [a.candidate?.full_name, a.candidate?.current_title, a.candidate?.location, RECORD_SOURCES[a.source]].some((v) => v?.toLowerCase().includes(q)),
    );
  }, [optimistic, filter]);

  const cols = hideEmpty ? columns.filter((c) => visible.some((a) => a.stage === c)) : columns;

  function drop(stage: PipelineStage) {
    const id = dragging;
    setDragging(null);
    setOver(null);
    if (!id) return;
    const app = optimistic.find((a) => a.id === id);
    if (!app || app.stage === stage) return;
    setError(null);
    startTransition(async () => {
      setOptimistic({ id, stage });
      const fd = new FormData();
      fd.set("application_id", id);
      fd.set("stage", stage);
      const res = await moveApplication(undefined, fd);
      if (res?.error) setError(res.error);
    });
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <label htmlFor="board-filter" className="sr-only">Filter this pipeline</label>
          <input id="board-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by name, title, location…" className="input w-72 pl-9" />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={hideEmpty} onChange={(e) => setHideEmpty(e.target.checked)} className="size-4 rounded accent-indigo-600" />
          Hide empty stages
        </label>
        {editable ? <p className="ml-auto hidden text-xs text-slate-500 md:block">Drag a card to another column to move it. Use “Move…” for On Hold, Rejected or Withdrawn (a reason is needed).</p> : null}
      </div>
      {error ? <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}

      <div className="scroll-thin -mx-5 overflow-x-auto px-5 pb-3">
        <div className="flex gap-3">
          {cols.map((stage) => {
            const items = visible.filter((a) => a.stage === stage);
            const isOver = over === stage && dragging !== null;
            return (
              <section
                key={stage}
                aria-label={STAGE_LABELS[stage]}
                onDragOver={(e) => {
                  if (!editable || !dragging) return;
                  e.preventDefault();
                  setOver(stage);
                }}
                onDragLeave={() => setOver((s) => (s === stage ? null : s))}
                onDrop={(e) => {
                  e.preventDefault();
                  drop(stage);
                }}
                className={`flex w-64 shrink-0 flex-col rounded-2xl border p-2 transition ${
                  isOver ? "border-indigo-300 bg-indigo-50" : "border-slate-200/70 bg-slate-50"
                }`}
              >
                <header className="mb-2 flex items-center gap-2 px-1.5 pt-1">
                  <span className={`size-2 rounded-full ${STAGE_DOT[stage]}`} aria-hidden />
                  <h3 className="flex-1 truncate text-xs font-semibold text-slate-700">{STAGE_LABELS[stage]}</h3>
                  <span className="rounded-full bg-white px-2 py-px text-[11px] font-medium text-slate-500 tabular-nums ring-1 ring-slate-200">{items.length}</span>
                </header>
                <ul className="min-h-16 flex-1 space-y-2">
                  {items.map((a) => {
                    const stale = daysSince(a.stage_changed_at);
                    return (
                      <li
                        key={a.id}
                        draggable={editable}
                        onDragStart={(e) => {
                          setDragging(a.id);
                          e.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => {
                          setDragging(null);
                          setOver(null);
                        }}
                        className={`group rounded-xl border border-slate-200 bg-white p-3 shadow-xs transition hover:border-slate-300 hover:shadow-soft ${
                          editable ? "cursor-grab active:cursor-grabbing" : ""
                        } ${dragging === a.id ? "opacity-40" : ""}`}
                      >
                        <div className="flex items-start gap-2.5">
                          <Avatar name={a.candidate?.full_name} size="sm" />
                          <div className="min-w-0 flex-1">
                            {a.candidate ? (
                              <Link href={`/candidates/${a.candidate.id}`} className="block truncate text-sm font-medium text-slate-900 hover:text-indigo-700">
                                {a.candidate.full_name}
                              </Link>
                            ) : null}
                            <p className="truncate text-xs text-slate-500">
                              {[a.candidate?.current_title, a.candidate?.total_experience_years != null ? `${a.candidate.total_experience_years} yrs` : null].filter(Boolean).join(" · ") || "—"}
                            </p>
                          </div>
                          {editable ? <GripVertical className="size-4 shrink-0 text-slate-300 opacity-0 transition group-hover:opacity-100" aria-hidden /> : null}
                        </div>
                        <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span className="truncate">{RECORD_SOURCES[a.source]}{a.candidate?.location ? ` · ${a.candidate.location}` : ""}</span>
                          <span className={`shrink-0 tabular-nums ${stale > 7 ? "font-medium text-amber-700" : ""}`} title="Days in this stage">
                            {stale}d
                          </span>
                        </div>
                        {editable ? (
                          <details className="mt-2 border-t border-slate-100 pt-2">
                            <summary className="cursor-pointer text-[11px] font-medium text-slate-500 hover:text-slate-900">Move…</summary>
                            <div className="mt-2">
                              <StageMover applicationId={a.id} stage={a.stage} />
                            </div>
                          </details>
                        ) : null}
                      </li>
                    );
                  })}
                  {items.length === 0 ? (
                    <li className="rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-[11px] text-slate-400">{isOver ? "Drop here" : "Empty"}</li>
                  ) : null}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
