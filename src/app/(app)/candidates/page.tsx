import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { Briefcase, CopyCheck, Sparkles, LayoutGrid, List, MapPin, Plus, Search, SlidersHorizontal, Users, Wallet } from "lucide-react";
import { Avatar, Badge, EmptyState, PageHeader, Segmented } from "@/components/ui";
import { formatDate, formatMoney } from "@/lib/format";
import { RECORD_SOURCES, type RecordSource } from "@/lib/constants";
import type { Candidate } from "@/lib/types";
import { redirect } from "next/navigation";
import { interpretSearch } from "@/lib/ai/search";
import { aiEnabled } from "@/lib/ai/client";

export const metadata: Metadata = { title: "Talent Database" };
// AI reading and matching run in server actions on this page and can take a while.
export const maxDuration = 300;

function param(v: string | string[] | undefined) {
  return typeof v === "string" ? v.trim() : "";
}

export default async function CandidatesPage({ searchParams }: PageProps<"/candidates">) {
  const sp = await searchParams;
  const ask = param(sp.ask);
  if (ask) {
    // Natural-language search: turn the request into ordinary filters the recruiter can see and adjust.
    const { filters, method, error: aiError } = await interpretSearch(ask.slice(0, 500));
    const next = new URLSearchParams({ asked: ask.slice(0, 500), via: method });
    for (const [k, v] of Object.entries(filters)) if (v !== null && v !== "") next.set(k, String(v));
    if (aiError) next.set("ai_error", aiError.slice(0, 200));
    redirect(`/candidates?${next.toString()}`);
  }
  const asked = param(sp.asked);
  const via = param(sp.via);
  const aiError = param(sp.ai_error);
  const kw = param(sp.kw);
  const maxNotice = param(sp.max_notice);
  const q = param(sp.q);
  const skill = param(sp.skill);
  const location = param(sp.location);
  const source = param(sp.source);
  const minExp = param(sp.min_exp);
  const maxExp = param(sp.max_exp);
  const maxCtc = param(sp.max_ctc);
  const view = sp.view === "table" ? "table" : "grid";
  const sortKey = param(sp.sort);
  const SORTS: Record<string, { label: string; col: string; asc: boolean }> = {
    newest: { label: "Recently added", col: "created_at", asc: false },
    name: { label: "Name A–Z", col: "full_name", asc: true },
    exp_desc: { label: "Most experienced", col: "total_experience_years", asc: false },
    exp_asc: { label: "Least experienced", col: "total_experience_years", asc: true },
    ctc_asc: { label: "Lowest expected CTC", col: "expected_ctc", asc: true },
  };
  const sort = SORTS[sortKey] ? sortKey : "newest";

  const profile = await getCurrentProfile();
  const supabase = await createClient();
  const clean = (s: string) => s.replace(/[%,()*]/g, " ").trim();

  let query = supabase
    .from("candidates")
    .select("*, applications(id)", { count: "exact" })
    .order(SORTS[sort].col, { ascending: SORTS[sort].asc, nullsFirst: false })
    .limit(200);
  if (q) {
    const s = clean(q);
    query = query.or(`full_name.ilike.%${s}%,email.ilike.%${s}%,current_title.ilike.%${s}%,current_employer.ilike.%${s}%,phone.ilike.%${s}%`);
  }
  if (kw) query = query.textSearch("search_vector", kw, { type: "websearch", config: "english" });
  if (skill) query = query.textSearch("search_vector", skill, { type: "plain", config: "english" });
  if (maxNotice && Number.isFinite(Number(maxNotice))) query = query.lte("notice_period_days", Number(maxNotice));
  if (location) query = query.ilike("location", `%${clean(location)}%`);
  if (source && source in RECORD_SOURCES) query = query.eq("source", source);
  if (minExp && Number.isFinite(Number(minExp))) query = query.gte("total_experience_years", Number(minExp));
  if (maxExp && Number.isFinite(Number(maxExp))) query = query.lte("total_experience_years", Number(maxExp));
  if (maxCtc && Number.isFinite(Number(maxCtc))) query = query.lte("expected_ctc", Number(maxCtc));

  const { data, count, error } = await query;
  const candidates = (data ?? []) as (Candidate & { applications: { id: string }[] })[];
  const filtered = Boolean(q || kw || skill || location || source || minExp || maxExp || maxCtc || maxNotice);
  const advanced = Boolean(kw || skill || location || minExp || maxExp || maxCtc || maxNotice);
  const canSeeDuplicates = profile.role !== "viewer";
  const { count: openDuplicates } = canSeeDuplicates
    ? await supabase.from("candidate_duplicates").select("id", { count: "exact", head: true }).eq("status", "open")
    : { count: 0 };
  const current = new URLSearchParams(
    Object.entries({ q, kw, skill, location, source, min_exp: minExp, max_exp: maxExp, max_ctc: maxCtc, max_notice: maxNotice, sort: sort === "newest" ? "" : sort }).filter(([, v]) => v) as [string, string][],
  );
  const viewHref = (v: string) => {
    const p = new URLSearchParams(current);
    if (v !== "grid") p.set("view", v);
    return `/candidates${p.toString() ? `?${p}` : ""}`;
  };
  const sourceHref = (src: string) => {
    const p = new URLSearchParams(current);
    if (src) p.set("source", src);
    else p.delete("source");
    if (view !== "grid") p.set("view", view);
    return `/candidates${p.toString() ? `?${p}` : ""}`;
  };
  const topSources = ["linkedin", "outlook", "careers_page", "job_portal", "referral", "manual"] as const;

  return (
    <>
      <PageHeader
        eyebrow="Resume vault"
        title="Talent Database"
        description="Every candidate and resume in one searchable pool, for this vacancy and future ones."
        actions={
          <>
            {canSeeDuplicates ? (
              <Link href="/candidates/duplicates" className="btn-secondary">
                <CopyCheck className="size-4" aria-hidden /> Possible duplicates
                {openDuplicates ? <span className="rounded-full bg-amber-100 px-1.5 text-xs font-semibold text-amber-800 tabular-nums">{openDuplicates}</span> : null}
              </Link>
            ) : null}
            {profile.role === "owner" || profile.role === "recruiter" ? <Link href="/candidates/new" className="btn-primary"><Plus className="size-4" aria-hidden /> Add candidate</Link> : null}
          </>
        }
      />

      <form action="/candidates" className="relative mb-4 overflow-hidden rounded-2xl border border-indigo-200 bg-linear-to-r from-indigo-50 via-white to-violet-50 p-4 shadow-soft">
        <label htmlFor="ask" className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900">
          <span className="flex size-6 items-center justify-center rounded-md bg-linear-to-br from-indigo-500 to-violet-500 text-on-accent"><Sparkles className="size-3.5" aria-hidden /></span>
          Ask the talent pool
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            id="ask"
            name="ask"
            defaultValue={asked}
            className="input min-w-64 flex-1 py-2.5"
            placeholder="e.g. Finance candidates in Chennai with around 4 years of experience and expected CTC below 8 LPA"
          />
          <button type="submit" className="btn-primary py-2.5"><Sparkles className="size-4" aria-hidden /> Ask</button>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          {aiEnabled() ? "Your words are turned into the filters below, which you can adjust." : "AI is off: the request is read with simple patterns (place, years, CTC, notice) and the remaining words are searched as keywords."}
        </p>
      </form>

      {asked ? (
        <div className="mb-4 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
          <p>
            <span className="font-medium">&ldquo;{asked}&rdquo;</span> read {via === "ai" ? "by AI" : "with simple patterns"} as:{" "}
            {[
              kw && `keywords ${kw}`,
              skill && `skill ${skill}`,
              location && `location ${location}`,
              (minExp || maxExp) && `${minExp || 0}–${maxExp || "any"} years`,
              maxCtc && `expected CTC up to ${maxCtc} LPA`,
              maxNotice && `notice up to ${maxNotice} days`,
            ].filter(Boolean).join(" · ") || "no filters"}
            . Adjust the filters below if this is not what you meant.
          </p>
          {aiError ? <p className="mt-1 text-xs text-amber-800">AI search failed ({aiError}); used simple patterns instead.</p> : null}
          <p className="mt-1 text-xs">Candidates with unknown CTC or notice period are left out by those filters; clear them to include everyone.</p>
        </div>
      ) : null}

      <form action="/candidates" className="card mb-4 p-4">
        {view !== "grid" ? <input type="hidden" name="view" value={view} /> : null}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-64 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <label htmlFor="q" className="sr-only">Search</label>
            <input id="q" name="q" defaultValue={q} className="input py-2.5 pl-9" placeholder="Search name, email, phone, title or employer" />
          </div>
          <label htmlFor="sort" className="sr-only">Sort</label>
          <select id="sort" name="sort" defaultValue={sort} className="input w-48 py-2.5">
            {Object.entries(SORTS).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>
          <button type="submit" className="btn-primary py-2.5">Search</button>
          {filtered ? <Link href={view === "grid" ? "/candidates" : "/candidates?view=table"} className="btn-ghost py-2.5">Clear</Link> : null}
        </div>
        <details className="group mt-3" open={advanced}>
          <summary className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900">
            <SlidersHorizontal className="size-4" aria-hidden /> More filters{advanced ? " (active)" : ""}
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
            <div className="col-span-2">
              <label htmlFor="kw" className="label">Keywords (profile and resume)</label>
              <input id="kw" name="kw" defaultValue={kw} className="input" placeholder="e.g. finance or accounts" />
            </div>
            <div>
              <label htmlFor="skill" className="label">Skill</label>
              <input id="skill" name="skill" defaultValue={skill} className="input" placeholder="e.g. GST" />
            </div>
            <div>
              <label htmlFor="location" className="label">Location</label>
              <input id="location" name="location" defaultValue={location} className="input" />
            </div>
            <div>
              <label htmlFor="min_exp" className="label">Min yrs</label>
              <input id="min_exp" name="min_exp" type="number" step="0.5" min={0} defaultValue={minExp} className="input" />
            </div>
            <div>
              <label htmlFor="max_exp" className="label">Max yrs</label>
              <input id="max_exp" name="max_exp" type="number" step="0.5" min={0} defaultValue={maxExp} className="input" />
            </div>
            <div>
              <label htmlFor="max_ctc" className="label">Max expected CTC</label>
              <input id="max_ctc" name="max_ctc" type="number" step="0.1" min={0} defaultValue={maxCtc} className="input" placeholder="LPA" />
            </div>
            <div>
              <label htmlFor="max_notice" className="label">Max notice (days)</label>
              <input id="max_notice" name="max_notice" type="number" min={0} defaultValue={maxNotice} className="input" />
            </div>
            <div>
              <label htmlFor="source" className="label">Source</label>
              <select id="source" name="source" defaultValue={source} className="input">
                <option value="">Any</option>
                {Object.entries(RECORD_SOURCES).map(([k, l]) => (
                  <option key={k} value={k}>{l}</option>
                ))}
              </select>
            </div>
          </div>
        </details>
      </form>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <nav aria-label="Quick source filter" className="flex flex-wrap gap-1.5">
          <Link href={sourceHref("")} className={!source ? "chip-on" : "chip-off"}>All sources</Link>
          {topSources.map((k) => (
            <Link key={k} href={sourceHref(k)} className={source === k ? "chip-on" : "chip-off"}>{RECORD_SOURCES[k]}</Link>
          ))}
        </nav>
        <span className="ml-auto text-sm text-slate-500 tabular-nums">{count ?? candidates.length} candidate{count === 1 ? "" : "s"}</span>
        <Segmented
          label="View"
          items={[
            { href: viewHref("grid"), label: <><LayoutGrid className="size-4" aria-hidden /><span className="sr-only">Cards</span></>, active: view === "grid" },
            { href: viewHref("table"), label: <><List className="size-4" aria-hidden /><span className="sr-only">Table</span></>, active: view === "table" },
          ]}
        />
      </div>

      {error ? <p className="text-sm text-red-600">{error.message}</p> : null}

      {candidates.length === 0 ? (
        <EmptyState icon={Users} title={filtered ? "No candidates match these filters" : "The talent pool is empty"}>
          {filtered ? "Try widening the filters." : "Add a candidate and upload their resume to get started."}
        </EmptyState>
      ) : view === "grid" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {candidates.map((c) => (
            <Link key={c.id} href={`/candidates/${c.id}`} className="card group flex min-w-0 flex-col p-5 transition duration-200 hover:-translate-y-0.5 hover:shadow-lift">
              <div className="flex items-start gap-3">
                <Avatar name={c.full_name} size="lg" />
                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-semibold text-slate-900 group-hover:text-indigo-700">{c.full_name}</h2>
                  <p className="truncate text-sm text-slate-500">{[c.current_title, c.current_employer].filter(Boolean).join(" at ") || "—"}</p>
                </div>
                {c.applications.length ? <Badge tone="indigo">{c.applications.length} applied</Badge> : <Badge>Pool</Badge>}
              </div>
              <ul className="mt-4 grid grid-cols-3 gap-2 text-xs">
                <li className="rounded-lg bg-slate-50 px-2.5 py-2">
                  <span className="flex items-center gap-1 text-slate-500"><Briefcase className="size-3" aria-hidden />Exp</span>
                  <span className="mt-0.5 block font-semibold text-slate-900">{c.total_experience_years != null ? `${c.total_experience_years} yrs` : "—"}</span>
                </li>
                <li className="rounded-lg bg-slate-50 px-2.5 py-2">
                  <span className="flex items-center gap-1 text-slate-500"><Wallet className="size-3" aria-hidden />Exp. CTC</span>
                  <span className="mt-0.5 block truncate font-semibold text-slate-900">{formatMoney(c.expected_ctc, c.ctc_currency, c.ctc_unit) ?? "—"}</span>
                </li>
                <li className="rounded-lg bg-slate-50 px-2.5 py-2">
                  <span className="flex items-center gap-1 text-slate-500"><MapPin className="size-3" aria-hidden />City</span>
                  <span className="mt-0.5 block truncate font-semibold text-slate-900">{c.location ?? "—"}</span>
                </li>
              </ul>
              <div className="mt-3 flex flex-wrap gap-1">
                {c.skills.slice(0, 5).map((s) => (
                  <Badge key={s}>{s}</Badge>
                ))}
                {c.skills.length > 5 ? <span className="px-1 text-xs text-slate-500">+{c.skills.length - 5}</span> : null}
              </div>
              <p className="mt-auto pt-4 text-xs text-slate-500">{RECORD_SOURCES[c.source as RecordSource]} · added {formatDate(c.created_at)}</p>
            </Link>
          ))}
        </div>
      ) : (
        <div className="card scroll-thin overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="border-b border-slate-100 text-left text-xs font-medium text-slate-500">
              <tr>
                <th className="px-4 py-3">Candidate</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Experience</th>
                <th className="px-4 py-3">Skills</th>
                <th className="px-4 py-3">Expected CTC</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Added</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {candidates.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <Avatar name={c.full_name} size="sm" />
                      <div className="min-w-0">
                        <Link href={`/candidates/${c.id}`} className="font-medium text-slate-900 hover:text-indigo-700">{c.full_name}</Link>
                        <p className="text-xs text-slate-500">
                          {[c.current_title, c.current_employer].filter(Boolean).join(" at ") || "—"}
                          {c.applications.length ? ` · ${c.applications.length} application${c.applications.length === 1 ? "" : "s"}` : ""}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{c.location ?? "—"}</td>
                  <td className="px-4 py-3 text-slate-700">{c.total_experience_years != null ? `${c.total_experience_years} yrs` : "—"}</td>
                  <td className="px-4 py-3">
                    <div className="flex max-w-xs flex-wrap gap-1">
                      {c.skills.slice(0, 4).map((s) => (
                        <Badge key={s}>{s}</Badge>
                      ))}
                      {c.skills.length > 4 ? <span className="text-xs text-slate-500">+{c.skills.length - 4}</span> : null}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{formatMoney(c.expected_ctc, c.ctc_currency, c.ctc_unit) ?? <span className="text-slate-400">Unknown</span>}</td>
                  <td className="px-4 py-3 text-slate-700">{RECORD_SOURCES[c.source as RecordSource]}</td>
                  <td className="px-4 py-3 text-slate-500">{formatDate(c.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
