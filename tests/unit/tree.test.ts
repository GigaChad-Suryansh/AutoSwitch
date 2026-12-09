import { describe, expect, it } from "vitest";
import { AGENTS } from "@/lib/agents";
import { GHOST_DEPTH, growDuration, growTree, hitLimb, limbs, MAX_DEPTH } from "@/lib/tree";
import { session } from "./helpers";

const NOW = 100 * 3600_000;
const sess = [
  session("s1", NOW - 5 * 3600_000, { agentId: "chatgpt", endedAt: NOW - 3 * 3600_000 }),
  session("s2", NOW - 3 * 3600_000, { agentId: "claude", endedAt: NOW - 2 * 3600_000 }),
  session("s3", NOW - 2 * 3600_000, { agentId: "chatgpt" }),
];

describe("limbs", () => {
  it("gives every AI a fixed limb, used or not", () => {
    const l = limbs([], NOW);
    expect(l.map((x) => x.agentId)).toEqual(AGENTS.map((a) => a.id));
    expect(l.every((x) => !x.used && x.depth === GHOST_DEPTH)).toBe(true);
    expect(limbs(sess, NOW).map((x) => x.angle)).toEqual(l.map((x) => x.angle)); // place never depends on use
  });

  it("marks the AIs used, how deep they grow, and who is working now", () => {
    const by = Object.fromEntries(limbs(sess, NOW).map((x) => [x.agentId, x]));
    expect(by.chatgpt).toMatchObject({ used: true, live: true, sessions: 2, depth: 6 });
    expect(by.claude).toMatchObject({ used: true, live: false, sessions: 1, depth: 5 });
    expect(by.gemini).toMatchObject({ used: false, live: false, sessions: 0 });
  });

  it("caps the depth, ignores undone switches, and orders growth by first use", () => {
    const many = Array.from({ length: 12 }, (_, i) => session(`m${i}`, i * 1000 + 1, { agentId: "claude", endedAt: i * 1000 + 500 }));
    expect(limbs(many, NOW).find((x) => x.agentId === "claude")!.depth).toBe(MAX_DEPTH);
    expect(limbs([session("u", 1, { removed: true })], NOW).every((x) => !x.used)).toBe(true);
    const by = Object.fromEntries(limbs(sess, NOW).map((x) => [x.agentId, x.order]));
    expect(by.chatgpt).toBe(0);
    expect(by.claude).toBe(1);
    expect(Math.min(...Object.entries(by).filter(([id]) => id !== "chatgpt" && id !== "claude").map(([, o]) => o))).toBe(2);
  });
});

describe("growTree", () => {
  const l = limbs(sess, NOW);
  const size = { w: 640, h: 460 };

  it("starts with part of the trunk and nothing else", () => {
    const s = growTree({ ...size, limbs: l, t: 0.3 });
    expect(s).toHaveLength(1);
    expect(s[0].agentId).toBeNull();
  });

  it("grows more lines as time goes on, until it is complete", () => {
    const counts = [1, 2, 3, 5].map((t) => growTree({ ...size, limbs: l, t }).length);
    expect(counts[0]).toBeLessThan(counts[1]);
    expect(counts[1]).toBeLessThan(counts[2]);
    const done = growDuration(l);
    expect(growTree({ ...size, limbs: l, t: done }).length).toBe(growTree({ ...size, limbs: l, t: done + 10 }).length);
  });

  it("gives a deeper limb more lines, and every used limb a bloom at its tips", () => {
    const s = growTree({ ...size, limbs: l, t: 100 });
    const n = (id: string) => s.filter((x) => x.agentId === id).length;
    expect(n("chatgpt")).toBeGreaterThan(n("claude"));
    expect(n("claude")).toBeGreaterThan(n("gemini"));
    expect(s.filter((x) => x.agentId === "claude" && x.tip)).toHaveLength(2 ** 5);
  });

  it.each([
    [640, 460],
    [330, 320],
    [1000, 480],
  ])("stays inside a %d x %d canvas", (w, h) => {
    for (const s of growTree({ w, h, limbs: l, t: 100 })) {
      for (const [x, y] of [[s.x1, s.y1], [s.x2, s.y2]]) {
        expect(x).toBeGreaterThanOrEqual(-1);
        expect(x).toBeLessThanOrEqual(w + 1);
        expect(y).toBeGreaterThanOrEqual(-1);
        expect(y).toBeLessThanOrEqual(h + 1);
      }
    }
  });

  it("bends toward the pointer, and not when its strength is zero", () => {
    const still = growTree({ ...size, limbs: l, t: 100 });
    const off = growTree({ ...size, limbs: l, t: 100, mouse: { x: 100, y: 100, strength: 0 } });
    const on = growTree({ ...size, limbs: l, t: 100, mouse: { x: 100, y: 100, strength: 1 } });
    expect(off).toEqual(still);
    expect(on).not.toEqual(still);
  });
});

describe("hitLimb", () => {
  it("finds the AI whose line is under the point, and nothing far from every line", () => {
    const l = limbs(sess, NOW);
    const s = growTree({ w: 640, h: 460, limbs: l, t: 100 });
    const seg = s.find((x) => x.agentId === "claude" && x.depth === 1)!;
    expect(hitLimb(s, (seg.x1 + seg.x2) / 2, (seg.y1 + seg.y2) / 2, 8)).toBe("claude");
    expect(hitLimb(s, 2, 2, 8)).toBeUndefined();
  });
});
