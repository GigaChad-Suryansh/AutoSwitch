export type Agent = {
  id: string;
  name: string;
  maker: string;
  url: string;
  /** Brand-neutral dot colour used on the relay track */
  color: string;
};

// Official chat websites. autoswitch only opens these in a new tab —
// it never logs in or types for you, so it stays within each site's terms.
export const AGENTS: Agent[] = [
  { id: "claude", name: "Claude", maker: "Anthropic", url: "https://claude.ai/new", color: "#C2703D" },
  { id: "chatgpt", name: "ChatGPT", maker: "OpenAI", url: "https://chatgpt.com/", color: "#10A37F" },
  { id: "gemini", name: "Gemini", maker: "Google", url: "https://gemini.google.com/app", color: "#4C7DF0" },
  { id: "deepseek", name: "DeepSeek", maker: "DeepSeek", url: "https://chat.deepseek.com/", color: "#5B6CFF" },
  { id: "grok", name: "Grok", maker: "xAI", url: "https://grok.com/", color: "#6B7385" },
  { id: "lechat", name: "Le Chat", maker: "Mistral", url: "https://chat.mistral.ai/chat", color: "#F27A1A" },
  { id: "copilot", name: "Copilot", maker: "Microsoft", url: "https://copilot.microsoft.com/", color: "#2BA5C9" },
  { id: "perplexity", name: "Perplexity", maker: "Perplexity", url: "https://www.perplexity.ai/", color: "#1F8A8A" },
];

export function getAgent(id: string): Agent {
  return AGENTS.find((a) => a.id === id) ?? AGENTS[0];
}
