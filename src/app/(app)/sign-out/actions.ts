"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { todayISO } from "@/lib/format";

function tomorrow() {
  const d = new Date(`${todayISO()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Records that the person saw their unfinished critical tasks (optionally moving them to tomorrow), then signs out. */
export async function leaveForToday(ids: string[], moveToTomorrow: boolean) {
  const me = await getCurrentProfile();
  const supabase = await createClient();
  if (ids.length) {
    const patch: Record<string, unknown> = { acknowledged_at: new Date().toISOString() };
    if (moveToTomorrow) patch.due_date = tomorrow();
    await supabase.from("tasks").update(patch).in("id", ids.slice(0, 100)).or(`owner_id.eq.${me.id},owner_id.is.null`);
  }
  await supabase.auth.signOut();
  redirect("/login");
}
