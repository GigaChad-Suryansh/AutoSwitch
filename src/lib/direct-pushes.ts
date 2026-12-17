/**
 * Finding AI commits that went straight to the default branch while "Review AI pushes first" is on.
 * GitHub can't be told to refuse them (see SECURITY.md), so autoswitch notices them afterwards.
 */

/** Every commit autoswitch makes carries this line in its body, so it is never mistaken for an AI's push. */
export const APP_TRAILER = "Via: autoswitch";

export const withTrailer = (message: string) => (message.includes(APP_TRAILER) ? message : `${message}\n\n${APP_TRAILER}`);

/** Commits made by autoswitch itself; older ones predate the trailer, so their wording is matched too. */
export function isOwnCommit(message: string) {
  const first = message.split("\n")[0];
  return message.includes(APP_TRAILER) || /\(autoswitch\)$|^Set up autoswitch|^Initial commit$/.test(first);
}

export type CommitInfo = { sha: string; message: string; parents: string[] };

/** Written by "Move to review branch" on its own commit, one line per commit it took off the default branch. */
export const MOVED_TRAILER = "Moved-to-review:";

/** Shas that an earlier "Move to review branch" already dealt with, so they aren't reported again on any device. */
export function movedShas(commits: { message: string }[]): Set<string> {
  const out = new Set<string>();
  for (const c of commits) {
    if (!c.message.includes(APP_TRAILER)) continue;
    for (const m of c.message.matchAll(/^Moved-to-review: ([0-9a-f]{40})$/gm)) out.add(m[1]);
  }
  return out;
}

/**
 * Whether the reported commits can be moved automatically: they must be the newest commits on the default branch,
 * one after another, each with one parent. Anything else (your own work on top, a merge in between) is left to GitHub.
 * `chain` is the default branch walked from its tip, newest first, long enough to cover `shas`.
 * Returns the commit to roll back to, or why it can't.
 */
export function planMove(chain: CommitInfo[], shas: string[]): { base: string } | { error: string } {
  if (!shas.length) return { error: "Nothing to move." };
  const want = new Set(shas);
  const top = chain.slice(0, want.size);
  if (top.length < want.size || !top.every((c) => want.has(c.sha))) {
    return { error: "Newer commits came after these, so they can't be moved automatically. Revert them on GitHub instead." };
  }
  if (top.some((c) => c.parents.length !== 1 || isOwnCommit(c.message))) {
    return { error: "These include a merge or an autoswitch commit, so they can't be moved automatically. Revert them on GitHub instead." };
  }
  return { base: top[top.length - 1].parents[0] };
}

/**
 * `mergedIn` holds the commits that arrived on the default branch through a merge (yours, on GitHub or in
 * autoswitch): that is how reviewed AI work is supposed to land, so it is not a direct push.
 * What is left: commits with one parent (not merges, not the first commit) that autoswitch didn't make.
 * This can't tell an AI's push from your own push or a squash-merge, so the wording of the warning stays neutral.
 */
export function findDirectPushes(commits: CommitInfo[], mergedIn: ReadonlySet<string>): string[] {
  const moved = movedShas(commits);
  return commits
    .filter((c) => c.parents.length === 1 && !isOwnCommit(c.message) && !mergedIn.has(c.sha) && !moved.has(c.sha))
    .map((c) => c.sha);
}
