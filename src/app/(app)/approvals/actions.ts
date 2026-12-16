"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth";
import { friendlyError, text } from "@/lib/forms";

/** Approve or decline a request. The database checks who may decide and records it in the audit history. */
export async function decideApproval(id: string, fd: FormData): Promise<{ error?: string }> {
  await requireRole("owner", "approver");
  const decision = text(fd, "decision");
  if (decision !== "approved" && decision !== "rejected") return { error: "Choose approve or decline." };
  const note = text(fd, "note");
  if (decision === "rejected" && !note) return { error: "Give a reason when declining, so the requester knows what to change." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("approvals")
    .update({ status: decision, decision_note: note })
    .eq("id", id)
    .eq("status", "pending")
    .select("entity_type, entity_id");
  if (error) return { error: friendlyError(error.message) };
  if (!data?.length) return { error: "This request was already decided or withdrawn." };
  revalidatePath("/approvals");
  if (data[0].entity_type === "job_posting") {
    const { data: post } = await supabase.from("job_postings").select("job_id").eq("id", data[0].entity_id).maybeSingle();
    if (post) revalidatePath(`/jobs/${post.job_id}/posts`);
  }
  return {};
}
