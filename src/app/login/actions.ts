"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { text, type FormState } from "@/lib/forms";

function safeNext(value: string | null) {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/";
}

export async function signIn(_prev: FormState, fd: FormData): Promise<FormState> {
  const email = text(fd, "email");
  const password = text(fd, "password");
  if (!email || !password) return { error: "Enter your email and password." };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: error.message };
  redirect(safeNext(text(fd, "next")));
}

export async function signUp(_prev: FormState, fd: FormData): Promise<FormState> {
  const email = text(fd, "email");
  const password = text(fd, "password");
  const fullName = text(fd, "full_name");
  if (!email || !password || !fullName) return { error: "Enter your name, email and a password." };
  if (password.length < 8) return { error: "Use a password of at least 8 characters." };

  const origin = (await headers()).get("origin") ?? process.env.NEXT_PUBLIC_SITE_URL ?? "";
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName }, emailRedirectTo: `${origin}/auth/confirm` },
  });
  if (error) return { error: error.message };
  if (data.session) redirect("/");
  return { ok: "Check your email to confirm your account, then sign in." };
}
