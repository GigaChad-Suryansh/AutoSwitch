// Pulls FILE blocks out of an AI's reply:
//
//   FILE: src/app.ts
//   ````
//   …contents…
//   ````
//
// Tolerates "**FILE:** path", "### FILE: `path`", 3+ backticks or tildes,
// and a language tag after the fence.

export type FileBlock = { path: string; content: string };

const HEADER = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*FILE\s*:?\s*(?:\*\*)?\s*:?\s*`?([^`*\s][^`*]*?)`?\s*(?:\*\*)?\s*$/i;
const FENCE_OPEN = /^\s*(`{3,}|~{3,})(.*)$/;

export function isSafePath(p: string) {
  return /^[A-Za-z0-9_.\-/]{1,200}$/.test(p) && !p.includes("..") && !p.startsWith("/") && !p.startsWith(".git/");
}

export function parseFileBlocks(text: string): { files: FileBlock[]; skipped: string[] } {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const files = new Map<string, string>();
  const skipped: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const h = lines[i].match(HEADER);
    if (!h) continue;
    const path = h[1].trim().replace(/^\.\//, "");

    // The fence should come right after the header (allow blank lines).
    let j = i + 1;
    while (j < lines.length && !lines[j].trim()) j++;
    const open = lines[j]?.match(FENCE_OPEN);
    if (!open) continue;
    const fenceChar = open[1][0];
    const fenceLen = open[1].length;

    const body: string[] = [];
    let k = j + 1;
    for (; k < lines.length; k++) {
      const close = lines[k].match(/^\s*(`{3,}|~{3,})\s*$/);
      if (close && close[1][0] === fenceChar && close[1].length >= fenceLen) break;
      body.push(lines[k]);
    }
    if (k >= lines.length) {
      skipped.push(`${path} (block never closed; the reply may have been cut off)`);
      break;
    }
    if (!isSafePath(path)) skipped.push(`${path} (not a safe file path)`);
    else files.set(path, body.join("\n").replace(/\s+$/, "") + "\n");
    i = k;
  }
  return { files: [...files].map(([path, content]) => ({ path, content })), skipped };
}
