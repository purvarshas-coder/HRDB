/**
 * Interview time helpers. Everything the recruiter types or sees is India
 * time (IST, UTC+05:30, no daylight saving), whatever the server's zone.
 * No imports, so tests can load this file directly.
 */

const IST_OFFSET_MIN = 330;

/** "2026-12-20" + "10:30" (IST) -> ISO instant. Null when either part is malformed. */
export function istToIso(date: string | null | undefined, time: string | null | undefined): string | null {
  if (!date || !time || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const ms = Date.parse(`${date}T${time}:00+05:30`);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** ISO instant -> { date: "YYYY-MM-DD", time: "HH:MM" } in IST. */
export function isoToIst(iso: string | null | undefined): { date: string; time: string } | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms + IST_OFFSET_MIN * 60_000);
  const s = d.toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
}

/** IST wall-clock string Graph expects with timeZone "India Standard Time": "2026-12-20T10:30:00". */
export function istWallClock(iso: string): string {
  const t = isoToIst(iso);
  if (!t) throw new Error("Invalid time");
  return `${t.date}T${t.time}:00`;
}

export type Busy = { start: string; end: string };
export type Slot = { start: string; end: string };

/**
 * Free interview slots: working days (Mon to Sat by default), between the
 * working hours, on the half hour, not overlapping a busy block, starting at
 * least `leadMinutes` from now. Times are ISO instants.
 */
export function freeSlots(opts: {
  busy: Busy[];
  now: Date;
  days?: number;
  durationMin?: number;
  dayStart?: string; // "10:00" IST
  dayEnd?: string; // "18:00" IST
  workDays?: number[]; // 0 = Sunday
  leadMinutes?: number;
  max?: number;
  stepMin?: number;
}): Slot[] {
  const {
    busy,
    now,
    days = 7,
    durationMin = 60,
    dayStart = "10:00",
    dayEnd = "18:00",
    workDays = [1, 2, 3, 4, 5, 6],
    leadMinutes = 120,
    max = 12,
    stepMin = 30,
  } = opts;
  const blocks = busy
    .map((b) => [Date.parse(b.start), Date.parse(b.end)] as const)
    .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s);
  const earliest = now.getTime() + leadMinutes * 60_000;
  const today = isoToIst(now.toISOString())!.date;
  const out: Slot[] = [];
  for (let i = 0; i <= days && out.length < max; i++) {
    const day = new Date(Date.parse(`${today}T12:00:00+05:30`) + i * 864e5);
    const date = isoToIst(day.toISOString())!.date;
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    if (!workDays.includes(weekday)) continue;
    const open = Date.parse(istToIso(date, dayStart)!);
    const close = Date.parse(istToIso(date, dayEnd)!);
    for (let s = open; s + durationMin * 60_000 <= close && out.length < max; s += stepMin * 60_000) {
      const e = s + durationMin * 60_000;
      if (s < earliest) continue;
      if (blocks.some(([bs, be]) => s < be && e > bs)) continue;
      out.push({ start: new Date(s).toISOString(), end: new Date(e).toISOString() });
      // Spread suggestions: at most three a day, an hour apart.
      if (out.filter((o) => isoToIst(o.start)!.date === date).length >= 3) break;
      s += 30 * 60_000;
    }
  }
  return out;
}

/** Fills {{placeholders}} in a template; unknown ones are left visible so a person notices. */
export function fillTemplate(text: string, values: Record<string, string | null | undefined>): string {
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (whole, key: string) => {
    const v = values[key.toLowerCase()];
    return v === null || v === undefined || v === "" ? whole : v;
  });
}

/** Builds a minimal iCalendar file for an interview (works with Outlook, Google and Apple calendars). */
export function interviewIcs(opts: { uid: string; start: string; end: string; title: string; description?: string; location?: string; now?: Date }) {
  const stamp = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Hiring Dashboard//Interviews//EN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${opts.uid}`,
    `DTSTAMP:${stamp((opts.now ?? new Date()).toISOString())}`,
    `DTSTART:${stamp(opts.start)}`,
    `DTEND:${stamp(opts.end)}`,
    `SUMMARY:${esc(opts.title)}`,
    opts.location ? `LOCATION:${esc(opts.location)}` : null,
    opts.description ? `DESCRIPTION:${esc(opts.description)}` : null,
    "BEGIN:VALARM",
    "TRIGGER:-PT30M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${esc(opts.title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean);
  return lines.join("\r\n") + "\r\n";
}

/** Splits free text of addresses ("a@x.com, Name <b@y.com>") into unique valid emails. */
export function parseEmails(text: string | null | undefined): string[] {
  if (!text) return [];
  const found = text.match(/[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
  return Array.from(new Set(found.map((e) => e.toLowerCase())));
}
