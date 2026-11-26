import type { Metadata } from "next";
import Link from "next/link";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "./globals.css";
import { Toaster } from "@/components/Toaster";
import { GitHubButton } from "@/components/GitHubConnect";

export const metadata: Metadata = {
  title: "autoswitch",
  description: "Pass one project between Claude, ChatGPT, Gemini and more without losing your place.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="antialiased min-h-dvh">
        <header className="border-b border-line">
          <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
            <Link href="/" className="flex items-center gap-2.5 font-display text-xl font-bold tracking-tight">
              <Logo />
              autoswitch
            </Link>
            <div className="flex items-center gap-2 sm:gap-3">
              <GitHubButton />
              <Link
                href="/new"
                className="rounded-full bg-baton px-4 py-2 text-sm font-semibold text-baton-ink hover:opacity-90"
              >
                New project
              </Link>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">{children}</main>
        <Toaster />
      </body>
    </html>
  );
}

function Logo() {
  // Two lanes and a baton crossing between them.
  return (
    <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
      <rect x="1" y="1" width="24" height="24" rx="7" fill="var(--ink)" />
      <path d="M6 9h9M11 17h9" stroke="var(--paper)" strokeWidth="2" strokeLinecap="round" />
      <path d="M15 9l-4 8" stroke="var(--lane)" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}
