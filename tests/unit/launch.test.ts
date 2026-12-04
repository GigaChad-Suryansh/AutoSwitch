import { describe, expect, it } from "vitest";
import { diffLines, hunks, reviewFile } from "@/lib/diff";
import { isCrossSite, isRepoName, isRepoPath, safeReturnPath } from "@/lib/security";
import { checkHandoff } from "@/lib/verify";

const file = (n: number) => Array.from({ length: n }, (_, i) => `line ${i}`).join("\n") + "\n";

describe("diff", () => {
  it("shows only what changed", () => {
    expect(diffLines("a\nb\nc\n", "a\nB\nc\n").map((l) => `${l.kind}:${l.text}`)).toEqual(["same:a", "del:b", "add:B", "same:c"]);
    expect(hunks(diffLines(file(20), file(20).replace("line 10", "changed")), 1).filter(Boolean)).toHaveLength(4);
  });

  it("warns when most of a file would disappear", () => {
    expect(reviewFile("a.js", file(40), "line 1\n").warnings[0]).toMatch(/only part of the file/);
    expect(reviewFile("a.js", file(40), file(41)).warnings).toEqual([]);
  });

  it("warns about placeholders, workflows and secrets", () => {
    expect(reviewFile("a.js", null, "// ... existing code ...\n").warnings).toHaveLength(1);
    expect(reviewFile(".github/workflows/x.yml", null, "on: push\n").warnings).toHaveLength(1);
    expect(reviewFile(".env.local", null, "KEY=1\n").warnings).toHaveLength(1);
    expect(reviewFile(".env.example", null, "KEY=\n").warnings).toEqual([]);
  });
});

describe("security checks", () => {
  it("refuses names and paths that climb out", () => {
    expect(isRepoName("me/repo")).toBe(true);
    for (const bad of ["me/..", "../x", "me/.", "me/a/b"]) expect(isRepoName(bad)).toBe(false);
    expect(isRepoPath("src/app.ts")).toBe(true);
    for (const bad of ["../x", "/etc", "a//b", "./a", ".git/config", "a?b"]) expect(isRepoPath(bad)).toBe(false);
  });

  it("spots requests from other websites", () => {
    const h = (o: Record<string, string>) => new Headers(o);
    expect(isCrossSite(h({ origin: "https://app.example", host: "app.example" }))).toBe(false);
    expect(isCrossSite(h({ origin: "https://evil.example", host: "app.example" }))).toBe(true);
    expect(isCrossSite(h({ origin: "null", host: "app.example" }))).toBe(true);
    expect(isCrossSite(h({ "sec-fetch-site": "cross-site" }))).toBe(true);
  });

  it("only returns to pages on this site", () => {
    expect(safeReturnPath("/p/1?x=2")).toBe("/p/1?x=2");
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "/..//evil.example"]) expect(safeReturnPath(bad)).toBe("/");
  });
});

describe("handoff check", () => {
  const handoff = "# HANDOFF\n## Next steps\n1. x\n## Key files\n- index.html: the game\n- `src/gone.js`: old";
  const tree = { paths: ["index.html", "HANDOFF.md"], truncated: false };

  it("finds missing files and code committed after the handoff", () => {
    const issues = checkHandoff(handoff, [{ files: ["index.html"] }, { files: ["HANDOFF.md"] }], tree);
    expect(issues).toHaveLength(2);
    expect(issues[1]).toContain("src/gone.js");
  });

  it("is quiet when everything lines up", () => {
    expect(checkHandoff(handoff.replace(/\n- `src.*$/, ""), [{ files: ["HANDOFF.md", "index.html"] }], tree)).toEqual([]);
  });
});
