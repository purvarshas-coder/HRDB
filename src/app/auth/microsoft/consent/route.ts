import { NextResponse, type NextRequest } from "next/server";

/**
 * Microsoft sends the administrator back here after the admin-consent page.
 * Nothing is stored: the app checks access itself with "Test connection".
 */
export function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const to = request.nextUrl.clone();
  to.pathname = "/settings";
  to.search = "";
  if (q.get("admin_consent")?.toLowerCase() === "true") {
    to.searchParams.set("outlook", "approved");
  } else {
    to.searchParams.set("outlook", "declined");
    const reason = q.get("error_description") ?? q.get("error");
    if (reason) to.searchParams.set("reason", reason.split(/\r?\n/)[0].slice(0, 200));
  }
  to.hash = "integrations";
  return NextResponse.redirect(to);
}
