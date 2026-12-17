import { checkClaims, type Checks } from "./ci";
import { parseSections } from "./handoff";

// Checks HANDOFF.md against what's actually in the repo, so the next AI isn't misled.

type Commit = { files: string[] };
type Tree = { paths: string[]; truncated: boolean };

const MEMORY = (path: string) => path === "HANDOFF.md" || path === "ROADMAP.md" || path.startsWith(".autoswitch/");

/** File paths listed under "Key files". */
function keyFiles(handoff: string) {
  const section = Object.entries(parseSections(handoff)).find(([title]) => title.startsWith("key files"))?.[1] ?? "";
  return section
    .split("\n")
    .map((l) => l.match(/^\s*[-*+]\s+[`*]*([A-Za-z0-9_.\-/[\]()]+)[`*]*(?=\s*(?::|—|–|\s-\s|\(|$))/)?.[1])
    .filter((p): p is string => !!p && /\.[A-Za-z0-9]+$|\/$/.test(p))
    .map((p) => p.replace(/^\.\//, ""));
}

const SKIPPED = /(^|\/)(node_modules|\.git|\.autoswitch|\.next|dist|build|out|coverage|\.venv|__pycache__)(\/|$)|(^|\/)\.env/;
const PLAIN_EXT = /\.(json|md|toml|ya?ml|py|rs|go|tsx?|css|html|mjs|sh)$/i;

/** `path/like/this.ext` written in backticks anywhere in the notes. Bare names (README.md) only for plain file types. */
function mentionedFiles(handoff: string) {
  const out = new Set<string>();
  for (const m of handoff.matchAll(/`([A-Za-z0-9_.\-/[\]()]+\.[A-Za-z0-9]{1,5})`/g)) {
    const p = m[1].replace(/^\.\//, "");
    const ext = p.split(".").pop() ?? "";
    if (/^\d+$/.test(ext) || SKIPPED.test(p) || p.startsWith("/") || p.includes("..")) continue;
    if (p.includes("/") || PLAIN_EXT.test(p)) out.add(p);
  }
  return [...out];
}

/**
 * `commits` are newest first. Returns plain-language problems; empty means nothing stood out.
 * Compares the notes with the commits, the file list, and the latest checks (a commit landing is not proof it works).
 */
export function checkHandoff(handoff: string, commits: Commit[], tree?: Tree, checks?: Checks): string[] {
  if (!handoff.trim()) return ["There is no HANDOFF.md yet.", ...checkClaims("", checks)];
  const issues: string[] = [];

  if (!Object.keys(parseSections(handoff)).some((t) => t.startsWith("next"))) {
    issues.push('HANDOFF.md has no "Next steps" section.');
  }

  const updated = commits.findIndex((c) => c.files.includes("HANDOFF.md"));
  const newer = (updated === -1 ? commits : commits.slice(0, updated)).filter((c) => c.files.some((f) => !MEMORY(f))).length;
  if (newer) issues.push(`${newer} commit${newer === 1 ? "" : "s"} changed files without updating HANDOFF.md afterwards.`);

  if (tree?.paths.length && !tree.truncated) {
    const missing = keyFiles(handoff).filter((k) => !tree.paths.some((p) => (k.endsWith("/") ? p.startsWith(k) : p === k || p.endsWith(`/${k}`))));
    if (missing.length) issues.push(`Listed under "Key files" but not in the repo: ${missing.slice(0, 5).join(", ")}.`);

    const listed = new Set(keyFiles(handoff));
    const gone = mentionedFiles(handoff).filter(
      (k) => !listed.has(k) && !tree.paths.some((p) => p === k || p.endsWith(`/${k}`) || (k.endsWith("/") && p.startsWith(k))),
    );
    if (gone.length) issues.push(`HANDOFF.md mentions files that aren't in the repo: ${gone.slice(0, 5).join(", ")}.`);
  }

  issues.push(...checkClaims(handoff, checks));
  return issues;
}
