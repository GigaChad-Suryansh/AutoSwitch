# autoswitch

Pass one project between Claude, ChatGPT, Gemini and other AIs without losing your place.

When your free plan's limit runs out mid-project, autoswitch gets a handoff from the current AI, keeps the roadmap and history, and opens the next AI with a prompt that picks up exactly where the last one stopped.

## How it works

1. **New project**: name it, describe the goal, pick the first AI.
2. autoswitch opens that AI's **official website** in a new tab with a kickoff prompt copied. The prompt tells the AI to keep `HANDOFF.md` and `ROADMAP.md` up to date in your repo.
3. **Limit reached?** Click *Switch AI*:
   - copy the handoff request into the current AI
   - paste the handoff it writes
   - pick the next AI. It opens with the resume prompt copied.
4. The project page shows the **relay track** (every AI that has worked on it), where things stand, the roadmap, and a log of what happened.

autoswitch never logs in to or types into the AI websites for you. You paste the prompts yourself, so it works with free plans and stays within each site's terms.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Tech

Next.js 15 (App Router), TypeScript, Tailwind CSS v4. Phase 1 stores projects in the browser (`localStorage`); use *Download backup* on the home page to keep a copy.

## Project structure

```
src/
  app/
    page.tsx          Projects list / welcome
    new/page.tsx      New project + first AI
    p/[id]/page.tsx   Project page: relay, handoff, roadmap, log
  components/
    SwitchDialog.tsx  The 3-step "switch AI" flow
    RelayTrack.tsx    Which AIs have held the project
    AgentPicker.tsx   AI chooser
  lib/
    agents.ts         AI list and their website URLs
    prompts.ts        Kickoff, handoff-request and resume prompts
    handoff.ts        Reads HANDOFF.md sections, updates the roadmap
    store.ts          localStorage store
```

## Roadmap

- [x] Phase 1: projects, AI picker, prompts, switch flow, roadmap, log, backup
- [ ] Phase 2: sign in with GitHub; read and write `HANDOFF.md` / `ROADMAP.md` in the repo automatically
- [ ] Phase 3: optional API mode (Gemini, Groq, OpenRouter free tiers) for automatic switching on rate limits
