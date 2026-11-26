import { NextRequest, NextResponse } from "next/server";
import { oauthEnabled, WEB } from "@/lib/github-server";

// Step 1 of "Sign in with GitHub": send the user to GitHub's consent screen.
export async function GET(req: NextRequest) {
  if (!oauthEnabled()) {
    return NextResponse.json({ error: "GitHub sign-in isn't set up on this server. Use a token instead." }, { status: 501 });
  }
  const state = crypto.randomUUID();
  const back = req.nextUrl.searchParams.get("back") ?? "/";
  const returnTo = back.startsWith("/") && !back.startsWith("//") ? back : "/";

  const url = new URL(`${WEB}/login/oauth/authorize`);
  url.searchParams.set("client_id", process.env.GITHUB_CLIENT_ID!);
  url.searchParams.set("redirect_uri", `${req.nextUrl.origin}/api/auth/github/callback`);
  // "repo" lets autoswitch create repos and write HANDOFF.md / ROADMAP.md, including private repos.
  url.searchParams.set("scope", "repo");
  url.searchParams.set("state", state);

  const res = NextResponse.redirect(url);
  const opts = { httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: 600, secure: process.env.NODE_ENV === "production" };
  res.cookies.set("as_gh_state", state, opts);
  res.cookies.set("as_gh_back", returnTo, opts);
  return res;
}
