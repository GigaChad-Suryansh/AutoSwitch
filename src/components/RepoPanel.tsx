"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  createRepo,
  listRepos,
  parseRepo,
  recentCommits,
  slugify,
  useGitHub,
  type CommitSummary,
  type RepoSummary,
} from "@/lib/github-client";
import { contentSig, isContentDirty, isDirty, PushConflict, pullProject, pushProject, repoSeedFiles, ROADMAP_PATH, syncKey } from "@/lib/sync";
import { logEntry, updateProject } from "@/lib/store";
import type { Project } from "@/lib/types";
import { GitHubMark, openConnectDialog } from "./GitHubConnect";
import { toast } from "./Toaster";

function ago(t?: number | string) {
  if (!t) return "never";
  const ms = Date.now() - (typeof t === "string" ? Date.parse(t) : t);
  const m = Math.round(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
}

type SyncState = "idle" | "pulling" | "pushing" | "error";

/**
 * Links the project to a GitHub repo and keeps HANDOFF.md / ROADMAP.md in sync:
 * pulls when you open the page or come back to the tab, pushes shortly after you change things.
 */
export function RepoPanel({ project }: { project: Project }) {
  const { loaded, user } = useGitHub();

  if (!loaded) return null;

  if (!user) {
    return (
      <Shell>
        <p className="text-muted">
          Connect GitHub so autoswitch can keep HANDOFF.md, ROADMAP.md and your project history in your repo, and commit AI replies for you.
        </p>
        <button
          type="button"
          onClick={openConnectDialog}
          className="mt-4 flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-paper hover:opacity-90"
        >
          <GitHubMark /> Connect GitHub
        </button>
      </Shell>
    );
  }

  if (!project.github) return <LinkRepo project={project} />;
  return <Synced project={project} />;
}

function Shell({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section aria-labelledby="github" className="card mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="github" className="flex items-center gap-2 font-display text-2xl font-semibold">
          <GitHubMark size={20} /> GitHub
        </h2>
        {right}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function LinkRepo({ project }: { project: Project }) {
  const suggested = parseRepo(project.repoUrl);
  const [mode, setMode] = useState<"existing" | "create">(suggested ? "existing" : "create");
  const [repos, setRepos] = useState<RepoSummary[] | null>(null);
  const [pick, setPick] = useState(suggested ?? "");
  const [name, setName] = useState(slugify(project.name));
  const [priv, setPriv] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    listRepos()
      .then((r) => {
        setRepos(r);
        if (!suggested && r[0]) setPick(r[0].fullName);
      })
      .catch((e) => setError(e.message));
  }, [suggested]);

  async function link(repo: string, seeded?: Record<string, string>) {
    updateProject(project.id, (p) => ({
      ...p,
      repoUrl: `https://github.com/${repo}`,
      github: {
        repo,
        autoSync: true,
        roadmapSha: seeded?.[ROADMAP_PATH],
        syncedSig: seeded ? contentSig(p) : undefined,
        lastSyncedAt: seeded ? Date.now() : undefined,
      },
      log: [...p.log, logEntry(`Linked GitHub repo ${repo}`, "note")],
    }));
  }

  async function submit() {
    setBusy(true);
    setError("");
    try {
      if (mode === "create") {
        const r = await createRepo({ name, description: project.goal, private: priv, files: repoSeedFiles(project) });
        await link(r.fullName, r.shas);
        toast(`Created ${r.fullName}`);
      } else {
        await link(pick);
        toast(`Linked ${pick}`);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const tab = (m: typeof mode, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      onClick={() => setMode(m)}
      className={`rounded-full px-4 py-1.5 text-sm font-semibold ${mode === m ? "bg-ink text-paper" : "text-muted hover:text-ink"}`}
    >
      {label}
    </button>
  );

  return (
    <Shell>
      <p className="text-muted">Link a repo so every AI reads the same HANDOFF.md, and replies get committed in one click. The project&apos;s details and history are saved there too (in .autoswitch/), so anyone who can see the repo can read them.</p>
      <div role="tablist" className="mt-4 inline-flex gap-1 rounded-full border border-line p-1">
        {tab("create", "Create a new repo")}
        {tab("existing", "Use one of my repos")}
      </div>

      {mode === "create" ? (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="block min-w-56 flex-1">
            <span className="text-sm font-semibold">Repo name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-2 font-mono text-sm focus:border-baton focus:outline-none"
            />
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} className="h-4 w-4 accent-[var(--baton)]" />
            Private
          </label>
        </div>
      ) : (
        <label className="mt-4 block">
          <span className="text-sm font-semibold">Repo</span>
          <select
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            className="mt-1 block w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm sm:w-96"
          >
            {!repos && <option>Loading your repos…</option>}
            {suggested && !repos?.some((r) => r.fullName === suggested) && <option value={suggested}>{suggested}</option>}
            {repos?.map((r) => (
              <option key={r.fullName} value={r.fullName}>
                {r.fullName}
                {r.private ? " (private)" : ""}
              </option>
            ))}
          </select>
        </label>
      )}

      {error && <p className="mt-3 text-sm text-danger">{error}</p>}
      <button
        type="button"
        onClick={submit}
        disabled={busy || (mode === "existing" ? !pick || !repos : !name.trim())}
        className="mt-4 rounded-full bg-baton px-5 py-2.5 text-sm font-semibold text-baton-ink hover:opacity-90 disabled:opacity-40"
      >
        {busy ? "Working…" : mode === "create" ? "Create repo and link it" : "Link repo"}
      </button>
    </Shell>
  );
}

function Synced({ project }: { project: Project }) {
  const gh = project.github!;
  const [state, setState] = useState<SyncState>("idle");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [commits, setCommits] = useState<CommitSummary[] | null>(null);
  const latest = useRef(project);
  latest.current = project;
  const busy = useRef(false);
  const dirty = isDirty(project);
  // A conflict is over once nothing local is competing with GitHub's files.
  const contentDirty = isContentDirty(project);

  const loadCommits = useCallback(() => {
    recentCommits(gh.repo).then(setCommits).catch(() => setCommits([]));
  }, [gh.repo]);

  const pull = useCallback(
    async (force = false, quiet = false) => {
      if (busy.current) return;
      busy.current = true;
      setState("pulling");
      setError("");
      try {
        const r = await pullProject(latest.current, { force });
        if (r.kind === "conflict") setConflict(true);
        else {
          setConflict(false);
          if (r.kind === "updated") toast(`Got the latest ${[r.handoff && "HANDOFF.md", r.roadmap && "ROADMAP.md"].filter(Boolean).join(" and ")} from GitHub`);
          else if (!quiet) toast(r.kind === "unchanged" && r.record ? "Got the latest project history from GitHub" : "Already up to date");
        }
        setState("idle");
        loadCommits();
      } catch (e) {
        setError((e as Error).message);
        setState("error");
      } finally {
        busy.current = false;
      }
    },
    [loadCommits],
  );

  const push = useCallback(
    async (quiet = false, overwrite = false) => {
      if (busy.current) return;
      busy.current = true;
      setState("pushing");
      setError("");
      let clash = false;
      try {
        // Auto pushes send only what changed; a click sends HANDOFF.md and ROADMAP.md too.
        // `overwrite` is only for "Keep mine and push it", after you've seen the conflict.
        await pushProject(latest.current, { all: !quiet, overwrite });
        setConflict(false);
        setState("idle");
        if (!quiet) toast("Pushed to GitHub");
        loadCommits();
      } catch (e) {
        if (e instanceof PushConflict) {
          // GitHub has a newer HANDOFF.md or ROADMAP.md. Nothing was pushed: pull to take it, or ask which to keep.
          clash = true;
          setState("idle");
        } else {
          setError((e as Error).message);
          setState("error");
        }
      } finally {
        busy.current = false;
      }
      if (clash) await pull(false, true);
    },
    [loadCommits, pull],
  );

  // Pull when the page opens, when you come back to this tab (e.g. from Grok), and every minute while visible.
  useEffect(() => {
    pull(false, true);
    const onFocus = () => document.visibilityState === "visible" && pull(false, true);
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("focus", onFocus);
    const t = setInterval(() => document.visibilityState === "visible" && pull(false, true), 60_000);
    return () => {
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("focus", onFocus);
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gh.repo]);

  useEffect(() => {
    if (!contentDirty) setConflict(false);
  }, [contentDirty]);

  // Push a moment after local changes, if auto-sync is on.
  const sig = syncKey(project);
  useEffect(() => {
    // During a conflict, hold back everything until you choose.
    if (!gh.autoSync || !dirty || conflict || state === "error") return;
    const t = setTimeout(() => push(true), 1500);
    return () => clearTimeout(t);
  }, [sig, gh.autoSync, dirty, conflict, state, push]);

  const status =
    state === "pulling"
      ? "Checking GitHub…"
      : state === "pushing"
        ? "Pushing…"
        : state === "error"
          ? "Sync failed"
          : conflict
            ? "Needs your choice"
            : dirty
              ? gh.autoSync
                ? "Saving soon…"
                : "Changes not pushed"
              : `Synced ${ago(gh.lastSyncedAt)}`;

  return (
    <Shell
      right={
        <a href={`https://github.com/${gh.repo}`} target="_blank" rel="noreferrer" className="font-mono text-sm font-semibold text-baton hover:underline">
          {gh.repo}
        </a>
      }
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <span className={`text-sm font-semibold ${state === "error" ? "text-danger" : ""}`} aria-live="polite">
          {status}
        </span>
        <button type="button" onClick={() => pull(false)} disabled={state !== "idle" && state !== "error"} className="text-sm font-semibold text-baton hover:underline disabled:opacity-40">
          Pull from GitHub
        </button>
        <button type="button" onClick={() => push(false)} disabled={state !== "idle" && state !== "error"} className="text-sm font-semibold text-baton hover:underline disabled:opacity-40">
          Push now
        </button>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={gh.autoSync}
            onChange={(e) => updateProject(project.id, (p) => (p.github ? { ...p, github: { ...p.github, autoSync: e.target.checked } } : p))}
            className="h-4 w-4 accent-[var(--baton)]"
          />
          Auto-sync
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={!gh.directPush}
            onChange={(e) => updateProject(project.id, (p) => (p.github ? { ...p, github: { ...p.github, directPush: !e.target.checked } } : p))}
            className="h-4 w-4 accent-[var(--baton)]"
          />
          Review AI pushes first
        </label>
      </div>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}

      {conflict && (
        <div className="mt-4 rounded-2xl border border-lane bg-lane-soft p-4">
          <p className="font-semibold">GitHub has a newer HANDOFF.md or ROADMAP.md, and this page has changes too.</p>
          <p className="mt-1 text-sm text-muted">Usually the AI&apos;s version on GitHub is the one to keep.</p>
          <div className="mt-3 flex flex-wrap gap-4">
            <button type="button" onClick={() => pull(true)} className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper">
              Use GitHub&apos;s version
            </button>
            <button type="button" onClick={() => push(false, true)} className="text-sm font-semibold text-baton hover:underline">
              Keep mine and push it
            </button>
          </div>
        </div>
      )}

      <div className="mt-6">
        <h3 className="font-display text-base font-semibold">Latest commits</h3>
        {commits === null ? (
          <p className="mt-2 text-sm text-muted">Loading…</p>
        ) : commits.length === 0 ? (
          <p className="mt-2 text-sm text-muted">No commits yet.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {commits.map((c) => (
              <li key={c.sha} className="flex flex-wrap items-baseline gap-x-3 py-2 text-sm">
                <a href={c.url} target="_blank" rel="noreferrer" className="font-mono text-xs text-baton hover:underline">
                  {c.sha}
                </a>
                <span className="min-w-0 flex-1">{c.message}</span>
                <span className="text-xs text-muted">
                  {c.author}, {ago(c.date)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <button
        type="button"
        onClick={() => {
          if (confirm(`Stop syncing with ${gh.repo}? The repo itself isn't changed.`)) {
            updateProject(project.id, (p) => ({ ...p, github: undefined, log: [...p.log, logEntry(`Unlinked ${gh.repo}`, "note")] }));
          }
        }}
        className="mt-4 text-sm font-semibold text-muted hover:text-danger"
      >
        Unlink repo
      </button>
    </Shell>
  );
}
