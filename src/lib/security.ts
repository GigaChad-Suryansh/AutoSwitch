// Input checks for the API routes. Kept free of server imports so they can be unit tested.

const dots = (part: string) => part === "." || part === ".." || part === "";

/** "owner/name", with nothing that could climb to a different GitHub API address. */
export function isRepoName(repo: string) {
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) && !repo.split("/").some(dots);
}

/** A plain relative file path inside the repo. */
export function isRepoPath(path: string) {
  const parts = path.split("/");
  return /^[A-Za-z0-9_.\-/]{1,200}$/.test(path) && !parts.some(dots) && parts[0].toLowerCase() !== ".git";
}

/**
 * True when a browser says the request came from another website.
 * The cookie is SameSite=Lax already; this is a second lock on everything that changes something.
 */
export function isCrossSite(headers: Headers) {
  if (headers.get("sec-fetch-site") === "cross-site") return true;
  const origin = headers.get("origin");
  if (!origin) return false; // not sent by a browser page
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

/** Name of the httpOnly cookie that holds the GitHub token. */
export const TOKEN_COOKIE = "as_gh_token";

/** Pages that only make sense signed in: starting a project and working on one. */
export function needsSignIn(pathname: string) {
  return pathname === "/new" || pathname.startsWith("/new/") || pathname === "/p" || pathname.startsWith("/p/");
}

/** Where a signed-out visitor to a protected page is sent: the home page, with the sign-in dialog open. */
export function signInRedirect(pathname: string, search = "") {
  return `/?connect=1&back=${encodeURIComponent(safeReturnPath(pathname + search))}`;
}

/** Where to send someone after sign-in: only ever a page on this site. */
export function safeReturnPath(back: string | null | undefined) {
  if (!back) return "/";
  try {
    const url = new URL(back, "http://self.invalid");
    const path = url.pathname + url.search;
    return url.origin === "http://self.invalid" && !path.startsWith("//") ? path : "/";
  } catch {
    return "/";
  }
}
