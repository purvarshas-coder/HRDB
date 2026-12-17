import "server-only";
import { headers } from "next/headers";

/** The app's public address, for links shown to people (careers page, sign-in redirects). */
export async function siteOrigin() {
  const fixed = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/$/, "");
  if (fixed) return fixed;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
