import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/session";
import { getStoredRole } from "@/lib/auth/stored-role";

/**
 * Re-enabled now that real OTP Authentication exists (Dashboard Backend
 * phase). Previously this was temporarily disabled at the user's
 * explicit request so the Dashboard UI could be reviewed without a
 * working login. That reason no longer applies — logging in now works
 * for real, so the optimistic check is back to protecting /dashboard.
 *
 * Redirects visitors without access away from /dashboard before any page
 * code runs. This is NOT the only authorization boundary —
 * src/app/(dashboard)/dashboard/layout.tsx (via getCurrentUser()) re-verifies the session and role server-side
 * on every request, because Proxy cannot be trusted as the sole
 * gatekeeper (see Next.js docs).
 *
 * The role inside the cookie is the one from login time, so it is never
 * used here: the current role is read from the database. Someone just
 * promoted gets in without logging in again, and someone demoted or
 * deactivated is stopped before any page code runs. That matters because
 * the pages do not check the role themselves, and their data would
 * otherwise be sent along with the layout's redirect.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (!pathname.startsWith("/dashboard")) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = token ? await verifySessionToken(token) : null;

  if (!session) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (!(await hasDashboardRole(session.userId))) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

async function hasDashboardRole(userId: string): Promise<boolean> {
  try {
    const role = await getStoredRole(userId);
    return role !== null && role !== "customer";
  } catch (error) {
    console.error("[proxy] خواندن نقش کاربر ناموفق بود", error);
    return false;
  }
}

export const config = {
  matcher: "/dashboard/:path*",
};
