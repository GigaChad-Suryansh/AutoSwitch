import { NextRequest, NextResponse } from "next/server";
import { clearTokenCookie, revokeToken } from "@/lib/github-server";
import { KIND_COOKIE, TOKEN_COOKIE } from "@/lib/security";

// Signs out: the cookie is always cleared, and an OAuth token is revoked on GitHub so no copy of it keeps working.
export async function POST(req: NextRequest) {
  const token = req.cookies.get(TOKEN_COOKIE)?.value;
  const revoked = token ? await revokeToken(token, req.cookies.get(KIND_COOKIE)?.value) : false;
  const res = NextResponse.json({ ok: true, revoked });
  clearTokenCookie(res);
  return res;
}
