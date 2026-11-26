import { NextResponse } from "next/server";
import { getToken, gh, GitHubError, oauthEnabled, TOKEN_COOKIE } from "@/lib/github-server";

// Who's signed in, and whether "Sign in with GitHub" is configured on this server.
export async function GET() {
  const token = await getToken();
  const base = { oauthEnabled: oauthEnabled() };
  if (!token) return NextResponse.json({ ...base, user: null });
  try {
    const me = await gh<{ login: string; avatar_url: string; name: string | null }>(token, "/user");
    return NextResponse.json({ ...base, user: { login: me.login, avatarUrl: me.avatar_url, name: me.name } });
  } catch (e) {
    const res = NextResponse.json({ ...base, user: null, expired: e instanceof GitHubError && e.status === 401 });
    if (e instanceof GitHubError && e.status === 401) res.cookies.delete(TOKEN_COOKIE);
    return res;
  }
}
