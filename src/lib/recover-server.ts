import "server-only";
import { APP_TRAILER, MOVED_TRAILER, planMove, type CommitInfo } from "./direct-pushes";
import { gh, GitHubError } from "./github-server";
import { WORK_BRANCH } from "./prompts";

type GitCommit = { sha: string; message: string; tree: { sha: string }; parents: { sha: string }[] };
type RepoInfo = { default_branch: string; archived?: boolean; permissions?: { push?: boolean } };

const ref = (repo: string, branch: string) => `/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`;

/**
 * Takes AI commits that went straight to the default branch and puts them on the review branch instead.
 * Nothing is deleted or force-pushed on the default branch:
 *   default: ... → base → [AI commits] → "Move N commits to review" (tree = base, so the code is as before)
 *   review:                                                         └→ "Re-apply …" (tree = old tip)
 * The review branch then shows exactly the AI's changes, and merging it brings them back.
 * The default branch only moves forward, and only if nobody pushed meanwhile.
 */
export async function moveToReview(token: string, repo: string, shas: string[]) {
  const info = await gh<RepoInfo>(token, `/repos/${repo}`);
  if (info.archived || (info.permissions && !info.permissions.push)) throw new GitHubError(403, "Your account can't write to this repo.");
  const branch = info.default_branch;
  if (branch === WORK_BRANCH) throw new GitHubError(400, "The review branch is the default branch here, so there's nowhere to move them.");

  const tip = (await gh<{ object: { sha: string } }>(token, `/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`)).object.sha;
  const chain: (CommitInfo & { tree: string })[] = [];
  for (let sha = tip; chain.length <= shas.length && sha; ) {
    const c = await gh<GitCommit>(token, `/repos/${repo}/git/commits/${sha}`);
    chain.push({ sha: c.sha, message: c.message, parents: c.parents.map((p) => p.sha), tree: c.tree.sha });
    sha = c.parents[0]?.sha;
  }
  const plan = planMove(chain, shas);
  if ("error" in plan) throw new GitHubError(409, plan.error);

  // Don't replace review work that hasn't been merged yet.
  const review = await gh<{ object: { sha: string } }>(token, `/repos/${repo}/git/ref/heads/${WORK_BRANCH}`).catch((e) => {
    if (e instanceof GitHubError && e.status === 404) return null;
    throw e;
  });
  if (review) {
    const cmp = await gh<{ ahead_by: number }>(token, `/repos/${repo}/compare/${encodeURIComponent(branch)}...${review.object.sha}`);
    if (cmp.ahead_by > 0) {
      throw new GitHubError(409, `The "${WORK_BRANCH}" branch already has work waiting for review. Merge or discard it first, then move these.`);
    }
  }

  const moved = chain.slice(0, shas.length);
  const base = await gh<GitCommit>(token, `/repos/${repo}/git/commits/${plan.base}`);
  const titles = moved.map((c) => `- ${c.sha.slice(0, 7)} ${c.message.split("\n")[0].slice(0, 100)}`).join("\n");
  const n = moved.length;

  const undo = await gh<{ sha: string; html_url: string }>(token, `/repos/${repo}/git/commits`, {
    method: "POST",
    body: JSON.stringify({
      message: `Move ${n} unreviewed commit${n === 1 ? "" : "s"} to the review branch\n\n${titles}\n\n${moved.map((c) => `${MOVED_TRAILER} ${c.sha}`).join("\n")}\n${APP_TRAILER}`,
      tree: base.tree.sha,
      parents: [tip],
    }),
  });
  const redo = await gh<{ sha: string }>(token, `/repos/${repo}/git/commits`, {
    method: "POST",
    body: JSON.stringify({ message: `Re-apply for review:\n\n${titles}`, tree: chain[0].tree, parents: [undo.sha] }),
  });

  // Default branch first, fast-forward only: if someone pushed in the meantime, stop and change nothing.
  try {
    await gh(token, ref(repo, branch), { method: "PATCH", body: JSON.stringify({ sha: undo.sha, force: false }) });
  } catch (e) {
    if (e instanceof GitHubError && e.status === 422) throw new GitHubError(409, "The default branch changed while moving. Nothing was changed; check again.");
    throw e;
  }
  // The review branch had nothing unmerged, so pointing it at the re-applied work loses nothing.
  try {
    if (review) await gh(token, ref(repo, WORK_BRANCH), { method: "PATCH", body: JSON.stringify({ sha: redo.sha, force: true }) });
    else await gh(token, `/repos/${repo}/git/refs`, { method: "POST", body: JSON.stringify({ ref: `refs/heads/${WORK_BRANCH}`, sha: redo.sha }) });
  } catch {
    // The work is still in the default branch's history; say exactly where.
    throw new GitHubError(502, `The commits were taken off ${branch}, but the review branch couldn't be updated. Their latest version is commit ${tip.slice(0, 7)}.`);
  }
  return { moved: n, branch: WORK_BRANCH, undoUrl: undo.html_url };
}
