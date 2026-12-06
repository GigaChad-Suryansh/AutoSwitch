"use client";

import Link from "next/link";
import { useRef } from "react";
import { getAgent } from "@/lib/agents";
import { importProjects, useHydrated, useProjects } from "@/lib/store";
import { parseBackup } from "@/lib/backup";
import { download } from "@/lib/handoff";
import { NewProjectLink } from "@/components/NewProjectLink";
import { OpenFromGitHub } from "@/components/OpenFromGitHub";
import { toast } from "@/components/Toaster";

function ago(t: number) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

export default function Home() {
  const projects = useProjects();
  const hydrated = useHydrated();
  const fileRef = useRef<HTMLInputElement>(null);

  async function onImport(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      let list = parseBackup(await f.text());
      const replaced = list.filter((p) => projects.some((x) => x.id === p.id)).map((p) => p.name);
      if (replaced.length && !confirm(`This replaces what's in this browser for: ${replaced.join(", ")}. Continue?`)) {
        e.target.value = "";
        return;
      }
      const repos = [...new Set(list.flatMap((p) => (p.github ? [p.github.repo] : [])))];
      if (repos.length && !confirm(`This backup links to these repos:\n\n${repos.join("\n")}\n\nOK links them with auto-sync off. Cancel imports without any link.`)) {
        list = list.map((p) => ({ ...p, github: undefined }));
      }
      importProjects(list);
      toast(`Imported ${list.length} project${list.length === 1 ? "" : "s"}`);
    } catch (err) {
      toast((err as Error).message);
    }
    e.target.value = "";
  }

  if (!hydrated) return null;

  if (!projects.length) {
    return (
      <section className="mx-auto max-w-2xl py-10">
        <h1 className="font-display text-5xl font-bold tracking-tight sm:text-6xl">
          Your AI hit its limit. Your project doesn&apos;t have to stop.
        </h1>
        <p className="mt-6 max-w-xl text-lg text-muted">
          Start a project with any AI. When its free limit runs out, autoswitch writes the handoff and opens the next
          AI with a prompt that picks up exactly where the last one stopped.
        </p>
        <ol className="mt-10 space-y-4">
          {[
            ["Start a project", "Name it, set the goal, and pick the first AI."],
            ["Build on its own website", "autoswitch opens it in a new tab with a kickoff prompt copied."],
            ["Switch when the limit hits", "Save the handoff, pick the next AI, paste, and keep going."],
          ].map(([t, d], i) => (
            <li key={t} className="flex gap-4">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface font-display font-bold">
                {i + 1}
              </span>
              <span>
                <span className="block font-semibold">{t}</span>
                <span className="text-muted">{d}</span>
              </span>
            </li>
          ))}
        </ol>
        <div className="mt-10 flex flex-wrap items-center gap-4">
          <NewProjectLink className="rounded-full bg-baton px-6 py-3 font-semibold text-baton-ink hover:opacity-90">
            Start your first project
          </NewProjectLink>
          <button type="button" onClick={() => fileRef.current?.click()} className="text-sm font-semibold text-muted hover:text-ink">
            Import a backup
          </button>
          <input ref={fileRef} type="file" accept="application/json" hidden onChange={onImport} />
        </div>
        <OpenFromGitHub />
      </section>
    );
  }

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-4xl font-bold">Projects</h1>
        <div className="flex gap-4 text-sm font-semibold text-muted">
          <button type="button" onClick={() => fileRef.current?.click()} className="hover:text-ink">
            Import backup
          </button>
          <button
            type="button"
            onClick={() => download("autoswitch-backup.json", JSON.stringify(projects, null, 2), "application/json")}
            className="hover:text-ink"
          >
            Download backup
          </button>
          <input ref={fileRef} type="file" accept="application/json" hidden onChange={onImport} />
        </div>
      </div>

      <OpenFromGitHub />

      <ul className="card mt-6 divide-y divide-line !py-1">
        {projects.map((p) => {
          const live = p.sessions.find((s) => !s.endedAt);
          const agent = live ? getAgent(live.agentId) : null;
          const done = p.roadmap.filter((r) => r.done).length;
          return (
            <li key={p.id}>
              <Link href={`/p/${p.id}`} className="group flex flex-wrap items-center gap-x-6 gap-y-2 py-5">
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-2xl font-semibold group-hover:text-baton">{p.name}</span>
                  {p.goal && <span className="mt-0.5 line-clamp-1 block text-muted">{p.goal}</span>}
                </span>
                <span className="flex items-center gap-2 text-sm">
                  {agent ? (
                    <>
                      <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: agent.color }} />
                      {agent.name}
                    </>
                  ) : (
                    <span className="text-muted">Paused</span>
                  )}
                </span>
                <span className="w-28 text-sm text-muted">
                  {p.roadmap.length ? `${done} of ${p.roadmap.length} steps` : "No roadmap yet"}
                </span>
                <span className="w-24 text-right text-sm text-muted">{ago(p.updatedAt)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
