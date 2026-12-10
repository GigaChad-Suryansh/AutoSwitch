"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { copy, copyAndOpen } from "@/components/CopyOpen";
import { FilesTab } from "@/components/FilesTab";
import { ProjectTree } from "@/components/ProjectTree";
import { SwitchDialog } from "@/components/SwitchDialog";
import { SwitchBar } from "@/components/SwitchBar";
import { useWorkMode } from "@/components/AgentSetup";
import { CommitReply } from "@/components/CommitReply";
import { RepoPanel } from "@/components/RepoPanel";
import { toast } from "@/components/Toaster";
import { getAgent, type Agent } from "@/lib/agents";
import { forgetFiles, trackHistory, updateFileStore } from "@/lib/files";
import { useRequireGitHub } from "@/lib/github-client";
import { savedChat } from "@/lib/chats";
import { shownSessions } from "@/lib/sessions";
import { download, handoffSummary, mergeRoadmap, roadmapMarkdown } from "@/lib/handoff";
import { kickoffPrompt, resumePrompt } from "@/lib/prompts";
import { deleteProject, logEntry, uid, updateProject, useHydrated, useProject } from "@/lib/store";
import type { Project } from "@/lib/types";

type Tab = "tree" | "details" | "files";
const TABS: { id: Tab; label: string }[] = [
  { id: "tree", label: "Tree" },
  { id: "details", label: "Roadmap & history" },
  { id: "files", label: "Files" },
];

export default function Page() {
  return (
    <Suspense>
      <ProjectPage />
    </Suspense>
  );
}

function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const project = useProject(id);
  const hydrated = useHydrated();
  useRequireGitHub(); // an expired sign-in sends you back to the home page to sign in again
  const params = useSearchParams();
  const started = params.get("started") === "1";
  const opened = params.get("opened") === "1";
  const [switching, setSwitching] = useState(false);
  const [tab, setTab] = useState<Tab>(params.get("tab") === "details" ? "details" : params.get("tab") === "files" ? "files" : "tree");

  // Keep earlier versions of the handoff and roadmap for the Files tab, whichever tab is open.
  useEffect(() => {
    if (!project) return;
    updateFileStore(project.id, (s) =>
      trackHistory(s, { handoff: project.handoff, roadmap: roadmapMarkdown(project), steps: project.roadmap.map((r) => r.text) }, Date.now(), uid),
    );
  }, [project]);

  function chooseTab(t: Tab) {
    setTab(t);
    const u = new URL(window.location.href);
    if (t === "tree") u.searchParams.delete("tab");
    else u.searchParams.set("tab", t);
    window.history.replaceState(null, "", u);
  }

  if (!hydrated) return null;
  if (!project) {
    return (
      <div className="py-16 text-center">
        <h1 className="font-display text-3xl font-bold">This project isn&apos;t in this browser</h1>
        <p className="mt-2 text-muted">On the home page, open it from GitHub or import a backup to bring it here.</p>
        <Link href="/" className="mt-6 inline-block font-semibold text-baton hover:underline">
          Go to projects
        </Link>
      </div>
    );
  }

  const live = project.sessions.find((s) => !s.endedAt);
  const agent = live ? getAgent(live.agentId) : undefined;

  return (
    <div>
      <header className="flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0 max-w-2xl">
          <h1 className="font-display text-4xl font-bold sm:text-5xl">{project.name}</h1>
          {project.goal && <p className="mt-3 text-lg text-muted">{project.goal}</p>}
          <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
            {project.stack && <span>{project.stack}</span>}
            {project.repoUrl && (
              <a href={project.repoUrl} target="_blank" rel="noreferrer" className="font-semibold text-baton hover:underline">
                Open repo on GitHub
              </a>
            )}
          </p>
        </div>
      </header>

      <div role="tablist" aria-label="Project views" className="mt-8 flex gap-1 border-b border-line">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            onClick={() => chooseTab(t.id)}
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold ${tab === t.id ? "border-baton text-baton" : "border-transparent text-muted hover:text-ink"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "tree" ? (
        <div role="tabpanel" id="panel-tree" aria-labelledby="tab-tree">
          {started && agent && shownSessions(project.sessions).length === 1 && <StartedBanner project={project} agent={agent} opened={opened} />}

          <ProjectTree name={project.name} sessions={project.sessions} />

          <section className="mt-6" aria-labelledby="relay">
            <h2 id="relay" className="sr-only">
              Switch AI
            </h2>
            {agent && <ReopenLink project={project} agent={agent} />}
            <SwitchBar project={project} onAdvanced={() => setSwitching(true)} />
          </section>

          <RepoPanel project={project} />

          <CommitReply project={project} agentName={agent?.name} />
        </div>
      ) : tab === "files" ? (
        <div role="tabpanel" id="panel-files" aria-labelledby="tab-files">
          <FilesTab project={project} />
        </div>
      ) : (
        <div role="tabpanel" id="panel-details" aria-labelledby="tab-details">
          <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1.15fr_1fr]">
            {/* Remount when a handoff first arrives (e.g. from the switch dialog) so it leaves edit mode. */}
            <HandoffPanel key={project.handoff ? "has-handoff" : "no-handoff"} project={project} />
            <RoadmapPanel project={project} />
          </div>

          <LogPanel project={project} />

          <DangerZone project={project} />
        </div>
      )}

      <SwitchDialog project={project} open={switching} onClose={() => setSwitching(false)} />
    </div>
  );
}

/** Kickoff prompt for a fresh project, resume prompt once it has history. */
function usePromptFor(project: Project, agent: Agent) {
  const mode = useWorkMode(agent, !!project.github);
  const fresh = shownSessions(project.sessions).length === 1 && !project.handoff;
  return {
    mode,
    fresh,
    prompt: () => (fresh ? kickoffPrompt(project, agent, mode) : resumePrompt(project, agent, mode)),
  };
}

function ReopenLink({ project, agent }: { project: Project; agent: Agent }) {
  const { prompt } = usePromptFor(project, agent);
  return (
    <p className="mt-3 text-sm text-muted">
      {agent.name} tab closed?{" "}
      <button type="button" onClick={() => copyAndOpen(prompt(), savedChat(project.sessions, agent) ?? agent.url, agent.name)} className="font-semibold text-baton hover:underline">
        Reopen {agent.name} with the prompt
      </button>
    </p>
  );
}

function StartedBanner({ project, agent, opened }: { project: Project; agent: Agent; opened: boolean }) {
  const { prompt, mode } = usePromptFor(project, agent);
  const after =
    mode === "push"
      ? project.github?.directPush
        ? `${agent.name} will push its work to ${project.github?.repo}. This page picks up HANDOFF.md and ROADMAP.md when you come back to it.`
        : `${agent.name} will push to the autoswitch branch of ${project.github?.repo}. Review and merge it here when you come back.`
      : mode === "read"
        ? `${agent.name} reads the repo itself. Paste its replies into Commit AI reply below to save files to GitHub.`
        : `When ${agent.name} replies with files, paste the reply into Commit AI reply below.`;
  return (
    <div className="mt-8 rounded-2xl border border-lane bg-lane-soft p-5">
      {opened ? (
        <>
          <p className="font-semibold">{agent.name} is open in a new tab and the kickoff prompt is on your clipboard.</p>
          <p className="mt-1 text-sm text-muted">
            Paste it there to begin. {after} Nothing opened?{" "}
            <button type="button" onClick={() => copyAndOpen(prompt(), agent.url, agent.name)} className="font-semibold text-baton hover:underline">
              Open {agent.name} again
            </button>
          </p>
        </>
      ) : (
        <>
          <p className="font-semibold">
            {project.github ? `Repo ${project.github.repo} is ready.` : "Project created."} Next, give {agent.name} the kickoff prompt.
          </p>
          <p className="mt-1 text-sm text-muted">{after}</p>
          <button
            type="button"
            onClick={() => copyAndOpen(prompt(), agent.url, agent.name)}
            className="mt-4 rounded-full bg-baton px-5 py-2.5 text-sm font-semibold text-baton-ink hover:opacity-90"
          >
            Copy kickoff prompt and open {agent.name}
          </button>
        </>
      )}
    </div>
  );
}

function HandoffPanel({ project }: { project: Project }) {
  const [editing, setEditing] = useState(!project.handoff);
  const [draft, setDraft] = useState(project.handoff);
  const s = handoffSummary(project.handoff);

  function save() {
    const text = draft.trim();
    updateProject(project.id, (p) => {
      const m = mergeRoadmap(p, text);
      const log = [...p.log, logEntry("Handoff updated", "handoff")];
      if (m.added || m.ticked) log.push(logEntry(`Roadmap updated: ${m.ticked} ticked, ${m.added} added`, "roadmap"));
      return { ...p, handoff: text, roadmap: m.roadmap, log };
    });
    setEditing(false);
    toast("Handoff saved");
  }

  return (
    <section aria-labelledby="where" className="card min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 id="where" className="font-display text-2xl font-semibold">
          Where it stands
        </h2>
        {project.handoff && !editing && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold">
            <button type="button" onClick={() => copy(project.handoff)} className="text-muted hover:text-ink">
              Copy
            </button>
            <button type="button" onClick={() => download("HANDOFF.md", project.handoff)} className="text-muted hover:text-ink">
              Download HANDOFF.md
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(project.handoff);
                setEditing(true);
              }}
              className="text-baton hover:underline"
            >
              Edit
            </button>
          </div>
        )}
      </div>

      {editing ? (
        <div className="mt-4">
          <p className="mb-2 text-sm text-muted">
            Paste the latest HANDOFF.md from your AI or your repo. It&apos;s what the next AI reads first.
          </p>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={"# HANDOFF\n## Project\n…\n## Done so far\n- …\n## Next steps\n1. …"}
            className="min-h-56 w-full rounded-xl border border-line bg-surface p-3 font-mono text-xs focus:border-baton focus:outline-none"
          />
          <div className="mt-3 flex gap-4">
            <button
              type="button"
              onClick={save}
              disabled={!draft.trim()}
              className="rounded-full bg-baton px-5 py-2 text-sm font-semibold text-baton-ink hover:opacity-90 disabled:opacity-40"
            >
              Save handoff
            </button>
            {project.handoff && (
              <button type="button" onClick={() => setEditing(false)} className="text-sm font-semibold text-muted hover:text-ink">
                Cancel
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-6">
          <Summary title="In progress" items={s.inProgress} empty="Nothing listed in progress." />
          <Summary title="Next up" items={s.next.slice(0, 5)} empty="No next steps in the handoff." ordered />
          {s.issues.length > 0 && <Summary title="Known issues" items={s.issues} empty="" />}
          <details className="rounded-xl border border-line bg-surface">
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Full handoff</summary>
            <pre className="overflow-auto whitespace-pre-wrap border-t border-line p-4 text-xs leading-relaxed">{project.handoff}</pre>
          </details>
        </div>
      )}
    </section>
  );
}

function Summary({ title, items, empty, ordered }: { title: string; items: string[]; empty: string; ordered?: boolean }) {
  const List = ordered ? "ol" : "ul";
  return (
    <div>
      <h3 className="font-display text-base font-semibold">{title}</h3>
      {items.length ? (
        <List className={`mt-2 space-y-1.5 pl-5 ${ordered ? "list-decimal" : "list-disc"} marker:text-muted`}>
          {items.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </List>
      ) : (
        <p className="mt-1 text-sm text-muted">{empty}</p>
      )}
    </div>
  );
}

function RoadmapPanel({ project }: { project: Project }) {
  const [text, setText] = useState("");
  const done = project.roadmap.filter((r) => r.done).length;
  const total = project.roadmap.length;

  function add(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    updateProject(project.id, (p) => ({ ...p, roadmap: [...p.roadmap, { id: uid(), text: t, done: false }] }));
    setText("");
  }

  function toggle(id: string) {
    updateProject(project.id, (p) => {
      const item = p.roadmap.find((r) => r.id === id)!;
      return {
        ...p,
        roadmap: p.roadmap.map((r) => (r.id === id ? { ...r, done: !r.done } : r)),
        log: item.done ? p.log : [...p.log, logEntry(`Finished: ${item.text}`, "roadmap")],
      };
    });
  }

  function remove(id: string) {
    updateProject(project.id, (p) => ({ ...p, roadmap: p.roadmap.filter((r) => r.id !== id) }));
  }

  return (
    <section aria-labelledby="roadmap" className="card min-w-0">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="roadmap" className="font-display text-2xl font-semibold">
          Roadmap
        </h2>
        {total > 0 && (
          <button type="button" onClick={() => download("ROADMAP.md", roadmapMarkdown(project))} className="text-sm font-semibold text-muted hover:text-ink">
            Download ROADMAP.md
          </button>
        )}
      </div>

      {total > 0 && (
        <div className="mt-4">
          <div className="h-2 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuenow={done} aria-valuemax={total} aria-label="Roadmap progress">
            <div className="h-full rounded-full bg-baton transition-[width]" style={{ width: `${(done / total) * 100}%` }} />
          </div>
          <p className="mt-1.5 text-sm text-muted">
            {done} of {total} steps done
          </p>
        </div>
      )}

      <ul className="mt-4 space-y-1">
        {project.roadmap.map((r) => (
          <li key={r.id} className="group flex items-start gap-3 rounded-lg px-1 py-1.5 hover:bg-surface">
            <input
              type="checkbox"
              checked={r.done}
              onChange={() => toggle(r.id)}
              className="mt-1 h-4 w-4 shrink-0 accent-[var(--baton)]"
              aria-label={r.text}
            />
            <span className={`flex-1 ${r.done ? "text-muted line-through" : ""}`}>{r.text}</span>
            <button
              type="button"
              onClick={() => remove(r.id)}
              aria-label={`Remove ${r.text}`}
              className="text-muted opacity-0 hover:text-danger focus:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      {!total && <p className="mt-3 text-sm text-muted">Add steps yourself, or save a handoff and its next steps land here.</p>}

      <form onSubmit={add} className="mt-3 flex gap-2">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Add a step"
          aria-label="New roadmap step"
          className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-2 text-sm focus:border-baton focus:outline-none"
        />
        <button type="submit" className="rounded-xl border border-line bg-surface px-4 text-sm font-semibold hover:border-muted">
          Add
        </button>
      </form>
    </section>
  );
}

function LogPanel({ project }: { project: Project }) {
  const [note, setNote] = useState("");
  const entries = [...project.log].reverse();

  function add(e: React.FormEvent) {
    e.preventDefault();
    if (!note.trim()) return;
    updateProject(project.id, (p) => ({ ...p, log: [...p.log, logEntry(note.trim(), "note")] }));
    setNote("");
  }

  return (
    <section aria-labelledby="log" className="card mt-6">
      <h2 id="log" className="font-display text-2xl font-semibold">
        What happened
      </h2>
      <form onSubmit={add} className="mt-4 flex max-w-xl gap-2">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Add a note, e.g. Deployed to Vercel"
          aria-label="New note"
          className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-2 text-sm focus:border-baton focus:outline-none"
        />
        <button type="submit" className="rounded-xl border border-line bg-surface px-4 text-sm font-semibold hover:border-muted">
          Add note
        </button>
      </form>
      <ol className="mt-6 border-l-2 border-line">
        {entries.map((l) => (
          <li key={l.id} className="relative pb-4 pl-5">
            <span
              aria-hidden
              className={`absolute -left-[5px] top-2 h-2 w-2 rounded-full ${l.kind === "switch" || l.kind === "start" ? "bg-lane" : "bg-line"}`}
            />
            <p className={l.kind === "switch" || l.kind === "start" ? "font-semibold" : ""}>{l.text}</p>
            <time className="text-xs text-muted" dateTime={new Date(l.at).toISOString()}>
              {new Date(l.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
            </time>
          </li>
        ))}
      </ol>
    </section>
  );
}

function DangerZone({ project }: { project: Project }) {
  const router = useRouter();
  return (
    <div className="mt-16 border-t border-line pt-6">
      <button
        type="button"
        onClick={() => {
          if (confirm(`Delete "${project.name}" from this browser? Your GitHub repo isn't touched.`)) {
            deleteProject(project.id);
            forgetFiles(project.id);
            router.push("/");
          }
        }}
        className="text-sm font-semibold text-danger hover:underline"
      >
        Delete project
      </button>
    </div>
  );
}
