"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AgentPicker } from "@/components/AgentPicker";
import { copyAndOpen } from "@/components/CopyOpen";
import { getAgent } from "@/lib/agents";
import { kickoffPrompt } from "@/lib/prompts";
import { addProject, logEntry, uid } from "@/lib/store";
import type { Project } from "@/lib/types";

const field =
  "mt-1.5 w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 placeholder:text-muted/70 focus:border-baton focus:outline-none";

export default function NewProject() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [stack, setStack] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [agentId, setAgentId] = useState("claude");
  const [error, setError] = useState("");

  async function start(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Give the project a name to start it.");
      return;
    }
    const agent = getAgent(agentId);
    const now = Date.now();
    const project: Project = {
      id: uid(),
      name: name.trim(),
      goal: goal.trim(),
      stack: stack.trim(),
      repoUrl: repoUrl.trim(),
      createdAt: now,
      updatedAt: now,
      sessions: [{ id: uid(), agentId, startedAt: now }],
      handoff: "",
      roadmap: [],
      log: [logEntry(`Started with ${agent.name}`, "start")],
    };
    addProject(project);
    await copyAndOpen(kickoffPrompt(project, agent), agent.url, agent.name);
    router.push(`/p/${project.id}?started=1`);
  }

  return (
    <form onSubmit={start} className="mx-auto max-w-2xl">
      <h1 className="font-display text-4xl font-extrabold">New project</h1>
      <p className="mt-2 text-muted">The more you write here, the less each AI has to guess.</p>

      <div className="mt-8 space-y-5">
        <label className="block">
          <span className="font-semibold">Project name</span>
          <input
            className={field}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError("");
            }}
            placeholder="e.g. Expense splitter for hostel friends"
            autoFocus
          />
          {error && <span className="mt-1.5 block text-sm text-danger">{error}</span>}
        </label>
        <label className="block">
          <span className="font-semibold">What are you building?</span>
          <textarea
            className={`${field} min-h-24`}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="Who it's for, the main features, anything it must or mustn't do."
          />
        </label>
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="block">
            <span className="font-semibold">Tech stack</span>
            <span className="text-sm text-muted"> (optional)</span>
            <input className={field} value={stack} onChange={(e) => setStack(e.target.value)} placeholder="React, Firebase" />
          </label>
          <label className="block">
            <span className="font-semibold">GitHub repo</span>
            <span className="text-sm text-muted"> (optional)</span>
            <input
              className={field}
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/you/repo"
              type="url"
            />
          </label>
        </div>
      </div>

      <fieldset className="mt-10">
        <legend className="font-semibold">Start with</legend>
        <p className="mb-3 text-sm text-muted">Its website opens in a new tab with the kickoff prompt copied.</p>
        <AgentPicker value={agentId} onChange={setAgentId} />
      </fieldset>

      <button type="submit" className="mt-10 w-full rounded-full bg-baton px-6 py-3.5 font-semibold text-baton-ink hover:opacity-90 sm:w-auto">
        Start with {getAgent(agentId).name}
      </button>
    </form>
  );
}
