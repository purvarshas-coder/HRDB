import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { interviewIcs } from "@/lib/schedule";

/** Calendar file for an interview, for anyone not using the Outlook connection. */
export async function GET(_req: NextRequest, ctx: RouteContext<"/interviews/[id]/ics">) {
  const { id } = await ctx.params;
  const supabase = await createClient();
  const { data } = await supabase
    .from("interviews")
    .select("id, round_name, scheduled_start, scheduled_end, mode, meeting_link, location, application:applications(candidate:candidates(full_name), job:jobs(title))")
    .eq("id", id)
    .maybeSingle();
  const i = data as unknown as {
    id: string;
    round_name: string;
    scheduled_start: string | null;
    scheduled_end: string | null;
    mode: string | null;
    meeting_link: string | null;
    location: string | null;
    application: { candidate: { full_name: string }; job: { title: string } };
  } | null;
  if (!i || !i.scheduled_start) return new NextResponse("Not found", { status: 404 });
  const end = i.scheduled_end ?? new Date(Date.parse(i.scheduled_start) + 3600_000).toISOString();
  const body = interviewIcs({
    uid: `${i.id}@hiring-dashboard`,
    start: i.scheduled_start,
    end,
    title: `Interview: ${i.application.candidate.full_name} for ${i.application.job.title} (${i.round_name})`,
    location: i.mode === "in_person" ? (i.location ?? undefined) : (i.meeting_link ?? undefined),
    description: i.meeting_link ? `Join: ${i.meeting_link}` : undefined,
  });
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="interview-${i.id.slice(0, 8)}.ics"`,
      "Cache-Control": "private, no-store",
    },
  });
}
