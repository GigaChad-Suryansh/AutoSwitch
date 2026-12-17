"use client";

import { useCallback, useEffect, useState } from "react";
import { AGENTS, getAgent, openUrl, PREFILL_MAX, workMode, type Agent } from "@/lib/agents";
import { repoActivity, useGitHub, type Activity } from "@/lib/github-client";
import { shownSessions } from "@/lib/sessions";
import { projectBrain } from "@/lib/brain";
import { classifyTask, recommend, TASK_LABEL } from "@/lib/recommend";
import { checkHandoff } from "@/lib/verify";
import { chatFields, savedChat } from "@/lib/chats";
import { autoResumePrompt, RETURNING_NOTE, WORK_BRANCH } from "@/lib/prompts";
import { logEntry, uid, updateProject, useConnectedAgents } from "@/lib/store";
import type { Project } from "@/lib/types";
import { AgentPicker } from "./AgentPicker";
import { AgentSetup } from "./AgentSetup";
import { ChatLink } from "./ChatLink";
import { CommitReply } from "./CommitReply";
import { DirectPushWarning } from "./DirectPushWarning";
import { WorkStatus } from "./WorkStatus";
import { ProjectBrain } from "./ProjectBrain";
import { ReviewBranch, usePendingWork } from "./ReviewBranch";
import { SessionControls } from "./SessionControls";
import { toast } from "./Toaster";

// Cache of "what happened in the repo since the current AI started", per project,
// kept fresh in the background so a switch is one instant click.
const cache = new Map<string, Activity>();

function useActivity(project: Project, enabled: boolean) {
  const live = project.sessions.find((s) => !s.endedAt);
  const since = live?.startedAt ?? shownSessions(project.sessions).at(-1)?.startedAt ?? project.createdAt;
  const key = `${project.id}:${since}`;
  const [activity, setActivity] = useState<Activity | undefined>(() => cache.get(key));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const repo = project.github?.repo;

  const refresh = useCallback(async (force = false) => {
    if (!enabled || !repo) return;
    const cached = cache.get(key);
    if (!force && cached && Date.now() - cached.checkedAt < 2000) return; // just checked
    setLoading(true);
    try {
      const a = await repoActivity(repo, since);
      cache.set(key, a);
      setActivity(a);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [enabled, repo, key, since]);

  useEffect(() => {
    setActivity(cache.get(key));
    refresh();
    const onFocus = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    const t = setInterval(onFocus, 45_000);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      clearInterval(t);
    };
  }, [key, refresh]);

  return { activity, loading, error, refresh };
}

// Commits autoswitch made itself (repo setup, syncing HANDOFF/ROADMAP) aren't the AI's work.
const OWN = /\(autoswitch\)$|^Set up autoswitch|^Initial commit$/;
function aiOnly(a: Activity | undefined): Activity | undefined {
  if (!a) return a;
  const commits = a.commits.filter((c) => !OWN.test(c.message));
  const dropped = a.commits.length - commits.length;
  return { ...a, commits, totalCommits: Math.max(commits.length, a.totalCommits - dropped), handoffUpdated: commits.some((c) => c.files.includes("HANDOFF.md")) };
}

function time(t: number) {
  return new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/**
 * One click per AI: autoswitch reads what the last AI did from GitHub, writes the next AI's prompt,
 * copies it, and opens the next AI (with the prompt already in place where the site allows).
 */
export function SwitchBar({ project, onAdvanced }: { project: Project; onAdvanced: () => void }) {
  const { user } = useGitHub();
  const connectedAgents = useConnectedAgents();
  const linked = !!project.github && !!user;
  const { activity: raw, loading, error, refresh } = useActivity(project, linked);
  const activity = aiOnly(raw);
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupAgent, setSetupAgent] = useState("chatgpt");

  const live = project.sessions.find((s) => !s.endedAt);
  const current = live ? getAgent(live.agentId) : undefined;
  const choices = AGENTS.filter((a) => a.id !== current?.id);
  // Only judge the handoff once GitHub has been checked, and after some work has happened.
  const handoffIssues = linked && activity && (project.handoff || activity.totalCommits) ? checkHandoff(project.handoff, activity.commits, activity.tree, activity.checks) : [];
  // The AI picked while the current one's work wasn't on GitHub yet.
  const [heldId, setHeldId] = useState<string>();
  const pending = usePendingWork(linked ? project.github!.repo : undefined);
  const unmerged = pending.work?.ahead ?? 0;
  const nothingLanded = linked && !!current && activity?.totalCommits === 0 && !unmerged;
  // Switching now would leave the next AI without the latest work.
  const blocked = nothingLanded || unmerged > 0;
  const brain = projectBrain(project, {
    now: Date.now(),
    activity: linked ? activity : undefined,
    unmerged: linked ? unmerged : undefined,
    handoffIssues,
    reviewOn: !project.github?.directPush,
  });

  const task = classifyTask(brain.nextTask?.text);
  const ranked = recommend({
    task,
    agents: choices.map((a) => ({ id: a.id, mode: workMode(a, connectedAgents.includes(a.id), !!project.github) })),
    sessions: project.sessions,
    now: Date.now(),
  });
  const top = brain.nextTask ? ranked[0] : undefined;
  const limited = new Map(ranked.map((r) => [r.agentId, r.limitedHoursAgo]));

  function pick(next: Agent) {
    if (blocked && heldId !== next.id) setHeldId(next.id);
    else switchTo(next);
  }

  async function switchTo(next: Agent) {
    setHeldId(undefined);
    const chat = savedChat(project.sessions, next);
    const mode = workMode(next, connectedAgents.includes(next.id), !!project.github);
    let prompt = autoResumePrompt(
      project,
      next,
      mode,
      current,
      activity,
      activity?.tree,
      next.prefill && !chat ? PREFILL_MAX : undefined,
      unmerged ? [...handoffIssues, `${unmerged} commit(s) on the "${WORK_BRANCH}" branch are not merged into the default branch yet.`] : handoffIssues,
    );
    if (chat) prompt = RETURNING_NOTE + prompt;
    // A ?q= link would start a new conversation, so an earlier chat is opened as is and you paste.
    const { url, prefilled } = chat ? { url: chat, prefilled: false } : openUrl(next, prompt);

    // Copy first (the clipboard refuses writes once the new tab takes focus), then open.
    let copied = true;
    try {
      await navigator.clipboard.writeText(prompt);
    } catch {
      copied = false;
    }
    window.open(url, "_blank", "noopener,noreferrer");

    const now = Date.now();
    updateProject(project.id, (p) => {
      const log = [...p.log];
      if (current && activity) {
        log.push(
          logEntry(
            activity.totalCommits
              ? `${current.name} made ${activity.totalCommits} commit${activity.totalCommits === 1 ? "" : "s"}${activity.handoffUpdated ? " and updated HANDOFF.md" : ""}`
              : `${current.name} made no commits`,
            "note",
          ),
        );
      }
      log.push(logEntry(current ? `Switched ${current.name} → ${next.name}` : `Resumed with ${next.name}`, "switch"));
      return {
        ...p,
        log,
        sessions: [
          ...p.sessions.map((s) => (s.endedAt ? s : { ...s, endedAt: now, endReason: "Limit reached" })),
          { id: uid(), agentId: next.id, startedAt: now, ...chatFields(p.sessions, next) },
        ],
      };
    });

    toast(
      prefilled
        ? `Opened ${next.name} with the prompt${copied ? ". If the box is empty, paste (Ctrl+V)" : ""}`
        : copied
          ? `Prompt copied. Paste it into ${next.name} (Ctrl+V)`
          : `Opened ${next.name}. Copy the prompt from Reopen if needed`,
    );
  }

  // What autoswitch knows about the last AI's work, in one line.
  let status: React.ReactNode;
  if (!project.github) status = "No repo linked, so the prompt uses the last saved handoff.";
  else if (!user) status = "Connect GitHub so autoswitch can see what the last AI did.";
  else if (error) status = <span className="text-danger">{error}</span>;
  else if (!activity) status = "Checking GitHub…";
  else if (unmerged) status = "AI work is waiting for your review below.";
  else if (!current) status = "Ready to resume from the latest HANDOFF.md.";
  else if (activity.totalCommits === 0) {
    status =
      workMode(current, connectedAgents.includes(current.id), true) === "push"
        ? `${current.name} hasn't pushed anything since ${time(live!.startedAt)}. Ask it to push before you switch.`
        : `Nothing from ${current.name} reached GitHub since ${time(live!.startedAt)}. Commit its replies below first, or the next AI won't see that work.`;
  } else {
    status = `${current.name} made ${activity.totalCommits} commit${activity.totalCommits === 1 ? "" : "s"} since ${time(live!.startedAt)}${
      activity.handoffUpdated ? " and updated HANDOFF.md." : ". HANDOFF.md wasn't updated, so the next AI will update it first."
    }`;
  }

  return (
    <>
      <SessionControls project={project} commitDates={!linked ? [] : activity?.commits.map((c) => c.date)} />
      <section aria-labelledby="switch" className="card mt-8" onPointerEnter={() => refresh()}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="switch" className="font-display text-xl font-semibold">
            {current ? "Switch to" : "Resume with"}
          </h2>
          <p className="text-sm text-muted" aria-live="polite">
            {loading && activity ? "Updating… " : ""}
            {status}
          </p>
        </div>

        <ProjectBrain brain={brain} />

        {linked && activity?.checks && (activity.totalCommits > 0 || activity.checks.state !== "none") && (
          <WorkStatus landed={activity.totalCommits} checks={activity.checks} />
        )}

        {handoffIssues.length > 0 && (
          <div className="mt-4 rounded-2xl bg-lane-soft p-4 text-sm" aria-label="Handoff check" role="group">
            <p className="font-semibold">Handoff check</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              {handoffIssues.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
            <p className="mt-2 text-muted">The next AI is told to check this against the code.</p>
          </div>
        )}

        {linked && !project.github?.directPush && !!activity?.directPushes?.length && (
          <DirectPushWarning repo={project.github!.repo} commits={activity.directPushes} />
        )}

        {top && (
          <p className="mt-4 text-sm">
            <span className="font-semibold">
              Suggested for {TASK_LABEL[task]}: {getAgent(top.agentId).name}.
            </span>{" "}
            <span className="text-muted">{top.reasons.join(", ")}.</span>
          </p>
        )}

        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {choices.map((a) => {
            const mode = workMode(a, connectedAgents.includes(a.id), !!project.github);
            const hours = limited.get(a.id);
            const hint = savedChat(project.sessions, a) ? "Back to your chat, paste" : a.prefill ? "Opens with the prompt" : "Opens, you paste";
            const title = mode === "paste" && a.github.read ? `Connect GitHub in ${a.name} for a shorter prompt` : undefined;
            return (
              <button
                key={a.id}
                data-agent={a.id}
                type="button"
                onClick={() => pick(a)}
                title={title}
                className="group flex items-center gap-2.5 rounded-2xl bg-tile px-3.5 py-3 text-left hover:bg-tile-hover"
              >
                <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: a.color }} />
                <span className="min-w-0">
                  <span className="block font-semibold leading-tight group-hover:text-baton">
                    {a.name}
                    {top?.agentId === a.id && <span className="ml-1.5 rounded-full bg-baton px-1.5 py-0.5 align-middle text-[10px] font-semibold text-white">Suggested</span>}
                  </span>
                  <span className="block text-xs text-muted">{hint}</span>
                  {hours !== undefined && <span className="block text-xs text-muted">Left {hours} h ago, may be limited</span>}
                </span>
              </button>
            );
          })}
        </div>

        {pending.work && (
          <ReviewBranch
            repo={project.github!.repo}
            work={pending.work}
            onMerged={() => {
              pending.refresh();
              refresh(true);
            }}
          />
        )}
        {pending.error && <p className="mt-3 text-sm text-danger">Couldn&apos;t check the review branch: {pending.error}</p>}

        {heldId && unmerged > 0 && (
          <div role="alert" className="mt-4 rounded-2xl border border-lane bg-lane-soft p-4">
            <p className="font-semibold">Review and merge the waiting work first, or {getAgent(heldId).name} may not see it.</p>
            <div className="mt-3 flex flex-wrap gap-4 text-sm font-semibold">
              <button type="button" onClick={() => switchTo(getAgent(heldId))} className="text-danger hover:underline">
                Switch to {getAgent(heldId).name} without merging
              </button>
              <button type="button" onClick={() => setHeldId(undefined)} className="text-muted hover:text-ink">
                Cancel
              </button>
            </div>
          </div>
        )}
        {heldId && nothingLanded && (
          <div role="alert" className="mt-4 rounded-2xl border border-lane bg-lane-soft p-4">
            <p className="font-semibold">
              Nothing from {current!.name} has reached GitHub, so {getAgent(heldId).name} won&apos;t see its latest work.
            </p>
            <p className="mt-1 text-sm text-muted">
              {workMode(current!, connectedAgents.includes(current!.id), true) === "push"
                ? `Ask ${current!.name} to push, or paste its reply below.`
                : `${current!.name} can't push from here. Paste its reply with the changed files below.`}{" "}
              No messages left? Copy its earlier replies that contain files.
            </p>
            <CommitReply project={project} agentName={current!.name} compact onCommitted={() => refresh(true)} />
            <div className="mt-4 flex flex-wrap gap-4 text-sm font-semibold">
              <button type="button" onClick={() => switchTo(getAgent(heldId))} className="text-danger hover:underline">
                Switch to {getAgent(heldId).name} without it
              </button>
              <button type="button" onClick={() => refresh(true)} className="text-baton hover:underline">
                Check GitHub again
              </button>
              <button type="button" onClick={() => setHeldId(undefined)} className="text-muted hover:text-ink">
                Cancel
              </button>
            </div>
          </div>
        )}
        {heldId && !blocked && activity && (
          <p role="status" className="mt-4 text-sm font-semibold">
            {current?.name}&apos;s work is on GitHub. Click {getAgent(heldId).name} to switch.
          </p>
        )}

        {current && live && <ChatLink key={live.id} project={project} agent={current} sessionId={live.id} />}

        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <button type="button" onClick={() => setSetupOpen((o) => !o)} aria-expanded={setupOpen} className="font-semibold text-muted hover:text-ink">
            Connect GitHub inside an AI
          </button>
          {current && (
            <button type="button" onClick={onAdvanced} className="font-semibold text-muted hover:text-ink">
              Ask {current.name} for a handoff first
            </button>
          )}
        </div>

        {setupOpen && (
          <div className="mt-4 border-t border-line pt-4">
            <p className="mb-3 text-sm text-muted">
              AIs connected to GitHub get a short prompt and read the project straight from your repo.
            </p>
            <AgentPicker value={setupAgent} onChange={setSetupAgent} />
            <AgentSetup agent={getAgent(setupAgent)} hasRepo={!!project.github} />
          </div>
        )}
      </section>
    </>
  );
}
