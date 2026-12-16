import Link from "next/link";
import type { Metadata } from "next";
import { PageHeader, PhaseNotice } from "@/components/ui";

export const metadata: Metadata = { title: "Offers & Joining" };

export default function Page() {
  return (
    <>
      <PageHeader eyebrow="Coming soon" title="Offers & Joining" />
      <PhaseNotice phase={5}>Offer drafts from approved templates, approval before release, acceptance tracking and joining checklists. The database already blocks releasing an offer that an Owner or Approver has not approved.</PhaseNotice>
      <p className="mt-4 text-sm">
        <Link href="/jobs" className="link">Track offers with the Offer Released / Accepted / Joined stages for now</Link>
      </p>
    </>
  );
}
