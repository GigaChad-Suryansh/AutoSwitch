"use client";

import { ApiError, commitFiles, readFiles } from "./github-client";
import { roadmapMarkdown } from "./handoff";
import { applyRecord, parseRecord, RECORD_PATH, recordOf, serializeRecord, type ProjectRecord } from "./record";
import { findSecrets } from "./secrets";
import { addProject, logEntry, readProject, readProjects, uid, updateProject } from "./store";
import type { Project, RoadmapItem } from "./types";

// Two-way sync between a project and its GitHub repo: HANDOFF.md, ROADMAP.md and .autoswitch/project.json.

export const HANDOFF_PATH = "HANDOFF.md";
export const ROADMAP_PATH = "ROADMAP.md";

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + s.length.toString(36);
}

/** Small, stable fingerprint of HANDOFF.md + ROADMAP.md. */
export function contentSig(p: Pick<Project, "handoff" | "roadmap" | "name">): string {
  return hash(`${p.handoff.trim()}\n\u0000\n${roadmapMarkdown(p as Project)}`);
}

const recordSig = (r: ProjectRecord) => hash(serializeRecord(r));

/** Unpushed handoff or roadmap changes. */
export const isContentDirty = (p: Project) => !!p.github && contentSig(p) !== p.github.syncedSig;
/** Unpushed project details, sessions or log. */
export const isRecordDirty = (p: Project) => !!p.github && recordSig(recordOf(p)) !== p.github.metaSig;
export const isDirty = (p: Project) => isContentDirty(p) || isRecordDirty(p);
/** Changes whenever anything we sync changes. */
export const syncKey = (p: Project) => `${contentSig(p)}.${recordSig(recordOf(p))}`;

export function parseRoadmapMd(md: string, existing: RoadmapItem[]): RoadmapItem[] {
  const byText = new Map(existing.map((r) => [r.text.trim().toLowerCase(), r]));
  const out: RoadmapItem[] = [];
  for (const line of md.split("\n")) {
    const m = line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.+?)\s*$/);
    if (!m) continue;
    const text = m[2];
    const prev = byText.get(text.toLowerCase());
    out.push({ id: prev?.id ?? uid(), text, done: m[1] !== " " });
  }
  return out;
}

export type PullResult =
  | { kind: "unchanged"; record: boolean }
  | { kind: "updated"; handoff: boolean; roadmap: boolean }
  | { kind: "conflict" };

/**
 * Reads HANDOFF.md, ROADMAP.md and the project record.
 * The record is always merged in (it's append-only). For HANDOFF.md / ROADMAP.md, if GitHub is newer:
 * - no local unpushed changes → take GitHub's version
 * - local unpushed changes too → report a conflict (unless force)
 */
export async function pullProject(p: Project, opts: { force?: boolean } = {}): Promise<PullResult> {
  if (!p.github) return { kind: "unchanged", record: false };
  const { files } = await readFiles(p.github.repo, [HANDOFF_PATH, ROADMAP_PATH, RECORD_PATH]);

  const m = files[RECORD_PATH];
  const before = readProject(p.id) ?? p;
  // An unreadable record is left alone here; pushing reports it.
  const remote = m && m.sha !== before.github?.metaSha ? parseRecord(m.content) : null;
  if (remote) {
    updateProject(p.id, (x) => {
      if (!x.github) return x;
      const wasClean = !isContentDirty(x);
      const next = applyRecord(x, remote, true);
      return {
        ...next,
        github: {
          ...next.github!,
          metaSha: m!.sha,
          metaSig: recordSig(remote),
          // A rename changes ROADMAP.md's title; that alone isn't unpushed work.
          syncedSig: wasClean ? contentSig(next) : next.github!.syncedSig,
        },
      };
    });
  }

  const cur = readProject(p.id) ?? p;
  const gh = cur.github;
  if (!gh) return { kind: "unchanged", record: false };
  const h = files[HANDOFF_PATH];
  const r = files[ROADMAP_PATH];
  const handoffChanged = !!h && h.sha !== gh.handoffSha;
  const roadmapChanged = !!r && r.sha !== gh.roadmapSha;

  if (!handoffChanged && !roadmapChanged) {
    // Still record that we checked
    updateProject(p.id, (x) => (x.github ? { ...x, github: { ...x.github, lastSyncedAt: Date.now() } } : x));
    return { kind: "unchanged", record: !!remote };
  }
  // Only a conflict if this page has real unpushed work (a fresh project just takes GitHub's files).
  const localHasWork = !!cur.handoff.trim() || cur.roadmap.length > 0;
  if (isContentDirty(cur) && localHasWork && !opts.force) return { kind: "conflict" };

  updateProject(p.id, (x) => {
    if (!x.github) return x;
    const handoff = handoffChanged ? h!.content.trim() : x.handoff;
    const roadmap = roadmapChanged ? parseRoadmapMd(r!.content, x.roadmap) : x.roadmap;
    const changed = [handoffChanged && HANDOFF_PATH, roadmapChanged && ROADMAP_PATH].filter(Boolean).join(" and ");
    const next = { ...x, handoff, roadmap, log: [...x.log, logEntry(`Pulled ${changed} from GitHub`, "note")] };
    return {
      ...next,
      github: {
        ...x.github,
        handoffSha: h?.sha ?? x.github.handoffSha,
        roadmapSha: r?.sha ?? x.github.roadmapSha,
        syncedSig: contentSig(next),
        lastSyncedAt: Date.now(),
      },
    };
  });
  return { kind: "updated", handoff: handoffChanged, roadmap: roadmapChanged };
}

/** Marks a commit as autoswitch's own, so it isn't counted as the AI's work. */
const own = (message: string) => (message.endsWith("(autoswitch)") ? message : `${message} (autoswitch)`);

/** GitHub's HANDOFF.md or ROADMAP.md changed since this page last pulled, so pushing would overwrite it. */
export class PushConflict extends Error {
  constructor(public paths: string[]) {
    super(`${paths.join(" and ")} changed on GitHub since this page last pulled it.`);
  }
}

const MAX_PUSH_ATTEMPTS = 3;

/**
 * Commits whatever needs pushing in one commit: the project record (merged with GitHub's copy first),
 * plus HANDOFF.md and ROADMAP.md if they have local changes or `all` is set.
 * Leaving unchanged files out means a history-only push never overwrites an AI's newer handoff.
 *
 * Nothing is overwritten without being seen: each file is committed only if GitHub still has the version this
 * page last pulled or pushed. If the project record changed meanwhile (another device), it is merged and the push
 * is tried again. If HANDOFF.md or ROADMAP.md changed, a PushConflict is thrown, unless `overwrite` says to keep ours.
 */
export async function pushProject(p: Project, opts: { all?: boolean; overwrite?: boolean } = {}) {
  if (!p.github) return;
  const repo = p.github.repo;

  for (let attempt = 1; ; attempt++) {
    const { files: remoteFiles } = await readFiles(repo, [RECORD_PATH, HANDOFF_PATH, ROADMAP_PATH]);
    const m = remoteFiles[RECORD_PATH];
    const remote = m ? parseRecord(m.content) : null;
    if (m && !remote) throw new Error(`${RECORD_PATH} in the repo can't be read. Fix or delete it on GitHub, then push again.`);

    const cur = readProject(p.id) ?? p;
    const gh = cur.github;
    if (!gh || gh.repo !== repo) return;
    const takeDetails = !!m && m.sha !== gh.metaSha;
    const merged = remote ? applyRecord(cur, remote, takeDetails) : cur;
    const record = recordOf(merged);
    const recordText = serializeRecord(record);
    const withContent = !!opts.all || isContentDirty(cur);
    const withRecord = !remote || recordText !== serializeRecord(remote);

    const files: { path: string; content: string }[] = [];
    if (withContent) {
      if (merged.handoff.trim()) files.push({ path: HANDOFF_PATH, content: merged.handoff.trim() + "\n" });
      files.push({ path: ROADMAP_PATH, content: roadmapMarkdown(merged) });
    }
    if (withRecord) files.push({ path: RECORD_PATH, content: recordText });

    // Auto-sync has no review step, so refuse to publish anything that looks like a key.
    for (const file of files) {
      const [secret] = findSecrets(file.content);
      if (secret) throw new Error(`Not pushed: ${file.path} line ${secret.line} looks like ${secret.kind}. Remove it, then push again.`);
    }

    // A file that still exists on GitHub in a version we haven't seen would be overwritten: stop and let the caller decide.
    // (A file deleted on GitHub is simply recreated; that overwrites nothing.)
    const changedOnGitHub = [HANDOFF_PATH, ROADMAP_PATH].filter((path) => {
      const there = remoteFiles[path];
      const seenSha = path === HANDOFF_PATH ? gh.handoffSha : gh.roadmapSha;
      return files.some((f) => f.path === path) && !!there && !opts.overwrite && there.sha !== seenSha;
    });
    if (changedOnGitHub.length) throw new PushConflict(changedOnGitHub);
    // The commit then only goes through if GitHub still has exactly what we just looked at.
    const expect = Object.fromEntries(files.map((f) => [f.path, remoteFiles[f.path]?.sha ?? null]));

    const message = withContent ? gh.pendingMessage || "Update HANDOFF.md and ROADMAP.md" : "Update project history";
    let res: Awaited<ReturnType<typeof commitFiles>> | undefined;
    try {
      res = files.length ? await commitFiles(repo, files, own(message), expect) : undefined;
    } catch (e) {
      // A file changed between reading it and committing: look again (merging the record) before giving up.
      if (e instanceof ApiError && e.status === 409 && attempt < MAX_PUSH_ATTEMPTS) continue;
      throw e;
    }

    updateProject(p.id, (x) => {
      if (x.github?.repo !== repo) return x;
      const next = remote ? applyRecord(x, remote, takeDetails) : x;
      return {
        ...next,
        github: {
          ...next.github!,
          handoffSha: res?.shas[HANDOFF_PATH] ?? (opts.overwrite ? (remoteFiles[HANDOFF_PATH]?.sha ?? x.github.handoffSha) : x.github.handoffSha),
          roadmapSha: res?.shas[ROADMAP_PATH] ?? (opts.overwrite ? (remoteFiles[ROADMAP_PATH]?.sha ?? x.github.roadmapSha) : x.github.roadmapSha),
          metaSha: res?.shas[RECORD_PATH] ?? m?.sha,
          metaSig: recordSig(record),
          syncedSig: withContent ? contentSig(merged) : x.github.syncedSig,
          lastSyncedAt: Date.now(),
          pendingMessage: withContent ? undefined : x.github.pendingMessage,
        },
      };
    });
    return res;
  }
}

/** Brings a project from its repo into this browser. Returns the local project id. */
export async function openFromGitHub(repo: string): Promise<string> {
  const here = () => readProjects().find((p) => p.github?.repo.toLowerCase() === repo.toLowerCase());
  const existing = here();
  if (existing) return existing.id;

  const { files } = await readFiles(repo, [RECORD_PATH, HANDOFF_PATH, ROADMAP_PATH]);
  const m = files[RECORD_PATH];
  if (!m) {
    throw new Error(`${repo} has no ${RECORD_PATH}. Open the project once on the device that has it, or start a new project and link this repo.`);
  }
  const record = parseRecord(m.content);
  if (!record) throw new Error(`${RECORD_PATH} in ${repo} can't be read.`);

  const raced = here();
  if (raced) return raced.id;

  // A fork carries the same record id, so don't let it replace the original project.
  const id = readProject(record.id) ? uid() : record.id;
  const h = files[HANDOFF_PATH];
  const r = files[ROADMAP_PATH];
  const base: Project = {
    id,
    name: record.name,
    goal: record.goal,
    stack: record.stack,
    repoUrl: `https://github.com/${repo}`,
    createdAt: record.createdAt || Date.now(),
    updatedAt: Date.now(),
    sessions: record.sessions,
    log: record.log,
    handoff: h?.content.trim() ?? "",
    roadmap: r ? parseRoadmapMd(r.content, []) : [],
  };
  addProject({
    ...base,
    github: {
      repo,
      autoSync: true,
      recordId: id === record.id ? undefined : record.id,
      handoffSha: h?.sha,
      roadmapSha: r?.sha,
      metaSha: m.sha,
      metaSig: recordSig(record),
      syncedSig: contentSig(base),
      lastSyncedAt: Date.now(),
    },
  });
  return id;
}

export function repoSeedFiles(p: Pick<Project, "name" | "goal" | "stack">) {
  const readme = `# ${p.name}

${p.goal || "A new project."}
${p.stack ? `\n**Tech stack:** ${p.stack}\n` : ""}
## How this project is built

This project is built by passing it between AI assistants (Claude, ChatGPT, Gemini and others) with [autoswitch](https://github.com/GigaChad-Suryansh/AutoSwitch). Two files keep every AI on the same page:

- [HANDOFF.md](HANDOFF.md): where the project stands right now
- [ROADMAP.md](ROADMAP.md): the checklist of steps

\`.autoswitch/project.json\` holds the project's details and history for autoswitch.
`;
  const roadmap = `# ROADMAP — ${p.name}\n\n`;
  return [
    { path: "README.md", content: readme },
    { path: ROADMAP_PATH, content: roadmap },
  ];
}
