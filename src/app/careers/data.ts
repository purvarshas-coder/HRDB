import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export type CareersJob = {
  reference_code: string;
  title: string;
  department: string | null;
  location: string | null;
  work_arrangement: "onsite" | "hybrid" | "remote" | null;
  employment_type: string;
  experience_min: number | null;
  experience_max: number | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string;
  salary_unit: "LPA" | "annual" | "monthly";
  post_title: string;
  body: string;
  published_at: string;
  expires_at: string | null;
};

/** Published careers-page posts, read through a narrow public function (visitors never see the tables). */
export const getCareers = cache(async () => {
  const supabase = await createClient();
  const [{ data: jobs }, { data: company }] = await Promise.all([supabase.rpc("careers_jobs"), supabase.rpc("careers_company")]);
  const c = (company as { company_name: string | null; careers_intro: string | null }[] | null)?.[0];
  return { jobs: (jobs ?? []) as CareersJob[], companyName: c?.company_name ?? null, intro: c?.careers_intro ?? null };
});
