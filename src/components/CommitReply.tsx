"use client";

import { useMemo, useState } from "react";
import { parseFileBlocks } from "@/lib/fileblocks";
import { commitFiles, useGitHub } from "@/lib/github-client";
import { contentSig, HANDOFF_PATH, parseRoadmapMd, ROADMAP_PATH } from "@/lib/sync";
import { mergeRoadmap } from "@/lib/handoff";
import { logEntry, updateProject } from "@/lib/store";
import type { Project } from "@/lib/types";
import { openConnectDialog } from "./GitHubConnect";
import { CommitReview, useCommitReview } from "./CommitReview";
import { toast } from "./Toaster";

/**
 * Paste an AI's reply → autoswitch finds the FILE blocks and commits them in one go.
 * HANDOFF.md / ROADMAP.md in the reply also update this page.
 */
export function CommitReply({
  project,
  agentName,
  compact,
  onCommitted,
}: {
  project: Project;
  agentName?: string;
  /** Without the section heading, for use inside another panel */
  compact?: boolean;
  onCommitted?: () => void;
}) {
  const { user } = useGitHub();
  const [reply, setReply] = useState("");
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const parsed = useMemo(() => parseFileBlocks(reply), [reply]);
  const chosen = parsed.files.filter((f) => !skip.has(f.path));
  const linked = !!project.github;
  const review = useCommitReview(user ? project.github?.repo : undefined, chosen);
  const canCommit = linked && !!user && chosen.length > 0 && !busy && review.ok;

  function applyMemoryFiles(files: { path: string; content: string }[], shas: Record<string, string> = {}) {
    const h = files.find((f) => f.path === HANDOFF_PATH);
    const r = files.find((f) => f.path === ROADMAP_PATH);
    if (!h && !r) return;
    updateProject(project.id, (p) => {
      let next: Project = { ...p };
      if (h) {
        next.handoff = h.content.trim();
        // A new handoff ticks finished steps and adds next steps.
        next.roadmap = mergeRoadmap(next, next.handoff).roadmap;
      }
      if (r) next.roadmap = parseRoadmapMd(r.content, next.roadmap);
      next = { ...next, log: [...p.log, logEntry(`Updated ${[h && HANDOFF_PATH, r && ROADMAP_PATH].filter(Boolean).join(" and ")} from ${agentName ?? "AI"} reply`, "handoff")] };
      if (next.github && (shas[HANDOFF_PATH] || shas[ROADMAP_PATH])) {
        next.github = {
          ...next.github,
          handoffSha: shas[HANDOFF_PATH] ?? next.github.handoffSha,
          roadmapSha: shas[ROADMAP_PATH] ?? next.github.roadmapSha,
          // Only mark as synced if what we committed is exactly what's now on the page
          syncedSig: h && r ? contentSig(next) : next.github.syncedSig,
          lastSyncedAt: Date.now(),
        };
      }
      return next;
    });
  }

  async function commit() {
    if (!project.github) return;
    setBusy(true);
    setError("");
    const msg = message.trim() || `${agentName ?? "AI"}: update ${chosen.length === 1 ? chosen[0].path : `${chosen.length} files`}`;
    try {
      const res = await commitFiles(project.github.repo, chosen, msg, review.expect);
      applyMemoryFiles(chosen, res.shas);
      updateProject(project.id, (p) => ({ ...p, log: [...p.log, logEntry(`Committed ${chosen.length} file${chosen.length === 1 ? "" : "s"}: ${msg}`, "note")] }));
      toast(`Committed ${chosen.length} file${chosen.length === 1 ? "" : "s"} to GitHub`);
      setReply("");
      setMessage("");
      setSkip(new Set());
      onCommitted?.();
    } catch (e) {
      setError((e as Error).message);
      review.reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Commit AI reply" className={compact ? "" : "card mt-6"}>
      {!compact && (
        <>
          <h2 className="font-display text-2xl font-semibold">Commit AI reply</h2>
          <p className="mt-1 max-w-2xl text-muted">
            Copy {agentName ? `${agentName}'s` : "the AI's"} whole reply and paste it here. Every FILE block in it gets committed to
            the repo together.
          </p>
        </>
      )}
      <textarea
        value={reply}
        onChange={(e) => {
          setReply(e.target.value);
          setSkip(new Set());
        }}
        placeholder={"FILE: src/app.tsx\n````\n…\n````"}
        aria-label={compact ? "Last AI reply" : "AI reply"}
        className="mt-4 min-h-36 w-full rounded-xl border border-line bg-surface p-3 font-mono text-xs focus:border-baton focus:outline-none"
      />

      {reply.trim() && !parsed.files.length && (
        <p className="mt-2 text-sm text-danger">
          No FILE blocks found. Ask the AI to &ldquo;give every changed file as a FILE block with four backticks&rdquo;.
        </p>
      )}
      {parsed.skipped.map((s) => (
        <p key={s} className="mt-2 text-sm text-danger">
          Skipped {s}
        </p>
      ))}

      {parsed.files.length > 0 && (
        <div className="mt-4 rounded-2xl border border-line bg-surface p-4">
          <ul className="space-y-1.5">
            {parsed.files.map((f) => (
              <li key={f.path}>
                <label className="flex cursor-pointer items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    checked={!skip.has(f.path)}
                    onChange={(e) =>
                      setSkip((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.delete(f.path);
                        else n.add(f.path);
                        return n;
                      })
                    }
                    className="h-4 w-4 accent-[var(--baton)]"
                  />
                  <span className="font-mono">{f.path}</span>
                  <span className="text-muted">{f.content.split("\n").length - 1} lines</span>
                </label>
              </li>
            ))}
          </ul>
          <CommitReview review={review} />
          <input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={`Commit message (default: ${agentName ?? "AI"}: update …)`}
            aria-label="Commit message"
            className="mt-4 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm focus:border-baton focus:outline-none"
          />
          {error && <p className="mt-2 text-sm text-danger">{error}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-4">
            {linked && user ? (
              <button
                type="button"
                onClick={commit}
                disabled={!canCommit}
                className="rounded-full bg-baton px-5 py-2.5 text-sm font-semibold text-baton-ink hover:opacity-90 disabled:opacity-40"
              >
                {busy ? "Committing…" : `Commit ${chosen.length} file${chosen.length === 1 ? "" : "s"} to GitHub`}
              </button>
            ) : !user ? (
              <button type="button" onClick={openConnectDialog} className="rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-paper">
                Connect GitHub to commit
              </button>
            ) : (
              <p className="text-sm text-muted">Link a repo above to commit these files.</p>
            )}
            {chosen.some((f) => f.path === HANDOFF_PATH || f.path === ROADMAP_PATH) && !(linked && user) && (
              <button
                type="button"
                onClick={() => {
                  applyMemoryFiles(chosen);
                  toast("Handoff and roadmap updated on this page");
                }}
                className="text-sm font-semibold text-baton hover:underline"
              >
                Just update the handoff here
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
