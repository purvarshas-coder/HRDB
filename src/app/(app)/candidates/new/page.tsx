import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { requirePageRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { NewCandidateForm } from "../candidate-form";
import { AddFromResume } from "@/components/intelligence/from-resume";
import { aiEnabled } from "@/lib/ai/client";

export const metadata: Metadata = { title: "Add candidate" };
// AI reading and matching run in server actions on this page and can take a while.
export const maxDuration = 300;

export default async function NewCandidatePage({ searchParams }: PageProps<"/candidates/new">) {
  await requirePageRole("owner", "recruiter");
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: jobs } = await supabase
    .from("jobs")
    .select("id, title")
    .in("status", ["open", "draft", "on_hold"])
    .order("title");

  return (
    <>
      <PageHeader title="Add candidate" description="Create a talent record and store the original resume." />
      <AddFromResume jobs={jobs ?? []} defaultJobId={typeof sp.job === "string" ? sp.job : undefined} aiOn={aiEnabled()} />
      <h2 className="mb-3 text-sm font-semibold text-slate-900">Or enter the details yourself</h2>
      <NewCandidateForm jobs={jobs ?? []} defaultJobId={typeof sp.job === "string" ? sp.job : undefined} />
    </>
  );
}
