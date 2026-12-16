import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { requirePageRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Job } from "@/lib/types";
import { JobForm } from "../../job-form";
import { updateJob } from "../../actions";

export const metadata: Metadata = { title: "Edit vacancy" };

export default async function EditJobPage({ params }: PageProps<"/jobs/[id]/edit">) {
  const { id } = await params;
  await requirePageRole("owner", "recruiter");
  const supabase = await createClient();
  const { data } = await supabase.from("jobs").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();

  return (
    <>
      <PageHeader title={`Edit: ${data.title}`} />
      <JobForm action={updateJob.bind(null, id)} job={data as Job} submitLabel="Save changes" />
    </>
  );
}
