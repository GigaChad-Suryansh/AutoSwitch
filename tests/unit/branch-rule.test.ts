import { describe, expect, it } from "vitest";
import { getAgent, PREFILL_MAX } from "@/lib/agents";
import { APP_TRAILER, findDirectPushes, isOwnCommit, planMove, withTrailer } from "@/lib/direct-pushes";
import { autoResumePrompt, kickoffPrompt, resumePrompt, WORK_BRANCH } from "@/lib/prompts";
import { project } from "./helpers";

const grok = getAgent("grok");
const linked = (directPush?: boolean) => project({ repoUrl: "https://github.com/me/demo", github: { repo: "me/demo", autoSync: true, directPush } });
const commits = Array.from({ length: 12 }, (_, i) => ({ sha: `c${i}`, url: "", message: `step ${i}`, date: "", files: ["a.ts", "b.ts", "c.ts"] }));

describe("the review-branch rule in prompts", () => {
  it("is the first thing the AI reads, and the AI must name its branch in its first reply", () => {
    const p = linked();
    const prompts = [
      kickoffPrompt(p, grok, "push"),
      resumePrompt(p, grok, "push"),
      autoResumePrompt(p, grok, "push", undefined, undefined, undefined),
      autoResumePrompt(p, grok, "push", grok, { commits, totalCommits: 12, handoffUpdated: false }, undefined, PREFILL_MAX),
    ];
    for (const text of prompts) {
      expect(text.startsWith("IMPORTANT: never push to the default branch")).toBe(true);
      expect(text).toContain(`Commit only to the "${WORK_BRANCH}" branch`);
      expect(text).toContain(`Name your branch ("${WORK_BRANCH}")`);
    }
  });

  it("survives trimming for a prompt that has to fit in a link", () => {
    const long = { commits: commits.map((c) => ({ ...c, message: "m".repeat(190) })), totalCommits: 12, handoffUpdated: false };
    const text = autoResumePrompt(linked(), grok, "push", grok, long, undefined, PREFILL_MAX);
    expect(text.length).toBeLessThanOrEqual(PREFILL_MAX); // still opens with the prompt in place
    expect(text).toContain(`Commit only to the "${WORK_BRANCH}" branch`);
    expect(text).toContain("Never push to the default branch");
    expect(text).toContain(`Name your branch ("${WORK_BRANCH}")`);
  });

  it("is left out when you chose to let the AI push to the default branch", () => {
    const text = autoResumePrompt(linked(true), grok, "push", undefined, undefined, undefined);
    expect(text).not.toContain("IMPORTANT");
    expect(text).not.toContain("Name your branch");
    expect(text).toContain("default branch with a clear commit message");
  });

  it("is not added for an AI that can't push (you commit its reply)", () => {
    expect(resumePrompt(linked(), getAgent("chatgpt"), "read")).not.toContain("IMPORTANT");
  });
});

describe("commits autoswitch makes itself", () => {
  it("get a trailer in the body, not the first line", () => {
    expect(withTrailer("Update project history")).toBe(`Update project history\n\n${APP_TRAILER}`);
    expect(withTrailer(withTrailer("x"))).toBe(`x\n\n${APP_TRAILER}`); // never twice
  });

  it.each([
    [`Claude: update a.ts\n\n${APP_TRAILER}`, true],
    ["Update project history (autoswitch)", true],
    ["Set up autoswitch: README, HANDOFF and ROADMAP", true],
    ["Initial commit", true],
    ["Add login page", false],
    ["Fix bug (autoswitch is great)", false],
  ])("%j is own = %s", (message, own) => expect(isOwnCommit(message)).toBe(own));
});

describe("finding AI commits that skipped the review branch", () => {
  const one = (sha: string, message = "Add login page", parents = ["base"]) => ({ sha, message, parents });

  it("reports a plain commit on the default branch", () => {
    expect(findDirectPushes([one("a1")], new Set())).toEqual(["a1"]);
  });

  it("ignores autoswitch's own commits, merges, and the first commit", () => {
    const list = [
      one("own", `Update HANDOFF\n\n${APP_TRAILER}`),
      one("old", "Update project history (autoswitch)"),
      one("merge", "Merge pull request #3", ["p1", "p2"]),
      one("root", "start", []),
    ];
    expect(findDirectPushes(list, new Set())).toEqual([]);
  });

  it("ignores work that arrived through a merge, which is how reviewed work should land", () => {
    const list = [one("m1", "Add login page"), one("m2", "Add logout"), one("direct", "Quick fix on main")];
    expect(findDirectPushes(list, new Set(["m1", "m2"]))).toEqual(["direct"]);
  });
});

describe("moving direct pushes to the review branch", () => {
  const c = (sha: string, parent: string, message = "work") => ({ sha, message, parents: [parent] });
  // newest first, like walking back from the tip
  const chain = [c("c3", "c2"), c("c2", "c1"), c("c1", "base"), c("base", "older", "Initial commit")];

  it("rolls back to the parent of the oldest moved commit", () => {
    expect(planMove(chain, ["c3", "c2"])).toEqual({ base: "c1" });
    expect(planMove(chain, ["c3", "c2", "c1"])).toEqual({ base: "base" });
  });

  it("refuses when newer commits sit on top of the ones to move", () => {
    expect(planMove(chain, ["c2", "c1"])).toMatchObject({ error: expect.stringMatching(/Newer commits/) });
  });

  it("refuses merges and autoswitch's own commits", () => {
    const merge = [{ sha: "m", message: "Merge", parents: ["a", "b"] }, ...chain];
    expect(planMove(merge, ["m"])).toMatchObject({ error: expect.stringMatching(/merge or an autoswitch/) });
    const own = [c("o", "c3", withTrailer("Update HANDOFF")), ...chain];
    expect(planMove(own, ["o"])).toMatchObject({ error: expect.stringMatching(/merge or an autoswitch/) });
  });

  it("refuses an empty or unknown list", () => {
    expect(planMove(chain, [])).toHaveProperty("error");
    expect(planMove(chain, ["nope"])).toHaveProperty("error");
    expect(planMove([], ["c3"])).toHaveProperty("error");
  });

  it("stops reporting commits that were already moved, on any device", () => {
    const sha = "a".repeat(40);
    const undo = { sha: "u", message: `Move 1 unreviewed commit to the review branch\n\nMoved-to-review: ${sha}\n${APP_TRAILER}`, parents: [sha] };
    const ai = { sha, message: "Add login", parents: ["p"] };
    expect(findDirectPushes([undo, ai], new Set())).toEqual([]);
    expect(findDirectPushes([ai], new Set())).toEqual([sha]);
  });

  it("ignores a Moved-to-review line that autoswitch didn't write", () => {
    const sha = "b".repeat(40);
    const forged = { sha: "f", message: `Fix\n\nMoved-to-review: ${sha}`, parents: ["p"] };
    expect(findDirectPushes([forged, { sha, message: "x", parents: ["p"] }], new Set())).toEqual(["f", sha]);
  });
});
