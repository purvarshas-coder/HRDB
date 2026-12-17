"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { siteOrigin } from "@/lib/site";
import { createMemberPost, decryptToken, deletePost } from "@/lib/linkedin/client";
import { plainPostText } from "@/components/posts/post-text";
import { friendlyError, int, number, text, type FormState } from "@/lib/forms";
import { AI_MODEL } from "@/lib/ai/client";
import { generatePosts, type GeneratedPosts, type PostOptions } from "@/lib/ai/posts";
import { POSTING_CHANNELS, type PostingChannel } from "@/lib/constants";
import type { Job, JobPosting } from "@/lib/types";

const EDITABLE: JobPosting["status"][] = ["draft", "unpublished", "failed"];

function refresh(jobId: string) {
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath(`/jobs/${jobId}/posts`);
  revalidatePath("/approvals");
  revalidatePath("/careers");
}

export type GenerateResult = { error?: string; note?: string; jd?: Pick<GeneratedPosts, "summary" | "responsibilities" | "suggested_screening_questions" | "notes" | "method"> };

/** Draft the JD and a post for each platform. Posts that are published or in approval are left alone. */
export async function generateJobPosts(jobId: string, fd: FormData): Promise<GenerateResult> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const [{ data: job }, { data: settings }, { data: existing }] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", jobId).maybeSingle(),
    supabase.from("app_settings").select("company_name").maybeSingle(),
    supabase.from("job_postings").select("id, channel, platform_name, status").eq("job_id", jobId),
  ]);
  if (!job) return { error: "Vacancy not found." };

  const tone = text(fd, "tone");
  const length = text(fd, "length");
  const opts: PostOptions = {
    tone: tone === "friendly" || tone === "concise" ? tone : "professional",
    length: length === "short" || length === "detailed" ? length : "standard",
    disclosures: text(fd, "disclosures")?.slice(0, 1000) ?? null,
    showSalary: fd.get("show_salary") === "on",
    companyName: settings?.company_name ?? null,
  };
  const g = await generatePosts(job as Job, opts);

  const rows = (existing ?? []) as Pick<JobPosting, "id" | "channel" | "platform_name" | "status">[];
  const skipped: string[] = [];
  for (const channel of Object.keys(POSTING_CHANNELS) as PostingChannel[]) {
    const post = g.posts[channel];
    const current = rows.find((r) => r.channel === channel && (channel !== "job_portal" || !r.platform_name || r.platform_name === "Job portals"));
    const values = {
      title: post.title.slice(0, 200),
      body: post.body.slice(0, 20000),
      generated_by: g.method === "ai" ? "ai" : "template",
      model: g.method === "ai" ? AI_MODEL : null,
    };
    if (current) {
      if (!EDITABLE.includes(current.status)) {
        skipped.push(POSTING_CHANNELS[channel]);
        continue;
      }
      const { error } = await supabase.from("job_postings").update({ ...values, status: "draft", last_error: null }).eq("id", current.id);
      if (error) return { error: friendlyError(error.message) };
    } else {
      const { error } = await supabase.from("job_postings").insert({
        job_id: jobId,
        channel,
        platform_name: channel === "job_portal" ? "Job portals" : null,
        publish_method: channel === "careers_page" ? "direct" : "manual",
        duration_days: channel === "careers_page" ? null : 30,
        ...values,
      });
      if (error) return { error: friendlyError(error.message) };
    }
  }
  refresh(jobId);
  return {
    jd: { summary: g.summary, responsibilities: g.responsibilities, suggested_screening_questions: g.suggested_screening_questions, notes: g.notes, method: g.method },
    note: [
      g.error ? `AI writing failed (${g.error}); a plain template was used.` : "",
      skipped.length ? `Not changed because published or in approval: ${skipped.join(", ")}.` : "",
    ].filter(Boolean).join(" ") || undefined,
  };
}

/** Copy the drafted summary, responsibilities and screening questions onto the vacancy. */
export async function applyJdToJob(jobId: string, jd: { summary: string; responsibilities: string[]; screening: string[] }) {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const patch: Record<string, string> = {};
  if (jd.summary.trim()) patch.summary = jd.summary.trim().slice(0, 4000);
  if (jd.responsibilities.length) patch.responsibilities = jd.responsibilities.map((r) => `- ${r}`).join("\n").slice(0, 8000);
  if (jd.screening.length) patch.screening_questions = jd.screening.join("\n").slice(0, 4000);
  const { data, error } = await supabase.from("jobs").update(patch).eq("id", jobId).select("id");
  if (error) return { error: friendlyError(error.message) };
  if (!data?.length) return { error: "You can only edit vacancies you own or are assigned to." };
  refresh(jobId);
  return { ok: "Saved to the vacancy." };
}

export async function addPortalPosting(jobId: string, fd: FormData) {
  await requireRole("owner", "recruiter");
  const name = text(fd, "platform_name")?.slice(0, 60);
  if (!name) return;
  const supabase = await createClient();
  const { data: base } = await supabase.from("job_postings").select("title, body").eq("job_id", jobId).eq("channel", "job_portal").limit(1).maybeSingle();
  const { data: job } = await supabase.from("jobs").select("title").eq("id", jobId).single();
  const { error } = await supabase.from("job_postings").insert({
    job_id: jobId,
    channel: "job_portal",
    platform_name: name,
    title: base?.title ?? job?.title ?? "Vacancy",
    body: base?.body ?? "",
    publish_method: "manual",
    duration_days: 30,
  });
  if (error) throw new Error(friendlyError(error.message));
  refresh(jobId);
}

export async function savePosting(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("owner", "recruiter");
  const title = text(fd, "title");
  if (!title) return { error: "Give the post a title." };
  const isPaid = fd.get("is_paid") === "on";
  const cost = number(fd, "estimated_cost");
  if (isPaid && cost === null) return { error: "Enter the estimated cost for a paid post, so the approver can see it." };
  const url = text(fd, "external_url");
  if (url && !/^https:\/\/\S+$/i.test(url)) return { error: "The post link should start with https://" };

  const supabase = await createClient();
  const { data: before } = await supabase.from("job_postings").select("status").eq("id", id).maybeSingle();
  const { data, error } = await supabase
    .from("job_postings")
    .update({
      title: title.slice(0, 200),
      body: (text(fd, "body") ?? "").slice(0, 20000),
      audience: text(fd, "audience")?.slice(0, 1000) ?? null,
      duration_days: int(fd, "duration_days"),
      is_paid: isPaid,
      estimated_cost: isPaid ? cost : cost ?? null,
      cost_notes: text(fd, "cost_notes")?.slice(0, 500) ?? null,
      external_url: url,
      ...(fd.has("platform_name") ? { platform_name: text(fd, "platform_name")?.slice(0, 60) ?? null } : {}),
    })
    .eq("id", id)
    .select("job_id, status");
  if (error) return { error: friendlyError(error.message) };
  if (!data?.length) return { error: "You can only edit posts for vacancies you own or are assigned to." };
  refresh(data[0].job_id);
  const reset = (before?.status === "pending_approval" || before?.status === "approved") && data[0].status === "draft";
  return { ok: reset ? "Saved. The post changed after approval was asked for, so it needs approval again." : "Saved." };
}

async function loadPosting(id: string) {
  const supabase = await createClient();
  const { data } = await supabase.from("job_postings").select("*, job:jobs(title, reference_code)").eq("id", id).maybeSingle();
  return { supabase, post: data as (JobPosting & { job: { title: string; reference_code: string } }) | null };
}

export async function requestPostingApproval(id: string): Promise<{ error?: string }> {
  const profile = await requireRole("owner", "recruiter");
  const { supabase, post } = await loadPosting(id);
  if (!post) return { error: "Post not found." };
  if (!EDITABLE.includes(post.status)) return { error: "This post is already in approval or published." };
  const where = post.channel === "job_portal" ? post.platform_name ?? "Job portal" : POSTING_CHANNELS[post.channel];
  const { data: appr, error } = await supabase
    .from("approvals")
    .insert({
      action_type: post.is_paid ? "paid_promotion" : "job_post",
      entity_type: "job_posting",
      entity_id: post.id,
      summary: `${post.is_paid ? "Paid post" : "Publish post"} on ${where}: ${post.job.title} (${post.job.reference_code})${post.duration_days ? ` for ${post.duration_days} days` : ""}`,
      amount: post.is_paid ? post.estimated_cost : null,
      currency: post.cost_currency,
      requested_by: profile.id,
    })
    .select("id")
    .single();
  if (error) return { error: friendlyError(error.message) };
  const { error: upErr } = await supabase.from("job_postings").update({ status: "pending_approval", approval_id: appr.id }).eq("id", id);
  if (upErr) {
    await supabase.from("approvals").update({ status: "cancelled" }).eq("id", appr.id);
    return { error: friendlyError(upErr.message) };
  }
  refresh(post.job_id);
  return {};
}

export async function cancelPostingApproval(id: string): Promise<{ error?: string }> {
  await requireRole("owner", "recruiter");
  const { supabase, post } = await loadPosting(id);
  if (!post?.approval_id) return { error: "Nothing to cancel." };
  const { error } = await supabase.from("approvals").update({ status: "cancelled", decision_note: "Withdrawn by requester" }).eq("id", post.approval_id);
  if (error) return { error: friendlyError(error.message) };
  refresh(post.job_id);
  return {};
}

/** Publish: careers page posts go live here; other platforms record a post the person placed by hand. */
export async function publishPosting(id: string, fd: FormData): Promise<{ error?: string }> {
  await requireRole("owner", "recruiter");
  const { supabase, post } = await loadPosting(id);
  if (!post) return { error: "Post not found." };
  const url = text(fd, "external_url");
  if (url && !/^https:\/\/\S+$/i.test(url)) return { error: "The post link should start with https://" };
  if (post.publish_method === "manual" && fd.get("confirm") !== "on") return { error: "Tick the box to confirm you have posted it on the platform." };
  if (!post.body.trim()) return { error: "The post has no text yet." };
  if (post.channel === "careers_page") {
    const { data: job } = await supabase.from("jobs").select("status").eq("id", post.job_id).single();
    if (job?.status !== "open") return { error: "Set the vacancy to Open first; only open vacancies are shown on the careers page." };
  }
  const { error } = await supabase
    .from("job_postings")
    .update({ status: "published", ...(url ? { external_url: url } : {}) })
    .eq("id", id);
  if (error) return { error: friendlyError(error.message) };
  refresh(post.job_id);
  return {};
}

type Supa = Awaited<ReturnType<typeof createClient>>;

/** The connected LinkedIn profile and its token, or a reason it cannot be used. */
async function linkedinAccess(supabase: Supa) {
  const { data, error } = await supabase.rpc("linkedin_access");
  if (error) return { error: friendlyError(error.message) } as const;
  const row = (data as { member_urn: string; member_name: string | null; token_ciphertext: string; expires_at: string }[] | null)?.[0];
  if (!row) return { error: "LinkedIn is not connected. The Owner can connect it in Settings." } as const;
  if (new Date(row.expires_at).getTime() < Date.now() + 60_000) return { error: "The LinkedIn connection has expired. The Owner can reconnect it in Settings." } as const;
  return { urn: row.member_urn, name: row.member_name, token: decryptToken(row.token_ciphertext) } as const;
}

/**
 * Share a LinkedIn post on the connected LinkedIn profile through LinkedIn's API.
 * The same approval rules as any other publish are checked first, so nothing
 * reaches LinkedIn that the database would refuse to record as published.
 */
export async function shareOnLinkedIn(id: string): Promise<{ error?: string }> {
  const profile = await requireRole("owner", "recruiter");
  const { supabase, post } = await loadPosting(id);
  if (!post) return { error: "Post not found." };
  if (post.channel !== "linkedin") return { error: "Only LinkedIn posts can be shared on LinkedIn." };
  if (post.status === "published") return { error: "This post is already published." };
  if (!post.body.trim()) return { error: "The post has no text yet." };
  const editable = EDITABLE.includes(post.status);
  if (post.is_paid) return { error: "Paid promotion cannot be bought through this connection. Share the free post, or post the paid one by hand after approval." };
  if (post.status !== "approved") {
    const { data: settings } = await supabase.from("app_settings").select("free_posts_preapproved").maybeSingle();
    if (!editable || !(profile.role === "owner" || settings?.free_posts_preapproved)) {
      return { error: "Publishing needs Owner approval (or the Owner can pre-approve free posts in Settings)." };
    }
  }

  const li = await linkedinAccess(supabase);
  if ("error" in li) return { error: li.error };

  // Link to the vacancy's careers page only when it is live there.
  const [{ data: job }, { count: careersLive }, { data: company }] = await Promise.all([
    supabase.from("jobs").select("status, reference_code, title, location").eq("id", post.job_id).single(),
    supabase.from("job_postings").select("id", { count: "exact", head: true }).eq("job_id", post.job_id).eq("channel", "careers_page").eq("status", "published"),
    supabase.from("app_settings").select("company_name").maybeSingle(),
  ]);
  const link =
    job?.status === "open" && (careersLive ?? 0) > 0
      ? {
          // ?src=linkedin files applications from this post under LinkedIn.
          url: `${await siteOrigin()}/careers/${job.reference_code}?src=linkedin`,
          title: post.title,
          description: [company?.company_name, job.location, `Ref ${job.reference_code}`].filter(Boolean).join(" · "),
        }
      : null;

  const text = plainPostText(post.body).trim().slice(0, 2900);
  let shared: { urn: string; url: string };
  try {
    shared = await createMemberPost(li.token, li.urn, text, link);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Posting on LinkedIn failed.";
    await supabase.from("job_postings").update({ last_error: msg.slice(0, 500) }).eq("id", id);
    refresh(post.job_id);
    return { error: msg };
  }

  const { error } = await supabase
    .from("job_postings")
    .update({ status: "published", external_url: shared.url, external_id: shared.urn })
    .eq("id", id);
  if (error) {
    // It is live on LinkedIn: keep the link so it can be found and removed.
    await supabase.from("job_postings").update({ external_url: shared.url, external_id: shared.urn, last_error: `Posted on LinkedIn, but not recorded here: ${friendlyError(error.message)}` }).eq("id", id);
    refresh(post.job_id);
    return { error: `Posted on LinkedIn (${shared.url}), but it could not be marked as published here: ${friendlyError(error.message)}` };
  }
  refresh(post.job_id);
  return {};
}

export async function unpublishPosting(id: string): Promise<{ error?: string }> {
  await requireRole("owner", "recruiter");
  const { supabase, post } = await loadPosting(id);
  if (!post) return { error: "Post not found." };
  let note: string | null = null;
  if (post.channel === "linkedin" && post.external_id) {
    const li = await linkedinAccess(supabase);
    try {
      if ("error" in li) throw new Error(li.error);
      await deletePost(li.token, post.external_id);
    } catch (e) {
      note = `Marked as taken down here, but it was not removed from LinkedIn (${e instanceof Error ? e.message : "unknown error"}). Delete it on LinkedIn: ${post.external_url ?? post.external_id}`.slice(0, 500);
    }
  }
  const { error } = await supabase
    .from("job_postings")
    .update({ status: "unpublished", last_error: note, ...(note ? {} : { external_id: null }) })
    .eq("id", id);
  if (error) return { error: friendlyError(error.message) };
  refresh(post.job_id);
  return {};
}

export async function deletePosting(id: string) {
  await requireRole("owner", "recruiter");
  const { supabase, post } = await loadPosting(id);
  if (!post) return;
  const { error } = await supabase.from("job_postings").delete().eq("id", id);
  if (error) throw new Error(friendlyError(error.message));
  refresh(post.job_id);
}
