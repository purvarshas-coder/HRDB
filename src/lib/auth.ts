import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/constants";
import type { Profile } from "@/lib/types";

/** The signed-in user's profile, read once per request. */
export const getCurrentProfile = cache(async (): Promise<Profile> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, email, full_name, role, is_active, created_at")
    .eq("id", user.id)
    .single();

  if (!profile) redirect("/login?error=no-profile");
  if (!profile.is_active) redirect("/login?error=inactive");
  return profile as Profile;
});

export function hasRole(profile: Profile, ...roles: Role[]) {
  return roles.includes(profile.role);
}

/** For server actions: stop early with a clear message. RLS is the real guard. */
export async function requireRole(...roles: Role[]) {
  const profile = await getCurrentProfile();
  if (!hasRole(profile, ...roles)) {
    throw new Error("You do not have permission to do this.");
  }
  return profile;
}

/** For pages: send people without access back to the overview. */
export async function requirePageRole(...roles: Role[]) {
  const profile = await getCurrentProfile();
  if (!hasRole(profile, ...roles)) redirect("/");
  return profile;
}
