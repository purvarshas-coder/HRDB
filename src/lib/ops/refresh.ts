import "server-only";
import type { createClient } from "@/lib/supabase/server";

/**
 * Runs the time-based task checks (follow-ups due, interviews awaiting an
 * outcome, overdue feedback, unreviewed applications). Idempotent, so every
 * screen that lists daily work can call it on open; there is no scheduler.
 */
export async function refreshDailyTasks(supabase: Awaited<ReturnType<typeof createClient>>) {
  try {
    await supabase.rpc("refresh_daily_tasks");
  } catch {
    // A failed check must never stop the page from loading.
  }
}
