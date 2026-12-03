"use client";

import { getAgent } from "@/lib/agents";
import { lastActive, pauseSession, shownSessions, undoSwitch } from "@/lib/sessions";
import { updateProject } from "@/lib/store";
import type { Project } from "@/lib/types";
import { toast } from "./Toaster";

const when = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Undo a mistaken switch, or stop the clock on the current AI. */
export function SessionControls({ project, commitDates }: { project: Project; commitDates?: string[] }) {
  const shown = shownSessions(project.sessions);
  const live = shown.find((s) => !s.endedAt);
  if (!live) return null;
  const agent = getAgent(live.agentId);
  const prev = shown.at(-1)?.id === live.id ? shown.at(-2) : undefined;
  // commitDates is undefined while GitHub is still being checked; don't guess before then.
  const idleSince = commitDates && lastActive(project, live, commitDates);
  const idle = idleSince !== undefined && Date.now() - idleSince > 60 * 60 * 1000;

  function undo() {
    const back = prev!.endReason === "Paused" ? "stay paused" : `go back to ${getAgent(prev!.agentId).name}`;
    if (!confirm(`Undo the switch to ${agent.name} and ${back}? Anything already committed to the repo stays there.`)) return;
    updateProject(project.id, undoSwitch);
    toast("Switch undone");
  }

  function pause(at: number) {
    updateProject(project.id, (p) => pauseSession(p, at));
    toast(`Paused. Pick an AI under Resume with when you're back`);
  }

  const style = "rounded-full border border-line bg-surface px-4 py-2 text-sm font-semibold hover:border-muted";
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {prev && (
        <button type="button" onClick={undo} className={style}>
          Undo switch to {agent.name}
        </button>
      )}
      <button type="button" onClick={() => pause(Date.now())} className={style}>
        Pause timer
      </button>
      {idle && (
        <button type="button" onClick={() => pause(idleSince)} className={style}>
          {idleSince === live.startedAt ? "Pause, counting no time" : `Pause as of last activity (${when(idleSince)})`}
        </button>
      )}
    </div>
  );
}
