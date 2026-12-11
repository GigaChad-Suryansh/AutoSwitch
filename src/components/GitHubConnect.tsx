"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { connectWithToken, disconnectGitHub, signInUrl, useGitHub } from "@/lib/github-client";
import { needsSignIn, safeReturnPath } from "@/lib/security";
import { toast } from "./Toaster";

let openFn: ((back?: string) => void) | null = null;
/** Opens the "Connect GitHub" dialog from anywhere. */
export function openConnectDialog() {
  openFn?.();
}

/** Opens the dialog and, once signed in, goes to `back` (a path on this site). */
export function openSignInThen(back: string) {
  openFn?.(back);
}

const TOKEN_URL = "https://github.com/settings/tokens/new?scopes=repo&description=autoswitch";

export function GitHubMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

export function GitHubButton() {
  const { loaded, user } = useGitHub();
  const [menu, setMenu] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    const err = new URLSearchParams(window.location.search).get("github_error");
    if (err) {
      toast(err);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  // Sent here from a page that needs a sign-in: ask for it, then carry on to that page.
  useEffect(() => {
    if (!loaded || user) return;
    const q = new URLSearchParams(window.location.search);
    if (q.get("connect") !== "1") return;
    window.history.replaceState(null, "", window.location.pathname);
    openSignInThen(safeReturnPath(q.get("back")));
  }, [loaded, user]);

  if (!loaded) return <span className="h-9 w-9" />;

  if (!user) {
    return (
      <>
        <button
          type="button"
          onClick={openConnectDialog}
          className="flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-2 text-sm font-semibold hover:border-muted"
        >
          <GitHubMark />
          <span className="hidden sm:inline">Connect GitHub</span>
          <span className="sm:hidden">GitHub</span>
        </button>
        <ConnectDialog />
      </>
    );
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setMenu((m) => !m)}
        aria-expanded={menu}
        className="flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-3 text-sm font-semibold hover:border-muted"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={user.avatarUrl} alt="" width={28} height={28} className="h-7 w-7 rounded-full" />
        <span className="max-w-28 truncate">{user.login}</span>
      </button>
      {menu && (
        <div className="absolute right-0 z-40 mt-2 w-52 rounded-2xl border border-line bg-surface p-2 shadow-lg">
          <p className="px-3 py-2 text-xs text-muted">Signed in to GitHub as {user.login}</p>
          <button
            type="button"
            onClick={async () => {
              const { revoked } = await disconnectGitHub();
              setMenu(false);
              toast(revoked ? "Disconnected, and the sign-in was revoked on GitHub" : "Disconnected. If you used a token, delete it on GitHub too.");
              if (needsSignIn(pathname)) router.push("/");
            }}
            className="w-full rounded-xl px-3 py-2 text-left text-sm font-semibold text-danger hover:bg-paper"
          >
            Disconnect GitHub
          </button>
        </div>
      )}
    </div>
  );
}

function ConnectDialog() {
  const ref = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const router = useRouter();
  const { oauthEnabled } = useGitHub();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [back, setBack] = useState<string | null>(null);

  useEffect(() => {
    openFn = (to) => {
      setError("");
      setToken("");
      setBack(to ? safeReturnPath(to) : null);
      ref.current?.showModal();
    };
    return () => {
      openFn = null;
    };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const u = await connectWithToken(token);
      ref.current?.close();
      toast(`Connected to GitHub as ${u.login}`);
      if (back && back !== pathname) router.push(back);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const tokenForm = (
    <form onSubmit={submit} className="mt-4">
      <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted">
        <li>
          <a href={TOKEN_URL} target="_blank" rel="noreferrer" className="font-semibold text-baton hover:underline">
            Create a token on GitHub
          </a>{" "}
          (the &ldquo;repo&rdquo; box is already ticked).
        </li>
        <li>Set an expiry, click Generate token, and copy it.</li>
        <li>Paste it here. It&apos;s stored in a secure cookie that only this app&apos;s server can read.</li>
      </ol>
      <input
        value={token}
        onChange={(e) => setToken(e.target.value)}
        placeholder="ghp_…"
        aria-label="GitHub token"
        type="password"
        autoComplete="off"
        className="mt-4 w-full rounded-xl border border-line bg-paper px-3.5 py-2.5 font-mono text-sm focus:border-baton focus:outline-none"
      />
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
      <button
        type="submit"
        disabled={!token.trim() || busy}
        className="mt-4 rounded-full bg-baton px-5 py-2.5 text-sm font-semibold text-baton-ink hover:opacity-90 disabled:opacity-40"
      >
        {busy ? "Checking…" : "Connect with token"}
      </button>
    </form>
  );

  return (
    <dialog
      ref={ref}
      aria-labelledby="connect-github-title"
      onClick={(e) => e.target === ref.current && ref.current?.close()}
      className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-3xl border border-line bg-surface p-0 text-ink backdrop:bg-ink/40"
    >
      <div className="p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <h2 id="connect-github-title" className="font-display text-2xl font-semibold">
            Connect GitHub
          </h2>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Close" className="text-2xl leading-none text-muted hover:text-ink">
            ×
          </button>
        </div>
        <p className="mt-2 text-muted">
          autoswitch can then create repos for new projects and keep HANDOFF.md and ROADMAP.md in sync, so every AI picks up the
          latest state.
        </p>

        <p className="mt-3 text-sm text-muted">
          This gives access to your repositories.{" "}
          <a href="/privacy" target="_blank" className="font-semibold text-baton hover:underline">
            See what is stored and how to limit access
          </a>
          .
        </p>

        {oauthEnabled ? (
          <>
            <a
              href={signInUrl(back ?? pathname)}
              className="mt-6 flex items-center justify-center gap-2 rounded-full bg-ink px-5 py-3 font-semibold text-paper hover:opacity-90"
            >
              <GitHubMark size={18} />
              Sign in with GitHub
            </a>
            {showToken ? (
              tokenForm
            ) : (
              <button type="button" onClick={() => setShowToken(true)} className="mt-4 text-sm font-semibold text-muted hover:text-ink">
                Use a token instead
              </button>
            )}
          </>
        ) : (
          tokenForm
        )}
      </div>
    </dialog>
  );
}
