import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { Briefcase, Globe, Inbox, Link2, Mail, MailOpen, Network, PenLine, Plug, UserPlus, UserSearch } from "lucide-react";
import { Avatar, Badge, Card, EmptyState, PageHeader, Segmented, StageBadge } from "@/components/ui";
import { outlookConfig } from "@/lib/outlook/signin";
import { formatDateTime, olderThan } from "@/lib/format";
import { INBOUND_STATUSES, type InboundStatus } from "@/lib/constants";
import type { InboundMessage } from "@/lib/types";
import { LeadStatusButton, LeadSync, LinkLead } from "./lead-controls";
import { QuickAdd } from "./quick-add";
import { aiEnabled } from "@/lib/ai/client";
import { StageMover } from "@/components/stage-mover";
import { daysAgoISO, formatDate } from "@/lib/format";
import { RECORD_SOURCES, type PipelineStage, type RecordSource } from "@/lib/constants";

export const metadata: Metadata = { title: "Incoming Leads" };
// Fetching mail and reading resumes run in server actions on this page.
export const maxDuration = 300;

const INBOUND_TONE: Record<InboundStatus, "blue" | "green" | "amber" | "slate" | "red"> = {
  new: "blue",
  processed: "green",
  needs_review: "amber",
  ignored: "slate",
  failed: "red",
};
const FILTERS = { all: "All", needs_review: "Needs review", processed: "Processed", ignored: "Ignored" } as const;

/** Each source gets its own space. "Manual" covers everything added by hand. */
const SOURCE_TABS = {
  all: { label: "All sources", sources: null, icon: Inbox, blurb: "Every incoming lead, whatever the source." },
  linkedin: {
    label: "LinkedIn",
    sources: ["linkedin"],
    icon: Network,
    blurb: "Applications through the apply link in your LinkedIn posts, LinkedIn application emails, and LinkedIn messages you paste in.",
  },
  outlook: { label: "Outlook email", sources: ["outlook"], icon: Mail, blurb: "Resumes and job applications sent to the recruiting mailbox. Other email is skipped." },
  careers_page: { label: "Careers page", sources: ["careers_page"], icon: Globe, blurb: "People who applied directly on your careers page." },
  job_portal: { label: "Job portals", sources: ["job_portal"], icon: Briefcase, blurb: "Applications forwarded by Naukri, Indeed, foundit and other job sites." },
  manual: { label: "Manual", sources: ["manual", "whatsapp", "referral", "chatgpt", "other"], icon: PenLine, blurb: "Leads added by hand: WhatsApp messages, referrals and anything else." },
} as const satisfies Record<string, { label: string; sources: readonly RecordSource[] | null; icon: unknown; blurb: string }>;
type SourceTab = keyof typeof SOURCE_TABS;
const tabOf = (src: RecordSource): SourceTab => (Object.entries(SOURCE_TABS).find(([k, t]) => k !== "all" && (t.sources as readonly string[] | null)?.includes(src))?.[0] as SourceTab) ?? "manual";
const SOURCE_TONE: Record<SourceTab, string> = {
  all: "bg-slate-100 text-slate-600",
  linkedin: "bg-sky-50 text-sky-800",
  outlook: "bg-blue-50 text-blue-700",
  careers_page: "bg-violet-50 text-violet-700",
  job_portal: "bg-amber-50 text-amber-800",
  manual: "bg-emerald-50 text-emerald-700",
};

type InboundRow = InboundMessage & {
  job: { id: string; title: string } | null;
  candidate: { id: string; full_name: string } | null;
};

type LeadRow = {
  id: string;
  stage: PipelineStage;
  source: RecordSource;
  applied_at: string;
  candidate: { id: string; full_name: string; current_title: string | null; location: string | null; total_experience_years: number | null } | null;
  job: { id: string; title: string } | null;
};

export default async function LeadsPage({ searchParams }: PageProps<"/leads">) {
  const sp = await searchParams;
  const filter = (typeof sp.view === "string" && sp.view in FILTERS ? sp.view : "all") as keyof typeof FILTERS;
  const tab = (typeof sp.source === "string" && sp.source in SOURCE_TABS ? sp.source : "all") as SourceTab;
  const group = SOURCE_TABS[tab].sources as RecordSource[] | null;
  const href = (o: { source?: SourceTab; view?: keyof typeof FILTERS }) => {
    const q = new URLSearchParams();
    const src = o.source ?? tab;
    const v = o.view ?? filter;
    if (src !== "all") q.set("source", src);
    if (v !== "all") q.set("view", v);
    return q.size ? `/leads?${q}` : "/leads";
  };
  const profile = await getCurrentProfile();
  const supabase = await createClient();
  const twoWeeksAgo = daysAgoISO(14);

  let leadsQuery = supabase
    .from("applications")
    .select("id, stage, source, applied_at, candidate:candidates(id, full_name, current_title, location, total_experience_years), job:jobs(id, title)")
    .in("stage", ["new", "ai_review_ready"])
    .order("applied_at", { ascending: false });
  if (group) leadsQuery = leadsQuery.in("source", group);
  const [{ data: leads }, { data: unlinked }, { data: integrations }] = await Promise.all([
    leadsQuery,
    profile.role === "viewer"
      ? Promise.resolve({ data: [] })
      : supabase
          .from("candidates")
          .select("id, full_name, current_title, source, created_at, applications(id)")
          .gte("created_at", twoWeeksAgo)
          .order("created_at", { ascending: false }),
    supabase.from("integrations").select("provider, display_name, status, planned_phase, last_synced_at, last_error, notes, config").order("planned_phase"),
  ]);
  const seesInbox = profile.role !== "viewer";
  let inboxQuery = supabase
    .from("inbound_messages")
    .select("*, job:jobs(id, title), candidate:candidates(id, full_name)")
    .order("received_at", { ascending: false })
    .limit(50);
  if (filter !== "all") inboxQuery = inboxQuery.eq("status", filter);
  if (group) inboxQuery = inboxQuery.in("source", group);
  const [{ data: inboxRows }, { count: queued }, { data: openJobs }, { count: careersLive }, { data: sourceRows }] = seesInbox
    ? await Promise.all([
        inboxQuery,
        supabase.from("inbound_messages").select("id", { count: "exact", head: true }).eq("status", "new").lt("attempts", 3),
        supabase.from("jobs").select("id, title, reference_code").eq("status", "open").order("title"),
        supabase.from("job_postings").select("id", { count: "exact", head: true }).eq("channel", "careers_page").eq("status", "published"),
        supabase.from("inbound_messages").select("source").neq("status", "ignored").limit(5000),
      ])
    : [{ data: [] }, { count: 0 }, { data: [] }, { count: 0 }, { data: [] }];
  const counts: Record<SourceTab, number> = { all: 0, linkedin: 0, outlook: 0, careers_page: 0, job_portal: 0, manual: 0 };
  for (const r of (sourceRows ?? []) as { source: RecordSource }[]) {
    counts.all++;
    counts[tabOf(r.source)]++;
  }
  const inbox = (inboxRows ?? []) as unknown as InboundRow[];

  const rows = (leads ?? []) as unknown as LeadRow[];
  const unassigned = ((unlinked ?? []) as { id: string; full_name: string; current_title: string | null; source: RecordSource; created_at: string; applications: { id: string }[] }[]).filter(
    (c) => c.applications.length === 0 && (!group || group.includes(c.source)),
  );
  const canMove = profile.role === "owner" || profile.role === "recruiter";
  const intake = (integrations ?? []).filter((i) => ["linkedin", "outlook", "whatsapp", "careers_page"].includes(i.provider));
  const outlookReady = canMove ? Boolean(await outlookConfig(supabase)) : false;
  const outlook = intake.find((i) => i.provider === "outlook");
  const outlookFilter = ((outlook as { config?: unknown } | undefined)?.config as { filter?: { kept?: number; skipped?: number } } | undefined)?.filter;
  const stale = olderThan(outlook?.last_synced_at, 5);
  const autoSync = canMove && ((outlookReady && outlook?.status !== "error" && stale) || (queued ?? 0) > 0);
  const channelState = (i: { provider: string; status: string; planned_phase: number | null; last_synced_at: string | null }) => {
    if (i.provider === "careers_page") return { tone: "on", text: `Live · ${careersLive ?? 0} open post${careersLive === 1 ? "" : "s"}` };
    if (i.provider === "outlook") {
      if (!outlookReady) return { tone: "off", text: "Not connected · connect in Settings" };
      if (i.status === "connected") {
        const f = outlookFilter?.skipped ? ` · ${outlookFilter.skipped} non-application email${outlookFilter.skipped === 1 ? "" : "s"} skipped` : "";
        return { tone: "on", text: i.last_synced_at ? `Connected · checked ${formatDateTime(i.last_synced_at)}${f}` : "Connected" };
      }
      if (i.status === "error") return { tone: "err", text: "Error · see Settings" };
      return { tone: "off", text: "Waiting for admin approval" };
    }
    if (i.provider === "linkedin") return i.status === "connected" ? { tone: "on", text: "Sharing posts · applications via the apply link" } : { tone: "off", text: "Apply link in posts · paste DMs with Quick add" };
    return { tone: "off", text: i.status === "not_connected" ? `Not connected · Phase ${i.planned_phase}` : i.status.replace("_", " ") };
  };

  return (
    <>
      <PageHeader
        title="Incoming Leads"
        eyebrow="Hiring"
        description="Applications from LinkedIn, Outlook email, the careers page, job portals and manual entry, each in its own space and linked to the right vacancy where possible."
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {intake.map((i) => {
          const st = channelState(i);
          const on = st.tone === "on";
          const err = st.tone === "err";
          return (
            <Link key={i.provider} href={i.provider === "careers_page" ? "/careers" : i.provider === "linkedin" ? "/leads?source=linkedin" : i.provider === "outlook" ? "/leads?source=outlook" : "/settings#integrations"} className="card flex min-w-0 items-start gap-3 px-3 py-3 transition hover:shadow-lift sm:items-center sm:px-4">
              <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${on ? "bg-emerald-50 text-emerald-700" : err ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-500"}`}>
                {i.provider === "outlook" ? <Mail className="size-4" aria-hidden /> : i.provider === "careers_page" ? <Globe className="size-4" aria-hidden /> : <Plug className="size-4" aria-hidden />}
              </span>
              <div className="min-w-0">
                <p className="text-sm leading-snug font-medium text-slate-900 sm:truncate">{i.display_name}</p>
                <p className={`text-xs leading-snug sm:truncate ${on ? "text-emerald-700" : err ? "text-red-700" : "text-slate-500"}`}>{st.text}</p>
              </div>
            </Link>
          );
        })}
      </div>


      {seesInbox ? (
        <nav aria-label="Lead source" className="mb-4 flex flex-wrap gap-2">
          {(Object.entries(SOURCE_TABS) as [SourceTab, (typeof SOURCE_TABS)[SourceTab]][]).map(([k, t]) => {
            const active = tab === k;
            const Icon = t.icon;
            return (
              <Link
                key={k}
                href={href({ source: k, view: "all" })}
                aria-current={active ? "page" : undefined}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition ${
                  active ? "border-indigo-300 bg-indigo-50 text-indigo-900 shadow-sm" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
                }`}
              >
                <Icon className="size-4" aria-hidden />
                {t.label}
                <span className={`rounded-full px-1.5 text-xs tabular-nums ${active ? "bg-indigo-100 text-indigo-800" : "bg-slate-100 text-slate-500"}`}>{counts[k]}</span>
              </Link>
            );
          })}
        </nav>
      ) : null}

      {canMove ? (
        <details className="card mb-6 px-4 py-4 sm:px-5" open={tab === "manual" || tab === "linkedin"}>
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-slate-900">
            <span className="inline-flex items-center gap-2"><UserPlus className="size-4 text-indigo-600" aria-hidden /> Quick add a lead</span>
            <span className="font-normal text-slate-500"><span className="hidden sm:inline">· </span>paste a LinkedIn or WhatsApp message, or drop a resume</span>
          </summary>
          <div className="mt-4">
            <QuickAdd jobs={openJobs ?? []} aiOn={aiEnabled()} defaultSource={tab === "manual" ? "whatsapp" : "linkedin"} />
          </div>
        </details>
      ) : null}

      {seesInbox ? (
        <Card
          title={tab === "all" ? "Inbox" : `${SOURCE_TABS[tab].label} leads`}
          subtitle={SOURCE_TABS[tab].blurb}
          icon={MailOpen}
          className="mb-6"
          actions={canMove ? <LeadSync auto={autoSync} outlookReady={outlookReady} /> : null}
        >
          <div className="mb-4">
            <Segmented
              label="Filter"
              items={(Object.entries(FILTERS) as [keyof typeof FILTERS, string][]).map(([k, l]) => ({ href: href({ view: k }), label: l, active: filter === k }))}
            />
          </div>
          {inbox.length === 0 ? (
            <EmptyState title={filter === "all" ? (tab === "all" ? "No incoming leads yet" : `No ${SOURCE_TABS[tab].label} leads yet`) : "Nothing here"} icon={Inbox}>
              {filter !== "all"
                ? null
                : tab === "linkedin"
                  ? "Share a job post on LinkedIn with its apply link, or paste a LinkedIn message with Quick add above."
                  : tab === "manual"
                    ? "Use Quick add above for WhatsApp messages, referrals and anything else."
                    : tab === "job_portal"
                      ? "Application emails from job portals with a resume attached appear here once Outlook is connected."
                      : tab === "outlook" && !outlookReady
                        ? "Outlook emails appear here once the mailbox is connected in Settings."
                : outlookReady
                  ? "New emails to the recruiting mailbox and careers-page applications appear here."
                  : "Careers-page applications appear here. Outlook emails will too, once the mailbox is connected in Settings."}
            </EmptyState>
          ) : (
            <ul className="divide-y divide-slate-100">
              {inbox.map((m) => (
                <li key={m.id} className="flex flex-wrap items-start gap-3 py-3 text-sm">
                  {(() => {
                    const t = tabOf(m.source);
                    const Icon = SOURCE_TABS[t].icon;
                    return (
                      <span className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg ${SOURCE_TONE[t]}`}>
                        <Icon className="size-4" aria-hidden />
                        <span className="sr-only">{RECORD_SOURCES[m.source]}</span>
                      </span>
                    );
                  })()}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {m.candidate ? (
                        <Link href={`/candidates/${m.candidate.id}`} className="font-medium text-slate-900 hover:text-indigo-700">{m.candidate.full_name}</Link>
                      ) : (
                        <span className="font-medium text-slate-900">{m.from_name ?? m.from_email ?? "Unknown sender"}</span>
                      )}
                      <Badge tone={INBOUND_TONE[m.status]}>{INBOUND_STATUSES[m.status]}</Badge>
                      <span className={`rounded-md px-1.5 py-0.5 text-xs font-medium ${SOURCE_TONE[tabOf(m.source)]}`}>
                        {RECORD_SOURCES[m.source]}
                        {m.provider === "careers_page" && m.source !== "careers_page" ? " · via careers page" : m.provider === "manual" ? " · added by hand" : m.provider === "outlook" && m.source !== "outlook" ? " · by email" : ""}
                      </span>
                      <span className="text-xs text-slate-400">{formatDateTime(m.received_at)}</span>
                    </div>
                    <p className="truncate text-slate-700">{m.subject ?? "(no subject)"}</p>
                    <p className="text-xs text-slate-500">
                      {m.job ? <>Vacancy: <Link href={`/jobs/${m.job.id}`} className="link">{m.job.title}</Link> · {m.job_match_reason}</> : m.job_match_reason ?? "Not linked to a vacancy yet"}
                      {m.attachment_names.length ? ` · ${m.attachment_names.join(", ")}` : ""}
                    </p>
                    {m.status_note ? <p className="text-xs text-slate-500">{m.status_note}</p> : null}
                    {m.provider === "outlook" && m.intake_reason ? <p className="text-xs text-slate-400">Picked up because: {m.intake_reason}</p> : null}
                  </div>
                  {canMove ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!m.job && m.candidate && m.status !== "ignored" ? <LinkLead id={m.id} jobs={openJobs ?? []} current={null} /> : null}
                      {m.status === "needs_review" || m.status === "new" ? <LeadStatusButton id={m.id} to="ignored" label="Ignore" /> : null}
                      {m.status === "failed" || m.status === "ignored" ? <LeadStatusButton id={m.id} to="new" label={m.status === "failed" ? "Retry" : "Restore"} /> : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}

      <Card title="Awaiting review" subtitle={`${rows.length} ${tab === "all" ? "" : `${SOURCE_TABS[tab].label} `}application${rows.length === 1 ? "" : "s"} need a first look`} icon={Inbox} className="mb-6">
        {rows.length === 0 ? (
          <EmptyState title="No applications waiting for review" icon={Inbox}>New applications appear here first.</EmptyState>
        ) : (
          <>
          <ul className="divide-y divide-slate-100 sm:hidden">
            {rows.map((r) => (
              <li key={r.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                <div className="flex items-start gap-3">
                  <Avatar name={r.candidate?.full_name} size="sm" />
                  <div className="min-w-0 flex-1">
                    {r.candidate ? <Link href={`/candidates/${r.candidate.id}`} className="text-sm font-medium text-slate-900 hover:text-indigo-700">{r.candidate.full_name}</Link> : null}
                    <p className="text-xs text-slate-500">
                      {[r.candidate?.current_title, r.candidate?.location, r.candidate?.total_experience_years != null ? `${r.candidate.total_experience_years} yrs` : null].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <StageBadge stage={r.stage} />
                </div>
                <p className="pl-10 text-xs text-slate-500">
                  {r.job ? <Link href={`/jobs/${r.job.id}`} className="link">{r.job.title}</Link> : "No vacancy"} · {RECORD_SOURCES[r.source]} · {formatDate(r.applied_at)}
                </p>
                {canMove ? <div className="pl-10"><StageMover applicationId={r.id} stage={r.stage} /></div> : null}
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="min-w-full text-sm">
              <thead className="border-b border-slate-100 text-left text-xs font-medium text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Candidate</th>
                  <th className="py-2 pr-4">Vacancy</th>
                  <th className="py-2 pr-4">Source</th>
                  <th className="py-2 pr-4">Received</th>
                  <th className="py-2 pr-4">Stage</th>
                  {canMove ? <th className="py-2">Action</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-3">
                        <Avatar name={r.candidate?.full_name} size="sm" />
                        <div className="min-w-0">
                          {r.candidate ? <Link href={`/candidates/${r.candidate.id}`} className="font-medium text-slate-900 hover:text-indigo-700">{r.candidate.full_name}</Link> : null}
                          <p className="text-xs text-slate-500">
                            {[r.candidate?.current_title, r.candidate?.location, r.candidate?.total_experience_years != null ? `${r.candidate.total_experience_years} yrs` : null].filter(Boolean).join(" · ")}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-4">{r.job ? <Link href={`/jobs/${r.job.id}`} className="link">{r.job.title}</Link> : "—"}</td>
                    <td className="py-3 pr-4 text-slate-700">{RECORD_SOURCES[r.source]}</td>
                    <td className="py-3 pr-4 text-slate-500">{formatDate(r.applied_at)}</td>
                    <td className="py-3 pr-4"><StageBadge stage={r.stage} /></td>
                    {canMove ? <td className="w-64 py-3"><StageMover applicationId={r.id} stage={r.stage} /></td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>

      {profile.role !== "viewer" ? (
        <Card title="Unassigned review queue" subtitle={`${unassigned.length} new in the pool, not linked to a vacancy`} icon={UserSearch}>
          <p className="mb-3 text-xs text-slate-500">Candidates added in the last 14 days who are not linked to any vacancy yet.</p>
          {unassigned.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing unassigned.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {unassigned.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <Avatar name={c.full_name} size="sm" />
                  <span className="block min-w-0 flex-1 truncate">
                    <Link href={`/candidates/${c.id}`} className="font-medium text-slate-900 hover:text-indigo-700">{c.full_name}</Link>
                    <span className="text-slate-500"> · {c.current_title ?? "—"} · {RECORD_SOURCES[c.source]} · {formatDate(c.created_at)}</span>
                  </span>
                  <Link href={`/candidates/${c.id}`} className="btn-secondary px-2.5 py-1 text-xs"><Link2 className="size-3.5" aria-hidden /> Link to vacancy</Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}
    </>
  );
}
