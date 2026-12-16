import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { requirePageRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { NewCandidateForm } from "../candidate-form";

export const metadata: Metadata = { title: "Add candidate" };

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
      <PageHeader title="Add candidate" description="Create a talent record and store the original resume. Resume parsing arrives in Phase 2." />
      <NewCandidateForm jobs={jobs ?? []} defaultJobId={typeof sp.job === "string" ? sp.job : undefined} />
    </>
  );
}
