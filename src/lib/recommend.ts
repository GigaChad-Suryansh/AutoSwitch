import raw from "@/config/ai-profiles.json";
import type { WorkMode } from "./agents";
import { shownSessions } from "./sessions";
import type { Session } from "./types";

/**
 * Which AI should take the next step. Rules over three things: what kind of task it is (from its wording),
 * how well each AI is rated for that kind of task (src/config/ai-profiles.json, editable), and what autoswitch
 * already knows about the project (can the AI push to GitHub itself, did it hit its limit recently).
 * No AI calls, and no claim that one AI is better than another: the ratings are opinions you can change.
 */

export const TASK_TYPES = ["build", "debug", "refactor", "ui", "test", "docs", "plan"] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const TASK_LABEL: Record<TaskType, string> = {
  build: "building a feature",
  debug: "fixing a bug",
  refactor: "cleaning up code",
  ui: "interface and design work",
  test: "writing tests",
  docs: "writing docs",
  plan: "research and planning",
};

// The first rule that matches wins, so the order matters: "Plan the testing approach" is planning, not testing.
const RULES: [TaskType, RegExp][] = [
  ["plan", /\b(research|plan|compare|investigate|decide|architecture|evaluate|explore|choose)\b/i],
  ["test", /\b(tests?|testing|spec|specs|coverage|e2e)\b/i],
  ["docs", /\b(docs?|documentation|readme|document|comments?|changelog|tutorial)\b/i],
  ["ui", /\b(ui|ux|design|css|styl(e|es|ing)|layout|responsive|animation|theme|colou?rs?|fonts?|buttons?|pages?|screens?|components?)\b/i],
  ["debug", /\b(bugs?|fix(es)?|errors?|crash(es)?|broken|fail(s|ing)?|issues?|regression|exceptions?)\b/i],
  ["refactor", /\b(refactor|clean ?up|rename|restructure|simplify|optimi[sz]e|performance|speed up|tidy)\b/i],
];

/** Anything that doesn't match a rule is treated as building something. */
export function classifyTask(text: string | undefined): TaskType {
  const t = text ?? "";
  return RULES.find(([, re]) => re.test(t))?.[0] ?? "build";
}

export type Profiles = {
  reviewed: string;
  note: string;
  coolDownHours: number;
  agents: Record<string, Record<TaskType, number>>;
};

/** Checks the config file's shape. A bad edit fails with a message that says what to fix. */
export function parseProfiles(input: unknown): Profiles {
  const fail = (why: string): never => {
    throw new Error(`src/config/ai-profiles.json: ${why}`);
  };
  if (!input || typeof input !== "object") return fail("expected an object");
  const o = input as Record<string, unknown>;
  if (typeof o.reviewed !== "string" || Number.isNaN(Date.parse(o.reviewed))) fail('"reviewed" must be a date like 2026-12-07');
  if (typeof o.note !== "string") fail('"note" must be text');
  if (typeof o.coolDownHours !== "number" || !(o.coolDownHours >= 0 && o.coolDownHours <= 72)) fail('"coolDownHours" must be a number from 0 to 72');
  if (!o.agents || typeof o.agents !== "object") return fail('"agents" must be an object');

  const agents: Profiles["agents"] = {};
  for (const [id, scores] of Object.entries(o.agents as Record<string, unknown>)) {
    if (!scores || typeof scores !== "object") fail(`"${id}" must list a score for each task type`);
    const row = {} as Record<TaskType, number>;
    for (const t of TASK_TYPES) {
      const v = (scores as Record<string, unknown>)[t];
      if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 5) fail(`"${id}.${t}" must be a whole number from 1 to 5`);
      row[t] = v as number;
    }
    agents[id] = row;
  }
  return { reviewed: o.reviewed as string, note: o.note as string, coolDownHours: o.coolDownHours as number, agents };
}

export const PROFILES = parseProfiles(raw);

export type Recommendation = {
  agentId: string;
  score: number;
  reasons: string[];
  /** Hours since this AI last ended a session at its limit, when that was within the cool-down */
  limitedHoursAgo?: number;
};

const HOUR = 3600_000;
const NEUTRAL = 3;

/** Best first. Ties keep the order `agents` came in. */
export function recommend(opts: {
  task: TaskType;
  agents: { id: string; mode: WorkMode }[];
  sessions: Session[];
  now: number;
  profiles?: Profiles;
}): Recommendation[] {
  const profiles = opts.profiles ?? PROFILES;
  const lastLimit = new Map<string, number>();
  for (const s of shownSessions(opts.sessions)) {
    if (s.endReason === "Limit reached" && s.endedAt) lastLimit.set(s.agentId, Math.max(lastLimit.get(s.agentId) ?? 0, s.endedAt));
  }

  return opts.agents
    .map((a, order) => {
      const rating = profiles.agents[a.id]?.[opts.task] ?? NEUTRAL;
      const at = lastLimit.get(a.id);
      const hoursAgo = at === undefined ? undefined : (opts.now - at) / HOUR;
      const limited = hoursAgo !== undefined && hoursAgo >= 0 && hoursAgo < profiles.coolDownHours;

      const reasons: string[] = [];
      if (rating >= 4) reasons.push(`rated strong for ${TASK_LABEL[opts.task]}`);
      if (a.mode === "push") reasons.push("can push to GitHub itself");
      else if (a.mode === "read") reasons.push("reads your repo");
      if (limited) reasons.push(`you left it ${Math.max(1, Math.round(hoursAgo!))} h ago at its limit, so it may still be limited`);

      const score = rating * 2 + (a.mode === "push" ? 2 : a.mode === "read" ? 1 : 0) - (limited ? 4 : 0);
      return { order, rec: { agentId: a.id, score, reasons, ...(limited ? { limitedHoursAgo: Math.max(1, Math.round(hoursAgo!)) } : {}) } as Recommendation };
    })
    .sort((x, y) => y.rec.score - x.rec.score || x.order - y.order)
    .map((x) => x.rec);
}
