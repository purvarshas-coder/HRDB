"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { friendlyError, text, type FormState } from "@/lib/forms";
import { ROLES, type Role } from "@/lib/constants";

export async function updateMember(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("owner");
  const id = text(fd, "id");
  const role = text(fd, "role") as Role | null;
  if (!id || !role || !ROLES.includes(role)) return { error: "Choose a role." };
  const isActive = fd.get("is_active") === "on";

  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update({ role, is_active: isActive }).eq("id", id);
  if (error) return { error: friendlyError(error.message) };
  revalidatePath("/settings");
  return { ok: "Saved." };
}

export async function updateMyName(_prev: FormState, fd: FormData): Promise<FormState> {
  const supabase = await createClient();
  const name = text(fd, "full_name");
  if (!name) return { error: "Enter your name." };
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Not signed in." };
  const { error } = await supabase.from("profiles").update({ full_name: name }).eq("id", user.id);
  if (error) return { error: friendlyError(error.message) };
  revalidatePath("/", "layout");
  return { ok: "Saved." };
}

export async function updateWorkspaceSettings(_prev: FormState, fd: FormData): Promise<FormState> {
  const profile = await requireRole("owner");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("app_settings")
    .update({
      company_name: text(fd, "company_name")?.slice(0, 120) ?? null,
      careers_intro: text(fd, "careers_intro")?.slice(0, 600) ?? null,
      free_posts_preapproved: fd.get("free_posts_preapproved") === "on",
      follow_up_after_days: Math.min(Math.max(Number(fd.get("follow_up_after_days")) || 3, 1), 30),
      feedback_due_hours: Math.min(Math.max(Number(fd.get("feedback_due_hours")) || 24, 1), 168),
      updated_by: profile.id,
    })
    .eq("singleton", true)
    .select("id");
  if (error) return { error: friendlyError(error.message) };
  if (!data?.length) return { error: "Only the Owner can change these settings." };
  revalidatePath("/settings");
  revalidatePath("/careers");
  return { ok: "Saved." };
}

export async function disconnectLinkedIn() {
  await requireRole("owner");
  const supabase = await createClient();
  const { error } = await supabase.rpc("linkedin_disconnect");
  if (error) throw new Error(friendlyError(error.message));
  revalidatePath("/settings");
  revalidatePath("/leads");
}

export async function disconnectOutlook() {
  await requireRole("owner");
  const supabase = await createClient();
  await supabase.rpc("outlook_disconnect");
  revalidatePath("/settings");
  revalidatePath("/leads");
}
