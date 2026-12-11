import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { withTrailer } from "./direct-pushes";
import { isRepoName, KIND_COOKIE, redact, TOKEN_COOKIE, TOKEN_MAX_AGE } from "./security";

// Server-side GitHub helpers. The user's token lives in an httpOnly cookie,
// so browser JavaScript never sees it; every GitHub call goes through /api/github/*.

export { TOKEN_COOKIE };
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

export function setTokenCookie(res: NextResponse, token: string, kind: "oauth" | "pat") {
  const opts = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: TOKEN_MAX_AGE };
  res.cookies.set(TOKEN_COOKIE, token, opts);
  res.cookies.set(KIND_COOKIE, kind, opts);
}

export function clearTokenCookie(res: NextResponse) {
  res.cookies.delete(TOKEN_COOKIE);
  res.cookies.delete(KIND_COOKIE);
}

/**
 * Revokes an OAuth token on GitHub, so a copy of it stops working too. Returns false when it can't:
 * a personal access token (only its owner can delete it), or OAuth isn't configured.
 */
export async function revokeToken(token: string, kind: string | undefined): Promise<boolean> {
  const id = process.env.GITHUB_CLIENT_ID;
  const secret = process.env.GITHUB_CLIENT_SECRET;
  if (kind !== "oauth" || !id || !secret) return false;
  try {
    const r = await fetch(`${API}/applications/${encodeURIComponent(id)}/token`, {
      method: "DELETE",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ access_token: token }),
      signal: AbortSignal.timeout(10_000),
    });
    return r.status === 204 || r.status === 404; // 404: already revoked
  } catch {
    return false;
  }
}

/** Logs a server error without any token, secret or OAuth code in it. */
export function logError(where: string, e: unknown) {
  const text = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  console.error(`[autoswitch] ${where}: ${redact(text).slice(0, 500)}`);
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

type RepoInfo = { default_branch: string; archived?: boolean; permissions?: { push?: boolean; admin?: boolean } };

/**
 * Checks, before any write, that the signed-in account can push to this repo and that it isn't archived.
 * GitHub would refuse a bad write anyway; this refuses it up front, with a clear reason, before anything is created.
 * Returns the default branch.
 */
export async function requireWrite(token: string, repo: string): Promise<string> {
  const info = await gh<RepoInfo>(token, `/repos/${repo}`);
  if (info.archived) throw new GitHubError(403, `${repo} is archived on GitHub, so nothing can be written to it.`);
  if (info.permissions && !info.permissions.push) {
    throw new GitHubError(403, `Your GitHub account can read ${repo} but not write to it.`);
  }
  return info.default_branch;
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
    logError("GitHub call", e);
    return NextResponse.json({ error: "Couldn't reach GitHub" }, { status: 502 });
  }
}

// ---- Repo file operations ----

type FileOut = { content: string; sha: string; tooLarge?: boolean } | null;

export async function readFile(token: string, repo: string, path: string, ref?: string): Promise<FileOut> {
  try {
    const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";
    const f = await gh<{ content: string; sha: string; encoding: string }>(token, `/repos/${repo}/contents/${encPath(path)}${query}`);
    // Over 1 MB, GitHub leaves the content out.
    if (f.encoding !== "base64") return { content: "", sha: f.sha, tooLarge: true };
    return { content: Buffer.from(f.content, "base64").toString("utf8"), sha: f.sha };
  } catch (e) {
    // 404 = file missing; 409 = empty repo with no commits yet
    if (e instanceof GitHubError && (e.status === 404 || e.status === 409)) return null;
    throw e;
  }
}

const MAX_ATTEMPTS = 4;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const notFastForward = (e: unknown) => e instanceof GitHubError && e.status === 422 && /fast.?forward/i.test(e.message);

/** Throws 409 if any file differs from the version the caller reviewed (`expect`: path → blob sha, null = didn't exist). */
async function assertUnchanged(token: string, repo: string, files: { path: string }[], expect: Record<string, string | null>, ref?: string) {
  for (const f of files) {
    const now = await readFile(token, repo, f.path, ref);
    if ((now?.sha ?? null) !== (expect[f.path] ?? null)) {
      throw new GitHubError(409, `${f.path} changed on GitHub since you reviewed it. Check the new comparison, then commit.`);
    }
  }
}

/**
 * Commits several files in ONE commit using the Git Data API.
 * Falls back to one-commit-per-file (Contents API) for an empty repo.
 * Returns each file's new blob sha.
 *
 * Two writers can race: both read the branch tip, and the second update is refused as "not a fast forward".
 * Each attempt re-reads the tip, re-checks `expect` against that same tip, and builds the commit on top of it,
 * so changes to other files made in between are kept and a real clash on these files still stops with a 409.
 */
export async function commitFiles(
  token: string,
  repo: string,
  files: { path: string; content: string }[],
  message: string,
  expect?: Record<string, string | null>,
): Promise<{ shas: Record<string, string>; commitUrl?: string }> {
  message = withTrailer(message); // marks the commit as autoswitch's own, so it is never reported as an AI's direct push
  const branch = await requireWrite(token, repo);
  const refPath = `/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`;

  let head = await gh<{ object: { sha: string } }>(token, refPath).catch((e) => {
    if (e instanceof GitHubError && (e.status === 404 || e.status === 409)) return null;
    throw e;
  });

  if (!head) {
    if (expect) await assertUnchanged(token, repo, files, expect);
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

  // Blobs are addressed by content, so they are made once and reused by every attempt.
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

  for (let attempt = 1; ; attempt++) {
    if (expect) await assertUnchanged(token, repo, files, expect, head.object.sha);
    const parent = await gh<{ tree: { sha: string } }>(token, `/repos/${repo}/git/commits/${head.object.sha}`);
    const newTree = await gh<{ sha: string }>(token, `/repos/${repo}/git/trees`, {
      method: "POST",
      body: JSON.stringify({ base_tree: parent.tree.sha, tree }),
    });
    if (newTree.sha === parent.tree.sha) return { shas }; // nothing changed
    const commit = await gh<{ sha: string; html_url: string }>(token, `/repos/${repo}/git/commits`, {
      method: "POST",
      body: JSON.stringify({ message, tree: newTree.sha, parents: [head.object.sha] }),
    });
    try {
      await gh(token, `/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, {
        method: "PATCH",
        body: JSON.stringify({ sha: commit.sha }),
      });
      return { shas, commitUrl: commit.html_url };
    } catch (e) {
      if (!notFastForward(e)) throw e;
      if (attempt >= MAX_ATTEMPTS) throw new GitHubError(409, "GitHub kept changing while saving, so nothing was committed. Try again.");
      await sleep(40 * attempt + Math.random() * 120); // spread out writers that collided
      head = await gh<{ object: { sha: string } }>(token, refPath);
    }
  }
}
