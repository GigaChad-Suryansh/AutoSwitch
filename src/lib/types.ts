export type Session = {
  id: string;
  agentId: string;
  startedAt: number;
  endedAt?: number;
  /** Why this session ended, e.g. "Limit reached" */
  endReason?: string;
};

export type RoadmapItem = {
  id: string;
  text: string;
  done: boolean;
};

export type LogEntry = {
  id: string;
  at: number;
  text: string;
  kind: "start" | "switch" | "handoff" | "note" | "roadmap";
};

export type Project = {
  id: string;
  name: string;
  goal: string;
  stack: string;
  repoUrl: string;
  createdAt: number;
  updatedAt: number;
  sessions: Session[];
  /** Latest HANDOFF.md content — the project's memory between AIs */
  handoff: string;
  roadmap: RoadmapItem[];
  log: LogEntry[];
};
