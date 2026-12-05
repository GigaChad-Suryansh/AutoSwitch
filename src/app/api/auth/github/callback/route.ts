import { NextRequest, NextResponse } from "next/server";
import { setTokenCookie, WEB } from "@/lib/github-server";
import { safeReturnPath } from "@/lib/security";

// Step 2: GitHub sends the user back with a code; swap it for a token.
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const savedState = req.cookies.get("as_gh_state")?.value;
  const back = safeReturnPath(req.cookies.get("as_gh_back")?.value);
  const fail = (reason: string) => NextResponse.redirect(new URL(`/?github_error=${encodeURIComponent(reason)}`, req.url));

  if (!code || !state || state !== savedState) return fail("Sign-in expired or was tampered with. Try again.");

  const r = await fetch(`${WEB}/login/oauth/access_token`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: process.env.GITHUB_CLIENT_ID,
      client_secret: process.env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: `${req.nextUrl.origin}/api/auth/github/callback`,
    }),
  });
  const data = (await r.json().catch(() => ({}))) as { access_token?: string; error_description?: string };
  if (!data.access_token) return fail(data.error_description ?? "GitHub didn't return a token.");

  const res = NextResponse.redirect(new URL(back, req.url));
  setTokenCookie(res, data.access_token);
  res.cookies.delete("as_gh_state");
  res.cookies.delete("as_gh_back");
  return res;
}
