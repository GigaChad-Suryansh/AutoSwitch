import { cleanName, LIMITS, type Archived, type FileStore, type UserFile } from "./files";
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

export const BACKUP_VERSION = 2;

/** Everything that lives only in this browser: the projects, and each project's My Files and Archives. */
export type Backup = {
  projects: Project[];
  files: Record<string, FileStore>;
  /** Files or archived versions in the backup that were dropped because they were damaged or over a limit. */
  skipped: number;
};

const finite = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);

/** Keeps what is valid and within the same limits as adding files by hand. Never throws: a bad file is skipped, not the whole backup. */
function parseFileStore(v: unknown, counter: { skipped: number }): FileStore {
  const store: FileStore = { files: [], archive: [] };
  if (!isObj(v)) return store;
  const taken: string[] = [];
  let total = 0;
  for (const f of Array.isArray(v.files) ? v.files : []) {
    const ok =
      isObj(f) && str(f.id) && typeof f.content === "string" && str(f.name) && !f.content.includes("\u0000") &&
      f.content.length <= LIMITS.file && total + f.content.length <= LIMITS.total && store.files.length < LIMITS.count;
    if (!ok) {
      counter.skipped++;
      continue;
    }
    const file = f as Record<string, unknown>;
    const name = cleanName(str(file.name), taken);
    taken.push(name);
    total += (file.content as string).length;
    store.files.push({ id: str(file.id), name, content: file.content as string, addedAt: finite(file.addedAt, 0) } satisfies UserFile);
  }
  const perKind: Record<string, number> = {};
  for (const a of Array.isArray(v.archive) ? v.archive : []) {
    const kind = isObj(a) ? a.kind : undefined;
    const ok = isObj(a) && str(a.id) && (kind === "handoff" || kind === "roadmap") && typeof a.content === "string" && a.content.length <= LIMITS.file;
    if (!ok || (perKind[kind as string] = (perKind[kind as string] ?? 0) + 1) > LIMITS.archivePerKind) {
      counter.skipped++;
      continue;
    }
    const arch = a as Record<string, unknown>;
    store.archive.push({
      id: str(arch.id),
      kind: kind as Archived["kind"],
      name: kind === "handoff" ? "HANDOFF.md" : "ROADMAP.md",
      content: arch.content as string,
      archivedAt: finite(arch.archivedAt, 0),
    });
  }
  return store;
}

/**
 * Reads a backup file: the current format (projects plus their files and archives), or the older plain list of projects.
 * Throws if the file isn't a backup, or if any project in it is invalid. Files and archives are checked one by one instead.
 */
export function parseBackupFull(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  if (isObj(data) && !Array.isArray(data) && typeof data.version === "number" && data.version > BACKUP_VERSION) {
    throw new Error("That backup was made by a newer version of autoswitch. Update this page and try again.");
  }
  const list = Array.isArray(data) ? data : isObj(data) && Array.isArray(data.projects) ? data.projects : [];
  const projects = list.map(parseProject);
  if (!projects.length || projects.some((p) => !p)) throw new Error("That file isn't a valid autoswitch backup");

  const ids = new Set((projects as Project[]).map((p) => p.id));
  const counter = { skipped: 0 };
  const files: Record<string, FileStore> = {};
  const raw = isObj(data) && !Array.isArray(data) && isObj(data.files) ? data.files : {};
  for (const [id, v] of Object.entries(raw)) {
    if (!ids.has(id)) {
      counter.skipped += isObj(v) ? (Array.isArray(v.files) ? v.files.length : 0) + (Array.isArray(v.archive) ? v.archive.length : 0) : 0;
      continue; // belongs to a project that isn't in this backup
    }
    const store = parseFileStore(v, counter);
    if (store.files.length || store.archive.length) files[id] = store;
  }
  return { projects: projects as Project[], files, skipped: counter.skipped };
}

/** Throws if any part of the file isn't a valid project. */
export function parseBackup(text: string): Project[] {
  return parseBackupFull(text).projects;
}

/** The text of a backup file. `seen` (what was on screen last) is left out; it is rebuilt on first view. */
export function buildBackup(projects: Project[], files: Record<string, FileStore>, now = Date.now()): string {
  const ids = new Set(projects.map((p) => p.id));
  const keep: Record<string, FileStore> = {};
  for (const [id, f] of Object.entries(files)) {
    if (ids.has(id) && (f.files.length || f.archive.length)) keep[id] = { files: f.files, archive: f.archive };
  }
  return JSON.stringify({ app: "autoswitch", version: BACKUP_VERSION, exportedAt: new Date(now).toISOString(), projects, files: keep }, null, 2);
}

/** A one-line summary of what a backup holds, for confirming a restore. */
export function describeBackup(b: Backup): string {
  const files = Object.values(b.files).reduce((n, f) => n + f.files.length, 0);
  const old = Object.values(b.files).reduce((n, f) => n + f.archive.length, 0);
  const parts = [`${b.projects.length} project${b.projects.length === 1 ? "" : "s"}`];
  if (files) parts.push(`${files} file${files === 1 ? "" : "s"}`);
  if (old) parts.push(`${old} archived version${old === 1 ? "" : "s"}`);
  return parts.join(", ");
}

const DAY = 86_400_000;

/**
 * When to remind someone to download a backup. Projects linked to GitHub are saved there too, so they don't count;
 * what only exists in this browser is projects with no repo, plus anyone's My Files and Archives.
 */
export function needsBackup(
  projects: Project[],
  files: Record<string, FileStore>,
  lastBackup: number | null,
  now: number,
): boolean {
  const atRisk = projects.filter((p) => !p.github || (files[p.id]?.files.length ?? 0) + (files[p.id]?.archive.length ?? 0) > 0);
  if (!atRisk.length) return false;
  const changed = Math.max(...atRisk.map((p) => p.updatedAt));
  if (lastBackup === null) return now - Math.min(...atRisk.map((p) => p.createdAt)) > DAY;
  return changed > lastBackup && now - lastBackup > 7 * DAY;
}
