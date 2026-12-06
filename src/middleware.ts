import { NextRequest, NextResponse } from "next/server";
import { isCrossSite, needsSignIn, signInRedirect, TOKEN_COOKIE } from "@/lib/security";

/**
 * Two server-side locks:
 * 1. Anything that changes data refuses requests from other websites.
 * 2. Signed-out visitors can't reach the new-project or project pages, or the GitHub API routes.
 *    This only checks that a sign-in cookie exists; GitHub itself rejects a bad token on every call.
 */
export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const signedIn = Boolean(req.cookies.get(TOKEN_COOKIE)?.value);

  if (pathname.startsWith("/api/")) {
    if (req.method !== "GET" && req.method !== "HEAD" && isCrossSite(req.headers)) {
      return NextResponse.json({ error: "Request blocked: it came from another website" }, { status: 403 });
    }
    if (pathname.startsWith("/api/github/") && !signedIn) {
      return NextResponse.json({ error: "Connect GitHub first" }, { status: 401 });
    }
    return NextResponse.next();
  }

  if (needsSignIn(pathname) && !signedIn) {
    return NextResponse.redirect(new URL(signInRedirect(pathname, search), req.url));
  }
  return NextResponse.next();
}

export const config = { matcher: ["/api/:path*", "/new", "/new/:path*", "/p", "/p/:path*"] };
