import { NextRequest } from "next/server";
import { checkRepo, gh, GitHubError, withToken } from "@/lib/github-server";

type GhCommit = { sha: string; html_url: string; commit: { message: string; author: { date: string } } };
type GhCommitDetail = { files?: { filename: string; status: string }[] };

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

    // Files touched by each commit (one request per commit, newest 12 only).
    const commits = await Promise.all(
      list.slice(0, 12).map(async (c) => {
        let files: string[] = [];
        try {
          const d = await gh<GhCommitDetail>(token, `/repos/${repo}/commits/${c.sha}`);
          files = (d.files ?? []).map((f) => f.filename);
        } catch {}
        return {
          sha: c.sha.slice(0, 7),
          url: c.html_url,
          message: c.commit.message.split("\n")[0].slice(0, 200),
          date: c.commit.author.date,
          files,
        };
      }),
    );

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

    return {
      commits,
      totalCommits: list.length,
      handoffUpdated: commits.some((c) => c.files.includes("HANDOFF.md")),
      tree: { paths, truncated },
      checkedAt: Date.now(),
    };
  });
}
