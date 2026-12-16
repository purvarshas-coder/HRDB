import type { Metadata } from "next";
import { PageHeader, Segmented } from "@/components/ui";
import { requirePageRole } from "@/lib/auth";
import { JobForm } from "../job-form";
import { RequirementIntake } from "../intake";
import { createJob } from "../actions";

export const metadata: Metadata = { title: "New vacancy" };
// Reading the requirement with AI runs in a server action on this page.
export const maxDuration = 120;

export default async function NewJobPage({ searchParams }: PageProps<"/jobs/new">) {
  await requirePageRole("owner", "recruiter");
  const mode = (await searchParams).mode === "form" ? "form" : "describe";
  return (
    <>
      <PageHeader
        back={{ href: "/jobs", label: "Jobs / Vacancies" }}
        title="New vacancy"
        description="Describe the requirement and let AI structure it, or fill in the form yourself. It stays a draft until details are confirmed."
        actions={
          <Segmented
            label="How to create"
            items={[
              { href: "/jobs/new", label: "Describe it", active: mode === "describe" },
              { href: "/jobs/new?mode=form", label: "Fill in the form", active: mode === "form" },
            ]}
          />
        }
      />
      {mode === "describe" ? <RequirementIntake /> : <JobForm action={createJob} submitLabel="Create vacancy" />}
    </>
  );
}
