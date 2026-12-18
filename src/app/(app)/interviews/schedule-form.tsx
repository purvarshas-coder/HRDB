"use client";

import { useActionState, useState, useTransition } from "react";
import { CalendarSearch } from "lucide-react";
import { Field, FormMessage } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { isoToIst } from "@/lib/schedule";
import { scheduleInterview, suggestSlots } from "./actions";

type Opt = { id: string; label: string; email: string | null; optedOut: boolean };

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

export function ScheduleForm({
  applications,
  defaultApplication,
  calendarReady,
  calendarNote,
}: {
  applications: Opt[];
  defaultApplication?: string;
  calendarReady: boolean;
  calendarNote: string | null;
}) {
  const [state, action] = useActionState(scheduleInterview, undefined);
  const [appId, setAppId] = useState(defaultApplication ?? "");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState(60);
  const [mode, setMode] = useState("video");
  const [calendar, setCalendar] = useState(calendarReady ? "invite" : "none");
  const [slots, setSlots] = useState<{ start: string; end: string }[] | null>(null);
  const [slotError, setSlotError] = useState<string | null>(null);
  const [loading, startLoad] = useTransition();
  const chosen = applications.find((a) => a.id === appId);

  const loadSlots = () =>
    startLoad(async () => {
      setSlotError(null);
      const r = await suggestSlots(duration);
      if (r.error) setSlotError(r.error);
      setSlots(r.slots ?? null);
    });

  return (
    <form action={action} className="space-y-4">
      <Field label="Candidate and vacancy *" htmlFor="application_id">
        <select id="application_id" name="application_id" className="input" required value={appId} onChange={(e) => setAppId(e.target.value)}>
          <option value="">Choose…</option>
          {applications.map((a) => (
            <option key={a.id} value={a.id}>{a.label}</option>
          ))}
        </select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Round" htmlFor="round_name">
          <input id="round_name" name="round_name" className="input" defaultValue="Round 1" />
        </Field>
        <Field label="Format" htmlFor="mode">
          <select id="mode" name="mode" className="input" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="video">Video call</option>
            <option value="in_person">In person</option>
            <option value="phone">Phone</option>
          </select>
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Date (IST) *" htmlFor="date">
          <input id="date" name="date" type="date" className="input" required value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Start *" htmlFor="time">
          <input id="time" name="time" type="time" className="input" required value={time} onChange={(e) => setTime(e.target.value)} step={900} />
        </Field>
        <Field label="Length" htmlFor="duration" className="col-span-2 sm:col-span-1">
          <select id="duration" name="duration" className="input" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
            {[30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} min</option>)}
          </select>
        </Field>
      </div>

      <div className="rounded-xl border border-slate-200 p-3">
        <button type="button" className="btn-ghost px-2 py-1 text-sm" onClick={loadSlots} disabled={loading}>
          <CalendarSearch className="size-4" aria-hidden /> {loading ? "Checking your calendar…" : "Suggest free times from my Outlook calendar"}
        </button>
        {slotError ? <p className="mt-2 text-sm text-slate-600">{slotError}</p> : null}
        {slots && slots.length === 0 ? <p className="mt-2 text-sm text-slate-600">No free slots in working hours over the next week.</p> : null}
        {slots && slots.length ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {slots.map((s) => {
              const t = isoToIst(s.start)!;
              const on = t.date === date && t.time === time;
              return (
                <button
                  type="button"
                  key={s.start}
                  className={on ? "chip-on" : "chip-off"}
                  onClick={() => {
                    setDate(t.date);
                    setTime(t.time);
                  }}
                >
                  {fmt(s.start)}
                </button>
              );
            })}
          </div>
        ) : null}
        <p className="mt-1 text-xs text-slate-500">Working hours 10:00 to 18:00, Monday to Saturday. Only your own calendar is checked; confirm with the panel.</p>
      </div>

      {mode === "video" ? (
        <Field label="Meeting link" htmlFor="meeting_link" hint={calendarReady ? "Leave empty and tick Teams below to create a Teams link (work accounts only)." : undefined}>
          <input id="meeting_link" name="meeting_link" type="url" className="input" placeholder="https://" />
        </Field>
      ) : mode === "in_person" ? (
        <Field label="Venue" htmlFor="location">
          <input id="location" name="location" className="input" placeholder="Office address and floor" />
        </Field>
      ) : null}

      <Field label="Interviewers (names)" htmlFor="interviewers">
        <input id="interviewers" name="interviewers" className="input" placeholder="e.g. Head of Accounts, HR Manager" />
      </Field>
      <Field label="Panel email addresses" htmlFor="participants" hint="Invited only if you choose to send invitations below.">
        <input id="participants" name="participants" className="input" placeholder="name@company.com, other@company.com" />
      </Field>

      <fieldset className="space-y-2 rounded-xl border border-slate-200 p-3">
        <legend className="px-1 text-sm font-medium text-slate-700">Outlook calendar</legend>
        {calendarReady ? (
          <>
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" name="calendar" value="invite" checked={calendar === "invite"} onChange={() => setCalendar("invite")} className="mt-1" />
              <span>
                Add to my calendar <strong>and send the invitation</strong> to {chosen?.optedOut ? "the panel (candidate opted out)" : chosen?.email ? `${chosen.email} and the panel` : "the panel (no candidate email on file)"}
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" name="calendar" value="mine" checked={calendar === "mine"} onChange={() => setCalendar("mine")} className="mt-1" />
              <span>Add to my calendar only (I will invite people myself)</span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" name="calendar" value="none" checked={calendar === "none"} onChange={() => setCalendar("none")} className="mt-1" />
              <span>Don&apos;t touch Outlook</span>
            </label>
            {mode === "video" ? (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="teams" /> Create a Microsoft Teams link
              </label>
            ) : null}
          </>
        ) : (
          <>
            <input type="hidden" name="calendar" value="none" />
            <p className="text-sm text-slate-600">{calendarNote} You can download a calendar file after saving.</p>
          </>
        )}
      </fieldset>

      <FormMessage state={state} />
      <SubmitButton pendingText="Scheduling…">{calendar === "invite" ? "Schedule and send invitation" : "Schedule interview"}</SubmitButton>
    </form>
  );
}
