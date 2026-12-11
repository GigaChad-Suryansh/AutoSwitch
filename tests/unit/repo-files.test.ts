import { describe, expect, it } from "vitest";
import { groupPaths } from "@/lib/repo-files";

const paths = ["src/b.ts", "README.md", "src/a.ts", "src/lib/x.ts", "HANDOFF.md", "docs/guide.md"];

describe("groupPaths", () => {
  it("puts top-level files first, then each folder A to Z, files A to Z", () => {
    expect(groupPaths(paths).map((g) => [g.dir, g.files.map((f) => f.name)])).toEqual([
      ["", ["HANDOFF.md", "README.md"]],
      ["docs", ["guide.md"]],
      ["src", ["a.ts", "b.ts"]],
      ["src/lib", ["x.ts"]],
    ]);
  });

  it("keeps the full path of each file", () => {
    expect(groupPaths(paths).find((g) => g.dir === "src/lib")!.files).toEqual([{ path: "src/lib/x.ts", name: "x.ts" }]);
  });

  it("filters by any part of the path, ignoring case, and drops empty folders", () => {
    expect(groupPaths(paths, "GUIDE").map((g) => g.dir)).toEqual(["docs"]);
    expect(groupPaths(paths, "src/").flatMap((g) => g.files.map((f) => f.path))).toEqual(["src/a.ts", "src/b.ts", "src/lib/x.ts"]);
    expect(groupPaths(paths, "nothing")).toEqual([]);
    expect(groupPaths(paths, "   ")).toHaveLength(4);
  });

  it("handles an empty repo", () => expect(groupPaths([])).toEqual([]));
});
