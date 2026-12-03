import type { LogEntry, Project, Session } from "./types";

// The project's details and history, stored in the repo so any device (and later
// the terminal tool) can open the project. The roadmap stays in ROADMAP.md and
// the handoff in HANDOFF.md.

export const RECORD_PATH = ".autoswitch/project.json";

export type ProjectRecord = {
  version: 1;
  /** Stable across devices */
  id: string;
  name: string;
  goal: string;
  stack: string;
  createdAt: number;
  sessions: Session[];
  log: LogEntry[];
};

type History = Pick<ProjectRecord, "sessions" | "log">;

const byTime = (a: number, b: number, x: string, y: string) => a - b || (x < y ? -1 : x > y ? 1 : 0);

/** Of two copies of one session, the one that ended first wins (an ended copy beats a live one). */
function mergeSession(a: Session, b: Session): Session {
  const newer = (a.chatUrlAt ?? 0) - (b.chatUrlAt ?? 0) || (a.chatUrl ?? "").localeCompare(b.chatUrl ?? "");
  const { chatUrl, chatUrlAt } = newer >= 0 ? a : b;
  return { ...mergeEnd(a, b), chatUrl, chatUrlAt };
}

function mergeEnd(a: Session, b: Session): Session {
  const edit = (a.editedAt ?? 0) - (b.editedAt ?? 0);
  if (edit) return edit > 0 ? a : b;
  if (a.endedAt === undefined) return b;
  if (b.endedAt === undefined) return a;
  if (a.endedAt !== b.endedAt) return a.endedAt < b.endedAt ? a : b;
  return (a.endReason ?? "") <= (b.endReason ?? "") ? a : b;
}

/**
 * Append-only merge by id: nothing is ever dropped, and the order of the two sides
 * doesn't matter. If two devices both switched, only the newest session stays live.
 */
export function mergeHistory(a: History, b: History): History {
  const sessions = new Map<string, Session>();
  for (const s of [...a.sessions, ...b.sessions]) {
    const prev = sessions.get(s.id);
    sessions.set(s.id, prev ? mergeSession(prev, s) : s);
  }
  const sorted = [...sessions.values()].sort((x, y) => byTime(x.startedAt, y.startedAt, x.id, y.id));

  const log = new Map<string, LogEntry>();
  for (const l of [...a.log, ...b.log]) if (!log.has(l.id)) log.set(l.id, l);

  const kept = sorted.filter((s) => !s.removed);
  return {
    sessions: sorted.map((s) => {
      const next = kept[kept.indexOf(s) + 1];
      return s.endedAt === undefined && !s.removed && next
        ? { ...s, endedAt: next.startedAt, endReason: "Switched on another device" }
        : s;
    }),
    log: [...log.values()].sort((x, y) => byTime(x.at, y.at, x.id, y.id)),
  };
}

export function recordOf(p: Project): ProjectRecord {
  return {
    version: 1,
    id: p.github?.recordId ?? p.id,
    name: p.name,
    goal: p.goal,
    stack: p.stack,
    createdAt: p.createdAt,
    ...mergeHistory(p, { sessions: [], log: [] }),
  };
}

/** Fixed key order, so the same record always produces the same file. */
export function serializeRecord(r: ProjectRecord): string {
  const out: ProjectRecord = {
    version: 1,
    id: r.id,
    name: r.name,
    goal: r.goal,
    stack: r.stack,
    createdAt: r.createdAt,
    sessions: r.sessions.map(({ id, agentId, startedAt, endedAt, endReason, chatUrl, chatUrlAt, removed, editedAt }) => ({
      id,
      agentId,
      startedAt,
      endedAt,
      endReason,
      chatUrl,
      chatUrlAt,
      removed,
      editedAt,
    })),
    log: r.log.map(({ id, at, text, kind }) => ({ id, at, text, kind })),
  };
  return JSON.stringify(out, null, 2) + "\n";
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";
const str = (v: unknown) => (typeof v === "string" ? v : "");
/** A timestamp that Date can actually format. */
const isTime = (v: unknown): v is number => typeof v === "number" && !Number.isNaN(new Date(v).getTime());
const KINDS: LogEntry["kind"][] = ["start", "switch", "handoff", "note", "roadmap"];

/** Returns null for anything that isn't a record we understand, so it never gets overwritten. */
export function parseRecord(text: string): ProjectRecord | null {
  let d: unknown;
  try {
    d = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(d) || d.version !== 1 || !/^[A-Za-z0-9_-]{1,64}$/.test(str(d.id)) || !str(d.name)) return null;
  if (!Array.isArray(d.sessions) || !Array.isArray(d.log)) return null;

  const sessions: Session[] = [];
  for (const s of d.sessions) {
    if (!isObj(s) || !str(s.id) || !str(s.agentId) || !isTime(s.startedAt)) return null;
    sessions.push({
      id: str(s.id),
      agentId: str(s.agentId),
      startedAt: s.startedAt,
      endedAt: isTime(s.endedAt) ? s.endedAt : undefined,
      endReason: str(s.endReason) || undefined,
      chatUrl: str(s.chatUrl).startsWith("https://") ? str(s.chatUrl) : undefined,
      chatUrlAt: isTime(s.chatUrlAt) ? s.chatUrlAt : undefined,
      removed: s.removed === true ? true : undefined,
      editedAt: isTime(s.editedAt) ? s.editedAt : undefined,
    });
  }
  const log: LogEntry[] = [];
  for (const l of d.log) {
    if (!isObj(l) || !str(l.id) || !isTime(l.at)) return null;
    log.push({ id: str(l.id), at: l.at, text: str(l.text), kind: KINDS.find((k) => k === l.kind) ?? "note" });
  }

  return {
    version: 1,
    id: str(d.id),
    name: str(d.name),
    goal: str(d.goal),
    stack: str(d.stack),
    createdAt: isTime(d.createdAt) ? d.createdAt : 0,
    ...mergeHistory({ sessions, log }, { sessions: [], log: [] }),
  };
}

/** Folds the repo's record into a project. Name, goal and stack are taken only when the file changed on GitHub. */
export function applyRecord(p: Project, r: ProjectRecord, takeDetails: boolean): Project {
  return {
    ...p,
    ...(takeDetails ? { name: r.name, goal: r.goal, stack: r.stack } : {}),
    createdAt: Math.min(p.createdAt, r.createdAt || p.createdAt),
    ...mergeHistory(p, r),
    github: p.github ? { ...p.github, recordId: r.id === p.id ? undefined : r.id } : undefined,
  };
}
