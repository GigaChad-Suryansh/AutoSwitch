"use client";

import { useSyncExternalStore } from "react";
import type { LogEntry, Project } from "./types";

// Phase 1 keeps everything in the browser (localStorage).
// Phase 2 will sync HANDOFF.md / ROADMAP.md with the GitHub repo instead.

const KEY = "autoswitch.projects.v1";
const listeners = new Set<() => void>();
let cache: Project[] | null = null;
/** The text in localStorage the last time this tab read or wrote it. If it differs later, another tab has saved. */
let lastRaw: string | null | undefined;
const EMPTY: Project[] = [];

function read(): Project[] {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    lastRaw = raw;
    cache = raw ? (JSON.parse(raw) as Project[]) : [];
  } catch {
    cache = [];
  }
  return cache;
}

/**
 * What's saved right now, for a change that is about to be made. A tab that was asleep or in the background may
 * have missed another tab's save, and building on its old copy would overwrite the newer data.
 * If storage still holds what this tab last saw, the copy in memory is current (and may hold changes that
 * couldn't be saved, which must not be thrown away).
 */
function fresh(): Project[] {
  try {
    if (localStorage.getItem(KEY) !== lastRaw) cache = null;
  } catch {}
  return read();
}

function write(next: Project[]) {
  cache = next;
  try {
    const raw = JSON.stringify(next);
    localStorage.setItem(KEY, raw);
    lastRaw = raw;
  } catch {
    // Storage full or blocked — data stays in memory for this tab.
  }
  listeners.forEach((l) => l());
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

export function useProjects(): Project[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export function useProject(id: string): Project | undefined {
  return useProjects().find((p) => p.id === id);
}

/** True after hydration, so pages can tell "loading" from "not found". */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

export const uid = () =>
  Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function logEntry(text: string, kind: LogEntry["kind"]): LogEntry {
  return { id: uid(), at: Date.now(), text, kind };
}

export function addProject(p: Project) {
  write([p, ...fresh()]);
}

export function updateProject(id: string, fn: (p: Project) => Project) {
  write(fresh().map((p) => (p.id === id ? { ...fn(p), updatedAt: Date.now() } : p)));
}

export function deleteProject(id: string) {
  write(fresh().filter((p) => p.id !== id));
}

/** Non-hook read, for code that runs after an await. */
export const readProject = (id: string) => fresh().find((p) => p.id === id);
export const readProjects = () => fresh();

export function importProjects(list: Project[]) {
  const existing = new Map(fresh().map((p) => [p.id, p]));
  list.forEach((p) => existing.set(p.id, p));
  write([...existing.values()].sort((a, b) => b.updatedAt - a.updatedAt));
}

// ---- Which AIs the user has connected to GitHub (shared by all projects) ----

const AGENTS_KEY = "autoswitch.githubAgents.v1";
const agentListeners = new Set<() => void>();
let agentCache: string[] | null = null;
const NO_AGENTS: string[] = [];

function readAgents(): string[] {
  if (agentCache) return agentCache;
  try {
    agentCache = JSON.parse(localStorage.getItem(AGENTS_KEY) ?? "[]") as string[];
  } catch {
    agentCache = [];
  }
  return agentCache;
}

export function useConnectedAgents(): string[] {
  return useSyncExternalStore(
    (cb) => {
      agentListeners.add(cb);
      return () => agentListeners.delete(cb);
    },
    readAgents,
    () => NO_AGENTS,
  );
}

export function setAgentConnected(id: string, on: boolean) {
  const cur = readAgents().filter((a) => a !== id);
  agentCache = on ? [...cur, id] : cur;
  try {
    localStorage.setItem(AGENTS_KEY, JSON.stringify(agentCache));
  } catch {}
  agentListeners.forEach((l) => l());
}

/** Non-hook read, for event handlers. */
export const readConnectedAgents = () => readAgents();
