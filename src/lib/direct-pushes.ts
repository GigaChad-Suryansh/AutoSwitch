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

/**
 * `mergedIn` holds the commits that arrived on the default branch through a merge (yours, on GitHub or in
 * autoswitch): that is how reviewed AI work is supposed to land, so it is not a direct push.
 * What is left: commits with one parent (not merges, not the first commit) that autoswitch didn't make.
 * This can't tell an AI's push from your own push or a squash-merge, so the wording of the warning stays neutral.
 */
export function findDirectPushes(commits: CommitInfo[], mergedIn: ReadonlySet<string>): string[] {
  return commits
    .filter((c) => c.parents.length === 1 && !isOwnCommit(c.message) && !mergedIn.has(c.sha))
    .map((c) => c.sha);
}
