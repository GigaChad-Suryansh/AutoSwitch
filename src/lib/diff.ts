import { findSecrets, secretWarning } from "./secrets";

// A small line diff, so you can see what a commit will change before making it.

export type DiffLine = { kind: "same" | "add" | "del"; text: string };

const lines = (s: string) => (s === "" ? [] : s.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n"));
const as = (kind: DiffLine["kind"], list: string[]) => list.map((text) => ({ kind, text }));

/** Beyond this many line pairs, show the changed block as removed + added instead of matching it up. */
const LIMIT = 4_000_000;

export function diffLines(before: string, after: string): DiffLine[] {
  const a = lines(before);
  const b = lines(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const x = a.slice(start, a.length - end);
  const y = b.slice(start, b.length - end);

  let middle: DiffLine[];
  if (x.length * y.length > LIMIT) {
    middle = [...as("del", x), ...as("add", y)];
  } else {
    // Longest common subsequence, filled from the end.
    const w = y.length + 1;
    const t = new Uint32Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) {
      for (let j = y.length - 1; j >= 0; j--) {
        t[i * w + j] = x[i] === y[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
      }
    }
    middle = [];
    let i = 0;
    let j = 0;
    while (i < x.length && j < y.length) {
      if (x[i] === y[j]) {
        middle.push({ kind: "same", text: x[i] });
        i++;
        j++;
      } else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) middle.push({ kind: "del", text: x[i++] });
      else middle.push({ kind: "add", text: y[j++] });
    }
    middle.push(...as("del", x.slice(i)), ...as("add", y.slice(j)));
  }
  return [...as("same", a.slice(0, start)), ...middle, ...as("same", a.slice(a.length - end))];
}

/** Changed lines with a little context; a null marks skipped unchanged lines. */
export function hunks(diff: DiffLine[], context = 3): (DiffLine | null)[] {
  const keep = new Array<boolean>(diff.length).fill(false);
  diff.forEach((l, i) => {
    if (l.kind === "same") return;
    for (let k = Math.max(0, i - context); k <= Math.min(diff.length - 1, i + context); k++) keep[k] = true;
  });
  const out: (DiffLine | null)[] = [];
  diff.forEach((l, i) => {
    if (keep[i]) out.push(l);
    else if (i === 0 || keep[i - 1]) out.push(null);
  });
  return out;
}

const PLACEHOLDER = [
  /\b(rest|remainder) of (the |this )?(file|code|component|function)\b.*\b(unchanged|same|here|as before)\b/i,
  /^\s*(\/\/|#|\/\*|<!--|\{\/\*)\s*(\.\.\.|…)\s*(existing|previous|other|same|rest|unchanged|keep)\b/i,
  /^\s*(\/\/|#|\/\*|<!--|\{\/\*).*\b(existing code|code unchanged|rest unchanged)\b/i,
];

export type FileReview = { path: string; isNew: boolean; added: number; removed: number; diff: DiffLine[]; warnings: string[] };

/** What committing `after` over `before` would do, with anything that deserves a second look. */
export function reviewFile(path: string, before: string | null, after: string): FileReview {
  const diff = diffLines(before ?? "", after);
  const added = diff.filter((l) => l.kind === "add").length;
  const removed = diff.filter((l) => l.kind === "del").length;
  const total = lines(before ?? "").length;
  const warnings: string[] = [];
  if (total >= 10 && removed > total / 2 && lines(after).length < total * 0.6) {
    warnings.push(`Removes ${removed} of ${total} lines. The AI may have sent only part of the file.`);
  }
  if (diff.some((l) => l.kind === "add" && PLACEHOLDER.some((r) => r.test(l.text)))) {
    warnings.push('Contains a placeholder like "rest unchanged" where real code should be.');
  }
  // Only secrets this commit introduces.
  const old = new Set(lines(before ?? ""));
  const secrets = findSecrets(after).filter((s) => !old.has(after.split("\n")[s.line - 1].replace(/\r$/, "")));
  warnings.push(...secrets.slice(0, 5).map(secretWarning));
  if (path.startsWith(".github/workflows/")) warnings.push("This is a workflow file: GitHub will run what's in it.");
  if (/(^|\/)\.env(\.|$)/.test(path) && !path.endsWith(".example")) warnings.push("This looks like a secrets file. Don't commit passwords or keys.");
  return { path, isNew: before === null, added, removed, diff, warnings };
}
