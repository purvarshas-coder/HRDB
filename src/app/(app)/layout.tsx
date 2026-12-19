import { Sidebar } from "@/components/sidebar";
import { CommandPalette } from "@/components/command-palette";
import { getCurrentProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ROLE_LABELS } from "@/lib/constants";
import { todayISO } from "@/lib/format";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const profile = await getCurrentProfile();
  const supabase = await createClient();
  const count = { count: "exact" as const, head: true };
  const today = todayISO();
  const tomorrow = new Date(Date.parse(`${today}T00:00:00+05:30`) + 864e5).toISOString();
  const [tasksDue, awaiting, approvals, followUps, interviews] = await Promise.all([
    supabase.from("tasks").select("id", count).in("status", ["open", "in_progress"]).lte("due_date", todayISO()),
    supabase.from("applications").select("id", count).in("stage", ["new", "ai_review_ready"]),
    profile.role === "owner" || profile.role === "approver"
      ? supabase.from("approvals").select("id", count).eq("status", "pending")
      : Promise.resolve({ count: 0 }),
    supabase.from("applications").select("id", count).in("stage", ["shortlisted", "contacting"]).lte("next_follow_up_on", today),
    supabase.from("interviews").select("id", count).eq("status", "scheduled").gte("scheduled_start", `${today}T00:00:00+05:30`).lt("scheduled_start", tomorrow),
  ]);

  return (
    <div className="min-h-screen">
      <Sidebar
        name={profile.full_name ?? profile.email ?? "Signed in"}
        roleLabel={ROLE_LABELS[profile.role]}
        counts={{
          tasks: tasksDue.count ?? 0,
          leads: awaiting.count ?? 0,
          approvals: approvals.count ?? 0,
          followUps: followUps.count ?? 0,
          interviews: interviews.count ?? 0,
        }}
      />
      <CommandPalette canCreate={profile.role === "owner" || profile.role === "recruiter"} />
      <main className="app-backdrop min-h-screen lg:pl-[264px]">
        <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">{children}</div>
      </main>
    </div>
  );
}
