import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { siteOrigin } from "@/lib/site";
import { outlookRedirectUri, pkceChallenge, signinClient, signinUrl } from "@/lib/outlook/signin";

const STATE_COOKIE = "ms_oauth_state";

/** The Owner starts connecting the recruiting mailbox: off to Microsoft's sign-in and consent page. */
export async function GET(request: NextRequest) {
  const back = request.nextUrl.clone();
  back.pathname = "/settings";
  back.search = "";
  back.hash = "integrations";

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login?next=/settings", request.url));
  const { data: profile } = await supabase.from("profiles").select("role, is_active").eq("id", user.id).maybeSingle();
  if (profile?.role !== "owner" || !profile.is_active) {
    back.searchParams.set("outlook", "error");
    back.searchParams.set("reason", "Only the Owner can connect Outlook.");
    return NextResponse.redirect(back);
  }

  const c = signinClient();
  if (!c) {
    back.searchParams.set("outlook", "error");
    back.searchParams.set("reason", "Set MS_GRAPH_CLIENT_ID and MS_GRAPH_CLIENT_SECRET first.");
    return NextResponse.redirect(back);
  }

  // ?extend=1 also asks to send reviewed messages and manage interview events.
  const extended = request.nextUrl.searchParams.get("extend") === "1";
  const state = randomBytes(24).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const res = NextResponse.redirect(signinUrl(c.clientId, c.authority, outlookRedirectUri(await siteOrigin()), state, pkceChallenge(verifier), extended));
  res.cookies.set(STATE_COOKIE, `${state}.${verifier}.${extended ? "1" : "0"}`, {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/auth/microsoft",
    maxAge: 600,
  });
  return res;
}
