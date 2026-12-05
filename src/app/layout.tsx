import type { Metadata } from "next";
import Link from "next/link";
import "@fontsource-variable/inter";
import "./globals.css";
import { Toaster } from "@/components/Toaster";
import { GitHubButton } from "@/components/GitHubConnect";
import { ThemeSelect } from "@/components/ThemeSelect";
import { THEME_SCRIPT } from "@/lib/theme";

export const metadata: Metadata = {
  title: "autoswitch",
  description: "Pass one project between Claude, ChatGPT, Gemini and more without losing your place.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="antialiased min-h-dvh">
        <header className="glass sticky top-0 z-30 border-b border-line">
          <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-2.5 sm:px-6">
            <Link href="/" className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
              <Logo />
              {/* On narrow phones the logo stands alone; screen readers still get the name. */}
              <span className="max-[430px]:sr-only">autoswitch</span>
            </Link>
            <div className="flex items-center gap-2 sm:gap-3">
              <ThemeSelect />
              <GitHubButton />
              <Link
                href="/new"
                className="whitespace-nowrap rounded-full bg-baton px-4 py-2 text-sm font-semibold text-baton-ink hover:opacity-90"
              >
                New project
              </Link>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">{children}</main>
        <footer className="mx-auto max-w-5xl px-4 pb-8 text-sm text-muted sm:px-6">
          <Link href="/privacy" className="font-medium hover:text-ink">
            Privacy and security
          </Link>
        </footer>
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
