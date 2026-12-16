import Link from "next/link";
import type { Metadata } from "next";
import { PageHeader, PhaseNotice } from "@/components/ui";

export const metadata: Metadata = { title: "Communications" };

export default function Page() {
  return (
    <>
      <PageHeader eyebrow="Coming soon" title="Communications" />
      <PhaseNotice phase={4}>One timeline of Outlook email and WhatsApp Business conversations per candidate, linked to the original messages. Nothing is connected yet, so nothing is shown here.</PhaseNotice>
      <p className="mt-4 text-sm">
        <Link href="/settings" className="link">See integration status</Link>
      </p>
    </>
  );
}
