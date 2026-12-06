import { describe, expect, it } from "vitest";
import { needsSignIn, signInRedirect } from "@/lib/security";

describe("pages that need a GitHub sign-in", () => {
  it.each(["/new", "/new/", "/p", "/p/abc123", "/p/abc123/extra"])("protects %s", (path) => {
    expect(needsSignIn(path)).toBe(true);
  });

  it.each(["/", "/privacy", "/privacy/x", "/pricing", "/newsletter", "/api/auth/status"])("leaves %s public", (path) => {
    expect(needsSignIn(path)).toBe(false);
  });
});

describe("sign-in redirect", () => {
  it("sends you to the home page with the dialog open and remembers where you were going", () => {
    expect(signInRedirect("/new")).toBe("/?connect=1&back=%2Fnew");
    expect(signInRedirect("/p/abc", "?started=1")).toBe("/?connect=1&back=%2Fp%2Fabc%3Fstarted%3D1");
  });

  it("never sends you to another website afterwards", () => {
    expect(signInRedirect("//evil.example/x")).toBe("/?connect=1&back=%2F");
  });
});
