import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { siteOrigin } from "@/lib/site";
import { exchangeCode, fetchAccount, grantAllows, outlookRedirectUri, sealRefreshToken } from "@/lib/outlook/signin";

const STATE_COOKIE = "ms_oauth_state";

/** Microsoft sends the Owner back here after they approve (or cancel) mailbox access. */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const back = request.nextUrl.clone();
  back.pathname = "/settings";
  back.search = "";
  back.hash = "integrations";
  const fail = (reason: string) => {
    back.searchParams.set("outlook", "error");
    back.searchParams.set("reason", reason.split(/\r?\n/)[0].slice(0, 200));
    const res = NextResponse.redirect(back);
    res.cookies.delete({ name: STATE_COOKIE, path: "/auth/microsoft" });
    return res;
  };

  if (q.get("error")) return fail(q.get("error_description") ?? q.get("error") ?? "Outlook did not connect.");
  const code = q.get("code");
  const state = q.get("state") ?? "";
  const [expected = "", verifier = "", ext = "0"] = (request.cookies.get(STATE_COOKIE)?.value ?? "").split(".");
  if (!code || !expected || !verifier || state.length !== expected.length || !timingSafeEqual(Buffer.from(state), Buffer.from(expected))) {
    return fail("The Microsoft sign-in could not be verified. Start again from Settings.");
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail("You were signed out. Sign in and try again.");

  const extended = ext === "1";
  let sendNote: string | null = null;
  try {
    const token = await exchangeCode(code, outlookRedirectUri(await siteOrigin()), verifier, extended);
    if (!token.refreshToken) return fail("Microsoft did not allow ongoing access (offline_access). Try again and accept all the permissions.");
    if (token.scopes && !/mail\.read/i.test(token.scopes)) return fail("Read access to mail was not granted. Try again and accept all the permissions.");
    const account = await fetchAccount(token.accessToken);
    const { error } = await supabase.rpc("outlook_save_connection", {
      p_account_email: account.email,
      p_account_name: account.name,
      p_token_ciphertext: sealRefreshToken(token.refreshToken),
      p_scopes: token.scopes,
    });
    if (error) return fail(error.message);
    if (extended) {
      const allows = grantAllows(token.scopes);
      sendNote = allows.send && allows.calendar ? "sending" : "sending-partial";
      await supabase.rpc("record_integration_status", {
        p_provider: "calendar",
        p_status: allows.calendar ? "connected" : "not_connected",
        p_error: allows.calendar ? null : "Calendar access was not granted.",
        p_synced: false,
        p_config: { mailbox: account.email },
      });
    }
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Outlook did not connect.");
  }

  back.searchParams.set("outlook", sendNote ?? "connected");
  const res = NextResponse.redirect(back);
  res.cookies.delete({ name: STATE_COOKIE, path: "/auth/microsoft" });
  return res;
}
