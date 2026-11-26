import type { Agent } from "./agents";
import type { Project } from "./types";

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

function projectBlock(p: Project) {
  return [
    `Project name: ${p.name}`,
    `Goal: ${p.goal || "(not written yet)"}`,
    p.stack ? `Tech stack: ${p.stack}` : null,
    p.repoUrl ? `GitHub repo: ${p.repoUrl}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

function roadmapBlock(p: Project) {
  if (!p.roadmap.length) return "";
  const lines = p.roadmap.map((r) => `- [${r.done ? "x" : " "}] ${r.text}`).join("\n");
  return `\nCurrent roadmap:\n${lines}\n`;
}

/** First message for the very first AI on a new project. */
export function kickoffPrompt(p: Project, agent: Agent) {
  return `You are ${agent.name}, and you're the first AI working on a new project. Other AIs may take over later when my usage limit runs out, so we keep the project's memory in the GitHub repo, not in this chat.

${projectBlock(p)}
${roadmapBlock(p)}
How we work:
1. Start by proposing a short roadmap (5–10 steps) and the folder structure. Wait for my "go".
2. Work in small steps. After each step, give me the full contents of every file you created or changed so I can commit it.
3. Keep two files in the repo up to date and give me their latest version whenever they change:
   - HANDOFF.md: where the project stands (format below)
   - ROADMAP.md: the checklist of steps, ticked as we finish them
4. If I say "write the handoff", reply with only the HANDOFF.md content.

HANDOFF.md format:
${HANDOFF_FORMAT}

Begin with step 1.`;
}

/** Sent to the current AI just before its limit runs out. */
export function handoffRequestPrompt(p: Project) {
  return `My usage limit is about to run out and another AI will continue "${p.name}". Write the handoff now, so it can resume without asking me anything.

Reply with only the HANDOFF.md content, in exactly this format:

${HANDOFF_FORMAT}`;
}

/** First message for the next AI, picking up where the last one stopped. */
export function resumePrompt(p: Project, next: Agent, from?: Agent) {
  const handoff = p.handoff.trim() || "(No handoff was saved. Ask me for the current state before writing code.)";
  return `You are ${next.name}, taking over a project${from ? ` from ${from.name}` : ""} because its usage limit ran out. The handoff below is the source of truth.

${projectBlock(p)}
${roadmapBlock(p)}
Rules:
- Don't redo finished work, and don't change anything under "Decisions made".
- Work in small steps. After each step, give me the full contents of every file you changed so I can commit it.
- Keep HANDOFF.md and ROADMAP.md in the repo up to date. If I say "write the handoff", reply with only the HANDOFF.md content in the same format.
- If you need a file's code that isn't below, ask me for it instead of guessing.

First, reply with a 3-line summary of where we are and what you'll do next. Then wait for my "go".

---
${handoff}
---

[Paste the code of the files the next steps touch here]`;
}
