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

/** `commits` are newest first. Returns plain-language problems; empty means nothing stood out. */
export function checkHandoff(handoff: string, commits: Commit[], tree?: Tree): string[] {
  if (!handoff.trim()) return ["There is no HANDOFF.md yet."];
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
  }
  return issues;
}
