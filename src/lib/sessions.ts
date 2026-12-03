import { getAgent } from "./agents";
import { logEntry } from "./store";
import type { Project, Session } from "./types";

/** Sessions that count: undone switches are left out. */
export const shownSessions = (sessions: Session[]) => sessions.filter((s) => !s.removed);

/** Stops the clock. `at` can be in the past if you stopped working a while ago. */
export function pauseSession(p: Project, at: number): Project {
  const live = p.sessions.find((s) => !s.endedAt);
  if (!live) return p;
  const now = Date.now();
  const endedAt = Math.min(Math.max(at, live.startedAt), now);
  return {
    ...p,
    sessions: p.sessions.map((s) => (s.id === live.id ? { ...s, endedAt, endReason: "Paused", editedAt: now } : s)),
    log: [...p.log, logEntry(`Paused ${getAgent(live.agentId).name}`, "note")],
  };
}

/** Takes back a mistaken switch: the new session disappears and the one before it carries on. */
export function undoSwitch(p: Project): Project {
  const shown = shownSessions(p.sessions);
  const last = shown.at(-1);
  const prev = shown.at(-2);
  if (!last || !prev || last.endedAt) return p;
  const now = Date.now();
  // If you had paused before the mistaken click, stay paused.
  const reopen = prev.endReason !== "Paused";
  return {
    ...p,
    sessions: p.sessions.map((s) => {
      if (s.id === last.id) return { ...s, removed: true, endedAt: now, editedAt: now };
      if (s.id === prev.id && reopen) return { ...s, endedAt: undefined, endReason: undefined, editedAt: now };
      return s;
    }),
    log: [...p.log, logEntry(`Undid the switch to ${getAgent(last.agentId).name}`, "note")],
  };
}

/** The last sign of work in a session: an AI commit, a handoff or a roadmap change. */
export function lastActive(p: Project, s: Session, commitDates: string[]) {
  return Math.max(
    s.startedAt,
    ...p.log.filter((l) => (l.kind === "handoff" || l.kind === "roadmap") && l.at >= s.startedAt).map((l) => l.at),
    ...commitDates.map((d) => Date.parse(d)).filter((t) => t >= s.startedAt),
  );
}
