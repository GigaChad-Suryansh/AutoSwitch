import { AGENTS } from "./agents";
import { shownSessions } from "./sessions";
import type { Session } from "./types";

/**
 * The project tree, as a fractal: the trunk is the project and every AI owns one limb (always the same place, so
 * the tree is easy to learn). A limb splits again and again like a fractal bloom. The more an AI has worked on the
 * project, the deeper its limb grows; an AI not used yet is a short faint sprig. This file only works out the
 * lines to draw, so it can be tested. The drawing is in components/ProjectTree.tsx.
 */

export const MAX_DEPTH = 7;
export const GHOST_DEPTH = 2;
const SPREAD = 1.0; // radians each side of straight up for the outermost limbs
const HOUR = 3600_000;

export type Limb = {
  agentId: string;
  slot: number;
  /** Radians, canvas coordinates (straight up is -PI/2) */
  angle: number;
  used: boolean;
  live: boolean;
  /** How many times the limb splits */
  depth: number;
  sessions: number;
  ms: number;
  /** Extra line thickness for AIs that held the project longer */
  extra: number;
  /** 0 for the first AI used, 1 for the next, ... then the unused ones: the order the limbs grow in */
  order: number;
};

export function limbs(all: Session[], now: number): Limb[] {
  const sessions = shownSessions(all);
  const firstUse = new Map<string, number>();
  for (const s of [...sessions].sort((a, b) => a.startedAt - b.startedAt)) if (!firstUse.has(s.agentId)) firstUse.set(s.agentId, firstUse.size);

  let next = firstUse.size;
  const mid = (AGENTS.length - 1) / 2;
  return AGENTS.map((agent, slot) => {
    const mine = sessions.filter((s) => s.agentId === agent.id);
    const used = mine.length > 0;
    const ms = mine.reduce((t, s) => t + Math.max(0, (s.endedAt ?? now) - s.startedAt), 0);
    return {
      agentId: agent.id,
      slot,
      angle: -Math.PI / 2 + ((slot - mid) / mid) * SPREAD,
      used,
      live: mine.some((s) => !s.endedAt),
      depth: used ? Math.min(MAX_DEPTH, 4 + mine.length) : GHOST_DEPTH,
      sessions: mine.length,
      ms,
      extra: used ? Math.min(1.5, ms / (6 * HOUR)) : 0,
      order: used ? (firstUse.get(agent.id) ?? 0) : next++,
    };
  });
}

export type Seg = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** -1 for the trunk */
  depth: number;
  agentId: string | null;
  /** The last split of a limb, where a bloom is drawn */
  tip: boolean;
};

export const TRUNK_TIME = 0.7; // seconds
export const LIMB_STAGGER = 0.25; // seconds between one limb starting and the next
export const LEVELS_PER_SEC = 3.2;

/** Seconds until every limb has finished growing */
export const growDuration = (l: Limb[]) => TRUNK_TIME + Math.max(0, ...l.map((x) => x.order * LIMB_STAGGER + x.depth / LEVELS_PER_SEC)) + 0.1;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * Every line of the tree `t` seconds after it started growing, on a canvas `w` by `h`.
 * `mouse` bends the splits toward the pointer, the way a plant leans to light; `strength` (0 to 1) fades that in and out.
 */
export function growTree(o: { w: number; h: number; limbs: Limb[]; t: number; mouse?: { x: number; y: number; strength: number } }): Seg[] {
  const { w, h, t, mouse } = o;
  const u = Math.min(h, w / 1.35); // a limb never reaches past the side of the canvas
  const x0 = w / 2;
  const trunkLen = u * 0.14;
  const segs: Seg[] = [];

  const trunk = clamp(t / TRUNK_TIME, 0, 1);
  segs.push({ x1: x0, y1: h, x2: x0, y2: h - trunkLen * trunk, depth: -1, agentId: null, tip: false });
  if (trunk < 1) return segs;
  const topY = h - trunkLen;

  for (const limb of o.limbs) {
    const reveal = (t - TRUNK_TIME - limb.order * LIMB_STAGGER) * LEVELS_PER_SEC; // how many levels have grown
    if (reveal <= 0) continue;

    const branch = (x: number, y: number, angle: number, len: number, d: number) => {
      if (d > limb.depth || reveal <= d) return;
      const f = Math.min(1, reveal - d);
      const x2 = x + Math.cos(angle) * len * f;
      const y2 = y + Math.sin(angle) * len * f;
      segs.push({ x1: x, y1: y, x2, y2, depth: d, agentId: limb.agentId, tip: d === limb.depth });
      if (f < 1) return;
      const near = mouse ? Math.max(0, 1 - Math.hypot(x2 - mouse.x, y2 - mouse.y) / (h / 2)) * mouse.strength : 0;
      const turn = Math.PI / 10 + (Math.PI / 8) * near;
      branch(x2, y2, angle - turn, len * 0.8, d + 1);
      branch(x2, y2, angle + turn, len * 0.8, d + 1);
    };
    branch(x0, topY, limb.angle, u * 0.17, 0);
  }
  return segs;
}

/** The AI whose line is closest to the point, if one is within `reach` pixels. */
export function hitLimb(segs: Seg[], x: number, y: number, reach: number): string | undefined {
  let best: string | undefined;
  let bestD = reach;
  for (const s of segs) {
    if (!s.agentId) continue;
    const dx = s.x2 - s.x1;
    const dy = s.y2 - s.y1;
    const len2 = dx * dx + dy * dy;
    const k = len2 ? clamp(((x - s.x1) * dx + (y - s.y1) * dy) / len2, 0, 1) : 0;
    const d = Math.hypot(x - (s.x1 + k * dx), y - (s.y1 + k * dy));
    if (d < bestD) {
      bestD = d;
      best = s.agentId;
    }
  }
  return best;
}
