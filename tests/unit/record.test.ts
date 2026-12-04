import { describe, expect, it } from "vitest";
import { mergeHistory, parseRecord, recordOf, serializeRecord } from "@/lib/record";
import { project, session } from "./helpers";

const history = (...sessions: ReturnType<typeof session>[]) => ({ sessions, log: [] });

describe("mergeHistory", () => {
  it("keeps everything from both sides, whatever the order", () => {
    const a = { sessions: [session("a", 1, { endedAt: 2 })], log: [{ id: "x", at: 1, text: "A", kind: "note" as const }] };
    const b = { sessions: [session("b", 3)], log: [{ id: "y", at: 2, text: "B", kind: "note" as const }] };
    expect(mergeHistory(a, b)).toEqual(mergeHistory(b, a));
    expect(mergeHistory(a, b).sessions.map((s) => s.id)).toEqual(["a", "b"]);
    expect(mergeHistory(a, b).log.map((l) => l.text)).toEqual(["A", "B"]);
  });

  it("leaves only the newest session running", () => {
    const merged = mergeHistory(history(session("a", 1)), history(session("b", 5)));
    expect(merged.sessions[0]).toMatchObject({ endedAt: 5, endReason: "Switched on another device" });
    expect(merged.sessions[1].endedAt).toBeUndefined();
  });

  it("does not bring back an undone switch", () => {
    const stale = history(session("a", 1, { endedAt: 5 }), session("b", 5));
    const undone = history(session("a", 1, { editedAt: 9 }), session("b", 5, { removed: true, endedAt: 9, editedAt: 9 }));
    const merged = mergeHistory(stale, undone);
    expect(merged.sessions.find((s) => s.id === "a")?.endedAt).toBeUndefined();
    expect(merged.sessions.find((s) => s.id === "b")?.removed).toBe(true);
  });

  it("lets the newest chat link change win, including removal", () => {
    const saved = history(session("a", 1, { chatUrl: "https://claude.ai/chat/1", chatUrlAt: 2 }));
    const forgotten = history(session("a", 1, { chatUrlAt: 3 }));
    expect(mergeHistory(saved, forgotten).sessions[0].chatUrl).toBeUndefined();
  });
});

describe("record file", () => {
  it("survives a round trip", () => {
    const record = recordOf(project({ sessions: [session("a", 1)] }));
    const text = serializeRecord(record);
    expect(serializeRecord(parseRecord(text)!)).toBe(text);
  });

  it.each([
    ["broken JSON", "{broken"],
    ["an unknown version", JSON.stringify({ version: 2, id: "a", name: "n", sessions: [], log: [] })],
    ["an unsafe id", JSON.stringify({ version: 1, id: "../x", name: "n", sessions: [], log: [] })],
    ["a bad timestamp", JSON.stringify({ version: 1, id: "a", name: "n", sessions: [{ id: "s", agentId: "claude", startedAt: 1e20 }], log: [] })],
  ])("rejects %s", (_, text) => {
    expect(parseRecord(text)).toBeNull();
  });

  it("drops chat links that are not https", () => {
    const text = JSON.stringify({
      version: 1,
      id: "a",
      name: "n",
      sessions: [{ id: "s", agentId: "claude", startedAt: 1, chatUrl: "javascript:alert(1)" }],
      log: [],
    });
    expect(parseRecord(text)!.sessions[0].chatUrl).toBeUndefined();
  });
});
