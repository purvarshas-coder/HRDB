import type { Metadata } from "next";
import { CalendarPlus } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { requirePageRole } from "@/lib/auth";
import { outlookConfig } from "@/lib/outlook/signin";
import { Card, PageHeader } from "@/components/ui";
import { STAGE_LABELS, type PipelineStage } from "@/lib/constants";
import { ScheduleForm } from "../schedule-form";

export const metadata: Metadata = { title: "Schedule interview" };

type Row = { id: string; stage: PipelineStage; candidate: { full_name: string; email: string | null; contact_opt_out: boolean } | null; job: { title: string } | null };

export default async function NewInterviewPage({ searchParams }: PageProps<"/interviews/new">) {
  await requirePageRole("owner", "recruiter");
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data }, cfg] = await Promise.all([
    supabase
      .from("applications")
      .select("id, stage, candidate:candidates(full_name, email, contact_opt_out), job:jobs(title)")
      .in("stage", ["new", "ai_review_ready", "shortlisted", "contacting", "interview_scheduled", "interview_completed", "selected"])
      .order("updated_at", { ascending: false })
      .limit(500),
    outlookConfig(supabase).catch(() => null),
  ]);
  const rows = ((data ?? []) as unknown as Row[]).filter((r) => r.candidate && r.job);
  const note = !cfg ? "Outlook is not connected." : !cfg.canCalendar ? 'Calendar access is off (Owner: Settings, "Allow sending and calendar").' : null;
  return (
    <>
      <PageHeader back={{ href: "/interviews", label: "Interviews" }} title="Schedule an interview" description="Times are India time (IST). Invitations go out only if you choose to send them." />
      <Card title="Interview details" icon={CalendarPlus} className="max-w-3xl">
        <ScheduleForm
          applications={rows.map((r) => ({
            id: r.id,
            label: `${r.candidate!.full_name} · ${r.job!.title} (${STAGE_LABELS[r.stage]})`,
            email: r.candidate!.email,
            optedOut: r.candidate!.contact_opt_out,
          }))}
          defaultApplication={typeof sp.application === "string" ? sp.application : undefined}
          calendarReady={Boolean(cfg?.canCalendar)}
          calendarNote={note}
        />
      </Card>
    </>
  );
}
