import { test } from "node:test";
import assert from "node:assert/strict";
import { fillTemplate, freeSlots, interviewIcs, istToIso, isoToIst, istWallClock, parseEmails } from "../src/lib/schedule.ts";

test("IST conversions", () => {
  assert.equal(istToIso("2026-12-20", "10:30"), "2026-12-20T05:00:00.000Z");
  assert.deepEqual(isoToIst("2026-12-20T20:00:00Z"), { date: "2026-12-21", time: "01:30" });
  assert.equal(istWallClock("2026-12-20T05:00:00.000Z"), "2026-12-20T10:30:00");
  assert.equal(istToIso("2026-12-20", "9am"), null);
});

test("free slots skip busy time, Sundays and the lead time", () => {
  // Friday 18 Dec 2026, 09:00 IST
  const now = new Date("2026-12-18T03:30:00Z");
  const busy = [{ start: istToIso("2026-12-18", "11:00"), end: istToIso("2026-12-18", "13:00") }];
  const slots = freeSlots({ busy, now, days: 3, max: 20 });
  const ist = slots.map((s) => `${isoToIst(s.start).date} ${isoToIst(s.start).time}`);
  // lead time 2h -> earliest 11:00; busy 11-13 -> first 13:00
  assert.equal(ist[0], "2026-12-18 13:00");
  assert.ok(!ist.some((s) => s.startsWith("2026-12-20")), "no Sunday");
  assert.ok(ist.some((s) => s.startsWith("2026-12-19")), "Saturday is a working day");
  for (const s of slots) assert.equal(Date.parse(s.end) - Date.parse(s.start), 3600_000);
  const perDay = {};
  for (const s of ist) perDay[s.slice(0, 10)] = (perDay[s.slice(0, 10)] ?? 0) + 1;
  assert.ok(Object.values(perDay).every((n) => n <= 3));
});

test("templates fill known placeholders and keep unknown ones visible", () => {
  assert.equal(fillTemplate("Hi {{first_name}}, {{ job_title }} / {{oops}}", { first_name: "Asha", job_title: "CA" }), "Hi Asha, CA / {{oops}}");
});

test("ics and email parsing", () => {
  const ics = interviewIcs({ uid: "x@hrdb", start: "2026-12-20T05:00:00.000Z", end: "2026-12-20T06:00:00.000Z", title: "Interview, Round 1", now: new Date("2026-12-18T00:00:00Z") });
  assert.match(ics, /DTSTART:20261220T050000Z/);
  assert.match(ics, /SUMMARY:Interview\\, Round 1/);
  assert.deepEqual(parseEmails("Ravi <Ravi@x.com>, b@y.in; b@y.in junk"), ["ravi@x.com", "b@y.in"]);
});
