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

/**
 * Every request from the app's own pages that changes something carries this header.
 * Another website can't add a custom header to a cross-site request without a CORS preflight,
 * and the API never answers preflights, so a forged form or fetch is refused even if
 * Origin and Sec-Fetch-Site are missing (old browsers, privacy extensions).
 */
export const CSRF_HEADER = "x-autoswitch";

export function isForgeable(method: string, headers: Headers) {
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
  return isCrossSite(headers) || headers.get(CSRF_HEADER) !== "1";
}

/** Name of the httpOnly cookie that holds the GitHub token. */
export const TOKEN_COOKIE = "as_gh_token";
/** How the token was given: "oauth" (autoswitch can revoke it) or "pat" (only you can, on GitHub). Not secret. */
export const KIND_COOKIE = "as_gh_kind";
/**
 * The token cookie lasts a week, then you sign in again. It is not extended by use, so a token copied from a
 * stolen cookie can't be kept alive through autoswitch. Signing out revokes OAuth tokens on GitHub straight away.
 */
export const TOKEN_MAX_AGE = 60 * 60 * 24 * 7;

/** GitHub token shapes, and anything after "Bearer"/"token", blanked out of text before it is logged. */
export function redact(text: string) {
  return text
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{20,})/g, "[token]")
    .replace(/\b(Bearer|token)\s+[A-Za-z0-9._\-]{10,}/gi, "$1 [token]")
    .replace(/(access_token|client_secret|code)=([^&\s]+)/gi, "$1=[redacted]");
}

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
