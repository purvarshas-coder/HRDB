"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { friendlyError, text, type FormState } from "@/lib/forms";
import { istToIso } from "@/lib/schedule";

const CHANNELS = ["email", "whatsapp", "linkedin", "phone", "sms", "in_person", "other"];

/** Records a conversation that happened outside the connected mailbox (a call, a WhatsApp chat...). */
export async function logCommunication(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole("owner", "recruiter");
  const candidateId = text(fd, "candidate_id");
  if (!candidateId) return { error: "Choose the candidate." };
  const channel = text(fd, "channel") ?? "phone";
  const direction = text(fd, "direction") === "inbound" ? "inbound" : "outbound";
  const body = text(fd, "body");
  if (!body) return { error: "Say briefly what was said." };
  const when = istToIso(text(fd, "date"), text(fd, "time")) ?? new Date().toISOString();
  const supabase = await createClient();
  const { error } = await supabase.from("communications").insert({
    candidate_id: candidateId,
    job_id: text(fd, "job_id"),
    channel: CHANNELS.includes(channel) ? channel : "other",
    direction,
    subject: text(fd, "subject"),
    body,
    body_preview: body.slice(0, 1000),
    occurred_at: when,
    sent_via: "manual",
    status: "logged",
  });
  if (error) return { error: friendlyError(error.message) };
  revalidatePath("/communications");
  revalidatePath("/follow-ups");
  revalidatePath(`/candidates/${candidateId}`);
  return { ok: "Logged." };
}
