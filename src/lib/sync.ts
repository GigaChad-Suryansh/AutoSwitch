"use client";

import { commitFiles, readFiles } from "./github-client";
import { roadmapMarkdown } from "./handoff";
import { logEntry, uid, updateProject } from "./store";
import type { Project, RoadmapItem } from "./types";

// Two-way sync between a project and HANDOFF.md / ROADMAP.md in its GitHub repo.

export const HANDOFF_PATH = "HANDOFF.md";
export const ROADMAP_PATH = "ROADMAP.md";

/** Small, stable fingerprint of what we sync. */
export function contentSig(p: Pick<Project, "handoff" | "roadmap" | "name">): string {
  const s = `${p.handoff.trim()}\n\u0000\n${roadmapMarkdown(p as Project)}`;
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + s.length.toString(36);
}

export const isDirty = (p: Project) => !!p.github && contentSig(p) !== p.github.syncedSig;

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
  | { kind: "unchanged" }
  | { kind: "updated"; handoff: boolean; roadmap: boolean }
  | { kind: "conflict" };

/**
 * Reads HANDOFF.md and ROADMAP.md. If GitHub has newer versions:
 * - no local unpushed changes → take GitHub's version
 * - local unpushed changes too → report a conflict (unless force)
 */
export async function pullProject(p: Project, opts: { force?: boolean } = {}): Promise<PullResult> {
  const gh = p.github;
  if (!gh) return { kind: "unchanged" };
  const { files } = await readFiles(gh.repo, [HANDOFF_PATH, ROADMAP_PATH]);
  const h = files[HANDOFF_PATH];
  const r = files[ROADMAP_PATH];
  const handoffChanged = !!h && h.sha !== gh.handoffSha;
  const roadmapChanged = !!r && r.sha !== gh.roadmapSha;

  if (!handoffChanged && !roadmapChanged) {
    // Still record that we checked
    updateProject(p.id, (x) => (x.github ? { ...x, github: { ...x.github, lastSyncedAt: Date.now() } } : x));
    return { kind: "unchanged" };
  }
  // Only a conflict if this page has real unpushed work (a fresh project just takes GitHub's files).
  const localHasWork = !!p.handoff.trim() || p.roadmap.length > 0;
  if (isDirty(p) && localHasWork && !opts.force) return { kind: "conflict" };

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

/** Commits HANDOFF.md (if written) and ROADMAP.md in one commit. */
export async function pushProject(p: Project, message?: string) {
  const gh = p.github;
  if (!gh) return;
  const files = [{ path: ROADMAP_PATH, content: roadmapMarkdown(p) }];
  if (p.handoff.trim()) files.unshift({ path: HANDOFF_PATH, content: p.handoff.trim() + "\n" });
  const sig = contentSig(p);
  const res = await commitFiles(gh.repo, files, message || gh.pendingMessage || "Update HANDOFF.md and ROADMAP.md (autoswitch)");
  updateProject(p.id, (x) =>
    x.github
      ? {
          ...x,
          github: {
            ...x.github,
            handoffSha: res.shas[HANDOFF_PATH] ?? x.github.handoffSha,
            roadmapSha: res.shas[ROADMAP_PATH] ?? x.github.roadmapSha,
            syncedSig: sig,
            lastSyncedAt: Date.now(),
            pendingMessage: undefined,
          },
        }
      : x,
  );
  return res;
}

export function repoSeedFiles(p: Pick<Project, "name" | "goal" | "stack">) {
  const readme = `# ${p.name}

${p.goal || "A new project."}
${p.stack ? `\n**Tech stack:** ${p.stack}\n` : ""}
## How this project is built

This project is built by passing it between AI assistants (Claude, ChatGPT, Gemini and others) with [autoswitch](https://github.com/GigaChad-Suryansh/AutoSwitch). Two files keep every AI on the same page:

- [HANDOFF.md](HANDOFF.md): where the project stands right now
- [ROADMAP.md](ROADMAP.md): the checklist of steps
`;
  const roadmap = `# ROADMAP — ${p.name}\n\n`;
  return [
    { path: "README.md", content: readme },
    { path: ROADMAP_PATH, content: roadmap },
  ];
}
