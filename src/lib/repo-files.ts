export type RepoGroup = { dir: string; files: { path: string; name: string }[] };

/** The repo's file paths grouped by folder: top-level files first, then each folder A to Z. `filter` keeps paths containing that text. */
export function groupPaths(paths: string[], filter = ""): RepoGroup[] {
  const q = filter.trim().toLowerCase();
  const byDir = new Map<string, RepoGroup["files"]>();
  for (const path of paths) {
    if (q && !path.toLowerCase().includes(q)) continue;
    const cut = path.lastIndexOf("/");
    const dir = cut < 0 ? "" : path.slice(0, cut);
    const list = byDir.get(dir) ?? [];
    list.push({ path, name: path.slice(cut + 1) });
    byDir.set(dir, list);
  }
  return [...byDir]
    .sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)))
    .map(([dir, files]) => ({ dir, files: files.sort((x, y) => x.name.localeCompare(y.name)) }));
}
