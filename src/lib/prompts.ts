import type { Agent, WorkMode } from "./agents";
import type { Project } from "./types";

// Three ways an AI can work on a project:
//  push  – connected to GitHub and can commit itself (e.g. Grok)
//  read  – connected to GitHub, can read the repo but not push (Claude, ChatGPT, Gemini)
//  paste – no GitHub access; everything goes in the prompt
// Read and paste AIs reply with FILE blocks that autoswitch commits in one click.

const HANDOFF_FORMAT = `# HANDOFF
## Project
One paragraph: what we're building, tech stack, key constraints.

## Done so far
- Finished work, with file names

## In progress
- What you were doing right now, and exactly where you stopped

## Next steps
1. Concrete tasks, in order

## Decisions made (don't change these)
- Choices we settled, and why

## Known issues
- Bugs, errors, things that don't work yet

## Key files
- path/to/file: what it does`;

const FILE_FORMAT = `Give every file you create or change as a FILE block, with its full contents (never "rest unchanged"):

FILE: path/to/file.ext
\`\`\`\`
full file contents
\`\`\`\`

Use four backticks around each file, exactly as above.`;

export type Tree = { paths: string[]; truncated: boolean };

function repoUrl(p: Project) {
  return p.github ? `https://github.com/${p.github.repo}` : p.repoUrl;
}

function projectBlock(p: Project) {
  return [
    `Project name: ${p.name}`,
    `Goal: ${p.goal || "(not written yet)"}`,
    p.stack ? `Tech stack: ${p.stack}` : null,
    repoUrl(p) ? `GitHub repo: ${repoUrl(p)}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

function treeBlock(tree?: Tree) {
  if (!tree?.paths.length) return "";
  return `\nFiles in the repo right now:\n${tree.paths.map((x) => `- ${x}`).join("\n")}${tree.truncated ? "\n- (more files not shown)" : ""}\n`;
}

function roadmapBlock(p: Project) {
  if (!p.roadmap.length) return "";
  const lines = p.roadmap.map((r) => `- [${r.done ? "x" : " "}] ${r.text}`).join("\n");
  return `\nCurrent roadmap:\n${lines}\n`;
}

function memoryFiles(mode: WorkMode) {
  return mode === "push"
    ? `Keep HANDOFF.md (where the project stands, format below) and ROADMAP.md (a "- [ ]" checklist, ticked as we finish) up to date, and commit them together with the code they describe.`
    : `Keep HANDOFF.md (where the project stands, format below) and ROADMAP.md (a "- [ ]" checklist, ticked as we finish) up to date. Whenever they change, include them as FILE blocks too.`;
}

function workRules(mode: WorkMode, repo: string) {
  if (mode === "push") {
    return `You're connected to GitHub with write access. Work directly in ${repo}:
- After each step, commit and push your changes to the default branch with a clear commit message. Don't just reply with code.
- ${memoryFiles(mode)}`;
  }
  return `${mode === "read" ? `You can read ${repo} through your GitHub connection, but you can't push. ` : ""}I commit your files with autoswitch, so:
- ${FILE_FORMAT.replace(/\n/g, "\n  ")}
- ${memoryFiles(mode)}`;
}

/** First message for the very first AI on a new project. */
export function kickoffPrompt(p: Project, agent: Agent, mode: WorkMode) {
  const repo = repoUrl(p) || "the repo";
  return `You are ${agent.name}, and you're the first AI working on a new project. Other AIs will take over when my usage limit runs out, so the project's memory lives in the GitHub repo, not in this chat.

${projectBlock(p)}
${roadmapBlock(p)}
How we work:
1. Start by proposing a short roadmap (5–10 steps) and the folder structure. Wait for my "go".
2. Work in small steps.
${workRules(mode, repo)}

HANDOFF.md format:
${HANDOFF_FORMAT}

Begin with step 1.`;
}

/** Sent to the current AI just before its limit runs out. */
export function handoffRequestPrompt(p: Project, mode: WorkMode) {
  if (mode === "push") {
    return `My usage limit is about to run out and another AI will continue "${p.name}". Update HANDOFF.md and ROADMAP.md so it can resume without asking me anything, then commit and push them to the repo now.

HANDOFF.md format:
${HANDOFF_FORMAT}`;
  }
  return `My usage limit is about to run out and another AI will continue "${p.name}". Write the handoff now, so it can resume without asking me anything.

If any changed files haven't been given to me yet, give them first as FILE blocks. Then give HANDOFF.md and ROADMAP.md as FILE blocks:

FILE: HANDOFF.md
\`\`\`\`
${HANDOFF_FORMAT}
\`\`\`\``;
}

/** First message for the next AI, picking up where the last one stopped. */
export function resumePrompt(p: Project, next: Agent, mode: WorkMode, from?: Agent, tree?: Tree) {
  const repo = repoUrl(p) || "the repo";
  const intro = `You are ${next.name}, taking over a project${from ? ` from ${from.name}` : ""} because its usage limit ran out.`;
  const rules = `Rules:
- Don't redo finished work, and don't change anything under "Decisions made" in HANDOFF.md.
- Work in small steps.
${workRules(mode, repo)}`;
  const finish = `First, reply with a 3-line summary of where we are and what you'll do next. Then wait for my "go".`;

  if (mode !== "paste") {
    // Short prompt: the AI reads the state straight from GitHub.
    return `${intro}

${projectBlock(p)}

Start by reading HANDOFF.md and ROADMAP.md in ${repo}, then the files listed under "Key files". They're the source of truth${
      mode === "read" && next.id === "gemini" ? " (if you imported the repo earlier, import it again so you see the latest commits)" : ""
    }.

${rules}

${finish}`;
  }

  const handoff = p.handoff.trim() || "(No handoff was saved. Ask me for the current state before writing code.)";
  return `${intro} The handoff below is the source of truth.

${projectBlock(p)}
${roadmapBlock(p)}${treeBlock(tree)}
${rules}
- If you need a file's code that isn't below, ask me for it instead of guessing.

${finish}

---
${handoff}
---

[Paste the code of the files the next steps touch here]`;
}
