import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { Badge, EmptyState, PageHeader } from "@/components/ui";
import { formatDate, formatMoney } from "@/lib/format";
import { RECORD_SOURCES, type RecordSource } from "@/lib/constants";
import type { Candidate } from "@/lib/types";

export const metadata: Metadata = { title: "Talent Database" };

function param(v: string | string[] | undefined) {
  return typeof v === "string" ? v.trim() : "";
}

export default async function CandidatesPage({ searchParams }: PageProps<"/candidates">) {
  const sp = await searchParams;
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
  if (skill) query = query.contains("skills", [skill]);
  if (location) query = query.ilike("location", `%${clean(location)}%`);
  if (source && source in RECORD_SOURCES) query = query.eq("source", source);
  if (minExp && Number.isFinite(Number(minExp))) query = query.gte("total_experience_years", Number(minExp));
  if (maxExp && Number.isFinite(Number(maxExp))) query = query.lte("total_experience_years", Number(maxExp));
  if (maxCtc && Number.isFinite(Number(maxCtc))) query = query.lte("expected_ctc", Number(maxCtc));

  const { data, count, error } = await query;
  const candidates = (data ?? []) as (Candidate & { applications: { id: string }[] })[];
  const filtered = Boolean(q || skill || location || source || minExp || maxExp || maxCtc);

  return (
    <>
      <PageHeader
        title="Talent Database"
        description="Every candidate and resume in one searchable pool, for this vacancy and future ones."
        actions={profile.role === "owner" || profile.role === "recruiter" ? <Link href="/candidates/new" className="btn-primary">Add candidate</Link> : null}
      />

      <form action="/candidates" className="card mb-4 grid grid-cols-2 gap-3 p-4 md:grid-cols-4 xl:grid-cols-8">
        <div className="col-span-2">
          <label htmlFor="q" className="label">Search</label>
          <input id="q" name="q" defaultValue={q} className="input" placeholder="Name, email, phone, title, employer" />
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
      <p className="mt-3 text-xs text-slate-500">Natural-language search and AI matching arrive in Phase 2.</p>
    </>
  );
}
