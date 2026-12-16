"use client";

import { parseDocument } from "@/app/(app)/candidates/intelligence-actions";
import { RunButton } from "./run-button";

export function ReparseButton({ documentId, label = "Read again" }: { documentId: string; label?: string }) {
  return (
    <RunButton
      action={() => parseDocument(documentId)}
      label={label}
      pendingLabel="Reading resume…"
      className="btn-ghost px-2 py-1 text-xs"
      describe={(o) => (o.status === "parsed" ? `Profile updated${o.conflicts ? `; ${o.conflicts} value(s) differ from what was entered` : ""}.` : undefined)}
    />
  );
}
