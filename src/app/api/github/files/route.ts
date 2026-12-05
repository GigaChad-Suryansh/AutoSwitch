import { NextRequest } from "next/server";
import { checkRepo, commitFiles, GitHubError, readFile, withToken } from "@/lib/github-server";
import { isRepoPath } from "@/lib/security";

const checkPath = (p: string) => {
  if (!isRepoPath(p) || p.includes("..")) throw new GitHubError(400, `Bad file path: ${p}`);
  return p;
};

// GET /api/github/files?repo=owner/name&paths=HANDOFF.md,ROADMAP.md
export async function GET(req: NextRequest) {
  return withToken(async (token) => {
    const repo = checkRepo(req.nextUrl.searchParams.get("repo"));
    const paths = (req.nextUrl.searchParams.get("paths") ?? "").split(",").filter(Boolean).slice(0, 10).map(checkPath);
    const entries = await Promise.all(paths.map(async (p) => [p, await readFile(token, repo, p)] as const));
    return { files: Object.fromEntries(entries) };
  });
}

// PUT { repo, message, files: [{ path, content }], expect? } → one commit
// `expect` maps paths to the blob sha you reviewed (null = didn't exist).
export async function PUT(req: NextRequest) {
  return withToken(async (token) => {
    const body = (await req.json()) as {
      repo: string;
      message?: string;
      files: { path: string; content: string }[];
      expect?: Record<string, string | null>;
    };
    const repo = checkRepo(body.repo);
    if (!Array.isArray(body.files) || !body.files.length || body.files.length > 10) {
      throw new GitHubError(400, "Send 1–10 files");
    }
    const files = body.files.map((f) => ({ path: checkPath(f.path), content: String(f.content) }));
    if (body.expect) {
      for (const f of files) {
        const now = await readFile(token, repo, f.path);
        if ((now?.sha ?? null) !== (body.expect[f.path] ?? null)) {
          throw new GitHubError(409, `${f.path} changed on GitHub since you reviewed it. Check the new comparison, then commit.`);
        }
      }
    }
    return commitFiles(token, repo, files, (body.message || "Update project files").slice(0, 200));
  });
}
