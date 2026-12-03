import { NextRequest } from "next/server";
import { checkRepo, gh, GitHubError, withToken } from "@/lib/github-server";

const SKIP = /(^|\/)(node_modules|\.git|\.autoswitch|\.next|dist|build|out|coverage|\.venv|__pycache__)(\/|$)/;

// The repo's file list, so the next AI knows the project's structure.
export async function GET(req: NextRequest) {
  return withToken(async (token) => {
    const repo = checkRepo(req.nextUrl.searchParams.get("repo"));
    const info = await gh<{ default_branch: string }>(token, `/repos/${repo}`);
    try {
      const t = await gh<{ tree: { path: string; type: string }[]; truncated: boolean }>(
        token,
        `/repos/${repo}/git/trees/${encodeURIComponent(info.default_branch)}?recursive=1`,
      );
      const paths = t.tree.filter((n) => n.type === "blob" && !SKIP.test(n.path)).map((n) => n.path);
      return { paths: paths.slice(0, 300), truncated: t.truncated || paths.length > 300 };
    } catch (e) {
      if (e instanceof GitHubError && (e.status === 404 || e.status === 409)) return { paths: [], truncated: false };
      throw e;
    }
  });
}
