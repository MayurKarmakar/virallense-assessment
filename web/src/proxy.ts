import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/constants";

/**
 * Optimistic check only: no session cookie means no way the user is signed in, so send them to
 * the login page before any app code runs. Whether the cookie is still valid is decided by the
 * API (the app layout asks `/api/auth/me` on the server).
 */
export function proxy(request: NextRequest) {
  if (!request.cookies.has(SESSION_COOKIE)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  // Everything except the auth pages, the API rewrite, Next internals and static files.
  matcher: ["/((?!login|signup|api|_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
