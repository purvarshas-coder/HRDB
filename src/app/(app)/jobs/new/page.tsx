import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { requirePageRole } from "@/lib/auth";
import { JobForm } from "../job-form";
import { createJob } from "../actions";

export const metadata: Metadata = { title: "New vacancy" };

export default async function NewJobPage() {
  await requirePageRole("owner", "recruiter");
  return (
    <>
      <PageHeader title="New vacancy" description="Capture the hiring requirement. You can keep it as a draft until details are confirmed." />
      <JobForm action={createJob} submitLabel="Create vacancy" />
    </>
  );
}
