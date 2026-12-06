"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AgentPicker } from "@/components/AgentPicker";
import { AgentSetup } from "@/components/AgentSetup";
import { copyAndOpen } from "@/components/CopyOpen";
import { GitHubMark, openConnectDialog, openSignInThen } from "@/components/GitHubConnect";
import { getAgent, workMode } from "@/lib/agents";
import { createRepo, listRepos, parseRepo, slugify, useRequireGitHub, type RepoSummary } from "@/lib/github-client";
import { kickoffPrompt } from "@/lib/prompts";
import { addProject, logEntry, readConnectedAgents, uid } from "@/lib/store";
import { findSecrets } from "@/lib/secrets";
import { contentSig, repoSeedFiles, ROADMAP_PATH } from "@/lib/sync";
import type { Project } from "@/lib/types";

const field =
  "mt-1.5 w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 placeholder:text-muted/70 focus:border-baton focus:outline-none";

type RepoChoice = "create" | "existing" | "none";

export default function NewProject() {
  const router = useRouter();
  const { loaded, user } = useRequireGitHub();
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [stack, setStack] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [choice, setChoice] = useState<RepoChoice>("create");
  const [repoName, setRepoName] = useState("");
  const [repoNameTouched, setRepoNameTouched] = useState(false);
  const [priv, setPriv] = useState(false);
  const [repos, setRepos] = useState<RepoSummary[] | null>(null);
  const [pick, setPick] = useState("");
  const [agentId, setAgentId] = useState("claude");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    listRepos()
      .then((r) => {
        setRepos(r);
        setPick((p) => p || r[0]?.fullName || "");
      })
      .catch(() => setRepos([]));
  }, [user]);

  const effectiveRepoName = repoNameTouched ? repoName : slugify(name);
  const willHaveRepo = user ? choice !== "none" : !!parseRepo(repoUrl);
  const agent = getAgent(agentId);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      openSignInThen("/new");
      return;
    }
    if (!name.trim()) {
      setError("Give the project a name to start it.");
      return;
    }
    if (findSecrets(`${goal}\n${stack}`).length) {
      setError("The description looks like it contains a password or key. Remove it: it goes into your repo and prompts.");
      return;
    }
    setBusy(true);
    setError("");
    const now = Date.now();
    const base: Project = {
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

    try {
      let project = base;
      if (user && choice === "create") {
        const r = await createRepo({ name: effectiveRepoName, description: base.goal, private: priv, files: repoSeedFiles(base) });
        project = {
          ...base,
          // Start the AI's session after the repo exists, so setup commits don't count as its work.
          sessions: [{ ...base.sessions[0], startedAt: Date.now() }],
          repoUrl: r.url,
          github: { repo: r.fullName, autoSync: true, roadmapSha: r.shas[ROADMAP_PATH], syncedSig: contentSig(base), lastSyncedAt: Date.now() },
          log: [...base.log, logEntry(`Created GitHub repo ${r.fullName}`, "note")],
        };
      } else if (user && choice === "existing" && pick) {
        project = { ...base, repoUrl: `https://github.com/${pick}`, github: { repo: pick, autoSync: true } };
      }
      addProject(project);

      if (project.github) {
        // Creating the repo took a moment, so let the project page open the AI on a fresh click.
        router.push(`/p/${project.id}?started=1`);
      } else {
        const mode = workMode(agent, readConnectedAgents().includes(agent.id), false);
        await copyAndOpen(kickoffPrompt(project, agent, mode), agent.url, agent.name);
        router.push(`/p/${project.id}?started=1&opened=1`);
      }
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const radio = (value: RepoChoice, label: string) => (
    <label className={`flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold ${choice === value ? "border-baton bg-surface ring-2 ring-baton" : "border-line bg-surface"}`}>
      <input type="radio" name="repo" value={value} checked={choice === value} onChange={() => setChoice(value)} className="sr-only" />
      {label}
    </label>
  );

  return (
    <form onSubmit={start} className="mx-auto max-w-2xl">
      <h1 className="font-display text-4xl font-bold">New project</h1>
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
        <label className="block">
          <span className="font-semibold">Tech stack</span>
          <span className="text-sm text-muted"> (optional)</span>
          <input className={field} value={stack} onChange={(e) => setStack(e.target.value)} placeholder="React, Firebase" />
        </label>
      </div>

      <fieldset className="mt-10">
        <legend className="font-semibold">GitHub repo</legend>
        <p className="mb-3 text-sm text-muted">The repo is the project&apos;s memory. Every AI reads HANDOFF.md from it.</p>
        {!loaded ? null : user ? (
          <>
            <div className="flex flex-wrap gap-2">
              {radio("create", "Create a new repo")}
              {radio("existing", "Use one of my repos")}
              {radio("none", "No repo")}
            </div>
            {choice === "create" && (
              <div className="mt-4 flex flex-wrap items-end gap-3">
                <label className="block min-w-56 flex-1">
                  <span className="text-sm font-semibold">Repo name</span>
                  <input
                    className={`${field} font-mono text-sm`}
                    value={effectiveRepoName}
                    onChange={(e) => {
                      setRepoName(e.target.value);
                      setRepoNameTouched(true);
                    }}
                  />
                </label>
                <label className="flex items-center gap-2 pb-3 text-sm">
                  <input type="checkbox" checked={priv} onChange={(e) => setPriv(e.target.checked)} className="h-4 w-4 accent-[var(--baton)]" />
                  Private
                </label>
              </div>
            )}
            {choice === "existing" && (
              <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Repo" className={`${field} sm:w-96`}>
                {!repos && <option>Loading your repos…</option>}
                {repos?.map((r) => (
                  <option key={r.fullName} value={r.fullName}>
                    {r.fullName}
                    {r.private ? " (private)" : ""}
                  </option>
                ))}
              </select>
            )}
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={openConnectDialog}
              className="flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-paper hover:opacity-90"
            >
              <GitHubMark /> Connect GitHub to create the repo here
            </button>
            <label className="mt-4 block">
              <span className="text-sm text-muted">Or paste an existing repo link</span>
              <input className={field} value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} placeholder="https://github.com/you/repo" type="url" />
            </label>
          </>
        )}
      </fieldset>

      <fieldset className="mt-10">
        <legend className="font-semibold">Start with</legend>
        <p className="mb-3 text-sm text-muted">Its website opens in a new tab with the kickoff prompt copied.</p>
        <AgentPicker value={agentId} onChange={setAgentId} />
        <AgentSetup agent={agent} hasRepo={willHaveRepo} />
      </fieldset>

      {error && <p className="mt-6 text-sm text-danger">{error}</p>}
      <button
        type="submit"
        disabled={busy}
        className="mt-8 w-full rounded-full bg-baton px-6 py-3.5 font-semibold text-baton-ink hover:opacity-90 disabled:opacity-50 sm:w-auto"
      >
        {busy ? "Creating repo…" : user && choice === "create" ? `Create repo and start with ${agent.name}` : `Start with ${agent.name}`}
      </button>
    </form>
  );
}
