"use client";

import { useEffect, useRef, useState } from "react";
import { addFile, checkNewFile, removeArchived, removeFile, updateFileStore, useFileStore } from "@/lib/files";
import { readFiles, repoTree, useGitHub } from "@/lib/github-client";
import { download, roadmapMarkdown } from "@/lib/handoff";
import { groupPaths } from "@/lib/repo-files";
import { uid } from "@/lib/store";
import type { Project } from "@/lib/types";
import { copy } from "./CopyOpen";
import { toast } from "./Toaster";

type FolderId = "docs" | "mine" | "archive" | "repo";

const kb = (n: number) => (n < 1000 ? `${n} B` : `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)} KB`);
const when = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/**
 * Files, for you: the project's documents, files you add, and earlier versions of the handoff and roadmap.
 * Everything here stays in this browser. It is not pushed to GitHub, so no AI reads it from here.
 */
export function FilesTab({ project }: { project: Project }) {
  const store = useFileStore(project.id);
  const [open, setOpen] = useState<FolderId>("docs");
  const input = useRef<HTMLInputElement>(null);

  // The repo's files, read from GitHub (only when the project is linked and you're signed in).
  const { user } = useGitHub();
  const repo = project.github && user ? project.github.repo : undefined;
  const [tree, setTree] = useState<{ paths: string[]; truncated: boolean } | "loading" | { error: string }>("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!repo) return;
    let live = true;
    repoTree(repo)
      .then((t) => live && setTree(t))
      .catch((e: Error) => live && setTree({ error: e.message }));
    return () => {
      live = false;
    };
  }, [repo, attempt]);
  const repoCount = typeof tree === "object" && "paths" in tree ? tree.paths.length : 0;

  const docs = [
    ...(project.handoff.trim() ? [{ id: "handoff", name: "HANDOFF.md", content: project.handoff, meta: "Where it stands, for the next AI" }] : []),
    ...(project.roadmap.length ? [{ id: "roadmap", name: "ROADMAP.md", content: roadmapMarkdown(project), meta: `${project.roadmap.filter((r) => r.done).length} of ${project.roadmap.length} steps done` }] : []),
  ];

  async function add(list: FileList | File[]) {
    for (const f of Array.from(list)) {
      let content: string;
      try {
        content = await f.text();
      } catch {
        toast(`Couldn't read ${f.name}`);
        continue;
      }
      let reason: string | undefined;
      const saved = updateFileStore(project.id, (s) => {
        const c = checkNewFile(s, f.name, content);
        if (!c.ok) {
          reason = c.reason;
          return s;
        }
        return addFile(s, f.name, content, Date.now(), uid());
      });
      if (reason) toast(reason);
      else if (!saved) toast("This browser has no room left for files.");
    }
    setOpen("mine");
  }

  return (
    <section aria-labelledby="files" className="mt-6">
      <h2 id="files" className="font-display text-2xl font-semibold">
        Files
      </h2>
      <p className="mt-1 text-sm text-muted">My Files and Archives are yours alone: they stay in this browser and aren&apos;t sent to GitHub, so no AI reads them from here. GitHub repo shows what is in your repo.</p>

      <input ref={input} type="file" multiple aria-label="Choose files to add" className="sr-only" tabIndex={-1} onChange={(e) => e.target.files && add(e.target.files).then(() => (e.target.value = ""))} />

      <ul className={`mt-5 grid gap-6 sm:grid-cols-2 ${repo ? "lg:grid-cols-4" : "lg:grid-cols-3"}`} aria-label="Folders">
        <li>
          <Folder title="Project docs" count={docs.length} active={open === "docs"} onOpen={() => setOpen("docs")} glyph="→" tint="var(--baton)" />
        </li>
        <li>
          <Folder
            title="My Files"
            count={store.files.length}
            active={open === "mine"}
            onOpen={() => setOpen("mine")}
            tint="var(--lane)"
            action={{ label: "Add files", glyph: "+", run: () => input.current?.click() }}
            onDropFiles={add}
          />
        </li>
        <li>
          <Folder title="Archives" count={store.archive.length} active={open === "archive"} onOpen={() => setOpen("archive")} glyph="···" tint="var(--add)" />
        </li>
        {repo && (
          <li>
            <Folder
              title="GitHub repo"
              count={repoCount}
              sub={tree === "loading" ? "loading…" : "error" in (tree as object) ? "couldn't load" : undefined}
              active={open === "repo"}
              onOpen={() => setOpen("repo")}
              glyph="↗"
              tint="var(--muted)"
            />
          </li>
        )}
      </ul>

      <div className="card mt-6">
        {open === "docs" && (
          <FolderList title="Project docs" empty="Nothing yet. Save a handoff or add roadmap steps and they show up here.">
            {docs.map((d) => (
              <FileRow key={d.id} name={d.name} meta={d.meta} content={d.content} />
            ))}
          </FolderList>
        )}
        {open === "mine" && (
          <FolderList
            title="My Files"
            empty="No files yet. Drop text files on the folder above, or use the + button."
            actions={
              <button type="button" onClick={() => input.current?.click()} className="text-sm font-semibold text-baton hover:underline">
                Add files
              </button>
            }
          >
            {store.files.map((f) => (
              <FileRow
                key={f.id}
                name={f.name}
                meta={`${kb(f.content.length)} · added ${when(f.addedAt)}`}
                content={f.content}
                onDelete={() => updateFileStore(project.id, (s) => removeFile(s, f.id))}
              />
            ))}
          </FolderList>
        )}
        {open === "repo" && repo && (
          <RepoFiles
            repo={repo}
            tree={tree}
            retry={() => {
              setTree("loading");
              setAttempt((a) => a + 1);
            }}
          />
        )}
        {open === "archive" && (
          <FolderList title="Archives" empty="Earlier versions of the handoff and roadmap are kept here each time they change.">
            {[...store.archive].reverse().map((a) => (
              <FileRow
                key={a.id}
                name={a.name}
                meta={`replaced ${when(a.archivedAt)}`}
                downloadAs={a.name.replace(/(\.[^.]+)?$/, `-${new Date(a.archivedAt).toISOString().slice(0, 10)}$1`)}
                content={a.content}
                onDelete={() => updateFileStore(project.id, (s) => removeArchived(s, a.id))}
              />
            ))}
          </FolderList>
        )}
      </div>
    </section>
  );
}

function Folder({
  title,
  count,
  active,
  onOpen,
  tint,
  glyph,
  action,
  onDropFiles,
  sub,
}: {
  title: string;
  count: number;
  active: boolean;
  onOpen: () => void;
  tint: string;
  glyph?: string;
  action?: { label: string; glyph: string; run: () => void };
  onDropFiles?: (files: File[]) => void;
  /** Replaces "N items", e.g. while loading */
  sub?: string;
}) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={`group relative aspect-[34/25] w-full max-w-[22rem] transition-transform duration-200 hover:-translate-y-1 ${over ? "-translate-y-1" : ""}`}
      onDragOver={
        onDropFiles
          ? (e) => {
              e.preventDefault();
              setOver(true);
            }
          : undefined
      }
      onDragLeave={onDropFiles ? () => setOver(false) : undefined}
      onDrop={
        onDropFiles
          ? (e) => {
              e.preventDefault();
              setOver(false);
              onDropFiles(Array.from(e.dataTransfer.files));
            }
          : undefined
      }
    >
      {/* the back of the folder, with its tab */}
      <svg aria-hidden viewBox="0 0 340 250" className="absolute inset-0 h-full w-full" preserveAspectRatio="none">
        <path
          d="M24 32H126C140 32 148 28 156 20C168 8 175 0 190 0H316Q340 0 340 24V226Q340 250 316 250H24Q0 250 0 226V56Q0 32 24 32Z"
          fill="var(--tile)"
          stroke={active || over ? "var(--baton)" : "var(--line)"}
          strokeWidth={active || over ? 3 : 1.5}
        />
      </svg>
      {/* a sheet sticking out of the folder, when there is something inside */}
      {count > 0 && (
        <div
          aria-hidden
          className="absolute inset-x-[7%] top-[16%] h-[40%] rotate-[-1.5deg] rounded-2xl transition-transform duration-200 group-hover:-translate-y-2"
          style={{ background: `linear-gradient(120deg, color-mix(in srgb, ${tint} 55%, var(--surface)), color-mix(in srgb, ${tint} 15%, var(--surface)))` }}
        />
      )}
      {/* the front: frosted glass */}
      <div className="absolute inset-x-0 bottom-0 h-[62%] rounded-2xl border border-line bg-surface/75 shadow-[var(--shadow)] backdrop-blur-md">
        <div className="absolute bottom-4 left-5 right-20">
          <p className="font-display text-xl font-semibold leading-tight">{title}</p>
          <p className="font-mono text-xs text-muted">
            {sub ?? `${count} item${count === 1 ? "" : "s"}`}
          </p>
        </div>
        {action ? (
          <button
            type="button"
            aria-label={action.label}
            onClick={action.run}
            className="absolute bottom-4 right-4 z-10 grid h-12 w-12 place-items-center rounded-2xl bg-ink text-2xl leading-none text-surface shadow-md hover:opacity-90"
          >
            {action.glyph}
          </button>
        ) : (
          <span aria-hidden className="absolute bottom-4 right-4 grid h-12 w-12 place-items-center rounded-2xl border border-line bg-surface text-lg shadow-sm">
            {glyph}
          </span>
        )}
      </div>
      <button type="button" onClick={onOpen} aria-pressed={active} aria-label={`${title}, ${sub ?? `${count} item${count === 1 ? "" : "s"}`}`} className="absolute inset-0 z-[5] rounded-2xl" />
    </div>
  );
}

function FolderList({ title, empty, actions, children }: { title: string; empty: string; actions?: React.ReactNode; children: React.ReactNode }) {
  const rows = Array.isArray(children) ? children.length : children ? 1 : 0;
  return (
    <>
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="font-display text-xl font-semibold">{title}</h3>
        {actions}
      </div>
      {rows ? <ul className="mt-3 divide-y divide-line">{children}</ul> : <p className="mt-2 text-sm text-muted">{empty}</p>}
    </>
  );
}

function FileRow({ name, meta, content, downloadAs, onDelete }: { name: string; meta: string; content: string; downloadAs?: string; onDelete?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="min-w-0 break-words">
          <span className="font-semibold">{name}</span> <span className="text-sm text-muted">{meta}</span>
        </p>
        <div className="flex gap-4 text-sm font-semibold">
          <button type="button" aria-expanded={open} aria-label={`${open ? "Hide" : "View"} ${name}`} onClick={() => setOpen(!open)} className="text-baton hover:underline">
            {open ? "Hide" : "View"}
          </button>
          <button type="button" aria-label={`Copy ${name}`} onClick={() => copy(content)} className="text-muted hover:text-ink">
            Copy
          </button>
          <button type="button" aria-label={`Download ${name}`} onClick={() => download(downloadAs ?? name, content, "text/plain")} className="text-muted hover:text-ink">
            Download
          </button>
          {onDelete && (
            <button
              type="button"
              aria-label={`Delete ${name}`}
              onClick={() => {
                if (confirm(`Delete ${name}? It only exists in this browser.`)) onDelete();
              }}
              className="text-danger hover:underline"
            >
              Delete
            </button>
          )}
        </div>
      </div>
      {open && <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-paper p-3 text-xs leading-relaxed">{content}</pre>}
    </li>
  );
}

/** The repo's files from GitHub, grouped by folder, read on demand. */
function RepoFiles({ repo, tree, retry }: { repo: string; tree: "loading" | { paths: string[]; truncated: boolean } | { error: string }; retry: () => void }) {
  const [filter, setFilter] = useState("");
  const head = (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h3 className="font-display text-xl font-semibold">GitHub repo</h3>
      <a href={`https://github.com/${repo}`} target="_blank" rel="noreferrer" className="text-sm font-semibold text-baton hover:underline">
        Open {repo} on GitHub
      </a>
    </div>
  );
  if (tree === "loading") return <>{head}<p className="mt-2 text-sm text-muted">Loading the file list…</p></>;
  if ("error" in tree)
    return (
      <>
        {head}
        <p className="mt-2 text-sm text-danger">Couldn&apos;t load the repo&apos;s files: {tree.error}</p>
        <button type="button" onClick={retry} className="mt-2 text-sm font-semibold text-baton hover:underline">
          Try again
        </button>
      </>
    );
  const groups = groupPaths(tree.paths, filter);
  return (
    <>
      {head}
      <p className="mt-1 text-sm text-muted">Read from GitHub when you open them. Changes made there show up here.</p>
      <input
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder="Filter files"
        aria-label="Filter repo files"
        className="mt-3 w-full max-w-sm rounded-xl border border-line bg-surface px-3 py-2 text-sm focus:border-baton focus:outline-none"
      />
      {groups.length === 0 ? (
        <p className="mt-3 text-sm text-muted">{tree.paths.length ? "No file matches that." : "The repo has no files yet."}</p>
      ) : (
        <div className="mt-3 space-y-2">
          {groups.map((g) => (
            <details key={`${g.dir}|${filter}`} open={g.dir === "" || !!filter.trim() || groups.length === 1} className="rounded-xl border border-line bg-surface">
              <summary className="px-4 py-2.5 text-sm font-semibold">
                {g.dir === "" ? "Top level" : `${g.dir}/`} <span className="font-normal text-muted">{g.files.length}</span>
              </summary>
              <ul className="divide-y divide-line border-t border-line px-4">
                {g.files.map((f) => (
                  <RepoFileRow key={f.path} repo={repo} path={f.path} name={f.name} />
                ))}
              </ul>
            </details>
          ))}
        </div>
      )}
      {tree.truncated && <p className="mt-3 text-sm text-muted">Only the first files are listed. Open the repo on GitHub for the rest.</p>}
    </>
  );
}

function RepoFileRow({ repo, path, name }: { repo: string; path: string; name: string }) {
  const [state, setState] = useState<{ content: string } | { note: string } | "loading">();
  const [open, setOpen] = useState(false);

  async function load() {
    if (state && state !== "loading") return state;
    setState("loading");
    let next: { content: string } | { note: string };
    try {
      const f = (await readFiles(repo, [path])).files[path];
      next = !f ? { note: "This file is no longer on GitHub." } : f.tooLarge ? { note: "Too large to show here. Open it on GitHub." } : f.content.includes("\u0000") ? { note: "Not a text file. Open it on GitHub." } : { content: f.content };
    } catch (e) {
      next = { note: `Couldn't read it: ${(e as Error).message}` };
    }
    setState(next);
    return next;
  }
  const text = state && state !== "loading" && "content" in state ? state.content : undefined;

  return (
    <li className="py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="min-w-0 break-all text-sm font-semibold">{name}</p>
        <div className="flex gap-4 text-sm font-semibold">
          <button
            type="button"
            aria-expanded={open}
            aria-label={`${open ? "Hide" : "View"} ${path}`}
            onClick={async () => {
              if (!open) await load();
              setOpen(!open);
            }}
            className="text-baton hover:underline"
          >
            {open ? "Hide" : "View"}
          </button>
          <button
            type="button"
            aria-label={`Copy ${path}`}
            onClick={async () => {
              const r = await load();
              if ("content" in r) copy(r.content);
              else toast(r.note);
            }}
            className="text-muted hover:text-ink"
          >
            Copy
          </button>
          <button
            type="button"
            aria-label={`Download ${path}`}
            onClick={async () => {
              const r = await load();
              if ("content" in r) download(name, r.content, "text/plain");
              else toast(r.note);
            }}
            className="text-muted hover:text-ink"
          >
            Download
          </button>
          <a href={`https://github.com/${repo}/blob/HEAD/${path.split("/").map(encodeURIComponent).join("/")}`} target="_blank" rel="noreferrer" aria-label={`Open ${path} on GitHub`} className="text-muted hover:text-ink">
            GitHub
          </a>
        </div>
      </div>
      {open && state === "loading" && <p className="mt-2 text-sm text-muted">Loading…</p>}
      {open && state && state !== "loading" && "note" in state && <p className="mt-2 text-sm text-muted">{state.note}</p>}
      {open && text !== undefined && <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-paper p-3 text-xs leading-relaxed">{text}</pre>}
    </li>
  );
}
