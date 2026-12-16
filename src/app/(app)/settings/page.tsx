import type { Metadata } from "next";
import { AI_MODEL, aiEnabled } from "@/lib/ai/client";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { History, KeyRound, Plug, UserCog, Users } from "lucide-react";
import { Badge, Card, PageHeader } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import { ROLE_LABELS, type Role } from "@/lib/constants";
import { MemberRow, MyNameForm } from "./member-row";

export const metadata: Metadata = { title: "Settings & Integrations" };

const STATUS_TONE = { connected: "green", error: "red", not_connected: "slate", disabled: "slate" } as const;

function describeChange(entity: string, action: string, changes: Record<string, unknown> | null) {
  if (action !== "update" || !changes) return `${action} ${entity.replace(/_/g, " ").replace(/s$/, "")}`;
  const keys = Object.keys(changes);
  if (keys.includes("stage")) {
    const c = changes.stage as { from: string; to: string };
    return `stage ${c.from} → ${c.to}`;
  }
  return `changed ${keys.slice(0, 4).join(", ")}${keys.length > 4 ? "…" : ""}`;
}

export default async function SettingsPage() {
  const profile = await getCurrentProfile();
  const supabase = await createClient();
  const isOwner = profile.role === "owner";
  const seesAudit = profile.role === "owner" || profile.role === "approver";

  const [{ data: members }, { data: integrations }, { data: audit }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email, role, is_active").order("created_at"),
    supabase.from("integrations").select("*").order("planned_phase"),
    seesAudit
      ? supabase
          .from("audit_events")
          .select("id, action, entity_type, entity_id, changes, created_at, actor:profiles(full_name, email)")
          .order("created_at", { ascending: false })
          .limit(50)
      : Promise.resolve({ data: [] }),
  ]);

  type AuditRow = { id: number; action: string; entity_type: string; entity_id: string | null; changes: Record<string, unknown> | null; created_at: string; actor: { full_name: string | null; email: string | null } | null };

  return (
    <>
      <PageHeader eyebrow="Insights" title="Settings & Integrations" description="Team access, connected channels and the audit trail." />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Your account" icon={UserCog}>
          <MyNameForm name={profile.full_name ?? ""} />
          <p className="mt-3 text-sm text-slate-600">
            Role: <span className="font-medium">{ROLE_LABELS[profile.role]}</span>
          </p>
        </Card>

        <Card title="Roles" icon={KeyRound}>
          <ul className="space-y-1.5 text-sm text-slate-700">
            <li><span className="font-medium">Owner:</span> full access, team roles, integrations, approvals, deletions.</li>
            <li><span className="font-medium">Recruiter:</span> adds candidates and vacancies; manages pipelines they own or are assigned to.</li>
            <li><span className="font-medium">Approver:</span> sees vacancies, candidates and the audit log; approves offers and spend.</li>
            <li><span className="font-medium">Viewer:</span> read-only access to vacancies assigned to them.</li>
          </ul>
        </Card>
      </div>

      <Card title="Team" icon={Users} className="mt-6">
        {isOwner ? (
          <>
            <p className="mb-2 text-xs text-slate-500">
              New sign-ups start as Viewers. Invite people from Supabase (Authentication → Users → Invite) or ask them to sign up, then set their role here.
            </p>
            <div className="divide-y divide-slate-100">
              {(members ?? []).map((m) => (
                <MemberRow
                  key={m.id}
                  id={m.id}
                  name={m.full_name ?? "—"}
                  email={m.email ?? ""}
                  role={m.role as Role}
                  isActive={m.is_active}
                  isMe={m.id === profile.id}
                />
              ))}
            </div>
          </>
        ) : (
          <ul className="divide-y divide-slate-100">
            {(members ?? []).filter((m) => m.is_active).map((m) => (
              <li key={m.id} className="flex items-center justify-between py-2 text-sm">
                <span>{m.full_name ?? m.email}</span>
                <Badge>{ROLE_LABELS[m.role as Role]}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Integrations" icon={Plug} className="mt-6">
        <p className="mb-3 text-sm text-slate-600">
          Nothing is connected yet. Each channel is added in its build phase through official APIs or approved partners; until then, enter leads manually.
        </p>
        <ul className="divide-y divide-slate-100">
          <li className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
            <span className="font-medium text-slate-900">Claude AI (resume reading, search, matching)</span>
            <span className="flex items-center gap-2">
              <span className="text-xs text-slate-500">Phase 2 · {AI_MODEL}</span>
              <Badge tone={aiEnabled() ? "green" : "amber"}>{aiEnabled() ? "connected" : "needs API key"}</Badge>
            </span>
            {!aiEnabled() ? (
              <p className="w-full text-xs text-slate-500">
                Set ANTHROPIC_API_KEY in the hosting environment to turn on AI. Until then, resumes are read for text and contact details only, and search and matching use simple rules.
              </p>
            ) : null}
          </li>
          {(integrations ?? []).map((i) => (
            <li key={i.provider} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <span className="font-medium text-slate-900">{i.display_name}</span>
              <span className="flex items-center gap-2">
                {i.planned_phase ? <span className="text-xs text-slate-500">Phase {i.planned_phase}</span> : null}
                <Badge tone={STATUS_TONE[i.status as keyof typeof STATUS_TONE]}>{String(i.status).replace("_", " ")}</Badge>
              </span>
              {i.last_error ? <p className="w-full text-xs text-red-600">{i.last_error}</p> : null}
            </li>
          ))}
        </ul>
      </Card>

      {seesAudit ? (
        <Card title="Audit history" subtitle="Latest 50 changes" icon={History} className="mt-6">
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="text-left text-xs font-medium tracking-wide text-slate-500 uppercase">
                <tr>
                  <th className="py-2 pr-4">When</th>
                  <th className="py-2 pr-4">Who</th>
                  <th className="py-2 pr-4">Record</th>
                  <th className="py-2">Change</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {((audit ?? []) as unknown as AuditRow[]).map((e) => (
                  <tr key={e.id}>
                    <td className="py-2 pr-4 whitespace-nowrap text-slate-500">{formatDateTime(e.created_at)}</td>
                    <td className="py-2 pr-4">{e.actor ? (e.actor.full_name ?? e.actor.email) : <span className="text-slate-400">System</span>}</td>
                    <td className="py-2 pr-4 text-slate-700">{e.entity_type.replace(/_/g, " ")}</td>
                    <td className="py-2 text-slate-700">{describeChange(e.entity_type, e.action, e.changes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
    </>
  );
}
