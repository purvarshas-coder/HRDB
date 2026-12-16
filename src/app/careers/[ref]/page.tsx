import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, Briefcase, Clock, IndianRupee, MapPin } from "lucide-react";
import { PostBody } from "@/components/posts/post-text";
import { formatExperience, formatSalaryRange } from "@/lib/format";
import { EMPLOYMENT_TYPES, WORK_ARRANGEMENTS } from "@/lib/constants";
import { getCareers } from "../data";
import { ApplyForm } from "./apply-form";

async function findJob(ref: string) {
  const { jobs, companyName } = await getCareers();
  return { job: jobs.find((j) => j.reference_code === ref.toUpperCase()), companyName };
}

export async function generateMetadata({ params }: PageProps<"/careers/[ref]">): Promise<Metadata> {
  const { job, companyName } = await findJob((await params).ref);
  if (!job) return { title: { absolute: "Position not found" } };
  return {
    title: { absolute: `${job.post_title || job.title}${companyName ? ` · ${companyName}` : ""}` },
    description: job.body.replace(/^#+\s*/gm, "").slice(0, 160),
  };
}

export default async function CareersJobPage({ params }: PageProps<"/careers/[ref]">) {
  const { job, companyName } = await findJob((await params).ref);
  if (!job) notFound();
  const facts = [
    job.location ? { icon: MapPin, text: `${job.location}${job.work_arrangement ? ` · ${WORK_ARRANGEMENTS[job.work_arrangement]}` : ""}` } : null,
    { icon: Briefcase, text: EMPLOYMENT_TYPES[job.employment_type as keyof typeof EMPLOYMENT_TYPES] ?? job.employment_type },
    job.experience_min !== null || job.experience_max !== null ? { icon: Clock, text: formatExperience(job.experience_min, job.experience_max) } : null,
    job.salary_min !== null || job.salary_max !== null ? { icon: IndianRupee, text: formatSalaryRange(job) } : null,
  ].filter((f): f is { icon: typeof MapPin; text: string } => f !== null);

  return (
    <>
      <Link href="/careers" className="mb-5 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900">
        <ArrowLeft className="size-4" aria-hidden /> All positions
      </Link>
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <article className="card p-6 sm:p-8">
          <p className="text-xs font-semibold tracking-wider text-indigo-600 uppercase">{[companyName, job.department].filter(Boolean).join(" · ") || "Open position"}</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">{job.post_title || job.title}</h1>
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-slate-500">
            {facts.map((f) => (
              <span key={f.text} className="inline-flex items-center gap-1.5"><f.icon className="size-4 text-slate-400" aria-hidden /> {f.text}</span>
            ))}
          </p>
          <div className="mt-6 border-t border-slate-100 pt-6">
            <PostBody body={job.body} className="text-[15px]" headingClass="text-base font-semibold text-slate-900" />
          </div>
          <p className="mt-6 text-xs text-slate-400">Reference {job.reference_code}</p>
        </article>
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <ApplyForm reference={job.reference_code} title={job.post_title || job.title} />
        </aside>
      </div>
    </>
  );
}
