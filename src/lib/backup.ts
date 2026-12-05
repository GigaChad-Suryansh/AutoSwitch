import { parseRecord } from "./record";
import { isRepoName } from "./security";
import type { Project, RoadmapItem } from "./types";

// A backup is just a file someone can edit, so nothing in it is trusted.

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** A link is kept only if it points at GitHub over https. */
const githubUrl = (v: unknown) => (/^https:\/\/github\.com\/[^\s]+$/.test(str(v)) ? str(v) : "");

function parseProject(v: unknown): Project | null {
  if (!isObj(v) || typeof v.createdAt !== "number") return null;
  // Same checks as the record file in a repo: id, name, sessions and log.
  const record = parseRecord(JSON.stringify({ ...v, version: 1 }));
  if (!record || !Array.isArray(v.roadmap)) return null;
  const roadmap: RoadmapItem[] = [];
  for (const r of v.roadmap) {
    if (!isObj(r) || !str(r.id) || typeof r.text !== "string") return null;
    roadmap.push({ id: str(r.id), text: r.text, done: r.done === true });
  }
  const repo = isObj(v.github) ? str(v.github.repo) : "";
  return {
    id: record.id,
    name: record.name,
    goal: record.goal,
    stack: record.stack,
    repoUrl: githubUrl(v.repoUrl),
    createdAt: record.createdAt,
    updatedAt: typeof v.updatedAt === "number" ? v.updatedAt : record.createdAt,
    sessions: record.sessions,
    log: record.log,
    handoff: str(v.handoff),
    roadmap,
    // Never auto-sync from a file, and forget what it claims was already synced.
    github: isRepoName(repo) ? { repo, autoSync: false } : undefined,
  };
}

/** Throws if any part of the file isn't a valid project. */
export function parseBackup(text: string): Project[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  const projects = Array.isArray(data) ? data.map(parseProject) : [];
  if (!projects.length || projects.some((p) => !p)) throw new Error("That file isn't a valid autoswitch backup");
  return projects as Project[];
}
