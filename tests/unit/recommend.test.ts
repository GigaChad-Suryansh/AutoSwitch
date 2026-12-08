import { describe, expect, it } from "vitest";
import { AGENTS } from "@/lib/agents";
import { classifyTask, parseProfiles, PROFILES, recommend, TASK_TYPES } from "@/lib/recommend";
import { session } from "./helpers";

const H = 3600_000;
const NOW = 100 * H;
const profiles = (agents: Record<string, number>, coolDownHours = 5) =>
  parseProfiles({
    reviewed: "2026-01-01",
    note: "test",
    coolDownHours,
    agents: Object.fromEntries(Object.entries(agents).map(([id, n]) => [id, Object.fromEntries(TASK_TYPES.map((t) => [t, n]))])),
  });

describe("classifyTask", () => {
  it.each([
    ["Fix the login page layout", "ui"],
    ["Fix the login bug", "debug"],
    ["Write tests for the parser", "test"],
    ["Plan the testing approach", "plan"],
    ["Update the README", "docs"],
    ["Refactor the store", "refactor"],
    ["Add payments", "build"],
    [undefined, "build"],
  ])("%s → %s", (text, type) => expect(classifyTask(text)).toBe(type));
});

describe("ai-profiles.json", () => {
  it("rates every AI autoswitch knows, for every task type, from 1 to 5", () => {
    for (const a of AGENTS) {
      for (const t of TASK_TYPES) {
        const r = PROFILES.agents[a.id]?.[t];
        expect(r, `${a.id}/${t}`).toBeGreaterThanOrEqual(1);
        expect(r, `${a.id}/${t}`).toBeLessThanOrEqual(5);
      }
    }
  });
});

describe("parseProfiles", () => {
  it("names the file and the problem when an edit is wrong", () => {
    expect(() => parseProfiles(null)).toThrow(/ai-profiles\.json/);
    expect(() => parseProfiles({ coolDownHours: "x", agents: {} })).toThrow(/ai-profiles\.json/);
    expect(() => parseProfiles({ coolDownHours: 5, agents: { claude: { build: 9 } } })).toThrow(/ai-profiles\.json/);
  });
});

describe("recommend", () => {
  const agents = (modes: Record<string, "push" | "read" | "paste">) => Object.entries(modes).map(([id, mode]) => ({ id, mode }));

  it("prefers the better rating", () => {
    const r = recommend({ task: "build", agents: agents({ a: "paste", b: "paste" }), sessions: [], now: NOW, profiles: profiles({ a: 3, b: 5 }) });
    expect(r.map((x) => x.agentId)).toEqual(["b", "a"]);
  });

  it("gives a push bonus bigger than a read bonus", () => {
    const r = recommend({ task: "build", agents: agents({ a: "read", b: "push", c: "paste" }), sessions: [], now: NOW, profiles: profiles({ a: 3, b: 3, c: 3 }) });
    expect(r.map((x) => x.agentId)).toEqual(["b", "a", "c"]);
  });

  it("keeps input order on a tie", () => {
    const r = recommend({ task: "build", agents: agents({ x: "paste", y: "paste", z: "paste" }), sessions: [], now: NOW, profiles: profiles({ x: 3, y: 3, z: 3 }) });
    expect(r.map((x) => x.agentId)).toEqual(["x", "y", "z"]);
  });

  it("pushes down an AI that hit its limit within the cool-down, and says so", () => {
    const sessions = [session("s1", NOW - 4 * H, { agentId: "a", endedAt: NOW - 2 * H, endReason: "Limit reached" })];
    const r = recommend({ task: "build", agents: agents({ a: "paste", b: "paste" }), sessions, now: NOW, profiles: profiles({ a: 4, b: 3 }) });
    expect(r[0].agentId).toBe("b");
    expect(r[1].limitedHoursAgo).toBe(2);
    expect(r[1].reasons.join(" ")).toMatch(/you left it 2 h ago at its limit/);
  });

  it("forgets the limit after the cool-down", () => {
    const sessions = [session("s1", NOW - 10 * H, { agentId: "a", endedAt: NOW - 6 * H, endReason: "Limit reached" })];
    const r = recommend({ task: "build", agents: agents({ a: "paste", b: "paste" }), sessions, now: NOW, profiles: profiles({ a: 5, b: 3 }) });
    expect(r[0].agentId).toBe("a");
    expect(r[0].limitedHoursAgo).toBeUndefined();
  });

  it("never shows 0 h ago", () => {
    const sessions = [session("s1", NOW - H, { agentId: "a", endedAt: NOW - 60_000, endReason: "Limit reached" })];
    const r = recommend({ task: "build", agents: agents({ a: "paste" }), sessions, now: NOW, profiles: profiles({ a: 3 }) });
    expect(r[0].limitedHoursAgo).toBe(1);
  });

  it("treats an AI with no profile as neutral instead of failing", () => {
    const r = recommend({ task: "build", agents: agents({ known: "paste", mystery: "paste" }), sessions: [], now: NOW, profiles: profiles({ known: 2 }) });
    expect(r[0].agentId).toBe("mystery");
  });
});
