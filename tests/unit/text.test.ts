import { describe, expect, it } from "vitest";
import { getAgent, PREFILL_MAX, workMode } from "@/lib/agents";
import { parseFileBlocks } from "@/lib/fileblocks";
import { mergeRoadmap, roadmapMarkdown } from "@/lib/handoff";
import { autoResumePrompt } from "@/lib/prompts";
import { parseRoadmapMd } from "@/lib/sync";
import { project } from "./helpers";

describe("parseFileBlocks", () => {
  it("reads files from a reply", () => {
    const { files } = parseFileBlocks("Done.\n\nFILE: index.html\n````\n<h1>hi</h1>\n````\n");
    expect(files).toEqual([{ path: "index.html", content: "<h1>hi</h1>\n" }]);
  });

  it("skips unsafe paths and cut-off blocks", () => {
    expect(parseFileBlocks("FILE: ../secret\n````\nx\n````").files).toEqual([]);
    expect(parseFileBlocks("FILE: a.txt\n````\nhalf").skipped).toHaveLength(1);
  });
});

describe("roadmap", () => {
  it("ticks finished steps and adds new ones from a handoff", () => {
    const p = project({ roadmap: [{ id: "1", text: "Fix score", done: false }] });
    const merged = mergeRoadmap(p, "## Done so far\n- Fix score\n## Next steps\n1. Add sound");
    expect(merged.roadmap.map((r) => [r.text, r.done])).toEqual([
      ["Fix score", true],
      ["Add sound", false],
    ]);
  });

  it("survives a trip through ROADMAP.md", () => {
    const roadmap = [{ id: "1", text: "Fix score", done: true }];
    expect(parseRoadmapMd(roadmapMarkdown(project({ roadmap })), roadmap)).toEqual(roadmap);
  });
});

describe("switching", () => {
  it("picks the right way of working for each AI", () => {
    expect(workMode(getAgent("grok"), true, true)).toBe("push");
    expect(workMode(getAgent("chatgpt"), true, true)).toBe("read");
    expect(workMode(getAgent("chatgpt"), false, true)).toBe("paste");
  });

  it("keeps a prompt short enough to travel in a link", () => {
    const p = project({ goal: "long goal ".repeat(200), github: { repo: "me/demo", autoSync: true } });
    const commits = Array.from({ length: 12 }, (_, i) => ({ message: `Change number ${i} `.repeat(8), date: "", files: ["a.ts"] }));
    const prompt = autoResumePrompt(p, getAgent("claude"), "read", getAgent("grok"), { commits, totalCommits: 12, handoffUpdated: false }, undefined, PREFILL_MAX);
    expect(prompt.length).toBeLessThanOrEqual(PREFILL_MAX);
  });
});
