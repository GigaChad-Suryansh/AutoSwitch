import type { Metadata } from "next";
import Link from "next/link";
import "@fontsource-variable/inter";
import "./globals.css";
import { StorageBanner } from "@/components/StorageBanner";
import { Toaster } from "@/components/Toaster";
import { Logo } from "@/components/Logo";
import { GitHubButton } from "@/components/GitHubConnect";
import { NewProjectLink } from "@/components/NewProjectLink";
import { ThemeSelect } from "@/components/ThemeSelect";
import { THEME_SCRIPT } from "@/lib/theme";

export const metadata: Metadata = {
  title: "AutoSwitch",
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
          <div className="mx-auto flex max-w-5xl items-center justify-between px-3 py-2.5 min-[360px]:px-4 sm:px-6">
            <Link href="/" className="flex mr-2 shrink-0 items-center">
              <Logo />
            </Link>
            <div className="flex items-center gap-1.5 sm:gap-3">
              <ThemeSelect />
              <GitHubButton />
              <NewProjectLink className="whitespace-nowrap rounded-full bg-baton px-4 py-2 text-sm font-semibold text-baton-ink hover:opacity-90">
                New project
              </NewProjectLink>
            </div>
          </div>
        </header>
        <StorageBanner />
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
