"use client";

import { useState } from "react";
import type { Agent } from "@/lib/agents";
import { chatLink, savedChat } from "@/lib/chats";
import { updateProject } from "@/lib/store";
import type { Project } from "@/lib/types";
import { toast } from "./Toaster";

/** Saves the current AI's chat link, so switching back reopens that conversation. */
export function ChatLink({ project, agent, sessionId }: { project: Project; agent: Agent; sessionId: string }) {
  const saved = savedChat(project.sessions, agent);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  function set(url: string | undefined) {
    const at = Date.now();
    updateProject(project.id, (p) => ({
      ...p,
      sessions: p.sessions.map((s) => (s.id === sessionId ? { ...s, chatUrl: url, chatUrlAt: at } : s)),
    }));
  }

  if (saved) {
    return (
      <p className="mt-3 text-sm text-muted">
        {agent.name} chat saved.{" "}
        <a href={saved} target="_blank" rel="noreferrer" className="font-semibold text-baton hover:underline">
          Open it
        </a>
        {" · "}
        <button
          type="button"
          onClick={() => {
            // Forget it for every session of this AI, or an older link would come back.
            const at = Date.now();
            updateProject(project.id, (p) => ({
              ...p,
              sessions: p.sessions.map((s) => (s.agentId === agent.id ? { ...s, chatUrl: undefined, chatUrlAt: at } : s)),
            }));
          }}
          className="font-semibold hover:text-ink"
        >
          Forget it
        </button>
      </p>
    );
  }

  return (
    <form
      className="mt-3 max-w-xl"
      onSubmit={(e) => {
        e.preventDefault();
        const url = chatLink(agent, value);
        if (!url) return setError(`Paste the address of your ${agent.name} conversation, not its home page.`);
        set(url);
        toast(`Saved. Switching back to ${agent.name} will reopen this chat`);
      }}
    >
      <label className="text-sm text-muted" htmlFor="chat-link">
        To come back to this chat later, paste its address from the {agent.name} tab.
      </label>
      <div className="mt-1.5 flex gap-2">
        <input
          id="chat-link"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError("");
          }}
          placeholder={`${new URL(agent.url).origin}/…`}
          className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-2 text-sm focus:border-baton focus:outline-none"
        />
        <button type="submit" disabled={!value.trim()} className="rounded-xl border border-line bg-surface px-4 text-sm font-semibold hover:border-muted disabled:opacity-40">
          Save chat
        </button>
      </div>
      {error && <p className="mt-1 text-sm text-danger">{error}</p>}
    </form>
  );
}
