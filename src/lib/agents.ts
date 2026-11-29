export type GitHubAccess = {
  /** Can read files from the repo inside a chat */
  read: boolean;
  /** Can commit/push to the repo itself from a chat */
  write: boolean;
  /** Where to connect GitHub on that AI's website */
  connectUrl?: string;
  steps: string[];
  /** Caveats worth knowing (plans, snapshots…) */
  note?: string;
};

export type Agent = {
  id: string;
  name: string;
  maker: string;
  url: string;
  /** Brand-neutral dot colour used on the relay track */
  color: string;
  github: GitHubAccess;
  /**
   * Opens the AI with the prompt already in its message box (or sent).
   * These ?q= links aren't official APIs and can change, so autoswitch always copies the prompt too.
   */
  prefill?: (prompt: string) => string;
};

/** Long prompts make long links that browsers or the site may cut off. */
export const PREFILL_MAX = 1800;

export function openUrl(agent: Agent, prompt: string): { url: string; prefilled: boolean } {
  if (agent.prefill && prompt.length <= PREFILL_MAX) return { url: agent.prefill(prompt), prefilled: true };
  return { url: agent.url, prefilled: false };
}

const q = (base: string) => (prompt: string) => `${base}${encodeURIComponent(prompt)}`;

const NO_GITHUB: GitHubAccess = {
  read: false,
  write: false,
  steps: [],
  note: "No GitHub connection yet. autoswitch pastes the handoff and file list into the prompt instead.",
};

// Official chat websites. autoswitch only opens these in a new tab —
// it never logs in or types for you, so it stays within each site's terms.
// GitHub abilities checked Nov 2026; these change often, so keep them easy to edit.
export const AGENTS: Agent[] = [
  {
    id: "claude",
    name: "Claude",
    maker: "Anthropic",
    url: "https://claude.ai/new",
    color: "#C2703D",
    prefill: q("https://claude.ai/new?q="),
    github: {
      read: true,
      write: false,
      connectUrl: "https://claude.ai/settings/connectors",
      steps: [
        "In a chat, click + then Add from GitHub.",
        "Sign in to GitHub when asked and allow access to your repo.",
        "Pick the repo, then select HANDOFF.md, ROADMAP.md and the folders you're working on.",
        "Tip: in a Claude Project, add the repo to project knowledge and use Sync to pull new commits.",
      ],
      note: "Reads the repo but can't push from chat. You'll commit its files through autoswitch. May need a paid plan.",
    },
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    maker: "OpenAI",
    url: "https://chatgpt.com/",
    color: "#10A37F",
    prefill: q("https://chatgpt.com/?q="),
    github: {
      read: true,
      write: false,
      connectUrl: "https://chatgpt.com/#settings/Connectors",
      steps: [
        "Open Settings, then Apps & Connectors, and choose GitHub.",
        "Click Connect, sign in to GitHub and allow access to your repo.",
        "In a chat, click + and turn on GitHub, then name the repo in your message.",
      ],
      note: "Reads the repo but can't push from chat (Codex can, on paid plans). The connector rolled out to paid plans first.",
    },
  },
  {
    id: "gemini",
    name: "Gemini",
    maker: "Google",
    url: "https://gemini.google.com/app",
    color: "#4C7DF0",
    github: {
      read: true,
      write: false,
      steps: [
        "Open gemini.google.com on a computer (not available on mobile).",
        "In the message box choose Add file, then Import code.",
        "Paste your repo URL and click Import. For a private repo, link GitHub to your Google account when asked.",
      ],
      note: "Imports a snapshot, so new commits don't show up. Re-import in a new chat after switching back. Read-only.",
    },
  },
  {
    id: "grok",
    name: "Grok",
    maker: "xAI",
    url: "https://grok.com/",
    color: "#6B7385",
    prefill: q("https://grok.com/?q="),
    github: {
      read: true,
      write: true,
      connectUrl: "https://grok.com/connectors",
      steps: [
        "Open Skills & Connectors in the sidebar, then the Connectors tab.",
        "Click the GitHub card, then Connect.",
        "On GitHub, allow access to your repo and confirm the verification email.",
        "Back in Grok, check the GitHub card now shows Disconnect.",
      ],
      note: "Can commit and push itself. Ask it explicitly to push to the repo, or it may only reply with code.",
    },
  },
  { id: "deepseek", name: "DeepSeek", maker: "DeepSeek", url: "https://chat.deepseek.com/", color: "#5B6CFF", github: NO_GITHUB },
  { id: "lechat", name: "Le Chat", maker: "Mistral", url: "https://chat.mistral.ai/chat", color: "#F27A1A", github: NO_GITHUB },
  { id: "copilot", name: "Copilot", maker: "Microsoft", url: "https://copilot.microsoft.com/", color: "#2BA5C9", github: NO_GITHUB },
  {
    id: "perplexity",
    name: "Perplexity",
    maker: "Perplexity",
    url: "https://www.perplexity.ai/",
    color: "#1F8A8A",
    github: NO_GITHUB,
    prefill: q("https://www.perplexity.ai/search?q="),
  },
];

export function getAgent(id: string): Agent {
  return AGENTS.find((a) => a.id === id) ?? AGENTS[0];
}

/** How an AI will work on this project. */
export type WorkMode = "push" | "read" | "paste";

export function workMode(agent: Agent, connected: boolean, hasRepo: boolean): WorkMode {
  if (!hasRepo || !connected || !agent.github.read) return "paste";
  return agent.github.write ? "push" : "read";
}
