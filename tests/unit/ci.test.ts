import { describe, expect, it } from "vitest";
import { checkClaims, summarizeChecks, type Checks } from "@/lib/ci";
import { checkHandoff } from "@/lib/verify";

const run = (name: string, status: string, conclusion: string | null) => ({ name, status, conclusion });
const checks = (state: Checks["state"], failing: string[] = []): Checks => ({ state, failing, total: 1 });

describe("summarizeChecks", () => {
  it("passes only when something ran and succeeded", () => {
    expect(summarizeChecks({ check_runs: [run("t", "completed", "success"), run("l", "completed", "skipped")] }, null).state).toBe("passing");
  });

  it("fails if any check failed, even when others passed or are still running", () => {
    const r = summarizeChecks({ check_runs: [run("a", "completed", "success"), run("b", "completed", "failure"), run("c", "in_progress", null)] }, null);
    expect(r).toMatchObject({ state: "failing", failing: ["b"] });
  });

  it.each(["timed_out", "action_required", "startup_failure"])("treats %s as failing", (c) => {
    expect(summarizeChecks({ check_runs: [run("x", "completed", c)] }, null).state).toBe("failing");
  });

  it("is pending while any check is queued or running", () => {
    expect(summarizeChecks({ check_runs: [run("a", "completed", "success"), run("b", "queued", null)] }, null).state).toBe("pending");
  });

  it("does not count cancelled runs as passing", () => {
    expect(summarizeChecks({ check_runs: [run("a", "completed", "cancelled")] }, null).state).toBe("unknown");
  });

  it("reads older commit statuses too", () => {
    expect(summarizeChecks({ check_runs: [] }, { statuses: [{ context: "ci/legacy", state: "error" }] })).toMatchObject({ state: "failing", failing: ["ci/legacy"] });
    expect(summarizeChecks(null, { statuses: [{ context: "ci", state: "success" }] }).state).toBe("passing");
  });

  it("says none when no checks exist, and unknown when GitHub wouldn't answer", () => {
    expect(summarizeChecks({ total_count: 0, check_runs: [] }, { statuses: [] }).state).toBe("none");
    expect(summarizeChecks(null, null).state).toBe("unknown");
  });

  it("lists each failing name once, at most five", () => {
    const names = ["a", "a", "b", "c", "d", "e", "f"].map((n) => run(n, "completed", "failure"));
    expect(summarizeChecks({ check_runs: names }, null).failing).toEqual(["a", "b", "c", "d", "e"]);
  });
});

describe("checkClaims", () => {
  it("flags a 'tests pass' claim when checks are failing", () => {
    const [msg] = checkClaims("Done. All tests are passing.", checks("failing", ["unit tests"]));
    expect(msg).toMatch(/says the work passes or runs, but checks are failing .*unit tests/);
  });

  it("flags failing checks even when the notes claim nothing", () => {
    const [msg] = checkClaims("Added login.", checks("failing", ["build"]));
    expect(msg).toMatch(/Checks are failing on the latest commit \(build\)/);
  });

  it("flags a 'tests pass' claim when GitHub has no results or they're still running", () => {
    expect(checkClaims("CI is green.", checks("none"))[0]).toMatch(/no test results/);
    expect(checkClaims("Tests pass.", checks("unknown"))[0]).toMatch(/no test results/);
    expect(checkClaims("The build is passing", checks("pending"))[0]).toMatch(/still running/);
  });

  it.each([
    ["claims confirmed", "All tests passing.", checks("passing")],
    ["no claim and no checks", "Added login.", checks("none")],
    ["no claim and still running", "Added login.", checks("pending")],
    ["no checks given", "All tests passing.", undefined],
  ])("says nothing: %s", (_n, text, c) => {
    expect(checkClaims(text, c)).toEqual([]);
  });

  it("doesn't mistake ordinary wording for a claim", () => {
    expect(checkClaims("Next: make the tests pass again.", checks("none"))).toEqual([]);
    expect(checkClaims("Tests are not passing yet.", checks("none"))).toEqual([]);
  });

  it("catches 'works' style claims against failing checks", () => {
    expect(checkClaims("Everything is working and production-ready.", checks("failing"))[0]).toMatch(/passes or runs/);
  });
});

describe("handoff claims about files", () => {
  const tree = { paths: ["src/app.ts", "package.json", "README.md", "src/lib/util.ts"], truncated: false };
  const notes = (body: string) => `# Handoff\n\n## Next steps\n- go\n\n## Notes\n${body}\n`;
  const issues = (body: string) => checkHandoff(notes(body), [{ files: ["HANDOFF.md"] }], tree).join("\n");

  it("flags files mentioned in the notes that aren't in the repo", () => {
    expect(issues("The login lives in `src/auth/login.ts`.")).toMatch(/mentions files that aren't in the repo: src\/auth\/login\.ts/);
  });

  it("accepts files that exist, by full path or bare name", () => {
    expect(issues("See `src/app.ts`, `util.ts` and `package.json`.")).toBe("");
  });

  it.each(["`Next.js`", "`v1.2`", "`node_modules/x/index.js`", "`.env.local`", "`.autoswitch/project.json`", "`localhost:3000`", "`foo..bar/x.ts`"])("ignores %s", (s) => {
    expect(issues(`We use ${s}.`)).toBe("");
  });

  it("stays quiet when the file list was cut short", () => {
    expect(checkHandoff(notes("`src/missing.ts`"), [{ files: ["HANDOFF.md"] }], { ...tree, truncated: true }).join("")).toBe("");
  });

  it("adds the checks problem alongside file problems", () => {
    const all = checkHandoff(notes("Tests pass. See `src/gone.ts`."), [{ files: ["HANDOFF.md"] }], tree, checks("failing", ["unit"]));
    expect(all).toHaveLength(2);
  });
});

describe("failing checks without any notes", () => {
  it("are still reported when HANDOFF.md doesn't exist", () => {
    const all = checkHandoff("", [], undefined, checks("failing", ["build"]));
    expect(all).toHaveLength(2);
    expect(all[1]).toMatch(/Checks are failing/);
  });
});
