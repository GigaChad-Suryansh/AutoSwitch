import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy and security · autoswitch" };

export default function Privacy() {
  return (
    <article className="mx-auto max-w-2xl space-y-6">
      <h1 className="font-display text-4xl font-bold">Privacy and security</h1>
      <p className="text-muted">What autoswitch stores, where it goes, and how to take access back.</p>

      <Section title="Your GitHub token">
        <li>It is sent once to this site&apos;s server, then kept in a cookie that page scripts can&apos;t read (HttpOnly).</li>
        <li>On the live site the cookie only travels over HTTPS (Secure). It is not sent with other websites&apos; form posts or background requests (SameSite=Lax).</li>
        <li>The cookie lasts 7 days and isn&apos;t extended by use; then you sign in again. The server uses the token to call GitHub for you, never logs it, and doesn&apos;t save it in a database.</li>
        <li>
          Whoever runs this site&apos;s server handles your token while you use it. If you don&apos;t trust a copy of autoswitch, run your
          own.
        </li>
      </Section>

      <Section title="What the token can do">
        <li>
          &ldquo;Sign in with GitHub&rdquo; and classic tokens with the <code>repo</code> box give access to <strong>all</strong> your
          repositories, including private ones. autoswitch only touches the ones you pick, but the permission is that broad.
        </li>
        <li>
          For less access, create a{" "}
          <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer" className="font-semibold text-baton hover:underline">
            fine-grained token
          </a>{" "}
          for selected repositories with <strong>Contents: Read and write</strong>, and connect an existing repo. Creating new repos
          from autoswitch needs more access than that.
        </li>
        <li>GitHub enforces the token&apos;s permissions on every request.</li>
      </Section>

      <Section title="What is stored">
        <li>
          <strong>In your browser:</strong> your projects, roadmap, handoff, notes, saved chat links and theme choice.
        </li>
        <li>
          <strong>In your repo:</strong> HANDOFF.md, ROADMAP.md and .autoswitch/project.json (project details, which AI worked when,
          notes and chat links). In a public repo, anyone can read these, including older versions in the commit history.
        </li>
        <li>autoswitch has no database of its own and adds no analytics or ads. The company hosting the site may keep ordinary request logs.</li>
      </Section>

      <Section title="What reaches the AI websites">
        <li>
          Prompts include your project name, goal, repo address, recent commit messages and sometimes the handoff and file list. For AIs
          that open with the prompt filled in, it is part of the link, so it can also appear in your browser history.
        </li>
        <li>autoswitch never signs in to an AI website or reads your chats.</li>
        <li>Never put passwords or keys in a goal, note or handoff.</li>
      </Section>

      <Section title="Safety checks, and their limits">
        <li>Pasted replies and AI branch work are shown for review, with warnings for things that look like passwords or keys. The check can miss some.</li>
        <li>
          AIs that can push are asked to use a separate branch. That is an instruction, not a lock: check your repo if an AI ignores it.
        </li>
        <li>
          Text in a repo can try to give an AI orders. Prompts tell the AI not to obey it, which lowers the risk but can&apos;t remove it.
        </li>
        <li>A backup file is checked on import, and any repo it links starts with auto-sync off.</li>
      </Section>

      <Section title="Taking access back">
        <li>Disconnect GitHub in the header to delete the cookie. If you signed in with GitHub, the sign-in is also revoked on GitHub. A personal access token can only be deleted by you, in GitHub&apos;s settings.</li>
        <li>
          Disconnecting doesn&apos;t cancel the token itself. Delete it in your{" "}
          <a href="https://github.com/settings/tokens" target="_blank" rel="noreferrer" className="font-semibold text-baton hover:underline">
            GitHub token settings
          </a>
          , or revoke the app under Settings, Applications.
        </li>
      </Section>

      <Link href="/" className="inline-block font-semibold text-baton hover:underline">
        Back to projects
      </Link>
    </article>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card">
      <h2 className="font-display text-xl font-semibold">{title}</h2>
      <ul className="mt-3 list-disc space-y-2 pl-5 marker:text-muted">{children}</ul>
    </section>
  );
}
