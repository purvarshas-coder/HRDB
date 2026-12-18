import Link from "next/link";
import type { Metadata } from "next";
import { MessagesSquare, NotebookPen, Plug } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { Badge, Card, EmptyState, PageHeader, Segmented } from "@/components/ui";
import { COMM_SELECT, Timeline, type CommRow } from "@/components/timeline";
import { LogForm } from "./log-form";

export const metadata: Metadata = { title: "Communications" };

const FILTERS = { all: "All", email: "Email", whatsapp: "WhatsApp", phone: "Calls", linkedin: "LinkedIn", inbound: "Received", outbound: "Sent" } as const;
type Filter = keyof typeof FILTERS;

export default async function CommunicationsPage({ searchParams }: PageProps<"/communications">) {
  const sp = await searchParams;
  const filter: Filter = typeof sp.f === "string" && sp.f in FILTERS ? (sp.f as Filter) : "all";
  const profile = await getCurrentProfile();
  const canLog = profile.role === "owner" || profile.role === "recruiter";
  const supabase = await createClient();

  let q = supabase.from("communications").select(COMM_SELECT).order("occurred_at", { ascending: false }).limit(100);
  if (filter === "inbound" || filter === "outbound") q = q.eq("direction", filter);
  else if (filter !== "all") q = q.eq("channel", filter);

  const [{ data, error }, integrations, candidates, jobs] = await Promise.all([
    q,
    supabase.from("integrations").select("provider, display_name, status").in("provider", ["outlook", "calendar", "whatsapp"]),
    canLog ? supabase.from("candidates").select("id, full_name").order("full_name").limit(1000) : Promise.resolve({ data: [] }),
    canLog ? supabase.from("jobs").select("id, title").in("status", ["open", "on_hold", "draft"]).order("title") : Promise.resolve({ data: [] }),
  ]);
  const rows = (data ?? []) as unknown as CommRow[];

  return (
    <>
      <PageHeader
        eyebrow="Hiring"
        title="Communications"
        description="Every message with candidates in one timeline: Outlook email sent and received, plus calls and chats you log. Each one is linked to the candidate and vacancy."
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(integrations.data ?? []).map((i) => (
          <Badge key={i.provider} tone={i.status === "connected" ? "green" : i.status === "error" ? "red" : "slate"} dot>
            {i.display_name}: {String(i.status).replace("_", " ")}
          </Badge>
        ))}
        <Link href="/settings#integrations" className="link inline-flex items-center gap-1 text-xs"><Plug className="size-3" aria-hidden /> Settings</Link>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <div className="mb-4">
            <Segmented label="Filter" items={(Object.keys(FILTERS) as Filter[]).map((f) => ({ href: `/communications?f=${f}`, label: FILTERS[f], active: f === filter }))} />
          </div>
          {error ? <p className="text-sm text-red-600">{error.message}</p> : null}
          {rows.length === 0 ? (
            <EmptyState icon={MessagesSquare} title="No messages yet">
              Messages appear here when you send one from Follow-ups, when a candidate replies to the connected Outlook mailbox, or when you log a call.
            </EmptyState>
          ) : (
            <Card>
              <Timeline rows={rows} showCandidate />
            </Card>
          )}
          <p className="mt-3 text-xs text-slate-500">WhatsApp Business is not connected: it needs a WhatsApp Business Platform account and approved message templates. Until then, log WhatsApp chats here.</p>
        </div>
        {canLog ? (
          <Card title="Log a call or chat" icon={NotebookPen} className="h-fit">
            <LogForm
              candidates={(candidates.data ?? []).map((c) => ({ id: c.id, label: c.full_name }))}
              jobs={(jobs.data ?? []).map((j) => ({ id: j.id, label: j.title }))}
              defaultCandidate={typeof sp.candidate === "string" ? sp.candidate : undefined}
            />
          </Card>
        ) : null}
      </div>
    </>
  );
}
