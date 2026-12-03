import type { Agent } from "./agents";
import { shownSessions } from "./sessions";
import type { Session } from "./types";

// Going back to an AI you've used before. autoswitch can't see other tabs,
// so you paste the chat's link once and it's remembered with the project.

/** Returns the link if it's a specific chat on this AI's own website, else null. */
export function chatLink(agent: Agent, input: string): string | null {
  try {
    const url = new URL(input.trim());
    const site = new URL(agent.url);
    const host = (h: string) => h.replace(/^www\./, "");
    if (url.protocol !== "https:" || host(url.hostname) !== host(site.hostname)) return null;
    // The home page or "new chat" page isn't a conversation.
    if (url.pathname === "/" || url.pathname === site.pathname) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** The most recent chat link saved for this AI on this project. */
export function savedChat(sessions: Session[], agent: Agent): string | undefined {
  const latest = shownSessions(sessions)
    .filter((s) => s.agentId === agent.id && s.chatUrlAt)
    .sort((a, b) => b.chatUrlAt! - a.chatUrlAt!)[0];
  return (latest?.chatUrl && chatLink(agent, latest.chatUrl)) || undefined;
}

/** A new session for this AI, carrying over its saved chat. */
export function chatFields(sessions: Session[], agent: Agent): Pick<Session, "chatUrl" | "chatUrlAt"> {
  const url = savedChat(sessions, agent);
  return url ? { chatUrl: url, chatUrlAt: Date.now() } : {};
}
