import Link from "next/link";
import type { Metadata } from "next";
import { LogOut, TriangleAlert } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { Card, PageHeader, PriorityBadge } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { formatDate, todayISO } from "@/lib/format";
import type { TaskPriority } from "@/lib/constants";
import { leaveForToday } from "./actions";

export const metadata: Metadata = { title: "Sign out" };

type Row = { id: string; title: string; reason: string | null; priority: TaskPriority; due_date: string | null };

/** Before signing out: show critical unfinished work. Never blocks; acknowledge or move it to tomorrow. */
export default async function SignOutPage() {
  const me = await getCurrentProfile();
  const supabase = await createClient();
  const { data } = await supabase
    .from("tasks")
    .select("id, title, reason, priority, due_date")
    .in("status", ["open", "in_progress"])
    .in("priority", ["urgent", "high"])
    .lte("due_date", todayISO())
    .or(`owner_id.eq.${me.id},owner_id.is.null`)
    .order("due_date")
    .limit(20);
  const rows = (data ?? []) as Row[];
  const ids = rows.map((r) => r.id);

  return (
    <>
      <PageHeader title="Sign out" back={{ href: "/tasks", label: "Today's Tasks" }} />
      <Card className="max-w-2xl" title={rows.length ? `${rows.length} important ${rows.length === 1 ? "task is" : "tasks are"} still open` : "Nothing urgent left today"} icon={rows.length ? TriangleAlert : LogOut}>
        {rows.length ? (
          <>
            <ul className="mb-4 space-y-2">
              {rows.map((t) => (
                <li key={t.id} className="rounded-lg border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-slate-900">{t.title}</span>
                    <PriorityBadge priority={t.priority} />
                    <span className="text-xs text-slate-500">due {formatDate(t.due_date)}</span>
                  </div>
                  {t.reason ? <p className="mt-0.5 text-xs text-slate-600">{t.reason}</p> : null}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <form action={leaveForToday.bind(null, ids, true)}>
                <SubmitButton className="btn-primary" pendingText="Signing out…">Move them to tomorrow and sign out</SubmitButton>
              </form>
              <form action={leaveForToday.bind(null, ids, false)}>
                <SubmitButton className="btn-secondary" pendingText="Signing out…">I&apos;ve seen them, sign out</SubmitButton>
              </form>
              <Link href="/tasks" className="btn-ghost">Back to tasks</Link>
            </div>
          </>
        ) : (
          <form action={leaveForToday.bind(null, [], false)}>
            <SubmitButton className="btn-primary" pendingText="Signing out…">Sign out</SubmitButton>
          </form>
        )}
      </Card>
    </>
  );
}
