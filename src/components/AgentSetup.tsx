"use client";

import { workMode, type Agent, type WorkMode } from "@/lib/agents";
import { setAgentConnected, useConnectedAgents } from "@/lib/store";

export function useWorkMode(agent: Agent, hasRepo: boolean): WorkMode {
  const connected = useConnectedAgents();
  return workMode(agent, connected.includes(agent.id), hasRepo);
}

const MODE_TEXT: Record<WorkMode, { title: string; body: (a: string) => string }> = {
  push: {
    title: "Works straight in your repo",
    body: (a) => `${a} reads HANDOFF.md and pushes its own commits to a branch called autoswitch. You review and merge them on the project page.`,
  },
  read: {
    title: "Reads your repo, you commit its replies",
    body: (a) => `${a} reads HANDOFF.md from GitHub, so its prompt stays short. Paste its replies into Commit AI reply to save files to the repo.`,
  },
  paste: {
    title: "Paste mode",
    body: (a) => `${a} gets the handoff and file list inside the prompt. Paste its replies into Commit AI reply to save files.`,
  },
};

/**
 * Shows how the chosen AI will work on the project, and the steps to connect
 * GitHub on that AI's own website.
 */
export function AgentSetup({ agent, hasRepo }: { agent: Agent; hasRepo: boolean }) {
  const connectedList = useConnectedAgents();
  const connected = connectedList.includes(agent.id);
  const mode = workMode(agent, connected, hasRepo);
  const gh = agent.github;
  const t = MODE_TEXT[mode];

  return (
    <div className="mt-4 rounded-2xl border border-line bg-surface p-5">
      <p className="font-semibold">{t.title}</p>
      <p className="mt-1 text-sm text-muted">{t.body(agent.name)}</p>

      {!hasRepo && gh.read && (
        <p className="mt-3 text-sm text-muted">Add a GitHub repo to the project to let {agent.name} read it directly.</p>
      )}

      {hasRepo && gh.read && (
        <div className="mt-4 border-t border-line pt-4">
          <p className="text-sm font-semibold">Connect GitHub in {agent.name}</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
            {gh.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          {gh.note && <p className="mt-2 text-xs text-muted">{gh.note}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={connected}
                onChange={(e) => setAgentConnected(agent.id, e.target.checked)}
                className="h-4 w-4 accent-[var(--baton)]"
              />
              I&apos;ve connected GitHub in {agent.name}
            </label>
            {gh.connectUrl && (
              <a href={gh.connectUrl} target="_blank" rel="noreferrer" className="text-sm font-semibold text-baton hover:underline">
                Open {agent.name} settings
              </a>
            )}
          </div>
        </div>
      )}

      {!gh.read && gh.note && <p className="mt-2 text-xs text-muted">{gh.note}</p>}
    </div>
  );
}
