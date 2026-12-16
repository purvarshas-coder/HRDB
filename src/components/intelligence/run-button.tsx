"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

type Outcome = { error?: string; note?: string; reviewed?: number; method?: "ai" | "rules"; status?: string; conflicts?: number };

/** A button that runs a long server action and reports what happened. */
export function RunButton({
  action,
  label,
  pendingLabel,
  className = "btn-secondary",
  describe,
}: {
  action: () => Promise<Outcome>;
  label: string;
  pendingLabel: string;
  className?: string;
  describe?: (o: Outcome) => string | undefined;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>();
  return (
    <div className="space-y-1.5">
      <button
        type="button"
        className={className}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setMsg(undefined);
            try {
              const o = await action();
              if (o.error) setMsg({ error: o.error });
              else setMsg({ ok: [describe?.(o), o.note].filter(Boolean).join(" ") || undefined });
            } catch (e) {
              setMsg({ error: e instanceof Error ? e.message : "Something went wrong." });
            }
            router.refresh();
          })
        }
      >
        {pending ? pendingLabel : label}
      </button>
      {msg?.error ? <p className="text-sm text-red-600">{msg.error}</p> : null}
      {msg?.ok ? <p className="text-sm text-slate-600">{msg.ok}</p> : null}
    </div>
  );
}
