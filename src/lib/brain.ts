import { handoffSummary } from "./handoff";
import { shownSessions } from "./sessions";
import type { Project } from "./types";

/**
 * The project brain: a plain summary of where a project stands, worked out from what autoswitch already
 * has (roadmap, HANDOFF.md, sessions, log) and, when the repo is linked, its recent GitHub activity.
 * It is rules over data, with no AI calls, so the same project always gives the same answer.
 */

export type BrainContext = {
  now: number;
  /** Newest first. Omitted when the repo isn't linked or GitHub hasn't been checked yet. */
  activity?: { commits: { date: string }[]; directPushes?: unknown[] };
  /** AI commits on the review branch that aren't merged yet */
  unmerged?: number;
  /** Problems already found in HANDOFF.md (see checkHandoff) */
  handoffIssues?: string[];
  /** "Review AI pushes first" is on. Direct pushes only count as a problem then. */
  reviewOn?: boolean;
};

export type Stage = "empty" | "starting" | "building" | "wrapping up" | "done";

export type Brain = {
  stage: Stage;
  progress: { done: number; total: number; percent: number };
  /** The first roadmap step that isn't ticked, else the first "Next steps" line of the handoff */
  nextTask?: { text: string; from: "roadmap" | "handoff" };
  inProgress: string[];
  knownIssues: string[];
  /** Time each AI has held the project, longest first */
  time: { agentId: string; ms: number; sessions: number }[];
  switches: number;
  /** Last sign of life: a session, a log entry or a commit */
  lastActivityAt?: number;
  attention: string[];
  /** One sentence: the most useful thing to do now */
  suggestion: string;
};

const DAY = 24 * 60 * 60 * 1000;

export function projectBrain(p: Project, ctx: BrainContext): Brain {
  const total = p.roadmap.length;
  const done = p.roadmap.filter((r) => r.done).length;
  const percent = total ? Math.round((done / total) * 100) : 0;
  const stage: Stage = !total ? "empty" : done === total ? "done" : percent === 0 ? "starting" : percent >= 80 ? "wrapping up" : "building";

  const summary = handoffSummary(p.handoff);
  const open = p.roadmap.find((r) => !r.done);
  const nextTask = open ? { text: open.text, from: "roadmap" as const } : summary.next[0] ? { text: summary.next[0], from: "handoff" as const } : undefined;

  const sessions = shownSessions(p.sessions);
  const byAgent = new Map<string, { ms: number; sessions: number }>();
  for (const s of sessions) {
    const t = byAgent.get(s.agentId) ?? { ms: 0, sessions: 0 };
    t.ms += Math.max(0, (s.endedAt ?? ctx.now) - s.startedAt);
    t.sessions += 1;
    byAgent.set(s.agentId, t);
  }
  const time = [...byAgent].map(([agentId, v]) => ({ agentId, ...v })).sort((a, b) => b.ms - a.ms || a.agentId.localeCompare(b.agentId));

  const stamps = [
    ...sessions.flatMap((s) => [s.startedAt, s.endedAt ?? 0]),
    ...p.log.map((l) => l.at),
    ...(ctx.activity?.commits.map((c) => Date.parse(c.date)).filter((t) => !Number.isNaN(t)) ?? []),
  ].filter((t) => t > 0 && t <= ctx.now);
  const lastActivityAt = stamps.length ? Math.max(...stamps) : undefined;

  const live = sessions.some((s) => !s.endedAt);
  const attention: string[] = [];
  if (ctx.unmerged) attention.push(`${ctx.unmerged} AI commit${ctx.unmerged === 1 ? " is" : "s are"} waiting on the review branch.`);
  const direct = ctx.reviewOn ? (ctx.activity?.directPushes?.length ?? 0) : 0;
  if (direct) attention.push(`${direct} commit${direct === 1 ? " was" : "s were"} pushed straight to the default branch.`);
  if (!total) attention.push("There is no roadmap yet, so the next AI has no clear next step.");
  if (!live && lastActivityAt && ctx.now - lastActivityAt > 3 * DAY) {
    attention.push(`No activity for ${Math.floor((ctx.now - lastActivityAt) / DAY)} days.`);
  }

  const issues = ctx.handoffIssues ?? [];
  let suggestion: string;
  if (ctx.unmerged) suggestion = "Review and merge the work waiting on the review branch.";
  else if (direct) suggestion = "Look at the commits pushed straight to the default branch.";
  else if (issues.length) suggestion = "Fix the handoff check first, so the next AI isn't misled.";
  else if (!p.handoff.trim() && sessions.length > 1) suggestion = "Save a HANDOFF.md so the next AI knows where things stand.";
  else if (stage === "done") suggestion = "Every roadmap step is done. Add the next ones, or wrap the project up.";
  else if (nextTask) suggestion = `Next up: ${nextTask.text}`;
  else suggestion = "Add a roadmap step to give the AI something clear to do next.";

  return {
    stage,
    progress: { done, total, percent },
    nextTask,
    inProgress: summary.inProgress,
    knownIssues: summary.issues,
    time,
    switches: Math.max(0, sessions.length - 1),
    lastActivityAt,
    attention,
    suggestion,
  };
}

export function formatDuration(ms: number) {
  const m = Math.round(ms / 60000);
  if (m < 1) return "under a minute";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h ${m % 60} min` : `${Math.floor(h / 24)} d ${h % 24} h`;
}
