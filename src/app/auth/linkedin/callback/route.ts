import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { siteOrigin } from "@/lib/site";
import { encryptToken, exchangeCode, fetchMember, linkedinRedirectUri } from "@/lib/linkedin/client";

const STATE_COOKIE = "li_oauth_state";

/** LinkedIn sends the Owner back here after they approve (or cancel) the connection. */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const back = request.nextUrl.clone();
  back.pathname = "/settings";
  back.search = "";
  back.hash = "linkedin";
  const fail = (reason: string) => {
    back.searchParams.set("linkedin", "error");
    back.searchParams.set("reason", reason.split(/\r?\n/)[0].slice(0, 200));
    const res = NextResponse.redirect(back);
    res.cookies.delete({ name: STATE_COOKIE, path: "/auth/linkedin" });
    return res;
  };

  if (q.get("error")) return fail(q.get("error_description") ?? q.get("error") ?? "LinkedIn did not connect.");
  const code = q.get("code");
  const state = q.get("state") ?? "";
  const expected = request.cookies.get(STATE_COOKIE)?.value ?? "";
  if (!code || !expected || state.length !== expected.length || !timingSafeEqual(Buffer.from(state), Buffer.from(expected))) {
    return fail("The LinkedIn sign-in could not be verified. Start again from Settings.");
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail("You were signed out. Sign in and try again.");

  try {
    const token = await exchangeCode(code, linkedinRedirectUri(await siteOrigin()));
    const member = await fetchMember(token.accessToken);
    const { error } = await supabase.rpc("linkedin_save_connection", {
      p_member_urn: member.urn,
      p_member_name: member.name,
      p_token_ciphertext: encryptToken(token.accessToken),
      p_scopes: token.scopes,
      p_expires_at: token.expiresAt.toISOString(),
    });
    if (error) return fail(error.message);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "LinkedIn did not connect.");
  }

  back.searchParams.set("linkedin", "connected");
  const res = NextResponse.redirect(back);
  res.cookies.delete({ name: STATE_COOKIE, path: "/auth/linkedin" });
  return res;
}
