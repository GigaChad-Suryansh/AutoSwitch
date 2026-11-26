import type { Project, RoadmapItem } from "./types";
import { uid } from "./store";

/** Splits a HANDOFF.md into { "done so far": "...", "next steps": "..." } by ## headings. */
export function parseSections(md: string): Record<string, string> {
  const out: Record<string, string> = {};
  let current = "";
  for (const line of md.split("\n")) {
    const h = line.match(/^#{2,3}\s+(.*)$/);
    if (h) {
      current = h[1].toLowerCase().replace(/\(.*?\)/g, "").trim();
      out[current] = "";
    } else if (current) {
      out[current] += line + "\n";
    }
  }
  return out;
}

function bullets(text = ""): string[] {
  return text
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s*)?/, "").trim())
    .filter((l, i, arr) => l && !l.startsWith("#") && arr.indexOf(l) === i);
}

function find(sections: Record<string, string>, ...names: string[]) {
  const key = Object.keys(sections).find((k) => names.some((n) => k.startsWith(n)));
  return key ? sections[key] : "";
}

/** Summary pulled from the handoff, for the project page. */
export function handoffSummary(md: string) {
  const s = parseSections(md);
  return {
    inProgress: bullets(find(s, "in progress", "current")),
    next: bullets(find(s, "next steps", "next")),
    issues: bullets(find(s, "known issues", "issues", "bugs")),
  };
}

/**
 * Merges a new handoff into the roadmap: items under "Done so far" get ticked,
 * items under "Next steps" are added if they're new.
 */
export function mergeRoadmap(p: Project, md: string): { roadmap: RoadmapItem[]; added: number; ticked: number } {
  const s = parseSections(md);
  const done = bullets(find(s, "done so far", "done", "completed"));
  const next = bullets(find(s, "next steps", "next"));
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  let ticked = 0;
  let added = 0;
  const roadmap = p.roadmap.map((r) => {
    if (!r.done && done.some((d) => norm(d).includes(norm(r.text)) || norm(r.text).includes(norm(d)))) {
      ticked++;
      return { ...r, done: true };
    }
    return r;
  });
  const known = new Set(roadmap.map((r) => norm(r.text)));
  for (const n of next) {
    if (!known.has(norm(n))) {
      roadmap.push({ id: uid(), text: n, done: false });
      known.add(norm(n));
      added++;
    }
  }
  return { roadmap, added, ticked };
}

export function download(filename: string, text: string, type = "text/markdown") {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function roadmapMarkdown(p: Project) {
  return `# ROADMAP — ${p.name}\n\n${p.roadmap.map((r) => `- [${r.done ? "x" : " "}] ${r.text}`).join("\n")}\n`;
}
