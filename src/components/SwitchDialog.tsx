"use client";

import { useEffect, useRef, useState } from "react";
import { AgentPicker } from "./AgentPicker";
import { copyAndOpen, PromptBox } from "./CopyOpen";
import { getAgent, AGENTS } from "@/lib/agents";
import { mergeRoadmap } from "@/lib/handoff";
import { handoffRequestPrompt, resumePrompt } from "@/lib/prompts";
import { logEntry, uid, updateProject } from "@/lib/store";
import type { Project } from "@/lib/types";
import { toast } from "./Toaster";

const REASONS = ["Limit reached", "Stuck or giving wrong answers", "Want a second opinion", "Other"];

export function SwitchDialog({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const live = project.sessions.find((s) => !s.endedAt);
  const current = live ? getAgent(live.agentId) : undefined;

  const [handoff, setHandoff] = useState("");
  const [nextId, setNextId] = useState(() => AGENTS.find((a) => a.id !== live?.agentId)!.id);
  const [reason, setReason] = useState(REASONS[0]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setHandoff("");
      setNextId(AGENTS.find((a) => a.id !== live?.agentId)!.id);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open, live?.agentId]);

  const next = getAgent(nextId);

  async function doSwitch() {
    const now = Date.now();
    const text = handoff.trim();
    let summary = "";
    let updated: Project = project;

    updateProject(project.id, (p) => {
      let roadmap = p.roadmap;
      const log = [...p.log];
      if (text) {
        const m = mergeRoadmap(p, text);
        roadmap = m.roadmap;
        summary = [m.ticked && `${m.ticked} step${m.ticked > 1 ? "s" : ""} ticked`, m.added && `${m.added} added`]
          .filter(Boolean)
          .join(", ");
        log.push(logEntry(`Saved handoff from ${current?.name ?? "previous AI"}`, "handoff"));
        if (summary) log.push(logEntry(`Roadmap updated: ${summary}`, "roadmap"));
      }
      log.push(
        logEntry(
          current ? `Switched ${current.name} → ${next.name} (${reason.toLowerCase()})` : `Resumed with ${next.name}`,
          "switch",
        ),
      );
      updated = {
        ...p,
        handoff: text || p.handoff,
        roadmap,
        log,
        sessions: [
          ...p.sessions.map((s) => (s.endedAt ? s : { ...s, endedAt: now, endReason: reason })),
          { id: uid(), agentId: next.id, startedAt: now },
        ],
      };
      return updated;
    });

    await copyAndOpen(resumePrompt(updated, next, current), next.url, next.name);
    if (summary) setTimeout(() => toast(`Roadmap: ${summary}`), 600);
    onClose();
  }

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-auto w-[min(42rem,calc(100vw-2rem))] rounded-3xl border border-line bg-surface p-0 text-ink backdrop:bg-ink/40"
    >
      <div className="max-h-[85dvh] overflow-y-auto p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <h2 className="font-display text-3xl font-extrabold">{current ? `Pass the baton from ${current.name}` : "Resume the project"}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-2xl leading-none text-muted hover:text-ink">
            ×
          </button>
        </div>

        <ol className="mt-6 space-y-8">
          {current && (
            <Step n={1} title={`Ask ${current.name} for the handoff`}>
              <p className="mb-3 text-sm text-muted">
                Paste this into {current.name} while you still have a message or two left.
              </p>
              <PromptBox text={handoffRequestPrompt(project)} label="Handoff request" />
            </Step>
          )}

          <Step n={current ? 2 : 1} title="Paste the handoff it wrote">
            <textarea
              value={handoff}
              onChange={(e) => setHandoff(e.target.value)}
              placeholder={
                project.handoff
                  ? "Leave empty to reuse the last saved handoff."
                  : "# HANDOFF\n## Project\n…"
              }
              className="min-h-40 w-full rounded-xl border border-line bg-paper p-3 font-mono text-xs focus:border-baton focus:outline-none"
            />
            <p className="mt-1.5 text-xs text-muted">Finished items get ticked on the roadmap and next steps get added.</p>
          </Step>

          <Step n={current ? 3 : 2} title="Pick the next AI">
            <AgentPicker value={nextId} onChange={setNextId} exclude={live?.agentId} />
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

        <div className="mt-8 flex flex-wrap items-center gap-4 border-t border-line pt-6">
          <button
            type="button"
            onClick={doSwitch}
            className="rounded-full bg-baton px-6 py-3 font-semibold text-baton-ink hover:opacity-90"
          >
            Switch to {next.name}
          </button>
          <span className="text-sm text-muted">Opens {next.name} with the resume prompt copied.</span>
        </div>
      </div>
    </dialog>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-4">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink font-display font-bold text-paper">
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="mb-3 pt-1 font-display text-lg font-bold">{title}</h3>
        {children}
      </div>
    </li>
  );
}
