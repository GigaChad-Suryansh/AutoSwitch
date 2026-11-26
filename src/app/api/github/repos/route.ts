import { NextRequest } from "next/server";
import { commitFiles, gh, GitHubError, withToken } from "@/lib/github-server";

type GhRepo = { full_name: string; html_url: string; private: boolean; description: string | null; pushed_at: string; permissions?: { push: boolean } };

// Your repos, most recently pushed first (only ones you can write to).
export async function GET() {
  return withToken(async (token) => {
    const repos = await gh<GhRepo[]>(token, "/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator");
    return repos
      .filter((r) => r.permissions?.push !== false)
      .map((r) => ({ fullName: r.full_name, url: r.html_url, private: r.private, description: r.description }));
  });
}

// Create a repo and seed it with README.md, HANDOFF.md and ROADMAP.md in the first commit.
export async function POST(req: NextRequest) {
  return withToken(async (token) => {
    const body = (await req.json()) as {
      name: string;
      description?: string;
      private?: boolean;
      files?: { path: string; content: string }[];
    };
    const name = body.name?.trim();
    if (!name || !/^[A-Za-z0-9_.-]{1,100}$/.test(name)) {
      throw new GitHubError(400, "Repo names can use letters, numbers, -, _ and . only");
    }
    const repo = await gh<GhRepo>(token, "/user/repos", {
      method: "POST",
      body: JSON.stringify({ name, description: body.description?.slice(0, 350), private: !!body.private, auto_init: true }),
    }).catch((e) => {
      if (e instanceof GitHubError && e.status === 422) throw new GitHubError(422, `You already have a repo called "${name}"`);
      throw e;
    });

    let shas: Record<string, string> = {};
    if (body.files?.length) {
      // auto_init's first commit can take a moment to appear; retry briefly.
      for (let i = 0; i < 4; i++) {
        try {
          shas = (await commitFiles(token, repo.full_name, body.files, "Set up autoswitch: README, HANDOFF and ROADMAP")).shas;
          break;
        } catch (e) {
          if (i === 3) throw e;
          await new Promise((r) => setTimeout(r, 800));
        }
      }
    }
    return { fullName: repo.full_name, url: repo.html_url, private: repo.private, shas };
  });
}
