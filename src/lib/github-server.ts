import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { isRepoName } from "./security";

// Server-side GitHub helpers. The user's token lives in an httpOnly cookie,
// so browser JavaScript never sees it; every GitHub call goes through /api/github/*.

export const TOKEN_COOKIE = "as_gh_token";
export const API = process.env.GITHUB_API_URL ?? "https://api.github.com";
export const WEB = process.env.GITHUB_WEB_URL ?? "https://github.com";

export const oauthEnabled = () => Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);

export class GitHubError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function getToken(): Promise<string | undefined> {
  return (await cookies()).get(TOKEN_COOKIE)?.value;
}

export function setTokenCookie(res: NextResponse, token: string) {
  res.cookies.set(TOKEN_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function gh<T = unknown>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      Authorization: `Bearer ${token}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
    cache: "no-store",
  });
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const body = await res.json();
      msg = body.message ?? msg;
      if (body.errors?.[0]?.message) msg += `: ${body.errors[0].message}`;
    } catch {}
    throw new GitHubError(res.status, msg);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export function checkRepo(repo: string | null): string {
  if (!repo || !isRepoName(repo)) throw new GitHubError(400, "Repo must look like owner/name");
  return repo;
}

export const encPath = (p: string) => p.split("/").map(encodeURIComponent).join("/");

/** Runs a handler with the user's token and turns errors into JSON responses. */
export async function withToken(fn: (token: string) => Promise<unknown>) {
  const token = await getToken();
  if (!token) return NextResponse.json({ error: "Connect GitHub first" }, { status: 401 });
  try {
    return NextResponse.json(await fn(token));
  } catch (e) {
    if (e instanceof GitHubError) {
      const msg =
        e.status === 401
          ? "GitHub sign-in expired. Connect GitHub again."
          : e.status === 404
            ? "Not found on GitHub. Check the repo name and that your token can access it."
            : e.status === 403
              ? `GitHub refused: ${e.message}`
              : e.message;
      return NextResponse.json({ error: msg }, { status: e.status });
    }
    console.error(e);
    return NextResponse.json({ error: "Couldn't reach GitHub" }, { status: 502 });
  }
}

// ---- Repo file operations ----

type FileOut = { content: string; sha: string; tooLarge?: boolean } | null;

export async function readFile(token: string, repo: string, path: string): Promise<FileOut> {
  try {
    const f = await gh<{ content: string; sha: string; encoding: string }>(token, `/repos/${repo}/contents/${encPath(path)}`);
    // Over 1 MB, GitHub leaves the content out.
    if (f.encoding !== "base64") return { content: "", sha: f.sha, tooLarge: true };
    return { content: Buffer.from(f.content, "base64").toString("utf8"), sha: f.sha };
  } catch (e) {
    // 404 = file missing; 409 = empty repo with no commits yet
    if (e instanceof GitHubError && (e.status === 404 || e.status === 409)) return null;
    throw e;
  }
}

/**
 * Commits several files in ONE commit using the Git Data API.
 * Falls back to one-commit-per-file (Contents API) for an empty repo.
 * Returns each file's new blob sha.
 */
export async function commitFiles(
  token: string,
  repo: string,
  files: { path: string; content: string }[],
  message: string,
): Promise<{ shas: Record<string, string>; commitUrl?: string }> {
  const info = await gh<{ default_branch: string }>(token, `/repos/${repo}`);
  const branch = info.default_branch;

  let head: { object: { sha: string } } | null = null;
  try {
    head = await gh(token, `/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`);
  } catch (e) {
    if (!(e instanceof GitHubError && (e.status === 404 || e.status === 409))) throw e;
  }

  if (!head) {
    const shas: Record<string, string> = {};
    for (const f of files) {
      const r = await gh<{ content: { sha: string } }>(token, `/repos/${repo}/contents/${encPath(f.path)}`, {
        method: "PUT",
        body: JSON.stringify({ message, content: Buffer.from(f.content).toString("base64"), branch }),
      });
      shas[f.path] = r.content.sha;
    }
    return { shas };
  }

  const parent = await gh<{ tree: { sha: string } }>(token, `/repos/${repo}/git/commits/${head.object.sha}`);
  const shas: Record<string, string> = {};
  const tree = [];
  for (const f of files) {
    const blob = await gh<{ sha: string }>(token, `/repos/${repo}/git/blobs`, {
      method: "POST",
      body: JSON.stringify({ content: f.content, encoding: "utf-8" }),
    });
    shas[f.path] = blob.sha;
    tree.push({ path: f.path, mode: "100644", type: "blob", sha: blob.sha });
  }
  const newTree = await gh<{ sha: string }>(token, `/repos/${repo}/git/trees`, {
    method: "POST",
    body: JSON.stringify({ base_tree: parent.tree.sha, tree }),
  });
  if (newTree.sha === parent.tree.sha) return { shas }; // nothing changed
  const commit = await gh<{ sha: string; html_url: string }>(token, `/repos/${repo}/git/commits`, {
    method: "POST",
    body: JSON.stringify({ message, tree: newTree.sha, parents: [head.object.sha] }),
  });
  await gh(token, `/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, {
    method: "PATCH",
    body: JSON.stringify({ sha: commit.sha }),
  });
  return { shas, commitUrl: commit.html_url };
}
