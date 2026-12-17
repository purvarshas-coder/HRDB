import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Megaphone, Plus, Send, Sparkles, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { aiEnabled } from "@/lib/ai/client";
import { siteOrigin } from "@/lib/site";
import { isPast } from "@/lib/format";
import { Callout, Card, EmptyState, JobStatusBadge, PageHeader, Segmented } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { FindMatchesButton } from "@/components/intelligence/find-matches-button";
import { GeneratePanel } from "@/components/posts/generate-panel";
import { PostingEditor } from "@/components/posts/posting-editor";
import { PostingStatusBadge, PublishPanel } from "@/components/posts/publish-panel";
import { EMPLOYMENT_TYPES, POSTING_CHANNELS } from "@/lib/constants";
import type { Job, JobPosting } from "@/lib/types";
import { addPortalPosting, deletePosting } from "../../posts-actions";

export const metadata: Metadata = { title: "Job posts" };
// Writing posts with AI runs in a server action on this page.
export const maxDuration = 300;

const ORDER = { careers_page: 0, linkedin: 1, job_portal: 2 } as const;

export default async function JobPostsPage({ params, searchParams }: PageProps<"/jobs/[id]/posts">) {
  const { id } = await params;
  const sp = await searchParams;
  const profile = await getCurrentProfile();
  const supabase = await createClient();

  const [{ data: jobData }, { data: postRows }, { data: settings }, { data: canEdit }, { count: matchCount }, { count: strongCount }, { data: liRow }] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", id).maybeSingle(),
    supabase.from("job_postings").select("*").eq("job_id", id),
    supabase.from("app_settings").select("company_name, free_posts_preapproved").maybeSingle(),
    supabase.rpc("can_edit_job", { p_job_id: id }),
    supabase.from("candidate_job_matches").select("id", { count: "exact", head: true }).eq("job_id", id),
    supabase.from("candidate_job_matches").select("id", { count: "exact", head: true }).eq("job_id", id).in("fit", ["strong", "good"]),
    supabase.from("integrations").select("status, config").eq("provider", "linkedin").maybeSingle(),
  ]);
  if (!jobData) notFound();
  const job = jobData as Job;
  const posts = ((postRows ?? []) as JobPosting[]).sort(
    (a, b) => ORDER[a.channel] - ORDER[b.channel] || (a.platform_name ?? "").localeCompare(b.platform_name ?? ""),
  );
  const editable = Boolean(canEdit);
  const selected = posts.find((p) => p.id === sp.p) ?? posts[0];
  const origin = await siteOrigin();
  const careersUrl = `${origin}/careers/${job.reference_code}`;
  const careersLive = posts.some((p) => p.channel === "careers_page" && p.status === "published");
  const liConfig = (liRow?.config ?? {}) as { member_name?: string; expires_at?: string };
  const linkedin =
    liRow?.status === "connected" && liConfig.expires_at
      ? { name: liConfig.member_name ?? null, expired: isPast(liConfig.expires_at) }
      : null;
  const facts = {
    title: job.title,
    location: job.location,
    salary_min: job.salary_min,
    salary_max: job.salary_max,
    employment: EMPLOYMENT_TYPES[job.employment_type as keyof typeof EMPLOYMENT_TYPES] ?? job.employment_type,
    reference_code: job.reference_code,
  };
  const label = (p: JobPosting) => (p.channel === "job_portal" ? p.platform_name ?? "Job portal" : POSTING_CHANNELS[p.channel]);
  const missing = [
    job.salary_min === null && job.salary_max === null ? "salary" : null,
    job.location ? null : "location",
    job.mandatory_requirements ? null : "mandatory requirements",
  ].filter(Boolean);

  return (
    <>
      <PageHeader
        back={{ href: `/jobs/${id}`, label: job.title }}
        eyebrow={`Job posts · ${job.reference_code}`}
        title={<span className="flex flex-wrap items-center gap-3">Advertise this vacancy <JobStatusBadge status={job.status} /></span>}
        description="Check the talent pool, draft the job description and a post for each platform, preview them, then publish. Paid activity always needs approval."
      />

      <Card
        title="1. Talent pool first"
        subtitle="People you already have, before paying for ads"
        icon={Users}
        className="mb-6"
        actions={editable ? <FindMatchesButton jobId={id} again={(matchCount ?? 0) > 0} /> : null}
      >
        {(matchCount ?? 0) === 0 ? (
          <p className="text-sm text-slate-600">The talent pool has not been searched for this vacancy yet. Search it first: if good candidates are already stored, you may not need paid ads.</p>
        ) : (
          <p className="text-sm text-slate-700">
            {strongCount ?? 0} strong or good match{strongCount === 1 ? "" : "es"} out of {matchCount} reviewed.{" "}
            <Link href={`/jobs/${id}`} className="link">Review them on the vacancy</Link>
            {(strongCount ?? 0) > 0 ? " and consider contacting them before spending on promotion." : "."}
          </p>
        )}
      </Card>

      {missing.length ? (
        <Callout>
          The vacancy has no {missing.join(", ")}. Posts will leave {missing.length === 1 ? "it" : "them"} out rather than guess. <Link href={`/jobs/${id}/edit`} className="link">Add details</Link>
        </Callout>
      ) : null}

      {editable ? (
        <Card title="2. Draft the job description and posts" icon={Sparkles} className="mb-6">
          <GeneratePanel jobId={id} hasPosts={posts.length > 0} hasSalary={job.salary_min !== null || job.salary_max !== null} aiOn={aiEnabled()} />
        </Card>
      ) : null}

      <Card
        title={editable ? "3. Edit, preview and publish" : "Posts"}
        icon={Megaphone}
        actions={
          editable && posts.length ? (
            <form action={addPortalPosting.bind(null, id)} className="hidden items-center gap-2 sm:flex">
              <label htmlFor="platform_name" className="sr-only">Portal name</label>
              <input id="platform_name" name="platform_name" className="input w-40 py-1.5" placeholder="Another portal" required />
              <SubmitButton className="btn-secondary px-2.5 py-1.5 text-xs" pendingText="Adding…"><Plus className="size-3.5" aria-hidden /> Add</SubmitButton>
            </form>
          ) : null
        }
      >
        {!selected ? (
          <EmptyState title="No posts yet" icon={Send}>
            {editable ? "Use step 2 to draft the job description and a post for the careers page, LinkedIn and job portals." : "Nothing has been drafted for this vacancy."}
          </EmptyState>
        ) : (
          <div className="space-y-5">
            <Segmented
              label="Platform"
              items={posts.map((p) => ({
                href: `/jobs/${id}/posts?p=${p.id}`,
                active: p.id === selected.id,
                label: (
                  <>
                    {label(p)} <PostingStatusBadge status={p.status} />
                  </>
                ),
              }))}
            />
            {editable ? (
              <div className="grid gap-6 2xl:grid-cols-[1fr_360px]">
                <PostingEditor
                  key={selected.id}
                  post={selected}
                  job={facts}
                  company={settings?.company_name ?? null}
                  locked={selected.status === "pending_approval" || selected.status === "approved"}
                />
                <div className="space-y-4 rounded-xl bg-slate-50 p-4">
                  <h3 className="text-sm font-semibold text-slate-900">Publishing</h3>
                  <PublishPanel
                    post={selected}
                    isOwner={profile.role === "owner"}
                    freePreapproved={Boolean(settings?.free_posts_preapproved)}
                    jobOpen={job.status === "open"}
                    careersUrl={careersUrl}
                    careersLive={careersLive}
                    linkedin={linkedin}
                  />
                  {selected.status !== "published" ? (
                    <form action={deletePosting.bind(null, selected.id)} className="border-t border-slate-200 pt-3">
                      <SubmitButton className="btn-ghost px-2 py-1 text-xs text-red-600" pendingText="Deleting…">Delete this post</SubmitButton>
                    </form>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="max-w-2xl">
                <p className="mb-3 text-sm text-slate-500">You can view posts; only the vacancy&apos;s owner and assigned recruiters can change them.</p>
                <div className="whitespace-pre-line rounded-xl border border-slate-200 p-4 text-sm text-slate-700">{selected.body}</div>
              </div>
            )}
          </div>
        )}
      </Card>
    </>
  );
}
