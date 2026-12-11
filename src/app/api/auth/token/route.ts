import { NextRequest, NextResponse } from "next/server";
import { gh, GitHubError, setTokenCookie } from "@/lib/github-server";

// "Use a token instead": checks a personal access token and stores it in the httpOnly cookie.
export async function POST(req: NextRequest) {
  const { token } = (await req.json().catch(() => ({}))) as { token?: string };
  const t = token?.trim();
  if (!t) return NextResponse.json({ error: "Paste a token first" }, { status: 400 });
  if (!/^[A-Za-z0-9_]{20,255}$/.test(t)) return NextResponse.json({ error: "That doesn't look like a GitHub token." }, { status: 400 });
  try {
    const me = await gh<{ login: string; avatar_url: string; name: string | null }>(t, "/user");
    const res = NextResponse.json({ login: me.login, avatarUrl: me.avatar_url, name: me.name });
    setTokenCookie(res, t, "pat");
    return res;
  } catch (e) {
    const status = e instanceof GitHubError ? e.status : 502;
    return NextResponse.json(
      { error: status === 401 ? "GitHub didn't accept that token. Check it was copied fully." : "Couldn't reach GitHub" },
      { status },
    );
  }
}
