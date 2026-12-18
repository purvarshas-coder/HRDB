import "server-only";
import { graph, GraphError, type OutlookConfig } from "./graph";
import { istWallClock } from "@/lib/schedule";

/**
 * Writing to Outlook: sending a reviewed message and managing interview
 * events. Only called after a person presses Send / Add to calendar. Needs
 * the Owner to have pressed "Allow sending and calendar" in Settings.
 */

function needSend(cfg: OutlookConfig) {
  if (!cfg.canSend) throw new GraphError('Sending is not allowed yet. In Settings, press "Allow sending and calendar".', "consent");
}
function needCalendar(cfg: OutlookConfig) {
  if (!cfg.canCalendar) throw new GraphError('Calendar access is not allowed yet. In Settings, press "Allow sending and calendar".', "consent");
}

export type SentMail = { id: string; conversationId: string | null; internetMessageId: string | null };

/** Creates the message as a draft (to learn its thread), then sends it. */
export async function sendMail(cfg: OutlookConfig, msg: { to: string; toName?: string | null; subject: string; body: string }): Promise<SentMail> {
  needSend(cfg);
  const res = await graph(cfg, `${cfg.base}/messages`, {
    method: "POST",
    body: {
      subject: msg.subject,
      body: { contentType: "Text", content: msg.body },
      toRecipients: [{ emailAddress: { address: msg.to, name: msg.toName ?? undefined } }],
    },
  });
  const draft = (await res.json()) as { id: string; conversationId?: string; internetMessageId?: string };
  await graph(cfg, `${cfg.base}/messages/${encodeURIComponent(draft.id)}/send`, { method: "POST" });
  return { id: draft.id, conversationId: draft.conversationId ?? null, internetMessageId: draft.internetMessageId ?? null };
}

export type EventInput = {
  subject: string;
  body: string;
  start: string; // ISO
  end: string; // ISO
  location?: string | null;
  attendees: { address: string; name?: string | null }[];
  teams?: boolean;
};

export type EventResult = { id: string; webLink: string | null; joinUrl: string | null };

function eventBody(e: EventInput, withAttendees: boolean) {
  return {
    subject: e.subject,
    body: { contentType: "Text", content: e.body },
    start: { dateTime: istWallClock(e.start), timeZone: "India Standard Time" },
    end: { dateTime: istWallClock(e.end), timeZone: "India Standard Time" },
    location: e.location ? { displayName: e.location } : undefined,
    attendees: withAttendees ? e.attendees.map((a) => ({ emailAddress: { address: a.address, name: a.name ?? undefined }, type: "required" })) : [],
    isReminderOn: true,
    reminderMinutesBeforeStart: 30,
    allowNewTimeProposals: true,
    ...(e.teams ? { isOnlineMeeting: true, onlineMeetingProvider: "teamsForBusiness" } : {}),
  };
}

/** With attendees, Outlook sends them the invitation: only call that after approval. */
export async function createEvent(cfg: OutlookConfig, e: EventInput, sendInvites: boolean): Promise<EventResult> {
  needCalendar(cfg);
  const res = await graph(cfg, `${cfg.base}/events`, { method: "POST", body: eventBody(e, sendInvites) });
  const ev = (await res.json()) as { id: string; webLink?: string; onlineMeeting?: { joinUrl?: string } | null };
  return { id: ev.id, webLink: ev.webLink ?? null, joinUrl: ev.onlineMeeting?.joinUrl ?? null };
}

/** Moves the event; Outlook tells the attendees already invited. */
export async function moveEvent(cfg: OutlookConfig, id: string, start: string, end: string) {
  needCalendar(cfg);
  await graph(cfg, `${cfg.base}/events/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: {
      start: { dateTime: istWallClock(start), timeZone: "India Standard Time" },
      end: { dateTime: istWallClock(end), timeZone: "India Standard Time" },
    },
  });
}

/** Cancels with a note to attendees; an event without attendees is simply deleted. */
export async function cancelEvent(cfg: OutlookConfig, id: string, comment: string) {
  needCalendar(cfg);
  try {
    await graph(cfg, `${cfg.base}/events/${encodeURIComponent(id)}/cancel`, { method: "POST", body: { comment } });
  } catch (e) {
    if (e instanceof GraphError && e.kind === "mailbox") return; // already gone
    await graph(cfg, `${cfg.base}/events/${encodeURIComponent(id)}`, { method: "DELETE" });
  }
}

/** Busy blocks on the connected calendar between two instants. */
export async function busyTimes(cfg: OutlookConfig, fromIso: string, toIso: string) {
  needCalendar(cfg);
  const q = new URLSearchParams({
    startDateTime: fromIso,
    endDateTime: toIso,
    $select: "start,end,showAs,isCancelled",
    $top: "200",
  });
  const res = await graph(cfg, `${cfg.base}/calendarView?${q}`);
  const data = (await res.json()) as { value: { start: { dateTime: string; timeZone: string }; end: { dateTime: string; timeZone: string }; showAs?: string; isCancelled?: boolean }[] };
  // With the Prefer header the times come back in India Standard Time.
  const toIso2 = (t: { dateTime: string; timeZone: string }) =>
    /india/i.test(t.timeZone) ? new Date(`${t.dateTime.slice(0, 19)}+05:30`).toISOString() : new Date(`${t.dateTime.slice(0, 19)}Z`).toISOString();
  return data.value
    .filter((e) => !e.isCancelled && e.showAs !== "free")
    .map((e) => ({ start: toIso2(e.start), end: toIso2(e.end) }));
}
