import type { Metadata } from "next";
import { AI_MODEL, aiEnabled } from "@/lib/ai/client";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth";
import { Building2, History, KeyRound, Mail, Plug, Share2, UserCog, Users } from "lucide-react";
import { Badge, Callout, Card, PageHeader } from "@/components/ui";
import { adminConsentUrl, outlookSetupState } from "@/lib/outlook/graph";
import { outlookConfig, outlookRedirectUri } from "@/lib/outlook/signin";
import { siteOrigin } from "@/lib/site";
import { linkedinRedirectUri, linkedinSetupState } from "@/lib/linkedin/client";
import { SubmitButton } from "@/components/submit-button";
import { disconnectLinkedIn, disconnectOutlook } from "./actions";
import { WorkspaceForm } from "./workspace-form";
import { OutlookTestButton } from "./outlook-test";
import { formatDateTime, isPast } from "@/lib/format";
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

export default async function SettingsPage({ searchParams }: PageProps<"/settings">) {
  const sp = await searchParams;
  const profile = await getCurrentProfile();
  const supabase = await createClient();
  const isOwner = profile.role === "owner";
  const seesAudit = profile.role === "owner" || profile.role === "approver";

  const [{ data: members }, { data: integrations }, { data: audit }, { data: settings }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email, role, is_active").order("created_at"),
    supabase.from("integrations").select("*").order("planned_phase"),
    seesAudit
      ? supabase
          .from("audit_events")
          .select("id, action, entity_type, entity_id, changes, created_at, actor:profiles(full_name, email)")
          .order("created_at", { ascending: false })
          .limit(50)
      : Promise.resolve({ data: [] }),
    supabase.from("app_settings").select("company_name, careers_intro, free_posts_preapproved, follow_up_after_days, feedback_due_hours").maybeSingle(),
  ]);
  const origin = await siteOrigin();
  const ms = outlookSetupState();
  const consentRedirect = `${origin}/auth/microsoft/consent`;
  const consentUrl = adminConsentUrl(consentRedirect);
  const outlookRow = (integrations ?? []).find((i) => i.provider === "outlook");
  const outlookRedirect = outlookRedirectUri(origin);
  const outlookCfg = (outlookRow?.config ?? {}) as { mode?: string; mailbox?: string };
  const outlookSignedIn = outlookCfg.mode === "signin";
  const isRecruiter = profile.role === "owner" || profile.role === "recruiter";
  const outlookLive = isRecruiter && outlookSignedIn ? await outlookConfig(supabase).catch(() => null) : null;
  const li = linkedinSetupState();
  const liRedirect = linkedinRedirectUri(origin);
  const liRow = (integrations ?? []).find((i) => i.provider === "linkedin");
  const liConfig = (liRow?.config ?? {}) as { member_name?: string; expires_at?: string };
  const liConnected = liRow?.status === "connected" && Boolean(liConfig.expires_at);
  const liExpired = liConnected && isPast(liConfig.expires_at);
  const openAccess = Boolean(process.env.DEMO_AUTO_SIGNIN_EMAIL && process.env.DEMO_AUTO_SIGNIN_PASSWORD);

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

      {isOwner ? (
        <Card title="Workspace and publishing" icon={Building2} className="mt-6">
          <WorkspaceForm
            companyName={settings?.company_name ?? ""}
            intro={settings?.careers_intro ?? ""}
            freePreapproved={Boolean(settings?.free_posts_preapproved)}
            followUpDays={settings?.follow_up_after_days ?? 3}
            feedbackHours={settings?.feedback_due_hours ?? 24}
          />
          <p className="mt-3 text-xs text-slate-500">
            Public careers page: <a href={`${origin}/careers`} target="_blank" rel="noreferrer" className="link">{origin}/careers</a>
          </p>
        </Card>
      ) : null}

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

      {sp.outlook === "sending" ? (
        <div className="mt-6"><Callout tone="indigo" icon={Mail}>Sending and the calendar are on. Messages and invitations still go out only when someone presses Send.</Callout></div>
      ) : sp.outlook === "sending-partial" ? (
        <div className="mt-6"><Callout tone="amber" icon={Mail}>Outlook reconnected, but Microsoft did not grant both sending and calendar access. For a work mailbox, the Microsoft 365 administrator may need to approve Mail.Send and Calendars.ReadWrite for the app first.</Callout></div>
      ) : sp.outlook === "connected" ? (
        <div className="mt-6"><Callout tone="indigo" icon={Mail}>Outlook is connected. Resume and application emails now come into Incoming Leads whenever someone opens it.</Callout></div>
      ) : sp.outlook === "approved" ? (
        <div className="mt-6"><Callout tone="indigo" icon={Mail}>The Microsoft 365 administrator approved access. Use “Test connection” below to confirm the mailbox can be read.</Callout></div>
      ) : sp.outlook === "declined" || sp.outlook === "error" ? (
        <div className="mt-6"><Callout tone="red" icon={Mail}>Outlook was not connected{typeof sp.reason === "string" ? `: ${sp.reason}` : "."}</Callout></div>
      ) : null}

      <Card title="Outlook email intake" icon={Mail} className="mt-6" actions={<Badge tone={outlookRow?.status === "connected" ? "green" : outlookRow?.status === "error" ? "red" : "slate"}>{String(outlookRow?.status ?? "not_connected").replace("_", " ")}</Badge>}>
        <div id="integrations" className="space-y-3 text-sm text-slate-700">
          <p>
            Resume and application emails sent to the recruiting mailbox, with their attachments, come into Incoming Leads and are linked to the right vacancy by its reference code or title. Other email is skipped and not stored.
            Importing only <span className="font-medium">reads</span> mail. Sending a reviewed message and adding interviews to the calendar are separate permissions, below; nothing is ever moved or deleted.
          </p>
          {openAccess ? (
            <Callout tone="amber">
              Open access is on: anyone with the dashboard link is signed in as the Owner and can see every lead imported from this mailbox. Turn on sign-in before connecting a real mailbox.
            </Callout>
          ) : null}
          {outlookSignedIn ? (
            <div className="space-y-2">
              <p>
                Connected to <span className="font-medium">{outlookCfg.mailbox ?? "a Microsoft account"}</span> by signing in with Microsoft. The inbox is checked whenever someone opens Incoming Leads, and replies from candidates you wrote to go on their conversation timeline.
              </p>
              {outlookLive ? (
                <p className="flex flex-wrap gap-2">
                  <Badge tone="green" dot>Read mail</Badge>
                  <Badge tone={outlookLive.canSend ? "green" : "slate"} dot>{outlookLive.canSend ? "Send reviewed messages" : "Sending off"}</Badge>
                  <Badge tone={outlookLive.canCalendar ? "green" : "slate"} dot>{outlookLive.canCalendar ? "Interview calendar" : "Calendar off"}</Badge>
                </p>
              ) : null}
              {outlookLive && !(outlookLive.canSend && outlookLive.canCalendar) ? (
                <p className="text-xs text-slate-500">
                  “Allow sending and calendar” asks Microsoft for two more permissions: Mail.Send (send a message after a recruiter reviews it and presses Send) and Calendars.ReadWrite (add, move and cancel interviews, and find free times).
                  Add both as delegated Microsoft Graph permissions to the Azure app first; a work mailbox may need its administrator to approve them.
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {isRecruiter ? <OutlookTestButton /> : null}
                {isOwner ? (
                  <>
                    <a href="/auth/microsoft/start?extend=1" className={outlookLive?.canSend && outlookLive?.canCalendar ? "btn-ghost" : "btn-primary"}>
                      {outlookLive?.canSend && outlookLive?.canCalendar ? "Re-approve sending and calendar" : "Allow sending and calendar"}
                    </a>
                    <a href="/auth/microsoft/start" className="btn-secondary">Reconnect or switch mailbox</a>
                    <form action={disconnectOutlook}>
                      <SubmitButton className="btn-ghost text-red-600" pendingText="Disconnecting…">Disconnect</SubmitButton>
                    </form>
                  </>
                ) : null}
              </div>
            </div>
          ) : (
            <>
              <p className="font-medium text-slate-900">Connect by signing in with Microsoft (personal Outlook.com / Hotmail, or a work mailbox)</p>
              <ol className="list-decimal space-y-1.5 pl-5">
                <li className={ms.client && ms.secret ? "text-slate-500 line-through" : ""}>
                  In the Azure portal, under App registrations, register an app that accepts{" "}
                  <span className="font-medium">accounts in any organizational directory and personal Microsoft accounts</span>, with the Web redirect URI{" "}
                  <code className="rounded bg-slate-100 px-1 text-xs">{outlookRedirect}</code>. Add a client secret.
                </li>
                <li className={ms.client && ms.secret ? "text-slate-500 line-through" : ""}>
                  Add MS_GRAPH_CLIENT_ID and MS_GRAPH_CLIENT_SECRET to the hosting environment (Vercel), then redeploy.
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    <Badge tone={ms.client ? "green" : "slate"}>App ID {ms.client ? "set" : "missing"}</Badge>
                    <Badge tone={ms.secret ? "green" : "slate"}>Secret {ms.secret ? "set" : "missing"}</Badge>
                  </span>
                </li>
                <li>The Owner clicks Connect Outlook, signs in with the mailbox&apos;s Microsoft account and accepts read-only mail access.</li>
              </ol>
              {isOwner && ms.client && ms.secret ? <a href="/auth/microsoft/start" className="btn-primary">Connect Outlook</a> : null}

              <details className="rounded-lg border border-slate-200 px-3 py-2">
                <summary className="cursor-pointer font-medium text-slate-900">Company Microsoft 365 mailbox without a sign-in (administrator approval)</summary>
                <ol className="mt-2 list-decimal space-y-1.5 pl-5">
                  <li>
                    Register the app with the <span className="font-medium">Mail.Read</span> application permission, and add the redirect URI <code className="rounded bg-slate-100 px-1 text-xs">{consentRedirect}</code>.
                  </li>
                  <li>
                    Also add MS_GRAPH_TENANT_ID and OUTLOOK_MAILBOX to the hosting environment, then redeploy.
                    <span className="mt-1 flex flex-wrap gap-1.5">
                      <Badge tone={ms.tenant ? "green" : "slate"}>Tenant {ms.tenant ? "set" : "missing"}</Badge>
                      <Badge tone={ms.mailbox ? "green" : "slate"}>Mailbox {ms.mailbox ?? "missing"}</Badge>
                    </span>
                  </li>
                  <li>
                    The Microsoft 365 administrator approves access{" "}
                    {consentUrl ? (
                      <>
                        with <a href={consentUrl} className="link" target="_blank" rel="noreferrer">this approval link</a> (send it to them),
                      </>
                    ) : (
                      "(the approval link appears once the app ID is set),"
                    )}{" "}
                    and limits the app to the recruiting mailbox only with Exchange Online RBAC for Applications.
                  </li>
                </ol>
                {isRecruiter && ms.tenant && ms.client && ms.secret && ms.mailbox ? <div className="mt-2"><OutlookTestButton /></div> : null}
              </details>
            </>
          )}
          {outlookRow?.last_error ? <p className="text-red-600">{outlookRow.last_error}</p> : null}
          {outlookRow?.last_synced_at ? <p className="text-xs text-slate-500">Last checked {formatDateTime(outlookRow.last_synced_at)}</p> : null}
        </div>
      </Card>

      {sp.linkedin === "connected" ? (
        <div className="mt-6"><Callout tone="indigo" icon={Share2}>LinkedIn is connected. Free LinkedIn posts can now be shared from a vacancy&apos;s Job posts page.</Callout></div>
      ) : sp.linkedin === "error" ? (
        <div className="mt-6"><Callout tone="red" icon={Share2}>LinkedIn was not connected{typeof sp.reason === "string" ? `: ${sp.reason}` : "."}</Callout></div>
      ) : null}

      <Card
        title="LinkedIn"
        icon={Share2}
        className="mt-6"
        actions={<Badge tone={liExpired ? "amber" : liConnected ? "green" : "slate"}>{liExpired ? "expired" : liConnected ? "connected" : "not connected"}</Badge>}
      >
        <div id="linkedin" className="space-y-3 text-sm text-slate-700">
          <p>
            Connect one LinkedIn profile, usually the recruiter&apos;s or the founder&apos;s, to share approved job posts on it from the Job posts page, with a link to the careers page application form.
            Taking a post down here deletes it from LinkedIn.
          </p>
          <p className="text-xs text-slate-500">
            LinkedIn only lets approved partners create LinkedIn Jobs listings or post as a company page through its API. Those stay guided manual steps until the company is approved for LinkedIn&apos;s Community Management API.
          </p>
          {openAccess ? (
            <Callout tone="amber">
              Open access is on: anyone with the dashboard link is signed in as the Owner and could post on the connected LinkedIn profile. Turn on sign-in before connecting a real profile.
            </Callout>
          ) : null}
          {liConnected ? (
            <div className="space-y-2">
              <p>
                Connected as <span className="font-medium">{liConfig.member_name ?? "a LinkedIn member"}</span>.{" "}
                {liExpired ? "The connection has expired: connect again to keep sharing." : `Access lasts until ${formatDateTime(liConfig.expires_at!)}; LinkedIn then asks to connect again.`}
              </p>
              {isOwner ? (
                <div className="flex flex-wrap gap-2">
                  <a href="/auth/linkedin/start" className="btn-secondary">{liExpired ? "Reconnect LinkedIn" : "Reconnect or switch profile"}</a>
                  <form action={disconnectLinkedIn}>
                    <SubmitButton className="btn-ghost text-red-600" pendingText="Disconnecting…">Disconnect</SubmitButton>
                  </form>
                </div>
              ) : null}
            </div>
          ) : (
            <>
              <ol className="list-decimal space-y-1.5 pl-5">
                <li className={li.client && li.secret ? "text-slate-500 line-through" : ""}>
                  At <a href="https://www.linkedin.com/developers/apps/new" className="link" target="_blank" rel="noreferrer">linkedin.com/developers</a>, create an app linked to the company&apos;s LinkedIn page. Under Products, add
                  {" "}<span className="font-medium">Sign In with LinkedIn using OpenID Connect</span> and <span className="font-medium">Share on LinkedIn</span>. Under Auth, add the redirect URL{" "}
                  <code className="rounded bg-slate-100 px-1 text-xs">{liRedirect}</code>.
                </li>
                <li className={li.client && li.secret ? "text-slate-500 line-through" : ""}>
                  Add LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET to the hosting environment (Vercel), then redeploy.
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    <Badge tone={li.client ? "green" : "slate"}>Client ID {li.client ? "set" : "missing"}</Badge>
                    <Badge tone={li.secret ? "green" : "slate"}>Secret {li.secret ? "set" : "missing"}</Badge>
                  </span>
                </li>
                <li>The Owner connects the LinkedIn profile to post from.</li>
              </ol>
              {isOwner && li.client && li.secret ? (
                <a href="/auth/linkedin/start" className="btn-primary">Connect LinkedIn</a>
              ) : null}
            </>
          )}
        </div>
      </Card>

      <Card title="Integrations" icon={Plug} className="mt-6">
        <p className="mb-3 text-sm text-slate-600">
          Channels connect only through official APIs, approved partners or permitted manual steps. Where there is no connection, the dashboard prepares the content and guides the manual step.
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
              {i.notes ? <p className="w-full text-xs text-slate-500">{i.notes}</p> : null}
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
