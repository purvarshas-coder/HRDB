import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { siteOrigin } from "@/lib/site";
import { authorizationUrl, linkedinConfig, linkedinRedirectUri } from "@/lib/linkedin/client";

const STATE_COOKIE = "li_oauth_state";

/** The Owner starts connecting their LinkedIn profile: off to LinkedIn's sign-in and consent page. */
export async function GET(request: NextRequest) {
  const back = request.nextUrl.clone();
  back.pathname = "/settings";
  back.search = "";
  back.hash = "linkedin";

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login?next=/settings", request.url));
  const { data: profile } = await supabase.from("profiles").select("role, is_active").eq("id", user.id).maybeSingle();
  if (profile?.role !== "owner" || !profile.is_active) {
    back.searchParams.set("linkedin", "error");
    back.searchParams.set("reason", "Only the Owner can connect LinkedIn.");
    return NextResponse.redirect(back);
  }

  const cfg = linkedinConfig();
  if (!cfg) {
    back.searchParams.set("linkedin", "error");
    back.searchParams.set("reason", "Set LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET first.");
    return NextResponse.redirect(back);
  }

  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(authorizationUrl(cfg.clientId, linkedinRedirectUri(await siteOrigin()), state));
  res.cookies.set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/auth/linkedin",
    maxAge: 600,
  });
  return res;
}
