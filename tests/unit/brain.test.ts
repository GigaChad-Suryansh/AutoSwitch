import { describe, expect, it } from "vitest";
import { formatDuration, projectBrain } from "@/lib/brain";
import { project, session } from "./helpers";

const NOW = 10 * 24 * 3600_000;
const H = 3600_000;
const step = (id: string, text: string, done = false) => ({ id, text, done });
const ctx = (extra = {}) => ({ now: NOW, ...extra });

describe("project brain: progress", () => {
  it("has no stage until there is a roadmap", () => {
    const b = projectBrain(project(), ctx());
    expect(b.stage).toBe("empty");
    expect(b.progress).toEqual({ done: 0, total: 0, percent: 0 });
    expect(b.attention).toContain("There is no roadmap yet, so the next AI has no clear next step.");
    expect(b.suggestion).toMatch(/Add a roadmap step/);
  });

  it.each([
    [[false, false, false, false], "starting", 0],
    [[true, false, false, false], "building", 25],
    [[true, true, true, true, false], "wrapping up", 80],
    [[true, true], "done", 100],
  ])("%j is %s (%d%%)", (flags, stage, percent) => {
    const roadmap = (flags as boolean[]).map((d, i) => step(`r${i}`, `step ${i}`, d));
    const b = projectBrain(project({ roadmap }), ctx());
    expect(b.stage).toBe(stage);
    expect(b.progress.percent).toBe(percent);
  });
});

describe("project brain: next task", () => {
  it("is the first unticked roadmap step", () => {
    const b = projectBrain(project({ roadmap: [step("a", "Set up", true), step("b", "Add login"), step("c", "Add logout")] }), ctx());
    expect(b.nextTask).toEqual({ text: "Add login", from: "roadmap" });
    expect(b.suggestion).toBe("Next up: Add login");
  });

  it("falls back to the handoff's next steps when the roadmap is finished or empty", () => {
    const handoff = "# HANDOFF\n## Next steps\n1. Write the docs\n2. Deploy\n";
    expect(projectBrain(project({ handoff }), ctx()).nextTask).toEqual({ text: "Write the docs", from: "handoff" });
    expect(projectBrain(project({ handoff, roadmap: [step("a", "x", true)] }), ctx()).nextTask?.from).toBe("handoff");
  });

  it("is absent when there is nothing to do next", () => {
    expect(projectBrain(project({ roadmap: [step("a", "x", true)] }), ctx()).nextTask).toBeUndefined();
  });

  it("reads in-progress and known issues from the handoff", () => {
    const handoff = "## In progress\n- Login form\n## Known issues\n- Sign out is slow\n";
    const b = projectBrain(project({ handoff }), ctx());
    expect(b.inProgress).toEqual(["Login form"]);
    expect(b.knownIssues).toEqual(["Sign out is slow"]);
  });
});

describe("project brain: time and activity", () => {
  it("adds up time per AI, counting a running session up to now, longest first", () => {
    const sessions = [
      session("s1", NOW - 10 * H, { agentId: "claude", endedAt: NOW - 8 * H }),
      session("s2", NOW - 8 * H, { agentId: "grok", endedAt: NOW - 3 * H }),
      session("s3", NOW - 3 * H, { agentId: "claude" }), // still running
      session("s4", NOW - 20 * H, { agentId: "gemini", endedAt: NOW - 19 * H, removed: true }), // an undone switch
    ];
    const b = projectBrain(project({ sessions }), ctx());
    expect(b.time).toEqual([
      { agentId: "grok", ms: 5 * H, sessions: 1 },
      { agentId: "claude", ms: 5 * H, sessions: 2 },
    ].sort((a, c) => c.ms - a.ms || a.agentId.localeCompare(c.agentId)));
    expect(b.switches).toBe(2);
  });

  it("takes the last sign of life from sessions, the log and commits", () => {
    const sessions = [session("s1", NOW - 5 * 24 * H, { endedAt: NOW - 4 * 24 * H })];
    const log = [{ id: "l", at: NOW - 3 * 24 * H, text: "x", kind: "note" as const }];
    const commit = { date: new Date(NOW - 2 * H).toISOString() };
    expect(projectBrain(project({ sessions, log }), ctx()).lastActivityAt).toBe(NOW - 3 * 24 * H);
    expect(projectBrain(project({ sessions, log }), ctx({ activity: { commits: [commit] } })).lastActivityAt).toBe(NOW - 2 * H);
  });

  it("says so when a paused project has been quiet for days, but not while an AI is running", () => {
    const paused = project({ sessions: [session("s1", NOW - 6 * 24 * H, { endedAt: NOW - 5 * 24 * H })] });
    expect(projectBrain(paused, ctx()).attention).toContain("No activity for 5 days.");
    const running = project({ sessions: [session("s1", NOW - 6 * 24 * H)] });
    expect(projectBrain(running, ctx()).attention.join()).not.toMatch(/No activity/);
  });
});

describe("project brain: what to do first", () => {
  const withWork = project({ roadmap: [step("a", "Add login")], handoff: "## Next steps\n- x\n", sessions: [session("s1", NOW - H)] });

  it("puts waiting review work before anything else", () => {
    const b = projectBrain(withWork, ctx({ unmerged: 2, handoffIssues: ["problem"], activity: { commits: [], directPushes: [{}] }, reviewOn: true }));
    expect(b.suggestion).toBe("Review and merge the work waiting on the review branch.");
    expect(b.attention[0]).toBe("2 AI commits are waiting on the review branch.");
  });

  it("then commits that skipped the review branch, but only when review is on", () => {
    const activity = { commits: [], directPushes: [{}] };
    expect(projectBrain(withWork, ctx({ activity, reviewOn: true })).suggestion).toMatch(/pushed straight to the default branch/);
    const off = projectBrain(withWork, ctx({ activity, reviewOn: false }));
    expect(off.attention).toEqual([]);
    expect(off.suggestion).toBe("Next up: Add login");
  });

  it("then handoff problems, then the next step", () => {
    expect(projectBrain(withWork, ctx({ handoffIssues: ["no Next steps"] })).suggestion).toMatch(/Fix the handoff check/);
    expect(projectBrain(withWork, ctx()).suggestion).toBe("Next up: Add login");
  });

  it("asks for a handoff once the project has changed hands without one", () => {
    const p = project({ roadmap: [step("a", "x")], sessions: [session("s1", NOW - 5 * H, { endedAt: NOW - 3 * H }), session("s2", NOW - 3 * H)] });
    expect(projectBrain(p, ctx()).suggestion).toBe("Save a HANDOFF.md so the next AI knows where things stand.");
  });

  it("suggests wrapping up once everything is ticked", () => {
    expect(projectBrain(project({ roadmap: [step("a", "x", true)] }), ctx()).suggestion).toMatch(/Every roadmap step is done/);
  });
});

describe("formatDuration", () => {
  it.each([
    [20_000, "under a minute"],
    [5 * 60_000, "5 min"],
    [2 * H + 10 * 60_000, "2 h 10 min"],
    [26 * H, "1 d 2 h"],
  ])("%d ms is %s", (ms, text) => expect(formatDuration(ms)).toBe(text));
});
