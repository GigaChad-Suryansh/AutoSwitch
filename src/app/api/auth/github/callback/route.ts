import { NextRequest, NextResponse } from "next/server";
import { setTokenCookie, WEB } from "@/lib/github-server";
import { safeReturnPath } from "@/lib/security";

// Step 2: GitHub sends the user back with a code; swap it for a token.
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const savedState = req.cookies.get("as_gh_state")?.value;
  const back = safeReturnPath(req.cookies.get("as_gh_back")?.value);

  // Whatever happens, the one-time sign-in cookies are used up.
  const finish = (res: NextResponse) => {
    res.cookies.delete("as_gh_state");
    res.cookies.delete("as_gh_back");
    res.headers.set("Cache-Control", "no-store");
    return res;
  };
  const fail = (reason: string) => finish(NextResponse.redirect(new URL(`/?github_error=${encodeURIComponent(reason)}`, req.url)));

  // Checked before anything else: a callback that wasn't started from this browser is never trusted.
  if (!state || !savedState || state !== savedState) return fail("Sign-in expired or was tampered with. Try again.");

  // The user pressed Cancel on GitHub, or GitHub refused the request.
  const refused = req.nextUrl.searchParams.get("error");
  if (refused) return fail(refused === "access_denied" ? "GitHub sign-in was cancelled." : "GitHub couldn't sign you in. Try again.");
  if (!code) return fail("Sign-in expired or was tampered with. Try again.");

  let data: { access_token?: string; error_description?: string };
  try {
    const r = await fetch(`${WEB}/login/oauth/access_token`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: process.env.GITHUB_CLIENT_ID,
        client_secret: process.env.GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: `${req.nextUrl.origin}/api/auth/github/callback`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    data = (await r.json().catch(() => ({}))) as typeof data;
  } catch {
    return fail("Couldn't reach GitHub. Try again.");
  }
  if (!data.access_token) return fail(data.error_description ?? "GitHub didn't return a token.");

  const res = finish(NextResponse.redirect(new URL(back, req.url)));
  setTokenCookie(res, data.access_token, "oauth");
  return res;
}
