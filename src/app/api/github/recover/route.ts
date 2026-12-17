import { NextRequest } from "next/server";
import { checkRepo, GitHubError, withToken } from "@/lib/github-server";
import { moveToReview } from "@/lib/recover-server";

// POST { repo, shas } → take commits that skipped review off the default branch and put them on the review branch.
export async function POST(req: NextRequest) {
  return withToken(async (token) => {
    const body = (await req.json()) as { repo?: string; shas?: unknown };
    const repo = checkRepo(body.repo ?? null);
    const raw = Array.isArray(body.shas) ? body.shas : [];
    const shas = raw.filter((s): s is string => typeof s === "string" && /^[0-9a-f]{40}$/.test(s));
    if (!shas.length || shas.length !== raw.length || shas.length > 12) throw new GitHubError(400, "Send 1–12 full commit ids");
    return moveToReview(token, repo, shas);
  });
}
