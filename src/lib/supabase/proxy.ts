import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseEnv } from "./env";

// The careers page and its apply form are public, for job seekers.
const PUBLIC_PATHS = ["/login", "/auth", "/careers"];

// Refreshes the Supabase session cookie on every request and sends signed-out
// visitors to the login page.
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const { url, key } = supabaseEnv();

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  // Do not put code between createServerClient and getUser(): it refreshes
  // the session.
  let {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

  // Open access mode (temporary): when DEMO_AUTO_SIGNIN_EMAIL and
  // DEMO_AUTO_SIGNIN_PASSWORD are set, visitors are signed in automatically
  // as that account, so nobody sees a login page. Row level security still
  // applies, with that account's role. Remove both variables to bring the
  // normal sign-in back.
  const demo = demoAccount();
  // Job seekers on the careers page are never signed in to the workspace.
  if (demo && !path.startsWith("/careers")) {
    if (!user) {
      const { data, error } = await supabase.auth.signInWithPassword(demo);
      if (error) console.error("Open access sign-in failed:", error.message);
      user = data.user;
    }
    if (user && (path === "/login" || path === "/auth/signout")) {
      const home = request.nextUrl.clone();
      home.pathname = "/";
      home.search = "";
      const redirect = NextResponse.redirect(home, 303);
      response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
      return redirect;
    }
  }

  if (!user && !isPublic) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.search = path === "/" ? "" : `?next=${encodeURIComponent(path)}`;
    return NextResponse.redirect(loginUrl);
  }

  return response;
}

function demoAccount() {
  const email = process.env.DEMO_AUTO_SIGNIN_EMAIL;
  const password = process.env.DEMO_AUTO_SIGNIN_PASSWORD;
  return email && password ? { email, password } : null;
}
