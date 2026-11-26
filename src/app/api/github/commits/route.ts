import { NextRequest } from "next/server";
import { checkRepo, gh, GitHubError, withToken } from "@/lib/github-server";

type GhCommit = {
  sha: string;
  html_url: string;
  commit: { message: string; author: { name: string; date: string } };
};

// Latest commits: what actually landed in the repo.
export async function GET(req: NextRequest) {
  return withToken(async (token) => {
    const repo = checkRepo(req.nextUrl.searchParams.get("repo"));
    try {
      const list = await gh<GhCommit[]>(token, `/repos/${repo}/commits?per_page=8`);
      return list.map((c) => ({
        sha: c.sha.slice(0, 7),
        url: c.html_url,
        message: c.commit.message.split("\n")[0],
        author: c.commit.author.name,
        date: c.commit.author.date,
      }));
    } catch (e) {
      if (e instanceof GitHubError && e.status === 409) return []; // empty repo
      throw e;
    }
  });
}
