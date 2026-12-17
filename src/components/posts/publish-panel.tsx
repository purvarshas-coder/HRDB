"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, ExternalLink, Send, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui";
import { formatAmount, formatDateTime } from "@/lib/format";
import { POSTING_STATUSES } from "@/lib/constants";
import type { JobPosting } from "@/lib/types";
import { cancelPostingApproval, publishPosting, requestPostingApproval, shareOnLinkedIn, unpublishPosting } from "@/app/(app)/jobs/posts-actions";
import { plainPostText } from "./post-text";

const STATUS_TONE = { draft: "slate", pending_approval: "amber", approved: "indigo", published: "green", unpublished: "slate", failed: "red" } as const;

export function PostingStatusBadge({ status }: { status: JobPosting["status"] }) {
  return <Badge tone={STATUS_TONE[status]} dot>{POSTING_STATUSES[status]}</Badge>;
}

const GUIDES: Record<"linkedin" | "job_portal", { url?: string; steps: string[] }> = {
  linkedin: {
    url: "https://www.linkedin.com/talent/post-a-job",
    steps: [
      "Copy the title and the text below.",
      "Open LinkedIn's “Post a free job” page, signed in with the company's LinkedIn account.",
      "Paste the title, then set the location, workplace type and employment type to match the vacancy.",
      "Paste the text into the description. Add the reference code to the apply instructions if you collect applications by email.",
      "Keep the free option unless a paid promotion was approved here. LinkedIn may ask for a budget: do not add one without approval.",
      "After it goes live, copy the job's link and paste it below, then mark it as posted.",
    ],
  },
  job_portal: {
    steps: [
      "Copy the title and the text below.",
      "Sign in to the portal's employer account and start a new job listing.",
      "Paste the title and text, and fill in location, experience and salary fields to match the vacancy (leave salary empty if the vacancy has none).",
      "Choose only a free listing unless a paid plan was approved here.",
      "After it goes live, paste the listing's link below and mark it as posted.",
    ],
  },
};

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn-secondary px-2.5 py-1.5 text-xs"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />} {done ? "Copied" : label}
    </button>
  );
}

export function PublishPanel({
  post,
  isOwner,
  freePreapproved,
  jobOpen,
  careersUrl,
  careersLive = false,
  linkedin = null,
}: {
  post: JobPosting;
  isOwner: boolean;
  freePreapproved: boolean;
  jobOpen: boolean;
  careersUrl: string | null;
  careersLive?: boolean;
  /** The LinkedIn profile connected in Settings, if any. */
  linkedin?: { name: string | null; expired: boolean } | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const run = (fn: () => Promise<{ error?: string }>) =>
    start(async () => {
      setError(undefined);
      try {
        const r = await fn();
        if (r.error) setError(r.error);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong.");
      }
      router.refresh();
    });

  const manual = post.publish_method === "manual";
  const editable = post.status === "draft" || post.status === "unpublished" || post.status === "failed";
  // Who may publish without a separate approval (the database enforces the same rule).
  const canPublishNow = post.status === "approved" || (editable && !post.is_paid && (isOwner || freePreapproved));
  const needsApproval = editable && (post.is_paid || !(isOwner || freePreapproved));
  const guide = post.channel === "careers_page" ? null : GUIDES[post.channel];
  const viaApi = Boolean(post.external_id);
  const canShare = post.channel === "linkedin" && canPublishNow && !post.is_paid;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <PostingStatusBadge status={post.status} />
        <Badge tone={post.is_paid ? "amber" : "green"}>{post.is_paid ? `Paid · ${formatAmount(post.estimated_cost, post.cost_currency) ?? "cost not set"}` : "Free"}</Badge>
        <Badge>{viaApi ? "Shared through LinkedIn" : manual ? "Posted by hand (guided)" : "Published here"}</Badge>
        {post.duration_days ? <Badge>{post.duration_days} days</Badge> : null}
      </div>

      {post.last_error ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{post.last_error}</p> : null}

      {post.status === "published" ? (
        <div className="space-y-2 text-sm text-slate-700">
          <p>Published {formatDateTime(post.published_at)}{post.expires_at ? `, runs until ${formatDateTime(post.expires_at)}` : ""}.</p>
          {post.channel === "careers_page" && careersUrl ? (
            <a href={careersUrl} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1">
              View on the careers page <ExternalLink className="size-3.5" aria-hidden />
            </a>
          ) : post.external_url ? (
            <a href={post.external_url} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1 break-all">
              {post.external_url} <ExternalLink className="size-3.5 shrink-0" aria-hidden />
            </a>
          ) : (
            <p className="text-amber-700">No link recorded yet. Add it in the editor so the post can be found later.</p>
          )}
          <button type="button" className="btn-danger" disabled={pending} onClick={() => run(() => unpublishPosting(post.id))}>
            {manual && !viaApi ? "Mark as taken down" : "Take down"}
          </button>
          {viaApi ? <p className="text-xs text-slate-500">Taking it down deletes the post from LinkedIn.</p> : null}
          {manual && !viaApi ? <p className="text-xs text-slate-500">Taking it down here only updates the record; remove the listing on the platform too.</p> : null}
        </div>
      ) : null}

      {post.status === "pending_approval" ? (
        <div className="space-y-2 text-sm">
          <p className="text-slate-700">Waiting for an Owner or Approver in the <a href="/approvals" className="link">approvals queue</a>.</p>
          <button type="button" className="btn-secondary" disabled={pending} onClick={() => run(() => cancelPostingApproval(post.id))}>Withdraw request</button>
        </div>
      ) : null}

      {guide && (editable || post.status === "approved") ? (
        <div className="rounded-xl border border-slate-200 p-4">
          <p className="mb-2 text-sm font-semibold text-slate-900">How to post it</p>
          <p className="mb-3 text-xs text-slate-500">
            {post.channel === "linkedin"
              ? `A LinkedIn Jobs listing or a company page post needs LinkedIn partner approval to place through the API, so that is a guided manual step. A post on the connected LinkedIn profile can be shared from here.${careersLive && jobOpen ? " Put the apply link in the post: applications through it are filed under LinkedIn in Incoming Leads." : ""}`
              : "This portal is not connected, so this is a guided manual step."}
          </p>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
            {guide.steps.map((s) => <li key={s}>{s}</li>)}
          </ol>
          <div className="mt-3 flex flex-wrap gap-2">
            <CopyButton text={post.title} label="Copy title" />
            <CopyButton text={plainPostText(post.body)} label="Copy text" />
            {post.channel === "linkedin" && careersUrl && careersLive && jobOpen ? (
              <CopyButton text={`${careersUrl}?src=linkedin`} label="Copy apply link" />
            ) : null}
            {guide.url ? (
              <a href={guide.url} target="_blank" rel="noreferrer" className="btn-secondary px-2.5 py-1.5 text-xs">
                <ExternalLink className="size-3.5" aria-hidden /> Open LinkedIn
              </a>
            ) : null}
          </div>
        </div>
      ) : null}

      {needsApproval ? (
        <div className="space-y-2">
          <button type="button" className="btn-primary" disabled={pending} onClick={() => run(() => requestPostingApproval(post.id))}>
            <ShieldCheck className="size-4" aria-hidden /> {post.is_paid ? "Request spend approval" : "Request approval to publish"}
          </button>
          <p className="text-xs text-slate-500">
            {post.is_paid
              ? "An Owner or Approver sees the exact text, platform, duration and cost before deciding. The decision is kept in the audit history."
              : "Free posts need the Owner, or the Owner's pre-approval of free posts in Settings."}
          </p>
        </div>
      ) : null}

      {canShare ? (
        <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50/60 p-4 text-sm">
          <p className="font-semibold text-slate-900">Share on LinkedIn{linkedin?.name ? ` as ${linkedin.name}` : ""}</p>
          {linkedin && !linkedin.expired ? (
            <>
              <p className="text-slate-600">
                Posts this exact text publicly on the connected LinkedIn profile{careersLive && jobOpen ? ", with a link to the application form on the careers page" : ""}. It is a feed post, not a LinkedIn Jobs listing.
              </p>
              {!(careersLive && jobOpen) ? <p className="text-xs text-amber-700">Publish the careers page post first if you want the LinkedIn post to link to the application form.</p> : null}
              <button type="button" className="btn-primary" disabled={pending} onClick={() => run(() => shareOnLinkedIn(post.id))}>
                <Send className="size-4" aria-hidden /> {pending ? "Posting…" : "Share on LinkedIn now"}
              </button>
            </>
          ) : (
            <p className="text-slate-600">
              {linkedin?.expired ? "The LinkedIn connection has expired." : "No LinkedIn profile is connected."}{" "}
              {isOwner ? <a href="/settings#linkedin" className="link">Connect LinkedIn in Settings</a> : "The Owner can connect it in Settings."} to share from here, or post it by hand below.
            </p>
          )}
        </div>
      ) : null}

      {canPublishNow ? (
        manual ? (
          <form action={(fd) => run(() => publishPosting(post.id, fd))} className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
            <label htmlFor={`url-${post.id}`} className="label">Link to the live post</label>
            <input id={`url-${post.id}`} name="external_url" type="url" className="input" defaultValue={post.external_url ?? ""} placeholder="https://…" />
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" name="confirm" className="mt-1" /> I have posted this exact text on the platform{post.is_paid ? " within the approved cost" : " as a free listing"}.
            </label>
            <button type="submit" className="btn-primary" disabled={pending}>Mark as posted</button>
          </form>
        ) : (
          <div className="space-y-2">
            <button type="button" className="btn-primary" disabled={pending || !jobOpen} onClick={() => run(() => publishPosting(post.id, new FormData()))}>
              Publish on the careers page
            </button>
            {!jobOpen ? <p className="text-xs text-amber-700">Set the vacancy to Open first.</p> : null}
          </div>
        )
      ) : null}

      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
    </div>
  );
}
