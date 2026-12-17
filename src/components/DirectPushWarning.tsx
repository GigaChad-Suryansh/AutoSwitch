"use client";

import { useState } from "react";
import { WORK_BRANCH } from "@/lib/prompts";
import { moveToReviewBranch, type Activity } from "@/lib/github-client";
import { toast } from "./Toaster";

const KEY = "autoswitch.dismissedDirectPushes";

function readDismissed(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(-200) : [];
  } catch {
    return [];
  }
}

/**
 * Shown when "Review AI pushes first" is on but commits reached the default branch without a merge.
 * The AI was told to use the review branch; GitHub can't force it, so this is how you find out.
 */
export function DirectPushWarning({ repo, commits, onMoved }: { repo: string; commits: Activity["directPushes"]; onMoved?: () => void }) {
  const [dismissed, setDismissed] = useState<string[]>(() => (typeof window === "undefined" ? [] : readDismissed()));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const shown = commits.filter((c) => !dismissed.includes(c.sha));
  if (!shown.length) return null;

  async function move() {
    setBusy(true);
    setProblem(undefined);
    try {
      const r = await moveToReviewBranch(repo, shown.map((c) => c.fullSha));
      toast(`Moved ${r.moved} commit${r.moved === 1 ? "" : "s"} to "${r.branch}". Review and merge when you're happy.`);
      onMoved?.();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Couldn't move them.");
    } finally {
      setBusy(false);
    }
  }

  function dismiss() {
    const next = [...dismissed, ...shown.map((c) => c.sha)];
    setDismissed(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next.slice(-200)));
    } catch {}
  }

  return (
    <div role="alert" aria-label="Pushed to the default branch" className="mt-4 rounded-2xl border border-lane bg-lane-soft p-4 text-sm">
      <p className="font-semibold">
        {shown.length === 1 ? "A commit was" : `${shown.length} commits were`} pushed straight to the default branch, not to &ldquo;{WORK_BRANCH}&rdquo;.
      </p>
      <p className="mt-1 text-muted">
        Review AI pushes is on, but the AI didn&apos;t follow it. Nothing is lost. Look at what changed, or move it to the review branch so you can review it like normal. (This can also be a commit you pushed yourself.)
      </p>
      {problem && <p className="mt-2 font-semibold text-danger">{problem}</p>}
      <ul className="mt-2 space-y-1">
        {shown.map((c) => (
          <li key={c.sha} className="flex flex-wrap items-baseline gap-x-3">
            <a href={c.url} target="_blank" rel="noreferrer" className="font-mono text-xs text-baton hover:underline">
              {c.sha}
            </a>
            <span className="min-w-0 flex-1">{c.message}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-4 font-semibold">
        <button type="button" onClick={move} disabled={busy} className="rounded-full bg-ink px-4 py-1.5 text-paper disabled:opacity-60">
          {busy ? "Moving…" : `Move to “${WORK_BRANCH}” for review`}
        </button>
        <a href={`https://github.com/${repo}/commits`} target="_blank" rel="noreferrer" className="text-baton hover:underline">
          Open commits on GitHub
        </a>
        <button type="button" onClick={dismiss} className="text-muted hover:text-ink">
          Dismiss
        </button>
      </div>
    </div>
  );
}
