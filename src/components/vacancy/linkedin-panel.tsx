"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleCheck, Copy, ExternalLink, Pencil, Send, ShieldCheck, Sparkles } from "lucide-react";
import type { JobPosting } from "@/lib/types";
import { plainPostText } from "@/components/posts/post-text";
import { PostingStatusBadge } from "@/components/posts/publish-panel";
import { approveLinkedInDraft, draftLinkedInPost, postApprovedToLinkedIn, reopenLinkedInDraft, saveLinkedInDraft } from "@/app/(app)/jobs/vacancy-actions";
import { unpublishPosting } from "@/app/(app)/jobs/posts-actions";

type Post = Pick<JobPosting, "id" | "status" | "body" | "external_url" | "last_error" | "is_paid">;

const STEPS = ["Draft", "Approve", "Post"] as const;

function stepOf(post: Post | null) {
  if (!post || post.status === "draft" || post.status === "unpublished" || post.status === "failed") return 0;
  if (post.status === "pending_approval") return 1;
  if (post.status === "approved") return 2;
  return 3;
}

export function LinkedInPanel({
  jobId,
  post,
  isOwner,
  jobOpen,
  linkedin,
  applyUrl,
  aiOn,
}: {
  jobId: string;
  post: Post | null;
  isOwner: boolean;
  jobOpen: boolean;
  linkedin: { name: string | null; expired: boolean } | null;
  applyUrl: string;
  aiOn: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(post?.body ?? "");
  const [copied, setCopied] = useState(false);
  const step = stepOf(post);
  const connected = linkedin && !linkedin.expired;

  function run(label: string, fn: () => Promise<{ error?: string; note?: string; queued?: boolean }>, after?: () => void) {
    start(async () => {
      setError(undefined);
      setNote(undefined);
      setBusy(label);
      try {
        const r = await fn();
        if (r.error) setError(r.error);
        else after?.();
        if (r.note) setNote(r.note);
        if (r.queued) setNote("Sent to the Owner for approval. It appears in the approvals queue.");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong.");
      }
      setBusy(undefined);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <ol className="flex items-center gap-2 text-xs font-medium" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            <span
              className={`flex size-6 items-center justify-center rounded-full ${
                step > i ? "bg-emerald-600 text-white" : step === i ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-500"
              }`}
            >
              {step > i ? <Check className="size-3.5" aria-hidden /> : i + 1}
            </span>
            <span className={step === i ? "text-slate-900" : "text-slate-500"}>{s}</span>
            {i < STEPS.length - 1 ? <span className="h-px w-4 bg-slate-200 sm:w-8" aria-hidden /> : null}
          </li>
        ))}
      </ol>

      {post ? (
        <div className="flex flex-wrap items-center gap-2">
          <PostingStatusBadge status={post.status} />
        </div>
      ) : null}

      {post?.last_error ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{post.last_error}</p> : null}

      {!post ? (
        <div className="space-y-2">
          <p className="text-sm text-slate-600">
            {aiOn ? "AI writes a LinkedIn post from this vacancy." : "A LinkedIn post is written from this vacancy using a template (AI is off)."} You check it, approve it, then it is posted with a link where candidates apply and upload their resume.
          </p>
          <button type="button" className="btn-primary" disabled={pending} onClick={() => run("draft", () => draftLinkedInPost(jobId))}>
            <Sparkles className="size-4" aria-hidden /> {busy === "draft" ? "Writing the draft…" : "Create LinkedIn draft"}
          </button>
        </div>
      ) : step < 3 ? (
        <div className="space-y-3">
          {editing ? (
            <>
              <label htmlFor="li-draft" className="sr-only">LinkedIn post text</label>
              <textarea id="li-draft" className="input min-h-56 font-normal" value={text} onChange={(e) => setText(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-primary" disabled={pending} onClick={() => run("save", () => saveLinkedInDraft(post.id, text), () => setEditing(false))}>
                  {busy === "save" ? "Saving…" : "Save draft"}
                </button>
                <button type="button" className="btn-secondary" disabled={pending} onClick={() => { setText(post.body); setEditing(false); }}>Cancel</button>
              </div>
            </>
          ) : (
            <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm whitespace-pre-line text-slate-800">
              {plainPostText(post.body)}
            </div>
          )}

          {step === 0 && !editing ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary" disabled={pending} onClick={() => run("approve", () => approveLinkedInDraft(post.id))}>
                <ShieldCheck className="size-4" aria-hidden /> {busy === "approve" ? "Approving…" : isOwner ? "Approve draft" : "Ask Owner to approve"}
              </button>
              <button type="button" className="btn-secondary" disabled={pending} onClick={() => { setText(post.body); setEditing(true); }}>
                <Pencil className="size-4" aria-hidden /> Edit
              </button>
              <button type="button" className="btn-ghost" disabled={pending} onClick={() => run("draft", () => draftLinkedInPost(jobId), () => setEditing(false))}>
                <Sparkles className="size-4" aria-hidden /> {busy === "draft" ? "Rewriting…" : "Write again"}
              </button>
            </div>
          ) : null}

          {step === 1 ? (
            <div className="space-y-2 text-sm">
              <p className="text-slate-700">Waiting for the Owner in the <a href="/approvals" className="link">approvals queue</a>.</p>
              <button type="button" className="btn-secondary" disabled={pending} onClick={() => run("reopen", () => reopenLinkedInDraft(post.id))}>Withdraw and edit</button>
            </div>
          ) : null}

          {step === 2 && !editing ? (
            <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50/60 p-3 text-sm">
              <p className="flex items-center gap-1.5 font-semibold text-slate-900"><CircleCheck className="size-4 text-emerald-600" aria-hidden /> Approved. Ready to post.</p>
              {connected ? (
                <p className="text-slate-600">
                  Posts this text on LinkedIn{linkedin?.name ? ` as ${linkedin.name}` : ""}, with a link to the application form. The vacancy also goes live on the careers page.
                </p>
              ) : (
                <p className="text-slate-600">
                  {linkedin?.expired ? "The LinkedIn connection has expired." : "LinkedIn is not connected yet."}{" "}
                  {isOwner ? <a href="/settings#linkedin" className="link">Connect LinkedIn in Settings</a> : "The Owner can connect it in Settings."}, then come back to post.
                </p>
              )}
              {!jobOpen ? <p className="text-xs text-amber-700">Set the vacancy to Open (top of the page) before posting.</p> : null}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={pending || !connected || !jobOpen}
                  onClick={() => run("post", () => postApprovedToLinkedIn(post.id))}
                >
                  <Send className="size-4" aria-hidden /> {busy === "post" ? "Posting…" : "Post on LinkedIn"}
                </button>
                <button type="button" className="btn-ghost" disabled={pending} onClick={() => run("reopen", () => reopenLinkedInDraft(post.id))}>Back to draft</button>
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <p className="flex items-center gap-1.5 font-semibold text-emerald-700"><CircleCheck className="size-4" aria-hidden /> Posted on LinkedIn</p>
          {post.external_url ? (
            <a href={post.external_url} target="_blank" rel="noreferrer" className="btn-secondary w-full justify-center sm:w-auto">
              <ExternalLink className="size-4" aria-hidden /> Open the LinkedIn post
            </a>
          ) : (
            <p className="text-amber-700">Marked as posted, but no LinkedIn link is recorded. Add it on the Advertise page.</p>
          )}
          <button type="button" className="btn-ghost px-2 py-1 text-xs text-red-600" disabled={pending} onClick={() => run("down", () => unpublishPosting(post.id))}>
            {busy === "down" ? "Taking down…" : "Take down"}
          </button>
        </div>
      )}

      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {note ? <p className="text-sm text-amber-700">{note}</p> : null}

      <div className="border-t border-slate-100 pt-3">
        <p className="text-xs text-slate-500">Apply link (people upload their resume here; AI reads it into the Talent Database):</p>
        <div className="mt-1.5 flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded bg-slate-50 px-2 py-1 text-xs text-slate-700">{applyUrl}</code>
          <button
            type="button"
            className="btn-secondary shrink-0 px-2.5 py-1.5 text-xs"
            onClick={async () => {
              await navigator.clipboard.writeText(applyUrl);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />} {copied ? "Copied" : "Copy"}
          </button>
        </div>
        {!jobOpen ? <p className="mt-1 text-xs text-amber-700">The link works once the vacancy is Open and on the careers page.</p> : null}
      </div>
    </div>
  );
}
