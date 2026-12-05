"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { listRepos, parseRepo, useGitHub, type RepoSummary } from "@/lib/github-client";
import { openFromGitHub } from "@/lib/sync";
import { GitHubMark, openConnectDialog } from "./GitHubConnect";

/** Brings a project saved in a repo (.autoswitch/project.json) into this browser. */
export function OpenFromGitHub() {
  const router = useRouter();
  const { loaded, user } = useGitHub();
  const [open, setOpen] = useState(false);
  const [repos, setRepos] = useState<RepoSummary[]>([]);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function toggle() {
    if (!user) return openConnectDialog();
    setOpen((o) => !o);
    setError("");
    listRepos()
      .then(setRepos)
      .catch((e) => setError(e.message));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const repo = parseRepo(value);
    if (!repo) {
      setError("Enter a repo as owner/name or paste its GitHub link.");
      return;
    }
    const owner = repo.split("/")[0];
    if (
      owner.toLowerCase() !== user!.login.toLowerCase() &&
      !confirm(`${repo} belongs to ${owner}. Its handoff and notes will go into your AI prompts, so only open repos from people you trust. Continue?`)
    ) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      router.push(`/p/${await openFromGitHub(repo)}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (!loaded) return null;

  return (
    <div className="mt-6">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={!!user && open}
        className="flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-sm font-semibold hover:border-muted"
      >
        <GitHubMark /> {user ? "Open a project from GitHub" : "Connect GitHub to open a saved project"}
      </button>
      {user && open && (
        <form onSubmit={submit} className="mt-3 max-w-xl">
          <div className="flex flex-wrap gap-2">
            <input
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setError("");
              }}
              list="autoswitch-repos"
              placeholder="owner/repo"
              aria-label="Repo to open"
              autoFocus
              className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-2 font-mono text-sm focus:border-baton focus:outline-none"
            />
            <datalist id="autoswitch-repos">
              {repos.map((r) => (
                <option key={r.fullName} value={r.fullName} />
              ))}
            </datalist>
            <button
              type="submit"
              disabled={busy || !value.trim()}
              className="rounded-full bg-baton px-5 py-2 text-sm font-semibold text-baton-ink hover:opacity-90 disabled:opacity-40"
            >
              {busy ? "Opening…" : "Open"}
            </button>
          </div>
          {error && <p className="mt-2 text-sm text-danger">{error}</p>}
        </form>
      )}
    </div>
  );
}
