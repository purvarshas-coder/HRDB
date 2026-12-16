import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { Badge, EmptyState, PageHeader } from "@/components/ui";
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

  const profile = await getCurrentProfile();
  const supabase = await createClient();
  const clean = (s: string) => s.replace(/[%,()*]/g, " ").trim();

  let query = supabase
    .from("candidates")
    .select("*, applications(id)", { count: "exact" })
    .order("created_at", { ascending: false })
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
  const canSeeDuplicates = profile.role !== "viewer";
  const { count: openDuplicates } = canSeeDuplicates
    ? await supabase.from("candidate_duplicates").select("id", { count: "exact", head: true }).eq("status", "open")
    : { count: 0 };

  return (
    <>
      <PageHeader
        title="Talent Database"
        description="Every candidate and resume in one searchable pool, for this vacancy and future ones."
        actions={
          <>
            {canSeeDuplicates ? (
              <Link href="/candidates/duplicates" className="btn-secondary">
                Possible duplicates{openDuplicates ? ` (${openDuplicates})` : ""}
              </Link>
            ) : null}
            {profile.role === "owner" || profile.role === "recruiter" ? <Link href="/candidates/new" className="btn-primary">Add candidate</Link> : null}
          </>
        }
      />

      <form action="/candidates" className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-64 flex-1">
          <label htmlFor="ask" className="label">Ask the talent pool</label>
          <input
            id="ask"
            name="ask"
            defaultValue={asked}
            className="input"
            placeholder="e.g. Finance candidates in Chennai with around 4 years of experience and expected CTC below 8 LPA"
          />
        </div>
        <button type="submit" className="btn-primary">Search</button>
        <p className="w-full text-xs text-slate-500">
          {aiEnabled() ? "Your words are turned into the filters below, which you can adjust." : "AI is off: the request is read with simple patterns (place, years, CTC, notice) and the remaining words are searched as keywords."}
        </p>
      </form>

      {asked ? (
        <div className="mb-4 rounded-md border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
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
          <p className="mt-1 text-xs text-sky-800">Candidates with unknown CTC or notice period are left out by those filters; clear them to include everyone.</p>
        </div>
      ) : null}

      <form action="/candidates" className="card mb-4 grid grid-cols-2 gap-3 p-4 md:grid-cols-4 xl:grid-cols-8">
        <div className="col-span-2">
          <label htmlFor="q" className="label">Search</label>
          <input id="q" name="q" defaultValue={q} className="input" placeholder="Name, email, phone, title, employer" />
        </div>
        <div>
          <label htmlFor="skill" className="label">Skill</label>
          <input id="skill" name="skill" defaultValue={skill} className="input" placeholder="e.g. GST" />
        </div>
        <div className="col-span-2">
          <label htmlFor="kw" className="label">Keywords (profile and resume)</label>
          <input id="kw" name="kw" defaultValue={kw} className="input" placeholder='e.g. finance or accounts' />
        </div>
        <div>
          <label htmlFor="max_notice" className="label">Max notice (days)</label>
          <input id="max_notice" name="max_notice" type="number" min={0} defaultValue={maxNotice} className="input" />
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
          <label htmlFor="source" className="label">Source</label>
          <select id="source" name="source" defaultValue={source} className="input">
            <option value="">Any</option>
            {Object.entries(RECORD_SOURCES).map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </select>
        </div>
        <div className="col-span-2 flex items-end gap-2 md:col-span-4 xl:col-span-8">
          <button type="submit" className="btn-secondary">Apply filters</button>
          {filtered ? <Link href="/candidates" className="btn-ghost">Clear</Link> : null}
          <span className="ml-auto text-sm text-slate-500">{count ?? candidates.length} candidate{count === 1 ? "" : "s"}</span>
        </div>
      </form>

      {error ? <p className="text-sm text-red-600">{error.message}</p> : null}

      {candidates.length === 0 ? (
        <EmptyState title={filtered ? "No candidates match these filters" : "The talent pool is empty"}>
          {filtered ? "Try widening the filters." : "Add a candidate and upload their resume to get started."}
        </EmptyState>
      ) : (
        <div className="card overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium tracking-wide text-slate-500 uppercase">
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
                    <Link href={`/candidates/${c.id}`} className="font-medium text-slate-900 hover:underline">{c.full_name}</Link>
                    <p className="text-xs text-slate-500">
                      {[c.current_title, c.current_employer].filter(Boolean).join(" at ") || "—"}
                      {c.applications.length ? ` · ${c.applications.length} application${c.applications.length === 1 ? "" : "s"}` : ""}
                    </p>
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
