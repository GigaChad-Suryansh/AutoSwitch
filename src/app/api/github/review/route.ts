import { NextRequest } from "next/server";
import { checkRepo, gh, GitHubError, withToken } from "@/lib/github-server";
import { WORK_BRANCH } from "@/lib/prompts";

type Compare = {
  ahead_by: number;
  html_url: string;
  commits: { sha: string; commit: { message: string } }[];
  files?: { filename: string; status: string; additions: number; deletions: number; patch?: string }[];
};

// GET /api/github/review?repo=owner/name → AI work on the review branch that isn't merged yet
export async function GET(req: NextRequest) {
  return withToken(async (token) => {
    const repo = checkRepo(req.nextUrl.searchParams.get("repo"));
    const info = await gh<{ default_branch: string }>(token, `/repos/${repo}`);
    let head: string;
    try {
      head = (await gh<{ object: { sha: string } }>(token, `/repos/${repo}/git/ref/heads/${WORK_BRANCH}`)).object.sha;
    } catch (e) {
      if (e instanceof GitHubError && (e.status === 404 || e.status === 409)) return { ahead: 0 };
      throw e;
    }
    // Compare against the exact commit, so what you review is what gets merged.
    const c = await gh<Compare>(token, `/repos/${repo}/compare/${encodeURIComponent(info.default_branch)}...${head}`);
    if (!c.ahead_by) return { ahead: 0 };
    const files = c.files ?? [];
    return {
      ahead: c.ahead_by,
      head,
      base: info.default_branch,
      url: c.html_url,
      messages: c.commits.slice(-10).reverse().map((x) => x.commit.message.split("\n")[0].slice(0, 200)),
      files: files.map((f) => ({ path: f.filename, status: f.status, added: f.additions, removed: f.deletions, patch: f.patch })),
      truncated: files.length >= 300,
    };
  });
}

// POST { repo, head } → merge the reviewed commit into the default branch
export async function POST(req: NextRequest) {
  return withToken(async (token) => {
    const body = (await req.json()) as { repo: string; head: string };
    const repo = checkRepo(body.repo);
    if (!/^[0-9a-f]{40}$/.test(body.head)) throw new GitHubError(400, "Missing the reviewed commit");
    const info = await gh<{ default_branch: string }>(token, `/repos/${repo}`);
    try {
      await gh(token, `/repos/${repo}/merges`, {
        method: "POST",
        body: JSON.stringify({ base: info.default_branch, head: body.head, commit_message: "Merge reviewed AI work (autoswitch)" }),
      });
    } catch (e) {
      if (e instanceof GitHubError && e.status === 409) {
        throw new GitHubError(409, "Both branches changed the same lines. Resolve it on GitHub, then check again.");
      }
      throw e;
    }
    return { ok: true };
  });
}
