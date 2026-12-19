"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { friendlyError } from "@/lib/forms";
import { AI_MODEL } from "@/lib/ai/client";
import { generatePosts } from "@/lib/ai/posts";
import type { Job, JobPosting } from "@/lib/types";
import { shareOnLinkedIn } from "./posts-actions";
import { processInbound } from "@/app/(app)/leads/actions";

const EDITABLE: JobPosting["status"][] = ["draft", "unpublished", "failed"];

function refresh(jobId: string) {
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath(`/jobs/${jobId}/posts`);
  revalidatePath("/approvals");
  revalidatePath("/careers");
}

/**
 * Step 1 on the vacancy page: write a LinkedIn draft (AI when on, else a template).
 * A careers page post is drafted too when there is none, because the LinkedIn
 * post links to its application form.
 */
export async function draftLinkedInPost(jobId: string): Promise<{ error?: string; note?: string }> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const [{ data: job }, { data: settings }, { data: existing }] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", jobId).maybeSingle(),
    supabase.from("app_settings").select("company_name").maybeSingle(),
    supabase.from("job_postings").select("id, channel, status").eq("job_id", jobId).in("channel", ["linkedin", "careers_page"]),
  ]);
  if (!job) return { error: "Vacancy not found." };
  const rows = (existing ?? []) as Pick<JobPosting, "id" | "channel" | "status">[];
  const li = rows.find((r) => r.channel === "linkedin");
  if (li && !EDITABLE.includes(li.status)) return { error: "The LinkedIn post is already approved, in approval or published." };

  const j = job as Job;
  const g = await generatePosts(j, {
    tone: "professional",
    length: "standard",
    disclosures: null,
    showSalary: j.salary_min !== null || j.salary_max !== null,
    companyName: settings?.company_name ?? null,
  });
  const meta = { generated_by: g.method === "ai" ? "ai" : "template", model: g.method === "ai" ? AI_MODEL : null };
  const liValues = { title: g.posts.linkedin.title.slice(0, 200), body: g.posts.linkedin.body.slice(0, 20000), ...meta };

  const { error } = li
    ? await supabase.from("job_postings").update({ ...liValues, status: "draft", last_error: null, external_url: null }).eq("id", li.id)
    : await supabase.from("job_postings").insert({ job_id: jobId, channel: "linkedin", publish_method: "manual", duration_days: 30, ...liValues });
  if (error) return { error: friendlyError(error.message) };

  if (!rows.some((r) => r.channel === "careers_page")) {
    await supabase.from("job_postings").insert({
      job_id: jobId,
      channel: "careers_page",
      publish_method: "direct",
      title: g.posts.careers_page.title.slice(0, 200),
      body: g.posts.careers_page.body.slice(0, 20000),
      ...meta,
    });
  }
  refresh(jobId);
  return { note: g.error ? `AI writing failed (${g.error}); a plain template was used. Edit it before approving.` : undefined };
}

/** Save edits to the LinkedIn draft. Editing an approved draft sends it back to draft (enforced in the database). */
export async function saveLinkedInDraft(postId: string, body: string): Promise<{ error?: string }> {
  await requireRole("owner", "recruiter");
  const clean = body.trim();
  if (!clean) return { error: "The post has no text." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("job_postings").update({ body: clean.slice(0, 20000) }).eq("id", postId).eq("channel", "linkedin").select("job_id");
  if (error) return { error: friendlyError(error.message) };
  if (!data?.length) return { error: "You can only edit posts for vacancies you own or are assigned to." };
  refresh(data[0].job_id);
  return {};
}

/**
 * Step 2: approve the draft. An Owner approves it here (the decision is recorded in
 * the approvals history like any other); a Recruiter's request goes to the queue.
 */
export async function approveLinkedInDraft(postId: string): Promise<{ error?: string; queued?: boolean }> {
  const profile = await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const { data } = await supabase.from("job_postings").select("*, job:jobs(title, reference_code)").eq("id", postId).maybeSingle();
  const post = data as (JobPosting & { job: { title: string; reference_code: string } }) | null;
  if (!post || post.channel !== "linkedin") return { error: "LinkedIn post not found." };
  if (!EDITABLE.includes(post.status)) return { error: "This post is already in approval, approved or published." };
  if (!post.body.trim()) return { error: "The post has no text yet." };
  if (post.is_paid) return { error: "Paid promotion is approved from the Advertise page." };

  const { data: appr, error } = await supabase
    .from("approvals")
    .insert({
      action_type: "job_post",
      entity_type: "job_posting",
      entity_id: post.id,
      summary: `Publish post on LinkedIn: ${post.job.title} (${post.job.reference_code})`,
      requested_by: profile.id,
    })
    .select("id")
    .single();
  if (error) return { error: friendlyError(error.message) };
  const { error: upErr } = await supabase.from("job_postings").update({ status: "pending_approval", approval_id: appr.id }).eq("id", post.id);
  if (upErr) {
    await supabase.from("approvals").update({ status: "cancelled" }).eq("id", appr.id);
    return { error: friendlyError(upErr.message) };
  }
  if (profile.role === "owner") {
    // The approvals trigger moves the post to "approved".
    const { error: decErr } = await supabase.from("approvals").update({ status: "approved", decision_note: "Approved on the vacancy page" }).eq("id", appr.id);
    if (decErr) return { error: friendlyError(decErr.message) };
    refresh(post.job_id);
    return {};
  }
  refresh(post.job_id);
  return { queued: true };
}

/** Send an approved draft back to draft so it can be changed. */
export async function reopenLinkedInDraft(postId: string): Promise<{ error?: string }> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const { data: post } = await supabase.from("job_postings").select("job_id, status, approval_id").eq("id", postId).maybeSingle();
  if (!post) return { error: "Post not found." };
  if (post.status === "pending_approval" && post.approval_id) {
    const { error } = await supabase.from("approvals").update({ status: "cancelled", decision_note: "Withdrawn to edit" }).eq("id", post.approval_id);
    if (error) return { error: friendlyError(error.message) };
  } else if (post.status === "approved") {
    const { error } = await supabase.from("job_postings").update({ status: "draft", approval_id: null }).eq("id", postId);
    if (error) return { error: friendlyError(error.message) };
  }
  refresh(post.job_id);
  return {};
}

/**
 * Step 3: post it. The careers page post is published first (when the vacancy is open)
 * so the LinkedIn post carries the link where people apply and upload their resume.
 */
export async function postApprovedToLinkedIn(postId: string): Promise<{ error?: string; url?: string; note?: string }> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const { data: post } = await supabase.from("job_postings").select("job_id, status").eq("id", postId).maybeSingle();
  if (!post) return { error: "Post not found." };
  if (post.status !== "approved") return { error: "Approve the draft first." };
  const { data: job } = await supabase.from("jobs").select("status").eq("id", post.job_id).single();
  if (job?.status !== "open") return { error: "Set the vacancy to Open first, so the LinkedIn post can link to the application form." };

  let note: string | undefined;
  const { data: careers } = await supabase.from("job_postings").select("id, status, body").eq("job_id", post.job_id).eq("channel", "careers_page").maybeSingle();
  if (careers && careers.status !== "published") {
    const { error } = careers.body.trim()
      ? await supabase.from("job_postings").update({ status: "published" }).eq("id", careers.id)
      : { error: { message: "The careers page post has no text." } };
    if (error) note = `The careers page could not be published (${friendlyError(error.message)}), so the post went out without the apply link.`;
  } else if (!careers) {
    note = "There is no careers page post, so the post went out without the apply link.";
  }

  const r = await shareOnLinkedIn(postId);
  if (r.error) return { error: r.error, note };
  const { data: after } = await supabase.from("job_postings").select("external_url").eq("id", postId).single();
  refresh(post.job_id);
  return { url: after?.external_url ?? undefined, note };
}

/** Read resumes that came in through the careers page and are still waiting. */
export async function readWaitingApplications(jobId: string): Promise<{ error?: string; processed?: number }> {
  try {
    const r = await processInbound();
    refresh(jobId);
    return { processed: r.processed };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not read the applications." };
  }
}
