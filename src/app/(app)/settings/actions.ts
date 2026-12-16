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
