"use client";

import { useState } from "react";
import { WORK_BRANCH } from "@/lib/prompts";
import type { Activity } from "@/lib/github-client";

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
export function DirectPushWarning({ repo, commits }: { repo: string; commits: Activity["directPushes"] }) {
  const [dismissed, setDismissed] = useState<string[]>(() => (typeof window === "undefined" ? [] : readDismissed()));
  const shown = commits.filter((c) => !dismissed.includes(c.sha));
  if (!shown.length) return null;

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
        Review AI pushes is on, but the AI didn&apos;t follow it. Nothing is lost. Look at what changed, and revert it on GitHub if you don&apos;t want it. (This can also be a commit you pushed yourself.)
      </p>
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
