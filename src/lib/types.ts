export type Session = {
  id: string;
  agentId: string;
  startedAt: number;
  endedAt?: number;
  /** Why this session ended, e.g. "Limit reached" */
  endReason?: string;
  /** Link to the chat on the AI's website, so you can go back to it */
  chatUrl?: string;
  /** When the link was last set or removed; the newest change wins when devices merge */
  chatUrlAt?: number;
  /** An undone switch. Kept (hidden) so another device can't bring it back. */
  removed?: boolean;
  /** When you last paused, undid or reopened this session; the newest edit wins when devices merge */
  editedAt?: number;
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

export type GitHubLink = {
  /** "owner/name" */
  repo: string;
  /** Push HANDOFF.md / ROADMAP.md automatically after changes */
  autoSync: boolean;
  /** Let AIs with write access push straight to the default branch, skipping your review */
  directPush?: boolean;
  /** Blob shas of the files as of the last pull or push, to spot changes made on GitHub */
  handoffSha?: string;
  roadmapSha?: string;
  /** Blob sha of .autoswitch/project.json as last seen */
  metaSha?: string;
  /** Fingerprint of the project record as it is on GitHub; differs when history isn't pushed yet */
  metaSig?: string;
  /** The id in the repo's record, when it differs from this browser's project id */
  recordId?: string;
  /** Fingerprint of handoff + roadmap at the last sync; differs when there are unpushed changes */
  syncedSig?: string;
  lastSyncedAt?: number;
  /** Commit message to use for the next automatic push */
  pendingMessage?: string;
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
  github?: GitHubLink;
};
