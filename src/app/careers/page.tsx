import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, Briefcase, MapPin } from "lucide-react";
import { formatExperience } from "@/lib/format";
import { EMPLOYMENT_TYPES, WORK_ARRANGEMENTS } from "@/lib/constants";
import { getCareers } from "./data";

export async function generateMetadata(): Promise<Metadata> {
  const { companyName } = await getCareers();
  return { title: { absolute: companyName ? `Careers at ${companyName}` : "Careers" } };
}

export default async function CareersPage() {
  const { jobs, companyName, intro } = await getCareers();
  return (
    <>
      <section className="mb-8 overflow-hidden rounded-2xl bg-linear-to-br from-[#1e1b4b] via-[#312e81] to-[#4338ca] px-6 py-10 sm:px-10">
        <p className="text-xs font-semibold tracking-wider text-[#c7d2fe] uppercase">{companyName ?? "We're hiring"}</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-[#ffffff] sm:text-4xl">Open positions</h1>
        <p className="mt-3 max-w-xl text-sm text-[#e0e7ff]">{intro ?? "Find a role that fits you and apply in a couple of minutes."}</p>
      </section>

      {jobs.length === 0 ? (
        <div className="card p-10 text-center text-sm text-slate-500">There are no open positions right now. Please check back soon.</div>
      ) : (
        <ul className="space-y-3">
          {jobs.map((j) => (
            <li key={j.reference_code}>
              <Link href={`/careers/${j.reference_code}`} className="card group flex items-center justify-between gap-4 p-5 transition hover:-translate-y-0.5 hover:shadow-lift">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-slate-900 group-hover:text-indigo-700">{j.post_title || j.title}</h2>
                  <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-500">
                    {j.location ? <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" aria-hidden />{j.location}{j.work_arrangement ? ` · ${WORK_ARRANGEMENTS[j.work_arrangement]}` : ""}</span> : null}
                    <span className="inline-flex items-center gap-1"><Briefcase className="size-3.5" aria-hidden />{EMPLOYMENT_TYPES[j.employment_type as keyof typeof EMPLOYMENT_TYPES] ?? j.employment_type}</span>
                    {j.experience_min !== null || j.experience_max !== null ? <span>{formatExperience(j.experience_min, j.experience_max)}</span> : null}
                  </p>
                </div>
                <ArrowRight className="size-5 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-indigo-600" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
