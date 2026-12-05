"use client";

import { useCallback, useEffect, useState } from "react";
import { mergeWork, pendingWork, type Pending } from "@/lib/github-client";
import { WORK_BRANCH } from "@/lib/prompts";
import { findSecrets } from "@/lib/secrets";
import { toast } from "./Toaster";

type Work = Extract<Pending, { head: string }>;

/** AI commits waiting on the review branch, re-checked when you come back to the tab. */
export function usePendingWork(repo: string | undefined) {
  const [state, setState] = useState<{ repo: string; data: Pending }>();
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    if (!repo) return;
    try {
      setState({ repo, data: await pendingWork(repo) });
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [repo]);

  useEffect(() => {
    refresh();
    const check = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", check);
    const t = setInterval(check, 45_000);
    return () => {
      window.removeEventListener("focus", check);
      clearInterval(t);
    };
  }, [refresh]);

  const data = repo && state?.repo === repo ? state.data : undefined;
  return { work: data && "head" in data ? data : undefined, error: repo ? error : "", refresh };
}

function warningsFor(work: Work) {
  const out: string[] = [];
  for (const f of work.files) {
    const added = (f.patch ?? "")
      .split("\n")
      .filter((l) => l.startsWith("+"))
      .join("\n");
    for (const s of findSecrets(added).slice(0, 3)) out.push(`${f.path} adds what looks like ${s.kind}.`);
    if (f.path.startsWith(".github/workflows/")) out.push(`${f.path} is a workflow file: GitHub will run what's in it.`);
    if (!f.patch) out.push(`${f.path} can't be shown here (binary or very large). Check it on GitHub.`);
  }
  if (work.truncated) out.push("There are too many files to list. Review the rest on GitHub.");
  return out;
}

export function ReviewBranch({ repo, work, onMerged }: { repo: string; work: Work; onMerged: () => void }) {
  const [ackHead, setAckHead] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const warnings = warningsFor(work);
  const ok = !warnings.length || ackHead === work.head;

  async function merge() {
    setBusy(true);
    setError("");
    try {
      await mergeWork(repo, work.head);
      toast(`Merged into ${work.base}`);
      onMerged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 rounded-2xl border border-lane p-4" role="group" aria-label="AI work to review">
      <p className="font-semibold">
        {work.ahead} commit{work.ahead === 1 ? "" : "s"} on the {WORK_BRANCH} branch waiting for your review
      </p>
      <ul className="mt-1 list-disc pl-5 text-sm text-muted">
        {work.messages.slice(0, 5).map((m, i) => (
          <li key={i}>{m}</li>
        ))}
      </ul>
      <ul className="mt-3 space-y-2">
        {work.files.map((f) => (
          <li key={f.path} className="min-w-0 rounded-xl border border-line bg-surface">
            <details>
              <summary className="flex flex-wrap gap-x-3 px-3 py-2 text-sm">
                <span className="min-w-0 break-all font-mono">{f.path}</span>
                {f.status !== "modified" && <span className="text-muted">{f.status}</span>}
                <span className="font-mono text-xs">
                  <span className="text-add">+{f.added}</span> <span className="text-danger">−{f.removed}</span>
                </span>
              </summary>
              {f.patch && (
                <div className="max-h-72 overflow-auto border-t border-line py-1 font-mono text-xs leading-5">
                  {f.patch.split("\n").map((l, i) => (
                    <div key={i} className={`whitespace-pre px-3 ${l.startsWith("+") ? "bg-add/15" : l.startsWith("-") ? "bg-danger/15" : ""}`}>
                      {l || " "}
                    </div>
                  ))}
                </div>
              )}
            </details>
          </li>
        ))}
      </ul>
      {warnings.length > 0 && (
        <div className="mt-3 rounded-xl bg-lane-soft p-3 text-sm">
          <ul className="list-disc space-y-1 pl-5 font-medium">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
          <label className="mt-2 flex cursor-pointer items-start gap-2 font-semibold">
            <input type="checkbox" checked={ackHead === work.head} onChange={(e) => setAckHead(e.target.checked ? work.head : "")} className="mt-1 h-4 w-4 accent-[var(--baton)]" />
            I&apos;ve checked these and want to merge anyway
          </label>
        </div>
      )}
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <button type="button" onClick={merge} disabled={busy || !ok} className="rounded-full bg-baton px-5 py-2.5 text-sm font-semibold text-baton-ink hover:opacity-90 disabled:opacity-40">
          {busy ? "Merging…" : `Merge into ${work.base}`}
        </button>
        <a href={work.url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-baton hover:underline">
          View on GitHub
        </a>
      </div>
    </div>
  );
}
