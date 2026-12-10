import { describe, expect, it } from "vitest";
import { addFile, checkNewFile, cleanName, EMPTY_STORE, LIMITS, removeArchived, removeFile, trackHistory, type FileStore } from "@/lib/files";

let n = 0;
const id = () => `id${++n}`;
const view = (handoff: string, steps: [string, boolean][] = []) => ({
  handoff,
  roadmap: steps.map(([t, d]) => `- [${d ? "x" : " "}] ${t}`).join("\n"),
  steps: steps.map(([t]) => t),
});

describe("cleanName", () => {
  it("drops folders and odd characters, and never repeats a name", () => {
    expect(cleanName("C:\\docs\\notes.md", [])).toBe("notes.md");
    expect(cleanName("a/b/c.txt", [])).toBe("c.txt");
    expect(cleanName('we<ir>d:"name?.md', [])).toBe("weirdname.md");
    expect(cleanName("notes.md", ["notes.md"])).toBe("notes (2).md");
    expect(cleanName("notes.md", ["notes.md", "notes (2).md"])).toBe("notes (3).md");
    expect(cleanName("Makefile", ["Makefile"])).toBe("Makefile (2)");
    expect(cleanName("", [])).toBe("file.txt");
    expect(cleanName("x".repeat(200) + ".md", []).length).toBe(80);
  });
});

describe("checkNewFile", () => {
  it("accepts a small text file", () => expect(checkNewFile(EMPTY_STORE, "a.md", "hello")).toEqual({ ok: true }));
  it("refuses binary, big files, too many files and a full store", () => {
    expect(checkNewFile(EMPTY_STORE, "a.png", "PNG\u0000\u0001")).toMatchObject({ ok: false, reason: expect.stringMatching(/isn't a text file/) });
    expect(checkNewFile(EMPTY_STORE, "big.txt", "x".repeat(LIMITS.file + 1))).toMatchObject({ ok: false, reason: expect.stringMatching(/over 200 KB/) });
    const many: FileStore = { ...EMPTY_STORE, files: Array.from({ length: LIMITS.count }, (_, i) => ({ id: `${i}`, name: `f${i}`, content: "x", addedAt: 1 })) };
    expect(checkNewFile(many, "one-more.md", "x").ok).toBe(false);
    const full: FileStore = { ...EMPTY_STORE, files: Array.from({ length: 8 }, (_, i) => ({ id: `${i}`, name: `f${i}`, content: "x".repeat(LIMITS.file), addedAt: 1 })) };
    expect(checkNewFile(full, "late.md", "x").ok).toBe(false);
  });
});

describe("adding and removing", () => {
  it("adds, renames a duplicate, and removes", () => {
    let s = addFile(EMPTY_STORE, "a.md", "one", 1, "x1");
    s = addFile(s, "a.md", "two", 2, "x2");
    expect(s.files.map((f) => f.name)).toEqual(["a.md", "a (2).md"]);
    expect(removeFile(s, "x1").files.map((f) => f.id)).toEqual(["x2"]);
    const withArchive: FileStore = { ...s, archive: [{ id: "a1", kind: "handoff", name: "HANDOFF.md", content: "c", archivedAt: 1 }] };
    expect(removeArchived(withArchive, "a1").archive).toEqual([]);
  });
});

describe("trackHistory", () => {
  it("only notes what it sees the first time", () => {
    const s = trackHistory(EMPTY_STORE, view("# H1"), 1, id);
    expect(s.archive).toEqual([]);
    expect(s.seen?.handoff).toBe("# H1");
  });

  it("returns the very same store when nothing changed", () => {
    const s = trackHistory(EMPTY_STORE, view("# H1", [["a", false]]), 1, id);
    expect(trackHistory(s, view("# H1", [["a", false]]), 2, id)).toBe(s);
  });

  it("archives the old handoff when it changes, and not an empty one", () => {
    let s = trackHistory(EMPTY_STORE, view(""), 1, id);
    s = trackHistory(s, view("# H1"), 2, id);
    expect(s.archive).toEqual([]); // there was nothing to keep
    s = trackHistory(s, view("# H2"), 3, id);
    expect(s.archive).toMatchObject([{ kind: "handoff", name: "HANDOFF.md", content: "# H1", archivedAt: 3 }]);
    s = trackHistory(s, view("# H1"), 4, id);
    expect(s.archive.map((a) => a.content)).toEqual(["# H1", "# H2"]);
    s = trackHistory(s, view("# H3"), 5, id);
    expect(s.archive.filter((a) => a.content === "# H1")).toHaveLength(1); // no duplicate versions
  });

  it("archives the roadmap when steps change, not when one is ticked", () => {
    let s = trackHistory(EMPTY_STORE, view("", [["a", false]]), 1, id);
    s = trackHistory(s, view("", [["a", true]]), 2, id); // ticked
    expect(s.archive).toEqual([]);
    s = trackHistory(s, view("", [["a", true], ["b", false]]), 3, id); // a step added
    expect(s.archive).toMatchObject([{ kind: "roadmap", name: "ROADMAP.md" }]);
    expect(s.archive[0].content).toContain("- [x] a"); // as it was before, with a ticked
    expect(s.archive[0].content).not.toContain("b");
  });

  it("keeps only the latest twelve of each kind", () => {
    let s = trackHistory(EMPTY_STORE, view("v0"), 0, id);
    for (let i = 1; i <= 20; i++) s = trackHistory(s, view(`v${i}`), i, id);
    const kept = s.archive.filter((a) => a.kind === "handoff");
    expect(kept).toHaveLength(LIMITS.archivePerKind);
    expect(kept.at(-1)!.content).toBe("v19");
    expect(kept[0].content).toBe("v8");
  });
});
