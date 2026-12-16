"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, X } from "lucide-react";
import { decideApproval } from "./actions";

export function DecideForm({ id, ownRequest }: { id: string; ownRequest: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const submit = (decision: "approved" | "rejected") => (fd: FormData) => {
    fd.set("decision", decision);
    start(async () => {
      setError(undefined);
      const r = await decideApproval(id, fd);
      if (r.error) setError(r.error);
      router.refresh();
    });
  };
  return (
    <form className="space-y-2">
      <label htmlFor={`note-${id}`} className="label">Note (required when declining)</label>
      <textarea id={`note-${id}`} name="note" rows={2} className="input" />
      <div className="flex flex-wrap gap-2">
        <button type="submit" formAction={submit("approved")} className="btn-primary" disabled={pending}>
          <Check className="size-4" aria-hidden /> Approve
        </button>
        <button type="submit" formAction={submit("rejected")} className="btn-danger" disabled={pending}>
          <X className="size-4" aria-hidden /> Decline
        </button>
      </div>
      {ownRequest ? <p className="text-xs text-slate-500">This is your own request. Owners may approve their own; Approvers cannot.</p> : null}
      {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
    </form>
  );
}
