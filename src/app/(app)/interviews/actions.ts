"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { friendlyError, int, text, type FormState } from "@/lib/forms";
import { outlookConfig } from "@/lib/outlook/signin";
import { busyTimes, cancelEvent, createEvent, moveEvent } from "@/lib/outlook/send";
import { freeSlots, istToIso, parseEmails } from "@/lib/schedule";
import { formatDateTime } from "@/lib/format";

type Supabase = Awaited<ReturnType<typeof createClient>>;

function refresh(id?: string) {
  revalidatePath("/interviews");
  revalidatePath("/tasks");
  revalidatePath("/");
  if (id) revalidatePath(`/interviews/${id}`);
}

const MODES = ["video", "in_person", "phone"] as const;

type InterviewCtx = {
  id: string;
  round_name: string;
  scheduled_start: string;
  scheduled_end: string | null;
  mode: string | null;
  meeting_link: string | null;
  location: string | null;
  participants: { email: string }[];
  interviewers: string | null;
  calendar_event_id: string | null;
  application: { id: string; candidate: { id: string; full_name: string; email: string | null; contact_opt_out: boolean }; job: { id: string; title: string } };
};

async function loadInterview(supabase: Supabase, id: string) {
  const { data } = await supabase
    .from("interviews")
    .select(
      "id, round_name, scheduled_start, scheduled_end, mode, meeting_link, location, participants, interviewers, calendar_event_id, application:applications(id, candidate:candidates(id, full_name, email, contact_opt_out), job:jobs(id, title))",
    )
    .eq("id", id)
    .single();
  return data as unknown as InterviewCtx | null;
}

function eventText(i: InterviewCtx, company: string | null) {
  const lines = [
    `${i.round_name} for the ${i.application.job.title} role${company ? ` at ${company}` : ""}.`,
    `Candidate: ${i.application.candidate.full_name}`,
    i.interviewers ? `Interviewers: ${i.interviewers}` : null,
    i.mode === "video" && i.meeting_link ? `Join: ${i.meeting_link}` : null,
    i.mode === "in_person" && i.location ? `Venue: ${i.location}` : null,
    i.mode === "phone" ? "We will call you at the time above." : null,
    "",
    "If this time does not work, reply to propose another.",
  ];
  return lines.filter((l) => l !== null).join("\n");
}

/** Puts the interview on the connected Outlook calendar. With invite, Outlook emails the candidate and panel. */
async function pushToCalendar(supabase: Supabase, i: InterviewCtx, invite: boolean, teams: boolean) {
  const cfg = await outlookConfig(supabase);
  if (!cfg) throw new Error("Outlook is not connected (see Settings).");
  const { data: settings } = await supabase.from("app_settings").select("company_name").maybeSingle();
  const attendees = [
    ...(invite && i.application.candidate.email && !i.application.candidate.contact_opt_out ? [{ address: i.application.candidate.email, name: i.application.candidate.full_name }] : []),
    ...(invite ? i.participants.map((p) => ({ address: p.email })) : []),
  ];
  if (invite && i.application.candidate.contact_opt_out) throw new Error("The candidate opted out of contact, so no invitation was sent.");
  const end = i.scheduled_end ?? new Date(Date.parse(i.scheduled_start) + 3600_000).toISOString();
  const ev = await createEvent(
    cfg,
    {
      subject: `Interview: ${i.application.candidate.full_name} for ${i.application.job.title} (${i.round_name})`,
      body: eventText(i, settings?.company_name ?? null),
      start: i.scheduled_start,
      end,
      location: i.mode === "in_person" ? i.location : i.mode === "video" ? (i.meeting_link ?? (teams ? "Microsoft Teams" : null)) : "Phone",
      attendees,
      teams: teams && i.mode === "video" && !i.meeting_link,
    },
    invite && attendees.length > 0,
  );
  const patch: Record<string, unknown> = { calendar_event_id: ev.id, calendar_web_link: ev.webLink };
  if (ev.joinUrl && !i.meeting_link) patch.meeting_link = ev.joinUrl;
  if (invite && attendees.length) patch.invite_sent_at = new Date().toISOString();
  await supabase.from("interviews").update(patch).eq("id", i.id);
  if (invite && attendees.length && i.application.candidate.email) {
    await supabase.from("communications").insert({
      candidate_id: i.application.candidate.id,
      application_id: i.application.id,
      job_id: i.application.job.id,
      channel: "email",
      direction: "outbound",
      subject: `Interview invitation: ${formatDateTime(i.scheduled_start)} IST`,
      body: eventText(i, settings?.company_name ?? null),
      body_preview: eventText(i, settings?.company_name ?? null).slice(0, 1000),
      to_address: i.application.candidate.email,
      sent_via: "outlook",
      status: "invitation sent",
    });
  }
  return attendees.length;
}

export async function scheduleInterview(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("owner", "recruiter");
  const applicationId = text(fd, "application_id");
  if (!applicationId) return { error: "Choose the candidate and vacancy." };
  const start = istToIso(text(fd, "date"), text(fd, "time"));
  if (!start) return { error: "Pick a date and start time." };
  const duration = Math.min(Math.max(int(fd, "duration") ?? 60, 15), 480);
  const end = new Date(Date.parse(start) + duration * 60_000).toISOString();
  const mode = text(fd, "mode") ?? "video";
  const supabase = await createClient();

  const { data: row, error } = await supabase
    .from("interviews")
    .insert({
      application_id: applicationId,
      round_name: text(fd, "round_name") ?? "Interview",
      scheduled_start: start,
      scheduled_end: end,
      mode: (MODES as readonly string[]).includes(mode) ? mode : "video",
      meeting_link: text(fd, "meeting_link"),
      location: text(fd, "location"),
      interviewers: text(fd, "interviewers"),
      participants: parseEmails(text(fd, "participants")).map((email) => ({ email })),
    })
    .select("id")
    .single();
  if (error) return { error: friendlyError(error.message) };

  const calendar = text(fd, "calendar") ?? "none";
  let note = "";
  if (calendar !== "none") {
    const i = await loadInterview(supabase, row.id);
    try {
      const n = await pushToCalendar(supabase, i!, calendar === "invite", fd.get("teams") === "on");
      note = calendar === "invite" && n ? `invite=${n}` : "calendar=1";
    } catch (e) {
      note = `calendar_error=${encodeURIComponent(e instanceof Error ? e.message : "Calendar failed")}`;
    }
  }
  refresh();
  redirect(`/interviews/${row.id}?saved=1${note ? `&${note}` : ""}`);
}

export async function addToCalendar(id: string, invite: boolean, fd: FormData): Promise<void> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const i = await loadInterview(supabase, id);
  if (!i) return;
  let q = "";
  try {
    const n = await pushToCalendar(supabase, i, invite, fd.get("teams") === "on");
    q = invite && n ? `invite=${n}` : "calendar=1";
  } catch (e) {
    q = `calendar_error=${encodeURIComponent(e instanceof Error ? e.message : "Calendar failed")}`;
  }
  refresh(id);
  redirect(`/interviews/${id}?${q}`);
}

export async function rescheduleInterview(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("owner", "recruiter");
  const start = istToIso(text(fd, "date"), text(fd, "time"));
  if (!start) return { error: "Pick a date and start time." };
  const duration = Math.min(Math.max(int(fd, "duration") ?? 60, 15), 480);
  const end = new Date(Date.parse(start) + duration * 60_000).toISOString();
  const supabase = await createClient();
  const i = await loadInterview(supabase, id);
  if (!i) return { error: "Interview not found." };
  const { error } = await supabase.from("interviews").update({ scheduled_start: start, scheduled_end: end, status: "scheduled", status_reason: text(fd, "reason") }).eq("id", id);
  if (error) return { error: friendlyError(error.message) };
  refresh(id);
  if (i.calendar_event_id) {
    const cfg = await outlookConfig(supabase);
    try {
      if (!cfg) throw new Error("Outlook is not connected.");
      await moveEvent(cfg, i.calendar_event_id, start, end);
      return { ok: `Moved to ${formatDateTime(start)} IST. Outlook told everyone invited.` };
    } catch (e) {
      return { error: `Moved here, but the Outlook event was not updated: ${e instanceof Error ? e.message : ""} Update it in Outlook.` };
    }
  }
  return { ok: `Moved to ${formatDateTime(start)} IST. Tell the candidate and panel (no calendar event is linked).` };
}

export async function cancelInterview(id: string, fd: FormData) {
  await requireRole("owner", "recruiter");
  const reason = text(fd, "reason") ?? "Cancelled";
  const supabase = await createClient();
  const i = await loadInterview(supabase, id);
  if (!i) return;
  await supabase.from("interviews").update({ status: "cancelled", status_reason: reason }).eq("id", id);
  let q = "cancelled=1";
  if (i.calendar_event_id) {
    const cfg = await outlookConfig(supabase);
    try {
      if (!cfg) throw new Error("Outlook is not connected.");
      await cancelEvent(cfg, i.calendar_event_id, reason);
    } catch (e) {
      q = `calendar_error=${encodeURIComponent(`Cancelled here, but not in Outlook: ${e instanceof Error ? e.message : ""}`)}`;
    }
  }
  refresh(id);
  redirect(`/interviews/${id}?${q}`);
}

export async function markNoShow(id: string) {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  await supabase.from("interviews").update({ status: "no_show" }).eq("id", id);
  refresh(id);
}

export async function markCompleted(id: string) {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  await supabase.from("interviews").update({ status: "completed" }).eq("id", id).eq("status", "scheduled");
  refresh(id);
}

/** Structured feedback. Marks the interview completed if it was still scheduled. */
export async function submitFeedback(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("owner", "recruiter");
  const scorecard: { criterion: string; rating: number | null; note: string | null }[] = [];
  for (let n = 0; n < 12; n++) {
    const criterion = text(fd, `crit_${n}_name`);
    if (!criterion) continue;
    const r = int(fd, `crit_${n}_rating`);
    scorecard.push({ criterion, rating: r && r >= 1 && r <= 5 ? r : null, note: text(fd, `crit_${n}_note`) });
  }
  const overall = int(fd, "overall_rating");
  const recommendation = text(fd, "recommendation");
  if (!overall || overall < 1 || overall > 5) return { error: "Give an overall rating from 1 to 5." };
  if (!recommendation) return { error: "Choose a recommendation." };
  const supabase = await createClient();
  const { data: cur } = await supabase.from("interviews").select("status, feedback_submitted_at").eq("id", id).single();
  if (!cur) return { error: "Interview not found." };
  const { error } = await supabase
    .from("interviews")
    .update({
      status: cur.status === "scheduled" ? "completed" : cur.status,
      scorecard: { criteria: scorecard },
      overall_rating: overall,
      recommendation,
      feedback: text(fd, "feedback"),
      feedback_submitted_at: cur.feedback_submitted_at ?? new Date().toISOString(),
    })
    .eq("id", id);
  if (error) return { error: friendlyError(error.message) };
  refresh(id);
  return { ok: "Feedback saved. The decision on next steps stays with you." };
}

export type SlotResult = { slots?: { start: string; end: string }[]; error?: string };

/** Free times on the connected Outlook calendar over the next week (IST working hours). */
export async function suggestSlots(durationMin: number): Promise<SlotResult> {
  await requireRole("owner", "recruiter");
  const supabase = await createClient();
  const cfg = await outlookConfig(supabase);
  if (!cfg) return { error: "Connect Outlook in Settings to see free times." };
  if (!cfg.canCalendar) return { error: 'Calendar access is off. The Owner can turn it on in Settings ("Allow sending and calendar").' };
  const now = new Date();
  try {
    const busy = await busyTimes(cfg, now.toISOString(), new Date(now.getTime() + 8 * 864e5).toISOString());
    // Interviews already booked here count as busy too, calendar or not.
    const { data: booked } = await supabase
      .from("interviews")
      .select("scheduled_start, scheduled_end")
      .eq("status", "scheduled")
      .gte("scheduled_start", now.toISOString());
    for (const b of booked ?? []) busy.push({ start: b.scheduled_start, end: b.scheduled_end ?? new Date(Date.parse(b.scheduled_start) + 3600_000).toISOString() });
    return { slots: freeSlots({ busy, now, durationMin: Math.min(Math.max(durationMin, 15), 240), days: 7, max: 12 }) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not read the calendar." };
  }
}
