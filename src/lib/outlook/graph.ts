import "server-only";

/**
 * Outlook mail intake through Microsoft Graph. Two ways to connect:
 *
 *  1. Sign in with Microsoft (works for personal Outlook.com / Hotmail and for
 *     work mailboxes): the Owner signs in once with the mailbox's account and
 *     approves the delegated permissions Mail.Read + offline_access. See
 *     ./signin.ts. Used whenever a connection is saved.
 *  2. Company mailbox, app-only: the OAuth 2.0 client-credentials flow with the
 *     application permission Mail.Read, which a Microsoft 365 administrator
 *     grants once ("admin consent"). Limit it to the recruiting mailbox with
 *     Exchange Online RBAC for Applications.
 *
 * Either way the app only reads mail: it never sends, moves, deletes or marks
 * messages.
 *
 * Settings (server-only environment variables, never NEXT_PUBLIC_):
 *   MS_GRAPH_CLIENT_ID, MS_GRAPH_CLIENT_SECRET (both routes)
 *   MS_GRAPH_TENANT_ID, OUTLOOK_MAILBOX (company route only)
 */

const GRAPH = "https://graph.microsoft.com/v1.0";

export type OutlookConfig = {
  mode: "signin" | "app";
  /** The mailbox address, for display. */
  mailbox: string;
  /** Graph path of the mailbox: /me when signed in, /users/{address} for app-only. */
  base: string;
  getToken: () => Promise<string>;
  /** Signed-in account's display name, when known. */
  accountName?: string | null;
  /** Sending mail and writing the calendar were granted (signed-in route only). */
  canSend?: boolean;
  canCalendar?: boolean;
};

/** The company (app-only) route, when all four settings are present. */
export function appOnlyConfig(): OutlookConfig | null {
  const tenantId = process.env.MS_GRAPH_TENANT_ID?.trim();
  const clientId = process.env.MS_GRAPH_CLIENT_ID?.trim();
  const clientSecret = process.env.MS_GRAPH_CLIENT_SECRET?.trim();
  const mailbox = process.env.OUTLOOK_MAILBOX?.trim();
  if (!(tenantId && clientId && clientSecret && mailbox)) return null;
  return {
    mode: "app",
    mailbox,
    base: `/users/${encodeURIComponent(mailbox)}`,
    getToken: () => appToken(tenantId, clientId, clientSecret),
  };
}

/** Which settings are present, without revealing values. */
export function outlookSetupState() {
  return {
    tenant: Boolean(process.env.MS_GRAPH_TENANT_ID?.trim()),
    client: Boolean(process.env.MS_GRAPH_CLIENT_ID?.trim()),
    secret: Boolean(process.env.MS_GRAPH_CLIENT_SECRET?.trim()),
    mailbox: process.env.OUTLOOK_MAILBOX?.trim() || null,
  };
}

/** Link the client's Microsoft 365 administrator opens to approve read access to mail. */
export function adminConsentUrl(redirectUri: string) {
  const tenant = process.env.MS_GRAPH_TENANT_ID?.trim() || "organizations";
  const clientId = process.env.MS_GRAPH_CLIENT_ID?.trim();
  if (!clientId) return null;
  const u = new URL(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/adminconsent`);
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("redirect_uri", redirectUri);
  return u.toString();
}

export class GraphError extends Error {
  constructor(
    message: string,
    public kind: "consent" | "config" | "mailbox" | "throttled" | "other",
  ) {
    super(message);
  }
}

let cached: { token: string; expires: number; key: string } | null = null;

async function appToken(tenantId: string, clientId: string, clientSecret: string) {
  const key = `${tenantId}:${clientId}`;
  if (cached && cached.key === key && cached.expires > Date.now() + 60_000) return cached.token;
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    }),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !body.access_token) {
    const d = body.error_description ?? body.error ?? `HTTP ${res.status}`;
    if (/AADSTS7000215|AADSTS7000222|invalid_client/i.test(d)) throw new GraphError("The client secret is wrong or has expired. Create a new one in Azure and update MS_GRAPH_CLIENT_SECRET.", "config");
    if (/AADSTS700016|AADSTS90002|unauthorized_client/i.test(d)) throw new GraphError("The tenant or application ID is not recognised. Check MS_GRAPH_TENANT_ID and MS_GRAPH_CLIENT_ID.", "config");
    if (/AADSTS65001|consent/i.test(d)) throw new GraphError("Waiting for the Microsoft 365 administrator to approve access.", "consent");
    throw new GraphError(`Microsoft sign-in failed: ${d.split("\r\n")[0].slice(0, 200)}`, "other");
  }
  cached = { token: body.access_token, expires: Date.now() + (body.expires_in ?? 3600) * 1000, key };
  return body.access_token;
}

export async function graph(cfg: OutlookConfig, path: string, init?: { method?: string; body?: unknown }): Promise<Response> {
  const res = await fetch(`${GRAPH}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${await cfg.getToken()}`,
      Prefer: 'outlook.body-content-type="text", outlook.timezone="India Standard Time"',
      ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  if (res.ok) return res;
  const err = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
  const code = err.error?.code ?? "";
  const msg = err.error?.message ?? `HTTP ${res.status}`;
  if (res.status === 401 || res.status === 403 || /Authorization_RequestDenied|AccessDenied|ErrorAccessDenied/i.test(code)) {
    const writing = init?.method && init.method !== "GET";
    throw new GraphError(
      writing
        ? `Microsoft refused the request (${msg.slice(0, 120)}). In Settings, press "Allow sending and calendar" and accept the permissions.`
        : cfg.mode === "signin"
        ? "Access to the mailbox was refused. Connect Outlook again in Settings."
        : "Access to the mailbox was refused. The Microsoft 365 administrator needs to approve Mail.Read for this app and allow this mailbox.",
      "consent",
    );
  }
  if (res.status === 404 || /ResourceNotFound|MailboxNotEnabled|ErrorInvalidUser/i.test(code)) {
    throw new GraphError(cfg.mode === "signin" ? `Mailbox not found for ${cfg.mailbox}.` : `Mailbox not found: check OUTLOOK_MAILBOX (${cfg.mailbox}).`, "mailbox");
  }
  if (res.status === 429) throw new GraphError("Microsoft is limiting requests right now. Try again in a few minutes.", "throttled");
  throw new GraphError(`Microsoft Graph error: ${msg.slice(0, 200)}`, "other");
}

const mb = (cfg: OutlookConfig) => cfg.base;

/** Confirms the app can read the mailbox's inbox. */
export async function checkMailbox(cfg: OutlookConfig) {
  await graph(cfg, `${mb(cfg)}/mailFolders/inbox?$select=id,totalItemCount`);
}

export type GraphMessage = {
  id: string;
  internetMessageId: string | null;
  conversationId?: string | null;
  subject: string | null;
  bodyPreview: string | null;
  body: { content: string } | null;
  receivedDateTime: string;
  hasAttachments: boolean;
  from: { emailAddress: { name: string | null; address: string | null } } | null;
  inferenceClassification?: "focused" | "other" | null;
  internetMessageHeaders?: { name: string; value: string }[] | null;
  /** File attachments (names and sizes only, no content), when Graph returned them. */
  attachments?: { "@odata.type"?: string; id: string; name: string; contentType: string | null; size: number; isInline: boolean }[];
};

const BASE_FIELDS = "id,internetMessageId,conversationId,subject,bodyPreview,body,receivedDateTime,hasAttachments,from";

/**
 * Inbox messages received at or after `since`, oldest first, with the headers
 * and attachment names needed to tell applications from other mail. Falls back
 * to the plain fields if the mailbox refuses the richer query.
 */
export async function listInbox(cfg: OutlookConfig, since: string, top = 25): Promise<GraphMessage[]> {
  const base = {
    $filter: `receivedDateTime ge ${since}`,
    $orderby: "receivedDateTime asc",
    $top: String(top),
  };
  const rich = new URLSearchParams({
    ...base,
    $select: `${BASE_FIELDS},inferenceClassification,internetMessageHeaders`,
    $expand: "attachments($select=id,name,contentType,size,isInline)",
  });
  try {
    const res = await graph(cfg, `${mb(cfg)}/mailFolders/inbox/messages?${rich}`);
    const data = (await res.json()) as { value: GraphMessage[] };
    return data.value.map((m) => ({
      ...m,
      attachments: (m.attachments ?? []).filter((a) => !a["@odata.type"] || a["@odata.type"] === "#microsoft.graph.fileAttachment"),
    }));
  } catch (e) {
    if (!(e instanceof GraphError) || e.kind !== "other") throw e;
  }
  const plain = new URLSearchParams({ ...base, $select: BASE_FIELDS });
  const res = await graph(cfg, `${mb(cfg)}/mailFolders/inbox/messages?${plain}`);
  const data = (await res.json()) as { value: GraphMessage[] };
  return data.value;
}

export type GraphAttachment = { id: string; name: string; contentType: string | null; size: number; isInline: boolean; "@odata.type": string };

export async function listAttachments(cfg: OutlookConfig, messageId: string): Promise<GraphAttachment[]> {
  const res = await graph(cfg, `${mb(cfg)}/messages/${encodeURIComponent(messageId)}/attachments?$select=id,name,contentType,size,isInline`);
  const data = (await res.json()) as { value: GraphAttachment[] };
  return data.value.filter((a) => a["@odata.type"] === "#microsoft.graph.fileAttachment" && !a.isInline);
}

export async function downloadAttachment(cfg: OutlookConfig, messageId: string, attachmentId: string) {
  const res = await graph(cfg, `${mb(cfg)}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}/$value`);
  return new Uint8Array(await res.arrayBuffer());
}
