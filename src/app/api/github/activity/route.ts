import { NextRequest } from "next/server";
import { summarizeChecks, type CheckRuns, type Checks, type CombinedStatus } from "@/lib/ci";
import { findDirectPushes } from "@/lib/direct-pushes";
import { checkRepo, gh, GitHubError, withToken } from "@/lib/github-server";

type GhCommit = { sha: string; html_url: string; commit: { message: string; author: { date: string } } };
type GhCommitDetail = { files?: { filename: string; status: string }[]; parents?: { sha: string }[] };

/** Test results for one commit. If GitHub won't say (no permission, API trouble), that is "unknown", not a failure of the request. */
async function readChecks(token: string, repo: string, sha: string): Promise<Checks> {
  const soft = <T,>(p: Promise<T>) => p.catch((e) => (e instanceof GitHubError && e.status !== 401 ? null : Promise.reject(e)));
  const [runs, status] = await Promise.all([
    soft(gh<CheckRuns>(token, `/repos/${repo}/commits/${sha}/check-runs?per_page=50`)),
    soft(gh<CombinedStatus>(token, `/repos/${repo}/commits/${sha}/status`)),
  ]);
  return summarizeChecks(runs, status, sha);
}

const SKIP = /(^|\/)(node_modules|\.git|\.autoswitch|\.next|dist|build|out|coverage|\.venv|__pycache__)(\/|$)/;

/**
 * What happened in the repo since a given time: the commits (with the files each touched),
 * whether HANDOFF.md was updated, and the current file list.
 * autoswitch uses this to write the next AI's prompt without asking the last AI for a handoff.
 *
 * GET /api/github/activity?repo=owner/name&since=ISO-date
 */
export async function GET(req: NextRequest) {
  return withToken(async (token) => {
    const repo = checkRepo(req.nextUrl.searchParams.get("repo"));
    const sinceRaw = req.nextUrl.searchParams.get("since");
    const since = sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? new Date(sinceRaw).toISOString() : undefined;

    const info = await gh<{ default_branch: string }>(token, `/repos/${repo}`);

    let list: GhCommit[] = [];
    try {
      list = await gh<GhCommit[]>(token, `/repos/${repo}/commits?per_page=15${since ? `&since=${encodeURIComponent(since)}` : ""}`);
    } catch (e) {
      if (!(e instanceof GitHubError && e.status === 409)) throw e; // 409 = empty repo
    }

    // Files touched by each commit (one request per commit, newest 12 only), and each commit's parents.
    const details = await Promise.all(
      list.slice(0, 12).map(async (c) => {
        let files: string[] = [];
        let parents: string[] = [];
        try {
          const d = await gh<GhCommitDetail>(token, `/repos/${repo}/commits/${c.sha}`);
          files = (d.files ?? []).map((f) => f.filename);
          parents = (d.parents ?? []).map((x) => x.sha);
        } catch {}
        return { c, files, parents };
      }),
    );
    const commits = details.map(({ c, files }) => ({
      sha: c.sha.slice(0, 7),
      url: c.html_url,
      message: c.commit.message.split("\n")[0].slice(0, 200),
      date: c.commit.author.date,
      files,
    }));

    // Work that came in through a merge is the reviewed route, so it isn't a direct push.
    const mergedIn = new Set<string>();
    for (const d of details.filter((x) => x.parents.length > 1).slice(0, 3)) {
      try {
        const cmp = await gh<{ commits: { sha: string }[] }>(token, `/repos/${repo}/compare/${d.parents[0]}...${d.parents[1]}`);
        for (const x of cmp.commits) mergedIn.add(x.sha);
      } catch {}
    }
    const direct = new Set(findDirectPushes(details.map((d) => ({ sha: d.c.sha, message: d.c.commit.message, parents: d.parents })), mergedIn));
    const directPushes = commits.filter((_, i) => direct.has(details[i].c.sha));

    let paths: string[] = [];
    let truncated = false;
    try {
      const t = await gh<{ tree: { path: string; type: string }[]; truncated: boolean }>(
        token,
        `/repos/${repo}/git/trees/${encodeURIComponent(info.default_branch)}?recursive=1`,
      );
      const all = t.tree.filter((n) => n.type === "blob" && !SKIP.test(n.path)).map((n) => n.path);
      paths = all.slice(0, 300);
      truncated = t.truncated || all.length > 300;
    } catch (e) {
      if (!(e instanceof GitHubError && (e.status === 404 || e.status === 409))) throw e;
    }

    // The default branch's newest commit, whoever made it, and what GitHub says about its tests.
    const checks: Checks = list[0] ? await readChecks(token, repo, list[0].sha) : { state: "none", failing: [], total: 0 };

    return {
      commits,
      checks,
      totalCommits: list.length,
      handoffUpdated: commits.some((c) => c.files.includes("HANDOFF.md")),
      directPushes,
      tree: { paths, truncated },
      checkedAt: Date.now(),
    };
  });
}
