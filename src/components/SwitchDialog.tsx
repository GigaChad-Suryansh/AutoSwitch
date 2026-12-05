"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AgentPicker } from "./AgentPicker";
import { AgentSetup, useWorkMode } from "./AgentSetup";
import { CommitReview, useCommitReview } from "./CommitReview";
import { copyAndOpen, PromptBox } from "./CopyOpen";
import { getAgent, AGENTS } from "@/lib/agents";
import { chatFields, savedChat } from "@/lib/chats";
import { parseFileBlocks } from "@/lib/fileblocks";
import { commitFiles, repoTree, useGitHub } from "@/lib/github-client";
import { mergeRoadmap } from "@/lib/handoff";
import { handoffRequestPrompt, resumePrompt, RETURNING_NOTE, type Tree } from "@/lib/prompts";
import { contentSig, HANDOFF_PATH, parseRoadmapMd, pullProject, ROADMAP_PATH } from "@/lib/sync";
import { logEntry, uid, updateProject, useProject } from "@/lib/store";
import type { Project } from "@/lib/types";

const REASONS = ["Limit reached", "Stuck or giving wrong answers", "Want a second opinion", "Other"];

export function SwitchDialog({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const live = project.sessions.find((s) => !s.endedAt);
  const current = live ? getAgent(live.agentId) : undefined;
  const { user } = useGitHub();
  const linked = !!project.github && !!user;

  const [reply, setReply] = useState("");
  const [nextId, setNextId] = useState(() => AGENTS.find((a) => a.id !== live?.agentId)!.id);
  const [reason, setReason] = useState(REASONS[0]);
  const [tree, setTree] = useState<Tree>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [checkMsg, setCheckMsg] = useState("");
  const [ready, setReady] = useState<{ prompt: string; agentId: string } | null>(null);

  const next = getAgent(nextId);
  const currentMode = useWorkMode(current ?? AGENTS[0], !!project.github);
  const nextMode = useWorkMode(next, !!project.github);
  const parsed = useMemo(() => parseFileBlocks(reply), [reply]);
  const fresh = useProject(project.id) ?? project;
  const review = useCommitReview(open && linked ? project.github!.repo : undefined, parsed.files);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setReply("");
      setError("");
      setCheckMsg("");
      setReady(null);
      setNextId(AGENTS.find((a) => a.id !== live?.agentId)!.id);
      d.showModal();
      if (project.github && user) repoTree(project.github.repo).then(setTree).catch(() => setTree(undefined));
    }
    if (!open && d.open) d.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function checkGitHub() {
    setCheckMsg("Checking…");
    try {
      const r = await pullProject(fresh, { force: true });
      setCheckMsg(
        r.kind === "updated"
          ? `Got the new ${[r.handoff && "HANDOFF.md", r.roadmap && "ROADMAP.md"].filter(Boolean).join(" and ")}.`
          : `No new HANDOFF.md on GitHub yet. Make sure ${current?.name} pushed it.`,
      );
    } catch (e) {
      setCheckMsg((e as Error).message);
    }
  }

  async function save() {
    setBusy(true);
    setError("");
    try {
      // 1. Commit the files from the pasted reply (code + HANDOFF.md / ROADMAP.md).
      let shas: Record<string, string> = {};
      if (parsed.files.length && linked) {
        shas = (await commitFiles(project.github!.repo, parsed.files, `${current?.name ?? "AI"}: handoff and latest files`, review.expect)).shas;
      }
      // A reply without FILE blocks that looks like a handoff is taken as HANDOFF.md.
      const handoffText =
        parsed.files.find((f) => f.path === HANDOFF_PATH)?.content.trim() ??
        (!parsed.files.length && /^#\s*HANDOFF|##\s*next steps/im.test(reply) ? reply.trim() : "");
      const roadmapText = parsed.files.find((f) => f.path === ROADMAP_PATH)?.content;

      const now = Date.now();
      let updated: Project = fresh;
      updateProject(project.id, (p) => {
        let roadmap = p.roadmap;
        const log = [...p.log];
        if (handoffText) {
          roadmap = mergeRoadmap({ ...p, roadmap }, handoffText).roadmap;
          log.push(logEntry(`Saved handoff from ${current?.name ?? "previous AI"}`, "handoff"));
        }
        if (roadmapText) roadmap = parseRoadmapMd(roadmapText, roadmap);
        if (parsed.files.length && linked) log.push(logEntry(`Committed ${parsed.files.length} file(s) from ${current?.name ?? "AI"}`, "note"));
        log.push(
          logEntry(current ? `Switched ${current.name} → ${next.name} (${reason.toLowerCase()})` : `Resumed with ${next.name}`, "switch"),
        );
        const base: Project = {
          ...p,
          handoff: handoffText || p.handoff,
          roadmap,
          log,
          sessions: [
            ...p.sessions.map((s) => (s.endedAt ? s : { ...s, endedAt: now, endReason: reason })),
            { id: uid(), agentId: next.id, startedAt: now, ...chatFields(p.sessions, next) },
          ],
        };
        if (base.github) {
          const committedBoth = !!shas[HANDOFF_PATH] && !!shas[ROADMAP_PATH];
          base.github = {
            ...base.github,
            handoffSha: shas[HANDOFF_PATH] ?? base.github.handoffSha,
            roadmapSha: shas[ROADMAP_PATH] ?? base.github.roadmapSha,
            syncedSig: committedBoth ? contentSig(base) : base.github.syncedSig,
            // Label the next auto-push only if this switch actually changed the handoff
            pendingMessage: handoffText && !committedBoth ? (current ? `Handoff: ${current.name} → ${next.name}` : `Resume with ${next.name}`) : base.github.pendingMessage,
          };
        }
        updated = base;
        return base;
      });

      const returning = savedChat(updated.sessions, next) ? RETURNING_NOTE : "";
      setReady({ prompt: returning + resumePrompt(updated, next, nextMode, current, tree), agentId: next.id });
    } catch (e) {
      setError((e as Error).message);
      review.reload();
    } finally {
      setBusy(false);
    }
  }

  const replyStepNeeded = !current || currentMode !== "push";

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-auto w-[min(44rem,calc(100vw-2rem))] rounded-3xl border border-line bg-surface p-0 text-ink backdrop:bg-ink/40"
    >
      <div className="max-h-[88dvh] overflow-y-auto p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <h2 className="font-display text-3xl font-bold">
            {ready ? `Ready for ${getAgent(ready.agentId).name}` : current ? `Pass the baton from ${current.name}` : "Resume the project"}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-2xl leading-none text-muted hover:text-ink">
            ×
          </button>
        </div>

        {ready ? (
          <div className="mt-6">
            <p className="text-muted">
              {nextMode === "paste"
                ? "This prompt carries the full handoff. Add the code of the files the next steps touch where it says so."
                : `This prompt is short: ${getAgent(ready.agentId).name} reads HANDOFF.md straight from GitHub.`}
            </p>
            <button
              type="button"
              onClick={async () => {
                const a = getAgent(ready.agentId);
                await copyAndOpen(ready.prompt, savedChat(fresh.sessions, a) ?? a.url, a.name);
                onClose();
              }}
              className="mt-5 rounded-full bg-baton px-6 py-3 font-semibold text-baton-ink hover:opacity-90"
            >
              Copy prompt and open {getAgent(ready.agentId).name}
            </button>
            <div className="mt-6">
              <PromptBox text={ready.prompt} label="Resume prompt" />
            </div>
          </div>
        ) : (
          <>
            <ol className="mt-6 space-y-8">
              {current && (
                <Step n={1} title={currentMode === "push" ? `Ask ${current.name} to push the handoff` : `Ask ${current.name} for the handoff`}>
                  <p className="mb-3 text-sm text-muted">
                    Send this to {current.name} while you still have a message or two left.
                  </p>
                  <PromptBox text={handoffRequestPrompt(project, currentMode)} label="Handoff request" />
                  {currentMode === "push" && (
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <button type="button" onClick={checkGitHub} className="rounded-full border border-line px-4 py-2 text-sm font-semibold hover:border-muted">
                        Check GitHub for the new handoff
                      </button>
                      {checkMsg && <span className="text-sm text-muted">{checkMsg}</span>}
                    </div>
                  )}
                </Step>
              )}

              {replyStepNeeded && (
                <Step n={current ? 2 : 1} title="Paste its reply">
                  <textarea
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    placeholder={project.handoff ? "Leave empty to reuse the last saved handoff." : "FILE: HANDOFF.md\n````\n# HANDOFF\n…\n````"}
                    aria-label="Reply with the handoff"
                    className="min-h-36 w-full rounded-xl border border-line bg-paper p-3 font-mono text-xs focus:border-baton focus:outline-none"
                  />
                  <p className="mt-1.5 text-xs text-muted">
                    {parsed.files.length
                      ? `Found ${parsed.files.map((f) => f.path).join(", ")}. ${linked ? "These get committed to GitHub when you continue." : "Connect GitHub to commit them; the handoff is still saved here."}`
                      : "Paste the whole reply. FILE blocks get committed, and HANDOFF.md updates this page."}
                  </p>
                  <CommitReview review={review} />
                  {parsed.skipped.map((s) => (
                    <p key={s} className="mt-1 text-xs text-danger">
                      Skipped {s}
                    </p>
                  ))}
                </Step>
              )}

              <Step n={(current ? 1 : 0) + (replyStepNeeded ? 1 : 0) + 1} title="Pick the next AI">
                <AgentPicker value={nextId} onChange={setNextId} exclude={live?.agentId} />
                <AgentSetup agent={next} hasRepo={!!project.github} />
                {current && (
                  <label className="mt-4 block text-sm">
                    <span className="font-medium">Why are you switching?</span>
                    <select
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      className="mt-1.5 block w-full rounded-xl border border-line bg-surface px-3 py-2.5 sm:w-auto"
                    >
                      {REASONS.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                )}
              </Step>
            </ol>

            {error && <p className="mt-6 text-sm text-danger">{error}</p>}
            <div className="mt-8 flex flex-wrap items-center gap-4 border-t border-line pt-6">
              <button
                type="button"
                onClick={save}
                disabled={busy || (review.needed && !review.ok)}
                className="rounded-full bg-baton px-6 py-3 font-semibold text-baton-ink hover:opacity-90 disabled:opacity-40"
              >
                {busy ? "Saving…" : `Switch to ${next.name}`}
              </button>
              <span className="text-sm text-muted">
                {parsed.files.length && linked ? "Commits the files, then gets the prompt ready." : "Saves the handoff, then gets the prompt ready."}
              </span>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-4">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink font-display font-bold text-paper">{n}</span>
      <div className="min-w-0 flex-1">
        <h3 className="mb-3 pt-1 font-display text-lg font-semibold">{title}</h3>
        {children}
      </div>
    </li>
  );
}

