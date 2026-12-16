import Link from "next/link";
import type { Metadata } from "next";
import { PageHeader, PhaseNotice } from "@/components/ui";

export const metadata: Metadata = { title: "Interviews" };

export default function Page() {
  return (
    <>
      <PageHeader eyebrow="Coming soon" title="Interviews" />
      <PhaseNotice phase={4}>Scheduling with Outlook / Microsoft 365 calendar, invitations sent under your approval, reminders, rescheduling and structured scorecards. The interview records already exist in the database.</PhaseNotice>
      <p className="mt-4 text-sm">
        <Link href="/jobs" className="link">Move candidates to Interview Scheduled from a vacancy pipeline for now</Link>
      </p>
    </>
  );
}
