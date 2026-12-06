"use client";

import Link from "next/link";
import { useGitHub } from "@/lib/github-client";
import { openSignInThen } from "./GitHubConnect";

/** Goes to the new-project page, or opens the GitHub sign-in dialog first when nobody is signed in. */
export function NewProjectLink({ className, children }: { className?: string; children: React.ReactNode }) {
  const { signedOut } = useGitHub();
  return (
    <Link
      href="/new"
      className={className}
      onClick={(e) => {
        if (!signedOut) return; // signed in, or not known yet (the server checks the sign-in cookie either way)
        e.preventDefault();
        openSignInThen("/new");
      }}
    >
      {children}
    </Link>
  );
}
