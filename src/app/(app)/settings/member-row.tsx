"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { ROLES, ROLE_LABELS, type Role } from "@/lib/constants";
import { updateMember, updateMyName } from "./actions";

export function MemberRow({ id, name, email, role, isActive, isMe }: { id: string; name: string; email: string; role: Role; isActive: boolean; isMe: boolean }) {
  const [state, action] = useActionState(updateMember, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3 py-3">
      <input type="hidden" name="id" value={id} />
      <div className="min-w-48 flex-1">
        <p className="text-sm font-medium text-slate-900">{name}{isMe ? " (you)" : ""}</p>
        <p className="text-xs text-slate-500">{email}</p>
      </div>
      <label className="sr-only" htmlFor={`role-${id}`}>Role</label>
      <select id={`role-${id}`} name="role" defaultValue={role} className="input w-60">
        {ROLES.map((r) => (
          <option key={r} value={r}>{ROLE_LABELS[r]}</option>
        ))}
      </select>
      <label className="flex items-center gap-1.5 text-sm">
        <input type="checkbox" name="is_active" defaultChecked={isActive} /> Active
      </label>
      <SubmitButton className="btn-secondary">Save</SubmitButton>
      {state?.error ? <p className="w-full text-xs text-red-600">{state.error}</p> : null}
      {state?.ok ? <p className="w-full text-xs text-emerald-700">{state.ok}</p> : null}
    </form>
  );
}

export function MyNameForm({ name }: { name: string }) {
  const [state, action] = useActionState(updateMyName, undefined);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <div className="flex-1">
        <label htmlFor="my-name" className="label">Your name</label>
        <input id="my-name" name="full_name" defaultValue={name} className="input" required />
      </div>
      <SubmitButton className="btn-secondary">Save</SubmitButton>
      {state?.error ? <p className="w-full text-xs text-red-600">{state.error}</p> : null}
      {state?.ok ? <p className="w-full text-xs text-emerald-700">{state.ok}</p> : null}
    </form>
  );
}
