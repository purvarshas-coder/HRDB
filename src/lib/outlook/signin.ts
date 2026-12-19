import "server-only";
import { createHash } from "node:crypto";
import { openToken, sealToken } from "@/lib/token-seal";
import { appOnlyConfig, GraphError, type OutlookConfig } from "./graph";

/**
 * "Sign in with Microsoft" for the recruiting mailbox: the authorization-code
 * flow with delegated permissions, so it works for personal Outlook.com /
 * Hotmail accounts as well as work accounts. The app registration's supported
 * account types must include personal Microsoft accounts.
 *
 * Settings: MS_GRAPH_CLIENT_ID, MS_GRAPH_CLIENT_SECRET.
 * Optional: MS_GRAPH_SIGNIN_AUTHORITY (default "common"; "consumers" for
 * personal accounts only), OUTLOOK_TOKEN_KEY (otherwise the token key is
 * derived from the client secret, so a new secret means connecting again).
 */

export const SIGNIN_SCOPES = ["openid", "profile", "email", "offline_access", "User.Read", "Mail.Read"];
/**
 * Asked for only when the Owner turns on sending and the calendar (Phase 4):
 * send the messages a recruiter reviewed, and create, move or cancel
 * interview events. Nothing is ever sent without a person pressing Send.
 */
export const SEND_SCOPES = ["Mail.Send", "Calendars.ReadWrite"];

/** What a saved grant allows, from the scopes Microsoft returned. */
export function grantAllows(scopes: string | null | undefined) {
  const s = (scopes ?? "").toLowerCase();
  return { send: /\bmail\.send\b/.test(s), calendar: /\bcalendars\.readwrite\b/.test(s) };
}
const LABEL = "hrdb-outlook-token";

export function signinClient() {
  const clientId = process.env.MS_GRAPH_CLIENT_ID?.trim();
  const clientSecret = process.env.MS_GRAPH_CLIENT_SECRET?.trim();
  const authority = process.env.MS_GRAPH_SIGNIN_AUTHORITY?.trim() || "common";
  return clientId && clientSecret ? { clientId, clientSecret, authority } : null;
}

export function outlookRedirectUri(origin: string) {
  return `${origin}/auth/microsoft/callback`;
}

export function signinUrl(clientId: string, authority: string, redirectUri: string, state: string, challenge: string, extended = false) {
  const u = new URL(`https://login.microsoftonline.com/${encodeURIComponent(authority)}/oauth2/v2.0/authorize`);
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("response_mode", "query");
  u.searchParams.set("scope", (extended ? [...SIGNIN_SCOPES, ...SEND_SCOPES] : SIGNIN_SCOPES).join(" "));
  u.searchParams.set("state", state);
  u.searchParams.set("code_challenge", challenge);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("prompt", "select_account");
  return u.toString();
}

export function pkceChallenge(verifier: string) {
  return createHash("sha256").update(verifier).digest("base64url");
}

type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string; error_description?: string };

function tokenError(body: TokenResponse, status: number) {
  const d = body.error_description ?? body.error ?? `HTTP ${status}`;
  if (/AADSTS7000215|AADSTS7000222|invalid_client/i.test(d)) return new GraphError("The client secret is wrong or has expired. Create a new one in Azure, update MS_GRAPH_CLIENT_SECRET, then connect Outlook again.", "config");
  if (/AADSTS700016|unauthorized_client/i.test(d)) return new GraphError("The application ID is not recognised. Check MS_GRAPH_CLIENT_ID, and that the app accepts personal Microsoft accounts.", "config");
  if (/invalid_grant|AADSTS70008|AADSTS700082|AADSTS50173|AADSTS65001|interaction_required/i.test(d)) return new GraphError("The Outlook sign-in has expired or was revoked. Connect Outlook again in Settings.", "consent");
  return new GraphError(`Microsoft sign-in failed: ${d.split("\r\n")[0].slice(0, 200)}`, "other");
}

async function tokenRequest(params: Record<string, string>, scopes: string[] = SIGNIN_SCOPES) {
  const c = signinClient();
  if (!c) throw new GraphError("Outlook sign-in is not set up: add MS_GRAPH_CLIENT_ID and MS_GRAPH_CLIENT_SECRET.", "config");
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(c.authority)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, scope: scopes.join(" "), ...params }),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || !body.access_token) throw tokenError(body, res.status);
  return { accessToken: body.access_token, refreshToken: body.refresh_token ?? null, expiresIn: body.expires_in ?? 3600, scopes: body.scope ?? null };
}

export function exchangeCode(code: string, redirectUri: string, verifier: string, extended = false) {
  return tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: verifier }, extended ? [...SIGNIN_SCOPES, ...SEND_SCOPES] : SIGNIN_SCOPES);
}

export async function fetchAccount(accessToken: string) {
  const res = await fetch("https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName", {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) throw new GraphError(`Reading the Microsoft account failed (HTTP ${res.status}).`, "other");
  const me = (await res.json()) as { displayName?: string | null; mail?: string | null; userPrincipalName?: string | null };
  const email = me.mail || me.userPrincipalName;
  if (!email) throw new GraphError("Microsoft did not return the account's email address.", "other");
  return { email, name: me.displayName ?? null };
}

function secret() {
  const s = process.env.OUTLOOK_TOKEN_KEY?.trim() || process.env.MS_GRAPH_CLIENT_SECRET?.trim();
  if (!s) throw new GraphError("Outlook sign-in is not set up.", "config");
  return s;
}

export const sealRefreshToken = (token: string) => sealToken(token, secret(), LABEL);

type Rpc = {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

// Access tokens last about an hour; keep one per refresh token for this server instance.
let cachedAccess: { forToken: string; token: string; expires: number } | null = null;

/**
 * The mailbox to read: the signed-in connection when one is saved, otherwise
 * the company (app-only) settings, otherwise null.
 */
export async function outlookConfig(supabase: Rpc): Promise<OutlookConfig | null> {
  if (signinClient()) {
    const { data } = await supabase.rpc("outlook_access");
    const row = (Array.isArray(data) ? data[0] : null) as { account_email: string; account_name: string | null; token_ciphertext: string; scopes?: string | null } | null;
    if (row) {
      let current = row.token_ciphertext;
      const allows = grantAllows(row.scopes);
      const scopes = [...SIGNIN_SCOPES, ...(allows.send ? ["Mail.Send"] : []), ...(allows.calendar ? ["Calendars.ReadWrite"] : [])];
      return {
        mode: "signin",
        mailbox: row.account_email,
        accountName: row.account_name,
        base: "/me",
        canSend: allows.send,
        canCalendar: allows.calendar,
        getToken: async () => {
          if (cachedAccess && cachedAccess.forToken === current && cachedAccess.expires > Date.now() + 60_000) return cachedAccess.token;
          const refreshToken = openToken(current, secret(), LABEL);
          if (!refreshToken) throw new GraphError("The saved Outlook sign-in can't be read (the client secret changed?). Connect Outlook again in Settings.", "consent");
          const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken }, scopes);
          if (t.refreshToken && t.refreshToken !== refreshToken) {
            const sealed = sealRefreshToken(t.refreshToken);
            const { error } = await supabase.rpc("outlook_update_token", { p_token_ciphertext: sealed });
            if (!error) current = sealed;
          }
          cachedAccess = { forToken: current, token: t.accessToken, expires: Date.now() + t.expiresIn * 1000 };
          return t.accessToken;
        },
      };
    }
  }
  return appOnlyConfig();
}
