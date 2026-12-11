import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as logout } from "@/app/api/auth/logout/route";
import { POST as tokenSignIn } from "@/app/api/auth/token/route";
import { commitFiles, logError, requireWrite } from "@/lib/github-server";
import { isForgeable, redact } from "@/lib/security";
import { middleware } from "@/middleware";

const fakeToken = "gho_" + "Ab3".repeat(12);
const h = (o: Record<string, string>) => new Headers(o);

describe("CSRF lock", () => {
  it("lets the app's own writes through", () => {
    expect(isForgeable("POST", h({ "x-autoswitch": "1", origin: "https://app.test", host: "app.test" }))).toBe(false);
    expect(isForgeable("PUT", h({ "x-autoswitch": "1", "sec-fetch-site": "same-origin" }))).toBe(false);
  });

  it.each([
    ["no header, no origin (old browser or stripped headers)", "POST", {}],
    ["a form post from another site", "POST", { origin: "https://evil.test", host: "app.test" }],
    ["the header but another site", "PUT", { "x-autoswitch": "1", "sec-fetch-site": "cross-site" }],
    ["the header but another origin", "DELETE", { "x-autoswitch": "1", origin: "https://evil.test", host: "app.test" }],
  ])("refuses %s", (_n, method, headers) => {
    expect(isForgeable(method, h(headers))).toBe(true);
  });

  it("never blocks reads", () => {
    expect(isForgeable("GET", h({ "sec-fetch-site": "cross-site" }))).toBe(false);
  });

  it("is applied to every API write, including sign-in", () => {
    for (const path of ["/api/auth/token", "/api/auth/logout", "/api/github/files"]) {
      const res = middleware(new NextRequest(`http://app.test${path}`, { method: "POST", headers: { cookie: `as_gh_token=${fakeToken}` } }));
      expect(res.status).toBe(403);
    }
  });

  it("marks API responses as not cacheable", () => {
    const res = middleware(new NextRequest("http://app.test/api/github/repos", { headers: { cookie: `as_gh_token=${fakeToken}` } }));
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("logs", () => {
  it("never contain tokens, secrets or OAuth codes", () => {
    const text = redact(`fetch failed for Bearer ${fakeToken} token ${fakeToken} ?code=abc123&client_secret=s3cr3t github_pat_${"x".repeat(30)}`);
    expect(text).not.toContain(fakeToken);
    expect(text).not.toContain("abc123");
    expect(text).not.toContain("s3cr3t");
    expect(text).not.toContain("github_pat_");
  });

  it("logError redacts before writing", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    logError("test", new Error(`boom ${fakeToken}`));
    expect(spy.mock.calls.flat().join(" ")).not.toContain(fakeToken);
    spy.mockRestore();
  });
});

describe("server routes", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    process.env.GITHUB_CLIENT_ID = "cid";
    process.env.GITHUB_CLIENT_SECRET = "csecret";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.GITHUB_CLIENT_ID;
    delete process.env.GITHUB_CLIENT_SECRET;
  });
  const req = (url: string, cookie: string, body?: object) =>
    new NextRequest(`http://app.test${url}`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: body && JSON.stringify(body) });

  it("sign-out revokes an OAuth token on GitHub and clears both cookies", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    const res = await logout(req("/api/auth/logout", `as_gh_token=${fakeToken}; as_gh_kind=oauth`));
    expect(await res.json()).toMatchObject({ revoked: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/applications\/cid\/token$/);
    expect(init.method).toBe("DELETE");
    expect(JSON.parse(init.body)).toEqual({ access_token: fakeToken });
    const cookies = res.headers.getSetCookie().join("\n");
    expect(cookies).toMatch(/as_gh_token=;/);
    expect(cookies).toMatch(/as_gh_kind=;/);
  });

  it("sign-out with a personal token clears the cookie and says it couldn't revoke", async () => {
    const res = await logout(req("/api/auth/logout", `as_gh_token=${fakeToken}; as_gh_kind=pat`));
    expect(await res.json()).toMatchObject({ revoked: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.headers.getSetCookie().join("\n")).toMatch(/as_gh_token=;/);
  });

  it("sign-out still clears the cookie when GitHub can't be reached", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    const res = await logout(req("/api/auth/logout", `as_gh_token=${fakeToken}; as_gh_kind=oauth`));
    expect(await res.json()).toMatchObject({ revoked: false });
    expect(res.headers.getSetCookie().join("\n")).toMatch(/as_gh_token=;/);
  });

  it("a pasted token gets a 7-day cookie, marked as a personal token", async () => {
    fetchMock.mockResolvedValue(Response.json({ login: "me", avatar_url: "", name: null }));
    const res = await tokenSignIn(req("/api/auth/token", "", { token: fakeToken }));
    const cookies = res.headers.getSetCookie().join("\n");
    expect(cookies).toMatch(/as_gh_token=.*Max-Age=604800.*HttpOnly/i);
    expect(cookies).toMatch(/as_gh_kind=pat/);
  });

  it("rejects text that isn't a token without sending it to GitHub", async () => {
    const res = await tokenSignIn(req("/api/auth/token", "", { token: "not a token; with spaces" }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [{ default_branch: "main", permissions: { push: false } }, /can read .* but not write/],
    [{ default_branch: "main", archived: true, permissions: { push: true } }, /archived/],
  ])("refuses to write without push access or to an archived repo", async (info, msg) => {
    fetchMock.mockImplementation(async () => Response.json(info));
    await expect(requireWrite(fakeToken, "me/r")).rejects.toThrow(msg);
    await expect(commitFiles(fakeToken, "me/r", [{ path: "a.md", content: "x" }], "m")).rejects.toThrow(msg);
    // Only the repo lookup ran: nothing was created.
    expect(fetchMock.mock.calls.every(([u, i]) => u.endsWith("/repos/me/r") && !i?.method)).toBe(true);
  });
});
