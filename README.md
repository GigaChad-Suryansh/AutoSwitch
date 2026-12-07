# AutoSwitch

<img src="docs/logo.svg" alt="" width="360">

Pass one project between Claude, ChatGPT, Gemini, Grok and other AIs without losing your place.

When your free plan's limit runs out mid-project, autoswitch gets the handoff from the current AI, keeps the roadmap and history in your GitHub repo, and opens the next AI with a prompt that picks up exactly where the last one stopped.

## How it works

1. **Connect GitHub** (sign in, or paste a token).
2. **New project**: name it, describe the goal. autoswitch creates the repo with `README.md` and `ROADMAP.md`, then you pick the first AI.
3. **Connect GitHub inside that AI.** autoswitch shows the steps for each one. Connected AIs get a short prompt that tells them to read `HANDOFF.md` from the repo, so you don't paste the whole project into the chat.
4. **The AI works**, and its changes reach the repo in one of three ways:

   | Mode | AIs | How changes reach the repo |
   |---|---|---|
   | **Push** | Grok | The AI commits and pushes itself. autoswitch pulls the changes when you come back to its tab. |
   | **Read** | Claude, ChatGPT, Gemini | The AI reads the repo and replies with `FILE:` blocks. Paste the reply into **Commit AI reply** and every file is committed in one click. |
   | **Paste** | DeepSeek, Le Chat, Copilot, Perplexity | No GitHub access. The prompt carries the handoff and file list; commit replies the same way. |

5. **Limit reached? One click.** Click the next AI under *Switch to*. autoswitch checks GitHub for what the last AI committed since it started, writes the next AI's prompt from that (including whether HANDOFF.md still needs updating), copies it, and opens the next AI. ChatGPT, Claude, Grok and Perplexity open with the prompt already in place (via their `?q=` links). For the others, you paste it. No need to ask the old AI for a handoff. That's still available under *Ask for a handoff first* if you have messages left.

Project details and history (sessions and log) are saved in `.autoswitch/project.json` in the repo. On another device, connect GitHub and use **Open a project from GitHub**. History from different devices is merged, never replaced. In a public repo, this history (including your notes) is public.

If nothing from the current AI has reached GitHub when you switch, autoswitch stops and lets you paste its reply first. To go back to an earlier conversation, save that AI's chat link on the project page; switching back reopens it with a fresh prompt to paste.

Clicked the wrong AI? **Undo switch** removes that session and carries on with the one before (commits stay in the repo). **Pause timer** stops counting time; if you stopped a while ago, you can pause as of the last activity.

Before committing an AI's reply you see a line-by-line comparison, with a warning if a file would mostly disappear or contains a "rest unchanged" placeholder. autoswitch also checks `HANDOFF.md` against recent commits and the file list, and tells the next AI to verify it. See [SECURITY.md](SECURITY.md) and the app's `/privacy` page.

AIs that can push are asked to work on an `autoswitch` branch. The project page shows what's waiting, and you merge it after reviewing (turn off *Review AI pushes first* to let them push directly). This is a request, not a lock: if an AI pushes to the default branch anyway, the project page warns you about those commits so you can review or revert them. Commits and auto-sync are checked for things that look like keys, and imported backups are validated and start with auto-sync off.

`HANDOFF.md` and `ROADMAP.md` are synced both ways: autoswitch pulls when you open the project or return to the tab, and pushes a moment after you change something. If both sides changed, it asks which version to keep.

autoswitch never logs in to or types into the AI websites for you. You paste the prompts yourself, so it works with free plans and stays within each site's terms.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000.

### Tests

```bash
npm test                            # unit tests
npx playwright install chromium     # once
npm run test:e2e                    # browser tests (stop `npm run dev` first)
```

The browser tests run against a small fake GitHub server in `tests/e2e/`, so no real account or token is used. The AI websites are never opened.

### GitHub sign-in (optional)

Without setup, people connect with a [personal access token](https://github.com/settings/tokens/new?scopes=repo&description=autoswitch) (`repo` scope). To enable the **Sign in with GitHub** button:

1. Create an OAuth app at https://github.com/settings/developers.
   - Homepage URL: `http://localhost:3000`
   - Callback URL: `http://localhost:3000/api/auth/github/callback`
2. Copy `.env.example` to `.env.local` and fill in `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.
3. Restart `npm run dev`.

The token is kept in an httpOnly cookie, and all GitHub calls go through the app's own `/api/github/*` routes, so browser JavaScript never sees it.

## Look

Follows your system's light or dark setting. The round button in the header lets you pick one yourself.

## Tech

Next.js 15 (App Router), TypeScript, Tailwind CSS v4. Projects are cached in the browser (`localStorage`); a linked repo holds the shared memory (`HANDOFF.md`, `ROADMAP.md`, `.autoswitch/project.json`). Use *Download backup* on the home page to keep a copy.

## Project structure

```
src/
  app/
    page.tsx               Projects list / welcome
    new/page.tsx           New project: repo + first AI
    p/[id]/page.tsx        Project page: relay, handoff, roadmap, GitHub, log
    api/auth/*             GitHub OAuth, token connect, status, logout
    api/github/*           Repos, files (multi-file commits), tree, commits, activity
  components/
    SwitchBar.tsx          One-click switching from GitHub activity
    SwitchDialog.tsx       Switch with a handoff from the current AI
    AgentSetup.tsx         Per-AI GitHub setup steps and work mode
    CommitReply.tsx        Paste an AI reply, commit its FILE blocks
    RepoPanel.tsx          Link/create repo, auto-sync, latest commits
    GitHubConnect.tsx      Connect button and dialog
  lib/
    agents.ts              AIs, their URLs and GitHub abilities
    prompts.ts             Kickoff, handoff-request and resume prompts per mode
    fileblocks.ts          Parses FILE blocks out of AI replies
    sync.ts                Pull/push HANDOFF.md, ROADMAP.md and the project record
    record.ts              .autoswitch/project.json: format and merging
    github-server.ts       Server-side GitHub client (Git Data API commits)
    github-client.ts       Browser-side calls to /api/github
```

## Roadmap

- [x] Phase 1: projects, AI picker, prompts, switch flow, roadmap, log, backup
- [x] Phase 2: GitHub sign-in, create/link repos, two-way HANDOFF/ROADMAP sync, per-AI GitHub setup, commit AI replies
- [x] Phase 2.5: one-click switching from GitHub activity, prompts carried in the link
- [x] Project record in the repo: open a project from GitHub on any device
- [x] Phase 2: project brain: where the project stands, what to do next, time per AI (rules over your own data, no AI calls)
- [ ] Terminal tool (`npx autoswitch`)
- [ ] Phase 3: optional API mode (Gemini, Groq, OpenRouter free tiers) for automatic switching on rate limits
