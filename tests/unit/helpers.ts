import type { Project, Session } from "@/lib/types";

export const session = (id: string, startedAt: number, extra: Partial<Session> = {}): Session => ({ id, agentId: "claude", startedAt, ...extra });

export const project = (extra: Partial<Project> = {}): Project => ({
  id: "p1",
  name: "Demo",
  goal: "A demo",
  stack: "",
  repoUrl: "",
  createdAt: 1000,
  updatedAt: 1000,
  sessions: [],
  handoff: "",
  roadmap: [],
  log: [],
  ...extra,
});
