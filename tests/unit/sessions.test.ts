import { describe, expect, it } from "vitest";
import { getAgent } from "@/lib/agents";
import { chatLink, savedChat } from "@/lib/chats";
import { lastActive, pauseSession, shownSessions, undoSwitch } from "@/lib/sessions";
import { project, session } from "./helpers";

describe("undoSwitch", () => {
  it("removes the mistaken session and reopens the one before", () => {
    const p = undoSwitch(project({ sessions: [session("a", 1, { endedAt: 5, endReason: "Limit reached" }), session("b", 5)] }));
    expect(shownSessions(p.sessions).map((s) => s.id)).toEqual(["a"]);
    expect(p.sessions[0].endedAt).toBeUndefined();
  });

  it("stays paused if you had paused before the wrong click", () => {
    const p = undoSwitch(project({ sessions: [session("a", 1, { endedAt: 3, endReason: "Paused" }), session("b", 5)] }));
    expect(p.sessions[0].endedAt).toBe(3);
  });

  it("does nothing with only one session", () => {
    const p = project({ sessions: [session("a", 1)] });
    expect(undoSwitch(p)).toBe(p);
  });
});

describe("pauseSession", () => {
  it("never ends a session before it started", () => {
    const p = pauseSession(project({ sessions: [session("a", 100)] }), 5);
    expect(p.sessions[0]).toMatchObject({ endedAt: 100, endReason: "Paused" });
  });
});

describe("lastActive", () => {
  it("uses the latest commit or handoff, and ignores notes", () => {
    const s = session("a", 1000);
    const p = project({
      sessions: [s],
      log: [
        { id: "1", at: 2000, text: "handoff", kind: "handoff" },
        { id: "2", at: 9000, text: "note", kind: "note" },
      ],
    });
    expect(lastActive(p, s, [new Date(3000).toISOString()])).toBe(3000);
  });
});

describe("chat links", () => {
  const chatgpt = getAgent("chatgpt");

  it("accepts a conversation on the AI's own site only", () => {
    expect(chatLink(chatgpt, "https://chatgpt.com/c/abc")).toBe("https://chatgpt.com/c/abc");
    expect(chatLink(chatgpt, "https://chatgpt.com/")).toBeNull();
    expect(chatLink(chatgpt, "https://evil.example/c/abc")).toBeNull();
    expect(chatLink(chatgpt, "http://chatgpt.com/c/abc")).toBeNull();
  });

  it("ignores links saved on undone sessions", () => {
    const sessions = [session("a", 1, { agentId: "chatgpt", chatUrl: "https://chatgpt.com/c/abc", chatUrlAt: 2, removed: true })];
    expect(savedChat(sessions, chatgpt)).toBeUndefined();
  });
});
