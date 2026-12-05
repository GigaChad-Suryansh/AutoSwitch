"use client";

import { useCallback, useEffect, useState } from "react";
import { hunks, reviewFile, type FileReview } from "@/lib/diff";
import type { FileBlock } from "@/lib/fileblocks";
import { readFiles } from "@/lib/github-client";
import { findSecrets, secretWarning } from "@/lib/secrets";

type Loaded = { key: string; items: FileReview[]; expect: Record<string, string | null> };

/**
 * Compares the files you're about to commit with what's in the repo now.
 * `ok` stays false until the comparison is shown, and any warnings are acknowledged.
 */
export function useCommitReview(repo: string | undefined, files: FileBlock[]) {
  const key = files.length && repo ? JSON.stringify([repo, files]) : "";
  const [loaded, setLoaded] = useState<Loaded>();
  const [failed, setFailed] = useState<{ key: string; message: string }>();
  const [ackKey, setAckKey] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!key) return;
    let stale = false;
    const [r, list] = JSON.parse(key) as [string, FileBlock[]];
    setFailed(undefined);
    // Wait a moment, so typing in the reply box doesn't send a request per keystroke.
    const t = setTimeout(async () => {
      try {
        const current: Awaited<ReturnType<typeof readFiles>>["files"] = {};
        for (let i = 0; i < list.length; i += 10) {
          Object.assign(current, (await readFiles(r, list.slice(i, i + 10).map((f) => f.path))).files);
        }
        if (stale) return;
        const items = list.map((f) => {
          const now = current[f.path];
          if (now?.tooLarge) {
            return { path: f.path, isNew: false, added: 0, removed: 0, diff: [], warnings: ["The current file is too large to compare. Check it on GitHub.", ...findSecrets(f.content).slice(0, 5).map(secretWarning)] };
          }
          return reviewFile(f.path, now ? now.content : null, f.content);
        });
        setLoaded({ key, items, expect: Object.fromEntries(list.map((f) => [f.path, current[f.path]?.sha ?? null])) });
      } catch (e) {
        if (!stale) setFailed({ key, message: (e as Error).message });
      }
    }, 400);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [key, attempt]);

  const ready = loaded?.key === key && !!key ? loaded : undefined;
  const risky = !!ready?.items.some((i) => i.warnings.length);
  const reload = useCallback(() => {
    setLoaded(undefined);
    setAckKey("");
    setAttempt((n) => n + 1);
  }, []);

  return {
    needed: !!key,
    items: ready?.items,
    /** The file versions you were shown; the commit is refused if they've changed since. */
    expect: ready?.expect,
    error: failed?.key === key ? failed.message : "",
    risky,
    acknowledged: ackKey === key,
    acknowledge: (on: boolean) => setAckKey(on ? key : ""),
    ok: !!ready && (!risky || ackKey === key),
    reload,
  };
}

export function CommitReview({ review }: { review: ReturnType<typeof useCommitReview> }) {
  if (!review.needed) return null;
  if (review.error) {
    return (
      <p className="mt-4 text-sm text-danger">
        Couldn&apos;t compare with GitHub: {review.error}{" "}
        <button type="button" onClick={review.reload} className="font-semibold underline">
          Try again
        </button>
      </p>
    );
  }
  if (!review.items) return <p className="mt-4 text-sm text-muted">Comparing with GitHub…</p>;

  return (
    <div className="mt-4" role="group" aria-label="Changes to commit">
      <p className="text-sm font-semibold">What will change</p>
      <ul className="mt-2 space-y-2">
        {review.items.map((f) => (
          <li key={f.path} className="min-w-0 rounded-xl border border-line bg-surface">
            <details open={f.warnings.length > 0 || review.items!.length === 1}>
              <summary className="flex flex-wrap items-center gap-x-3 px-3 py-2 text-sm">
                <span className="min-w-0 break-all font-mono">{f.path}</span>
                {f.isNew && <span className="text-muted">new file</span>}
                {!f.added && !f.removed && !f.warnings.length ? (
                  <span className="text-muted">no changes</span>
                ) : (
                  <span className="font-mono text-xs">
                    <span className="text-add">+{f.added}</span> <span className="text-danger">−{f.removed}</span>
                  </span>
                )}
              </summary>
              {f.warnings.map((w) => (
                <p key={w} className="border-t border-line bg-lane-soft px-3 py-2 text-sm font-medium">
                  {w}
                </p>
              ))}
              {(f.added > 0 || f.removed > 0) && <Diff file={f} />}
            </details>
          </li>
        ))}
      </ul>
      {review.risky && (
        <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm font-semibold">
          <input
            type="checkbox"
            checked={review.acknowledged}
            onChange={(e) => review.acknowledge(e.target.checked)}
            className="mt-1 h-4 w-4 accent-[var(--baton)]"
          />
          I&apos;ve checked the warnings and want to commit anyway
        </label>
      )}
    </div>
  );
}

const MAX_ROWS = 400;

function Diff({ file }: { file: FileReview }) {
  const rows = hunks(file.diff);
  return (
    <div className="max-h-72 overflow-auto border-t border-line py-1 font-mono text-xs leading-5">
      {rows.slice(0, MAX_ROWS).map((l, i) =>
        l === null ? (
          <div key={i} className="px-3 text-muted">
            ⋯
          </div>
        ) : (
          <div key={i} className={`flex gap-2 whitespace-pre px-3 ${l.kind === "add" ? "bg-add/15" : l.kind === "del" ? "bg-danger/15" : ""}`}>
            <span aria-hidden className="w-3 shrink-0 select-none">
              {l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "}
            </span>
            {l.kind !== "same" && <span className="sr-only">{l.kind === "add" ? "added:" : "removed:"}</span>}
            <span>{l.text}</span>
          </div>
        ),
      )}
      {rows.length > MAX_ROWS && <p className="px-3 py-2 font-sans text-muted">{rows.length - MAX_ROWS} more lines not shown.</p>}
    </div>
  );
}
