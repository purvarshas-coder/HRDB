"use client";

import { useActionState, useState } from "react";
import { Building2, Globe, MapPin } from "lucide-react";
import { Field, FormMessage } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { savePosting } from "@/app/(app)/jobs/posts-actions";
import type { JobPosting } from "@/lib/types";
import { PostBody, salaryWarnings } from "./post-text";

type JobFacts = { title: string; location: string | null; salary_min: number | null; salary_max: number | null; employment: string; reference_code: string };

export function PostPreview({ channel, title, body, job, company }: { channel: JobPosting["channel"]; title: string; body: string; job: JobFacts; company: string | null }) {
  if (channel === "careers_page") {
    return (
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="bg-linear-to-br from-[#1e1b4b] to-[#4338ca] px-5 py-5">
          <p className="text-xs font-medium tracking-wider text-[#c7d2fe] uppercase">{company ?? "Careers"}</p>
          <h3 className="mt-1 text-xl font-semibold text-[#ffffff]">{title || "Untitled"}</h3>
          <p className="mt-1 flex flex-wrap gap-3 text-xs text-[#e0e7ff]">
            {job.location ? <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" aria-hidden />{job.location}</span> : null}
            <span>{job.employment}</span>
            <span>Ref {job.reference_code}</span>
          </p>
        </div>
        <div className="p-5">
          <PostBody body={body} />
          <span className="btn-primary pointer-events-none mt-5">Apply now</span>
        </div>
      </div>
    );
  }
  if (channel === "linkedin") {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-md bg-slate-100 text-slate-500"><Building2 className="size-5" aria-hidden /></span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900">{title || "Untitled"}</p>
            <p className="truncate text-xs text-slate-500">{[company, job.location].filter(Boolean).join(" · ") || "Your company page"}</p>
          </div>
        </div>
        <PostBody body={body} className="mt-3" headingClass="text-sm font-semibold text-slate-900" />
        <p className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-400">Preview only. LinkedIn shows its own layout; formatting such as headings is pasted as plain text.</p>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="flex items-center gap-1.5 text-xs text-slate-500"><Globe className="size-3.5" aria-hidden /> Job portal listing</p>
      <h3 className="mt-1 text-base font-semibold text-sky-700">{title || "Untitled"}</h3>
      <p className="text-xs text-slate-500">{[company, job.location, job.employment].filter(Boolean).join(" · ")}</p>
      <PostBody body={body} className="mt-3" />
    </div>
  );
}

export function PostingEditor({ post, job, company, locked }: { post: JobPosting; job: JobFacts; company: string | null; locked: boolean }) {
  const [state, action] = useActionState(savePosting.bind(null, post.id), undefined);
  const [title, setTitle] = useState(post.title);
  const [body, setBody] = useState(post.body);
  const [paid, setPaid] = useState(post.is_paid);
  // When the stored text changes elsewhere (e.g. rewritten by AI), show the new text.
  const [stored, setStored] = useState({ title: post.title, body: post.body });
  if (stored.title !== post.title || stored.body !== post.body) {
    setStored({ title: post.title, body: post.body });
    setTitle(post.title);
    setBody(post.body);
  }
  const warnings = salaryWarnings(`${title}\n${body}`, job);
  const chars = body.length;

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <form action={action} className="space-y-4">
        {post.channel === "job_portal" ? (
          <Field label="Portal" htmlFor={`pn-${post.id}`} hint="e.g. Naukri, Indeed, Foundit, Instahyre">
            <input id={`pn-${post.id}`} name="platform_name" className="input" defaultValue={post.platform_name ?? ""} />
          </Field>
        ) : null}
        <Field label="Title" htmlFor={`t-${post.id}`}>
          <input id={`t-${post.id}`} name="title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} required />
        </Field>
        <Field
          label="Post text"
          htmlFor={`b-${post.id}`}
          hint={<>Use “## ” for headings and “- ” for bullets. {chars.toLocaleString("en-IN")} characters{post.channel === "linkedin" && chars > 3000 ? " (long for LinkedIn)" : ""}.</>}
        >
          <textarea id={`b-${post.id}`} name="body" rows={16} className="input font-mono text-[13px] leading-relaxed" value={body} onChange={(e) => setBody(e.target.value)} />
        </Field>
        {warnings.length ? (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200 ring-inset">
            This text mentions pay that is not on the vacancy ({warnings.join(", ")}). Check it before publishing.
          </p>
        ) : null}

        <fieldset className="rounded-xl border border-slate-200 p-4">
          <legend className="px-1 text-xs font-semibold tracking-wider text-slate-500 uppercase">Audience, duration and cost</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Audience / targeting" htmlFor={`a-${post.id}`} className="sm:col-span-2" hint="As set on the platform, e.g. “Chennai, Accounting, 3–5 yrs”">
              <input id={`a-${post.id}`} name="audience" className="input" defaultValue={post.audience ?? ""} />
            </Field>
            <Field label="Run for (days)" htmlFor={`d-${post.id}`} hint={post.channel === "careers_page" ? "Empty: until taken down" : undefined}>
              <input id={`d-${post.id}`} name="duration_days" type="number" min={1} max={365} className="input" defaultValue={post.duration_days ?? ""} />
            </Field>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" name="is_paid" checked={paid} onChange={(e) => setPaid(e.target.checked)} disabled={post.channel === "careers_page"} />
                Paid listing or promotion
              </label>
            </div>
            {paid ? (
              <>
                <Field label={`Estimated cost (${post.cost_currency}) *`} htmlFor={`c-${post.id}`}>
                  <input id={`c-${post.id}`} name="estimated_cost" type="number" min={0} step="1" className="input" defaultValue={post.estimated_cost ?? ""} required />
                </Field>
                <Field label="Where the cost comes from" htmlFor={`cn-${post.id}`}>
                  <input id={`cn-${post.id}`} name="cost_notes" className="input" defaultValue={post.cost_notes ?? ""} placeholder="e.g. Platform quote, 7 days at ₹500/day" />
                </Field>
              </>
            ) : null}
            {post.publish_method === "manual" ? (
              <Field label="Link to the live post" htmlFor={`u-${post.id}`} className="sm:col-span-2">
                <input id={`u-${post.id}`} name="external_url" type="url" className="input" defaultValue={post.external_url ?? ""} placeholder="https://…" />
              </Field>
            ) : null}
          </div>
          {paid ? <p className="mt-3 text-xs text-amber-700">Paid posts can only be published after an Owner or Approver approves this exact text and cost.</p> : null}
        </fieldset>

        <FormMessage state={state} />
        <div className="flex items-center gap-3">
          <SubmitButton>Save post</SubmitButton>
          {locked ? <p className="text-xs text-amber-700">Saving changes to this post sends it back to draft and needs approval again.</p> : null}
        </div>
      </form>

      <div>
        <p className="mb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">Live preview</p>
        <PostPreview channel={post.channel} title={title} body={body} job={job} company={company} />
      </div>
    </div>
  );
}
