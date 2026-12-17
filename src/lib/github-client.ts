"use client";

import { useEffect, useSyncExternalStore } from "react";
import { signInRedirect } from "./security";

// Browser-side GitHub access. Talks only to our own /api routes;
// the token itself stays in an httpOnly cookie on the server.

export type GitHubUser = { login: string; avatarUrl: string; name: string | null };
export type RepoSummary = { fullName: string; url: string; private: boolean; description?: string | null };
export type CommitSummary = { sha: string; url: string; message: string; author: string; date: string };
export type RepoFile = { content: string; sha: string; tooLarge?: boolean } | null;

// `signedOut` is true only when the server answered and said nobody is signed in,
// so a failed request never looks like a sign-out.
type Status = { loaded: boolean; user: GitHubUser | null; oauthEnabled: boolean; signedOut: boolean };

let status: Status = { loaded: false, user: null, oauthEnabled: false, signedOut: false };
const SERVER: Status = status;
const listeners = new Set<() => void>();
let started = false;

function set(next: Partial<Status>) {
  status = { ...status, ...next };
  listeners.forEach((l) => l());
}

export async function refreshGitHub() {
  try {
    const r = await fetch("/api/auth/status", { cache: "no-store" });
    const d = await r.json();
    set({ loaded: true, user: d.user, oauthEnabled: d.oauthEnabled, signedOut: !d.user });
  } catch {
    set({ loaded: true, user: null, signedOut: false });
  }
}

/** For pages that need a sign-in: if the session has expired, go back to the home page and ask again. */
export function useRequireGitHub() {
  const gh = useGitHub();
  useEffect(() => {
    if (gh.signedOut) window.location.replace(signInRedirect(window.location.pathname, window.location.search));
  }, [gh.signedOut]);
  return gh;
}

export function useGitHub(): Status {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      if (!started) {
        started = true;
        refreshGitHub();
      }
      return () => listeners.delete(cb);
    },
    () => status,
    () => SERVER,
  );
}

/** A failed call to our own API, with the HTTP status so callers can tell "changed on GitHub" (409) from other failures. */
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    cache: "no-store",
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401) set({ user: null, signedOut: true });
    throw new ApiError(d.error ?? `GitHub request failed (${r.status})`, r.status);
  }
  return d as T;
}

export const signInUrl = (back: string) => `/api/auth/github/login?back=${encodeURIComponent(back)}`;

export async function connectWithToken(token: string) {
  const user = await api<GitHubUser>("/api/auth/token", { method: "POST", body: JSON.stringify({ token }) });
  set({ user, signedOut: false });
  return user;
}

export async function disconnectGitHub() {
  await fetch("/api/auth/logout", { method: "POST" });
  set({ user: null, signedOut: false });
}

export const listRepos = () => api<RepoSummary[]>("/api/github/repos");

export const createRepo = (body: { name: string; description?: string; private: boolean; files: { path: string; content: string }[] }) =>
  api<RepoSummary & { shas: Record<string, string> }>("/api/github/repos", { method: "POST", body: JSON.stringify(body) });

export const readFiles = (repo: string, paths: string[]) =>
  api<{ files: Record<string, RepoFile> }>(`/api/github/files?repo=${encodeURIComponent(repo)}&paths=${paths.map(encodeURIComponent).join(",")}`);

export const commitFiles = (repo: string, files: { path: string; content: string }[], message: string, expect?: Record<string, string | null>) =>
  api<{ shas: Record<string, string>; commitUrl?: string }>("/api/github/files", {
    method: "PUT",
    body: JSON.stringify({ repo, files, message, expect }),
  });

export const repoTree = (repo: string) => api<{ paths: string[]; truncated: boolean }>(`/api/github/tree?repo=${encodeURIComponent(repo)}`);

export const recentCommits = (repo: string) => api<CommitSummary[]>(`/api/github/commits?repo=${encodeURIComponent(repo)}`);

/** "https://github.com/a/b(.git)", "github.com/a/b" or "a/b" → "a/b" */
export function parseRepo(input: string): string | null {
  const s = input.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const m = s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/) ?? s.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  return m ? `${m[1]}/${m[2]}` : null;
}

export function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "my-project"
  );
}

export type Activity = {
  commits: { sha: string; fullSha: string; url: string; message: string; date: string; files: string[] }[];
  totalCommits: number;
  handoffUpdated: boolean;
  /** Commits on the default branch that autoswitch didn't make and that didn't arrive through a merge. */
  directPushes: { sha: string; fullSha: string; url: string; message: string; date: string; files: string[] }[];
  tree: { paths: string[]; truncated: boolean };
  checkedAt: number;
};

export const repoActivity = (repo: string, since: number) =>
  api<Activity>(`/api/github/activity?repo=${encodeURIComponent(repo)}&since=${encodeURIComponent(new Date(since).toISOString())}`);

export type Pending =
  | { ahead: 0 }
  | {
      ahead: number;
      head: string;
      base: string;
      url: string;
      messages: string[];
      files: { path: string; status: string; added: number; removed: number; patch?: string }[];
      truncated: boolean;
    };

export const pendingWork = (repo: string) => api<Pending>(`/api/github/review?repo=${encodeURIComponent(repo)}`);

/** Takes commits that skipped review off the default branch and puts them on the review branch. */
export const moveToReviewBranch = (repo: string, shas: string[]) =>
  api<{ moved: number; branch: string; undoUrl: string }>("/api/github/recover", { method: "POST", body: JSON.stringify({ repo, shas }) });

export const mergeWork = (repo: string, head: string) =>
  api<{ ok: true }>("/api/github/review", { method: "POST", body: JSON.stringify({ repo, head }) });
