import Link from "next/link";
import type { Metadata } from "next";
import { PageHeader, PhaseNotice } from "@/components/ui";

export const metadata: Metadata = { title: "Follow-ups" };

export default function Page() {
  return (
    <>
      <PageHeader eyebrow="Coming soon" title="Follow-ups" />
      <PhaseNotice phase={4}>A follow-up queue with due date, last contact and next action; suggested message drafts that you review before anything is sent; opt-out and consent tracking.</PhaseNotice>
      <p className="mt-4 text-sm">
        <Link href="/tasks" className="link">Use Today&apos;s Tasks for follow-ups until then</Link>
      </p>
    </>
  );
}
