import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { requirePageRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Candidate } from "@/lib/types";
import { EditCandidateForm } from "../../candidate-form";
import { updateCandidate } from "../../actions";

export const metadata: Metadata = { title: "Edit candidate" };

export default async function EditCandidatePage({ params }: PageProps<"/candidates/[id]/edit">) {
  const { id } = await params;
  await requirePageRole("owner", "recruiter");
  const supabase = await createClient();
  const { data } = await supabase.from("candidates").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  return (
    <>
      <PageHeader title={`Edit: ${data.full_name}`} />
      <EditCandidateForm action={updateCandidate.bind(null, id)} candidate={data as Candidate} />
    </>
  );
}
