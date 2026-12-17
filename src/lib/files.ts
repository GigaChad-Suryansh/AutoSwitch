"use client";

import { useSyncExternalStore } from "react";
import { reportStorageFailure, reportStorageOk } from "./storage-health";

/**
 * The Files tab keeps, for each project and for you only:
 *  - My Files: text files you add (specs, notes, pasted replies),
 *  - Archives: earlier versions of the handoff and roadmap, kept each time they change.
 * They live in this browser, apart from the project itself, so they are never pushed to GitHub and no AI reads them.
 * The rules (what is allowed, what gets archived) are plain functions below; the storage is at the bottom.
 */

export type UserFile = { id: string; name: string; content: string; addedAt: number };
export type Archived = { id: string; kind: "handoff" | "roadmap"; name: string; content: string; archivedAt: number };
export type FileStore = {
  files: UserFile[];
  archive: Archived[];
  /** What the handoff and roadmap looked like the last time we looked, to see what changed */
  seen?: { handoff: string; roadmap: string; steps: string };
};

export const LIMITS = { file: 200_000, total: 1_500_000, count: 40, archivePerKind: 12 };
export const EMPTY_STORE: FileStore = { files: [], archive: [] };

/** A file name with no folders in it, short, and not already taken ("notes.md" → "notes (2).md"). */
export function cleanName(raw: string, taken: string[]): string {
  let name = raw.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f<>:"|?*]/g, "").trim().slice(0, 80) || "file.txt";
  if (!taken.includes(name)) return name;
  const dot = name.lastIndexOf(".");
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let n = 2; ; n++) {
    name = `${stem} (${n})${ext}`;
    if (!taken.includes(name)) return name;
  }
}

export type Check = { ok: true } | { ok: false; reason: string };

export function checkNewFile(store: FileStore, name: string, content: string): Check {
  if (content.includes("\u0000")) return { ok: false, reason: `${name} isn't a text file, so it wasn't added.` };
  if (content.length > LIMITS.file) return { ok: false, reason: `${name} is over ${LIMITS.file / 1000} KB, so it wasn't added.` };
  if (store.files.length >= LIMITS.count) return { ok: false, reason: `You can keep ${LIMITS.count} files. Delete one first.` };
  const total = store.files.reduce((n, f) => n + f.content.length, 0);
  if (total + content.length > LIMITS.total) return { ok: false, reason: `There isn't room for ${name}. Delete a file first.` };
  return { ok: true };
}

export function addFile(store: FileStore, rawName: string, content: string, now: number, id: string): FileStore {
  const name = cleanName(rawName, store.files.map((f) => f.name));
  return { ...store, files: [...store.files, { id, name, content, addedAt: now }] };
}

export const removeFile = (s: FileStore, id: string): FileStore => ({ ...s, files: s.files.filter((f) => f.id !== id) });
export const removeArchived = (s: FileStore, id: string): FileStore => ({ ...s, archive: s.archive.filter((a) => a.id !== id) });

/**
 * Notices a change to the handoff or roadmap and archives what it was before.
 * The handoff is archived whenever its text changes. The roadmap only when steps are added, removed or reworded,
 * so ticking a step doesn't fill the archive. Returns the same object when nothing changed.
 */
export function trackHistory(store: FileStore, now: { handoff: string; roadmap: string; steps: string[] }, at: number, id: () => string): FileStore {
  const stepsKey = JSON.stringify(now.steps);
  const seen = store.seen;
  if (!seen) return { ...store, seen: { handoff: now.handoff, roadmap: now.roadmap, steps: stepsKey } };
  if (seen.handoff === now.handoff && seen.roadmap === now.roadmap && seen.steps === stepsKey) return store;

  let archive = store.archive;
  const keep = (kind: Archived["kind"], content: string) => {
    if (!content.trim() || archive.some((a) => a.kind === kind && a.content === content)) return;
    const name = kind === "handoff" ? "HANDOFF.md" : "ROADMAP.md";
    const mine = [...archive.filter((a) => a.kind === kind), { id: id(), kind, name, content, archivedAt: at }].slice(-LIMITS.archivePerKind);
    archive = [...archive.filter((a) => a.kind !== kind), ...mine].sort((a, b) => a.archivedAt - b.archivedAt);
  };
  if (seen.handoff !== now.handoff) keep("handoff", seen.handoff);
  if (seen.steps !== stepsKey && seen.steps !== "[]") keep("roadmap", seen.roadmap);
  return { ...store, archive, seen: { handoff: now.handoff, roadmap: now.roadmap, steps: stepsKey } };
}

// ---- Storage: one record per project, in this browser ----

const KEY = "autoswitch.files.v1";
const listeners = new Set<() => void>();
let cache: Record<string, FileStore> | null = null;

function read(): Record<string, FileStore> {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, FileStore>;
  } catch {
    cache = {};
  }
  return cache;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cache = null;
      cb();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function useFileStore(projectId: string): FileStore {
  return useSyncExternalStore(
    subscribe,
    () => read()[projectId] ?? EMPTY_STORE,
    () => EMPTY_STORE,
  );
}

/** Returns false when the browser has no room left, and then nothing changes. */
export function updateFileStore(projectId: string, fn: (s: FileStore) => FileStore): boolean {
  const all = read();
  const before = all[projectId] ?? EMPTY_STORE;
  const after = fn(before);
  if (after === before) return true;
  const next = { ...all, [projectId]: after };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    reportStorageFailure();
    return false;
  }
  reportStorageOk();
  cache = next;
  listeners.forEach((l) => l());
  return true;
}

/** Everything in My Files and Archives, for making a backup. */
export const snapshotFileStores = (): Record<string, FileStore> => read();

/**
 * Puts restored files and archives back, replacing what's there for the same projects and keeping the rest.
 * All or nothing: returns false (and changes nothing) if the browser has no room.
 */
export function importFileStores(stores: Record<string, FileStore>): boolean {
  if (!Object.keys(stores).length) return true;
  const next = { ...read(), ...stores };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    reportStorageFailure();
    return false;
  }
  cache = next;
  listeners.forEach((l) => l());
  return true;
}

/** When a project is deleted, its files go too. */
export function forgetFiles(projectId: string) {
  const { [projectId]: _gone, ...rest } = read();
  void _gone;
  try {
    localStorage.setItem(KEY, JSON.stringify(rest));
    cache = rest;
    listeners.forEach((l) => l());
  } catch {}
}
