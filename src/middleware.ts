import { NextRequest, NextResponse } from "next/server";
import { isCrossSite } from "@/lib/security";

/** Refuses requests from other websites to anything that changes data. */
export function middleware(req: NextRequest) {
  if (req.method !== "GET" && req.method !== "HEAD" && isCrossSite(req.headers)) {
    return NextResponse.json({ error: "Request blocked: it came from another website" }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
