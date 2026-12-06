import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/auth/github/callback/route";

const call = (query: string, cookies: Record<string, string> = { as_gh_state: "s1", as_gh_back: "/new" }) =>
  GET(
    new NextRequest(`http://app.test/api/auth/github/callback${query}`, {
      headers: { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ") },
    }),
  );
const setCookies = (res: Response) => res.headers.getSetCookie().join("\n");
const goesTo = (res: Response) => new URL(res.headers.get("location")!, "http://app.test");

describe("GitHub sign-in callback", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("signs you in and returns you to the page you came from", async () => {
    fetchMock.mockResolvedValue(Response.json({ access_token: "gho_abc" }));
    const res = await call("?code=c&state=s1");
    expect(goesTo(res).pathname).toBe("/new");
    expect(setCookies(res)).toMatch(/as_gh_token=gho_abc.*HttpOnly.*SameSite=lax/i);
    expect(setCookies(res)).toMatch(/as_gh_state=;/);
  });

  it.each([
    ["no state cookie", "?code=c&state=s1", {}],
    ["a state that doesn't match", "?code=c&state=other", { as_gh_state: "s1" }],
    ["no state in the link", "?code=c", { as_gh_state: "s1" }],
  ])("refuses %s without calling GitHub", async (_n, query, cookies) => {
    const res = await call(query, cookies);
    expect(goesTo(res).searchParams.get("github_error")).toMatch(/expired or was tampered/);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setCookies(res)).not.toContain("as_gh_token");
  });

  it("explains a cancelled sign-in and uses up the one-time cookies", async () => {
    const res = await call("?error=access_denied&state=s1");
    expect(goesTo(res).searchParams.get("github_error")).toBe("GitHub sign-in was cancelled.");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setCookies(res)).toMatch(/as_gh_state=;/);
    expect(setCookies(res)).toMatch(/as_gh_back=;/);
  });

  it("reports GitHub being unreachable instead of crashing", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));
    const res = await call("?code=c&state=s1");
    expect(goesTo(res).searchParams.get("github_error")).toBe("Couldn't reach GitHub. Try again.");
    expect(setCookies(res)).not.toContain("as_gh_token");
  });

  it("passes on GitHub's reason when it won't give a token", async () => {
    fetchMock.mockResolvedValue(Response.json({ error: "bad_verification_code", error_description: "The code passed is incorrect or expired." }));
    const res = await call("?code=c&state=s1");
    expect(goesTo(res).searchParams.get("github_error")).toBe("The code passed is incorrect or expired.");
  });

  it("won't send you to another site, even from a tampered cookie", async () => {
    fetchMock.mockResolvedValue(Response.json({ access_token: "gho_abc" }));
    const res = await call("?code=c&state=s1", { as_gh_state: "s1", as_gh_back: "//evil.example" });
    expect(goesTo(res).host).toBe("app.test");
  });
});
