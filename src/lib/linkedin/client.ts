import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * LinkedIn through its self-serve developer products:
 *   - "Sign In with LinkedIn using OpenID Connect" (scopes openid, profile)
 *   - "Share on LinkedIn" (scope w_member_social)
 *
 * Together they let one person connect their own LinkedIn profile and publish
 * posts on it. Company page posts (Community Management API) and LinkedIn Jobs
 * listings (Job Posting API) need LinkedIn partner approval and are not used.
 *
 * Settings (server-only environment variables, never NEXT_PUBLIC_):
 *   LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET
 *   LINKEDIN_API_VERSION (optional, YYYYMM; LinkedIn retires versions after about a year)
 *   LINKEDIN_TOKEN_KEY (optional; otherwise the token key is derived from the client secret)
 */

export const LINKEDIN_SCOPES = ["openid", "profile", "w_member_social"];
const DEFAULT_VERSION = "202611";

export function linkedinConfig() {
  const clientId = process.env.LINKEDIN_CLIENT_ID?.trim();
  const clientSecret = process.env.LINKEDIN_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export function linkedinSetupState() {
  return { client: Boolean(process.env.LINKEDIN_CLIENT_ID?.trim()), secret: Boolean(process.env.LINKEDIN_CLIENT_SECRET?.trim()) };
}

export function linkedinRedirectUri(origin: string) {
  return `${origin}/auth/linkedin/callback`;
}

export function authorizationUrl(clientId: string, redirectUri: string, state: string) {
  const u = new URL("https://www.linkedin.com/oauth/v2/authorization");
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("state", state);
  u.searchParams.set("scope", LINKEDIN_SCOPES.join(" "));
  return u.toString();
}

export class LinkedInError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

async function readError(res: Response, what: string) {
  let detail = "";
  try {
    const body = (await res.json()) as { message?: string; error_description?: string; error?: string };
    detail = body.message ?? body.error_description ?? body.error ?? "";
  } catch {
    /* not JSON */
  }
  const hint =
    res.status === 401
      ? " The LinkedIn connection has expired or was revoked: reconnect it in Settings."
      : res.status === 403
        ? " LinkedIn refused: check that the app has the “Share on LinkedIn” product."
        : res.status === 429
          ? " LinkedIn's daily limit was reached: try again tomorrow."
          : "";
  return new LinkedInError(`${what} failed (${res.status}${detail ? `: ${detail.slice(0, 200)}` : ""}).${hint}`, res.status);
}

export async function exchangeCode(code: string, redirectUri: string) {
  const cfg = linkedinConfig();
  if (!cfg) throw new LinkedInError("LinkedIn is not set up.");
  const res = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
    }),
    cache: "no-store",
  });
  if (!res.ok) throw await readError(res, "Signing in to LinkedIn");
  const body = (await res.json()) as { access_token: string; expires_in: number; scope?: string };
  return { accessToken: body.access_token, expiresAt: new Date(Date.now() + body.expires_in * 1000), scopes: body.scope ?? null };
}

export async function fetchMember(accessToken: string) {
  const res = await fetch("https://api.linkedin.com/v2/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) throw await readError(res, "Reading the LinkedIn profile");
  const body = (await res.json()) as { sub: string; name?: string; given_name?: string; family_name?: string };
  const name = body.name ?? ([body.given_name, body.family_name].filter(Boolean).join(" ") || null);
  return { urn: `urn:li:person:${body.sub}`, name };
}

function restHeaders(accessToken: string) {
  return {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
    "LinkedIn-Version": process.env.LINKEDIN_API_VERSION?.trim() || DEFAULT_VERSION,
    "X-Restli-Protocol-Version": "2.0.0",
  };
}

/**
 * LinkedIn post text uses its "little text" format, where these characters are
 * reserved: | { } @ [ ] ( ) < > # \ * _ ~. Escape them all, except # that starts
 * a hashtag, so the text shows exactly as written.
 */
export function escapeCommentary(text: string) {
  return text.replace(/[|{}@[\]()<>#\\*_~]/g, (ch, i: number, s: string) => {
    if (ch === "#" && /\p{L}/u.test(s[i + 1] ?? "") && (i === 0 || /\s/.test(s[i - 1]))) return ch;
    return `\\${ch}`;
  });
}

export async function createMemberPost(
  accessToken: string,
  author: string,
  commentary: string,
  link: { url: string; title: string; description?: string } | null,
) {
  const res = await fetch("https://api.linkedin.com/rest/posts", {
    method: "POST",
    headers: restHeaders(accessToken),
    body: JSON.stringify({
      author,
      commentary: escapeCommentary(commentary),
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      ...(link ? { content: { article: { source: link.url, title: link.title.slice(0, 200), ...(link.description ? { description: link.description.slice(0, 250) } : {}) } } } : {}),
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    }),
    cache: "no-store",
  });
  if (res.status !== 201) throw await readError(res, "Posting on LinkedIn");
  const urn = res.headers.get("x-restli-id");
  if (!urn) throw new LinkedInError("LinkedIn accepted the post but did not return its id.");
  return { urn, url: `https://www.linkedin.com/feed/update/${urn}/` };
}

export async function deletePost(accessToken: string, urn: string) {
  const res = await fetch(`https://api.linkedin.com/rest/posts/${encodeURIComponent(urn)}`, {
    method: "DELETE",
    headers: restHeaders(accessToken),
    cache: "no-store",
  });
  if (res.status !== 204 && res.status !== 404) throw await readError(res, "Removing the LinkedIn post");
}

// --- Token encryption --------------------------------------------------------

function tokenKey() {
  const explicit = process.env.LINKEDIN_TOKEN_KEY?.trim();
  const secret = explicit || process.env.LINKEDIN_CLIENT_SECRET?.trim();
  if (!secret) throw new LinkedInError("LinkedIn is not set up.");
  return Buffer.from(hkdfSync("sha256", secret, "hrdb-linkedin-token", "v1", 32));
}

export function encryptToken(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", tokenKey(), iv);
  const ct = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptToken(stored: string) {
  const [v, iv, tag, ct] = stored.split(".");
  if (v !== "v1" || !iv || !tag || !ct) throw new LinkedInError("The stored LinkedIn connection is unreadable: reconnect it in Settings.");
  try {
    const decipher = createDecipheriv("aes-256-gcm", tokenKey(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new LinkedInError("The stored LinkedIn connection is unreadable (the key changed?): reconnect it in Settings.");
  }
}
