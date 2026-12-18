import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Mail, MessageCircle, Phone, Briefcase, Users, MessageSquare } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { formatDateTime } from "@/lib/format";

export type CommRow = {
  id: string;
  channel: string;
  direction: "inbound" | "outbound";
  subject: string | null;
  body: string | null;
  body_preview: string | null;
  sent_via: string | null;
  status: string | null;
  occurred_at: string;
  candidate?: { id: string; full_name: string } | null;
  job?: { id: string; title: string } | null;
  author?: { full_name: string | null; email: string | null } | null;
};

export const COMM_SELECT =
  "id, channel, direction, subject, body, body_preview, sent_via, status, occurred_at, candidate:candidates(id, full_name), job:jobs(id, title), author:profiles!communications_created_by_fkey(full_name, email)";

const ICONS: Record<string, LucideIcon> = { email: Mail, whatsapp: MessageCircle, phone: Phone, linkedin: Briefcase, sms: MessageSquare, in_person: Users, other: MessageSquare };
const CHANNEL_LABELS: Record<string, string> = { email: "Email", whatsapp: "WhatsApp", phone: "Phone", linkedin: "LinkedIn", sms: "SMS", in_person: "In person", other: "Other" };

function how(c: CommRow) {
  if (c.direction === "inbound") return c.sent_via === "import" || !c.author ? "received" : "logged by " + (c.author.full_name ?? c.author.email ?? "a recruiter");
  if (c.sent_via === "outlook") return "sent from Outlook";
  return "logged by " + (c.author?.full_name ?? c.author?.email ?? "a recruiter");
}

/** One conversation timeline across channels, newest first. */
export function Timeline({ rows, showCandidate = false, empty = "No messages yet." }: { rows: CommRow[]; showCandidate?: boolean; empty?: string }) {
  if (!rows.length) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <ol className="space-y-3">
      {rows.map((c) => {
        const Icon = ICONS[c.channel] ?? MessageSquare;
        const inbound = c.direction === "inbound";
        const text = c.body ?? c.body_preview;
        return (
          <li key={c.id} className="flex gap-3">
            <span className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full ${inbound ? "bg-emerald-50 text-emerald-700" : "bg-indigo-50 text-indigo-700"}`}>
              <Icon className="size-4" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                {inbound ? <ArrowDownLeft className="size-3.5 text-emerald-600" aria-label="Received" /> : <ArrowUpRight className="size-3.5 text-indigo-600" aria-label="Sent" />}
                <span className="font-medium text-slate-700">{CHANNEL_LABELS[c.channel] ?? c.channel}</span>
                <span>{formatDateTime(c.occurred_at)}</span>
                <span>· {how(c)}</span>
                {showCandidate && c.candidate ? (
                  <>
                    · <Link href={`/candidates/${c.candidate.id}`} className="link">{c.candidate.full_name}</Link>
                  </>
                ) : null}
                {c.job ? <span className="truncate">· {c.job.title}</span> : null}
              </p>
              {c.subject ? <p className="mt-0.5 text-sm font-medium text-slate-900">{c.subject}</p> : null}
              {text ? (
                <details className="group mt-0.5">
                  <summary className="cursor-pointer list-none text-sm text-slate-600 [&::-webkit-details-marker]:hidden">
                    <span className="line-clamp-2 group-open:hidden">{text}</span>
                    <span className="hidden text-xs text-indigo-600 group-open:inline">Hide</span>
                  </summary>
                  <p className="mt-1 text-sm whitespace-pre-wrap text-slate-700">{text}</p>
                </details>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
