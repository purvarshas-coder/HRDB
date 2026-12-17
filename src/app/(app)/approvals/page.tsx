import Link from "next/link";
import type { Metadata } from "next";
import { History, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { PostPreview } from "@/components/posts/posting-editor";
import { formatAmount, formatDateTime } from "@/lib/format";
import { EMPLOYMENT_TYPES, POSTING_CHANNELS } from "@/lib/constants";
import type { JobPosting } from "@/lib/types";
import { DecideForm } from "./decide-form";

export const metadata: Metadata = { title: "Approvals" };

type ApprovalRow = {
  id: string;
  action_type: string;
  entity_type: string | null;
  entity_id: string | null;
  summary: string;
  amount: number | null;
  currency: string | null;
  status: "pending" | "approved" | "rejected" | "cancelled";
  requested_by: string | null;
  decision_note: string | null;
  decided_at: string | null;
  created_at: string;
  requester: { full_name: string | null; email: string | null } | null;
  approver: { full_name: string | null; email: string | null } | null;
};

type PostWithJob = JobPosting & {
  job: { id: string; title: string; location: string | null; salary_min: number | null; salary_max: number | null; employment_type: string; reference_code: string } | null;
};

const ACTION_LABELS: Record<string, string> = { paid_promotion: "Paid promotion", job_post: "Publish job post", offer_release: "Offer release", candidate_deletion: "Candidate deletion" };
const STATUS_TONE = { pending: "amber", approved: "green", rejected: "red", cancelled: "slate" } as const;
const STATUS_LABEL = { pending: "Pending", approved: "Approved", rejected: "Declined", cancelled: "Withdrawn" } as const;

export default async function ApprovalsPage() {
  const profile = await getCurrentProfile();
  const supabase = await createClient();
  const canDecide = profile.role === "owner" || profile.role === "approver";

  const [{ data: rows }, { data: settings }] = await Promise.all([
    supabase
      .from("approvals")
      .select("*, requester:profiles!approvals_requested_by_fkey(full_name, email), approver:profiles!approvals_approver_id_fkey(full_name, email)")
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("app_settings").select("company_name").maybeSingle(),
  ]);
  const approvals = (rows ?? []) as unknown as ApprovalRow[];
  const postIds = approvals.filter((a) => a.entity_type === "job_posting" && a.entity_id).map((a) => a.entity_id!);
  const { data: postRows } = postIds.length
    ? await supabase
        .from("job_postings")
        .select("*, job:jobs(id, title, location, salary_min, salary_max, employment_type, reference_code)")
        .in("id", postIds)
    : { data: [] };
  const posts = new Map(((postRows ?? []) as PostWithJob[]).map((p) => [p.id, p]));
  const pending = approvals.filter((a) => a.status === "pending");
  const decided = approvals.filter((a) => a.status !== "pending");
  const who = (p: ApprovalRow["requester"]) => p?.full_name ?? p?.email ?? "—";

  return (
    <>
      <PageHeader
        eyebrow="Workspace"
        title="Approvals"
        description="Spend and other actions that need an Owner or Approver. Every decision is kept in the audit history."
      />

      <Card title="Waiting for a decision" subtitle={`${pending.length} pending`} icon={ShieldCheck} className="mb-6">
        {pending.length === 0 ? (
          <EmptyState title="Nothing waiting" icon={ShieldCheck}>Requests to publish or pay for job posts appear here.</EmptyState>
        ) : (
          <ul className="space-y-5">
            {pending.map((a) => {
              const post = a.entity_id ? posts.get(a.entity_id) : undefined;
              return (
                <li key={a.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="violet">{ACTION_LABELS[a.action_type] ?? a.action_type}</Badge>
                        {a.amount !== null ? <Badge tone="amber">Estimated cost {formatAmount(a.amount, a.currency ?? "INR")}</Badge> : <Badge tone="green">No cost</Badge>}
                      </div>
                      <p className="mt-2 font-medium text-slate-900">{a.summary}</p>
                      <p className="text-xs text-slate-500">Requested by {who(a.requester)} · {formatDateTime(a.created_at)}</p>
                    </div>
                    {post?.job ? <Link href={`/jobs/${post.job.id}/posts?p=${post.id}`} className="link text-sm">Open post</Link> : null}
                  </div>
                  {post?.job ? (
                    <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_320px]">
                      <div className="max-h-[420px] overflow-y-auto">
                        <PostPreview
                          channel={post.channel}
                          title={post.title}
                          body={post.body}
                          company={settings?.company_name ?? null}
                          job={{
                            title: post.job.title,
                            location: post.job.location,
                            salary_min: post.job.salary_min,
                            salary_max: post.job.salary_max,
                            employment: EMPLOYMENT_TYPES[post.job.employment_type as keyof typeof EMPLOYMENT_TYPES] ?? post.job.employment_type,
                            reference_code: post.job.reference_code,
                          }}
                        />
                      </div>
                      <div className="space-y-3">
                        <dl className="space-y-1.5 text-sm">
                          <div><dt className="inline text-slate-500">Platform: </dt><dd className="inline text-slate-900">{post.channel === "job_portal" ? post.platform_name : POSTING_CHANNELS[post.channel]}</dd></div>
                          <div><dt className="inline text-slate-500">Audience: </dt><dd className="inline text-slate-900">{post.audience ?? "Not set"}</dd></div>
                          <div><dt className="inline text-slate-500">Duration: </dt><dd className="inline text-slate-900">{post.duration_days ? `${post.duration_days} days` : "Until taken down"}</dd></div>
                          <div><dt className="inline text-slate-500">Cost: </dt><dd className="inline text-slate-900">{post.is_paid ? formatAmount(post.estimated_cost, post.cost_currency) : "Free"}</dd></div>
                          {post.cost_notes ? <div><dt className="inline text-slate-500">Cost basis: </dt><dd className="inline text-slate-900">{post.cost_notes}</dd></div> : null}
                        </dl>
                        {canDecide ? <DecideForm id={a.id} ownRequest={a.requested_by === profile.id} /> : <p className="text-sm text-slate-500">An Owner or Approver will decide.</p>}
                      </div>
                    </div>
                  ) : canDecide ? (
                    <div className="mt-3 max-w-md"><DecideForm id={a.id} ownRequest={a.requested_by === profile.id} /></div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card title="Decided" subtitle="Latest 100 requests" icon={History}>
        {decided.length === 0 ? (
          <p className="text-sm text-slate-500">No decisions yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="border-b border-slate-100 text-left text-xs font-medium text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Request</th>
                  <th className="py-2 pr-4">Cost</th>
                  <th className="py-2 pr-4">Requested by</th>
                  <th className="py-2 pr-4">Decision</th>
                  <th className="py-2">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {decided.map((a) => (
                  <tr key={a.id} className="align-top">
                    <td className="py-2.5 pr-4 text-slate-900">{a.summary}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap text-slate-700">{a.amount !== null ? formatAmount(a.amount, a.currency ?? "INR") : "—"}</td>
                    <td className="py-2.5 pr-4 text-slate-700">{who(a.requester)}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">
                      <Badge tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Badge>
                      <p className="mt-0.5 text-xs text-slate-500">{a.approver ? who(a.approver) : ""} {formatDateTime(a.decided_at ?? a.created_at)}</p>
                    </td>
                    <td className="py-2.5 text-slate-600">{a.decision_note ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
