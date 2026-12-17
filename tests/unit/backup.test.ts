import { describe, expect, it } from "vitest";
import { buildBackup, describeBackup, needsBackup, parseBackup, parseBackupFull } from "@/lib/backup";
import { LIMITS, type FileStore } from "@/lib/files";
import type { Project } from "@/lib/types";

const project = (over: Partial<Project> = {}): Project => ({
  id: "p1", name: "App", goal: "", stack: "", repoUrl: "", createdAt: 1, updatedAt: 2, sessions: [], log: [], handoff: "h", roadmap: [], ...over,
});
const store = (over: Partial<FileStore> = {}): FileStore => ({
  files: [{ id: "f1", name: "spec.md", content: "# Spec", addedAt: 5 }],
  archive: [{ id: "a1", kind: "handoff", name: "HANDOFF.md", content: "old notes", archivedAt: 6 }],
  ...over,
});

describe("backup round trip", () => {
  it("restores projects, files and archives exactly", () => {
    const text = buildBackup([project()], { p1: store() }, Date.UTC(2026, 11, 17));
    const back = parseBackupFull(text);
    expect(back.projects).toHaveLength(1);
    expect(back.files.p1).toEqual(store());
    expect(back.skipped).toBe(0);
    expect(JSON.parse(text)).toMatchObject({ app: "autoswitch", version: 2, exportedAt: "2026-12-17T00:00:00.000Z" });
  });

  it("leaves out files for projects that were deleted, and empty stores", () => {
    const text = buildBackup([project()], { p1: { files: [], archive: [] }, gone: store() });
    expect(JSON.parse(text).files).toEqual({});
  });

  it("does not carry the 'seen' marker, so a restore can't mis-archive", () => {
    const text = buildBackup([project()], { p1: { ...store(), seen: { handoff: "x", roadmap: "y", steps: "[]" } } });
    expect(JSON.parse(text).files.p1.seen).toBeUndefined();
  });

  it("still reads the older plain list of projects", () => {
    const [p] = parseBackup(JSON.stringify([project()]));
    expect(p.id).toBe("p1");
    expect(parseBackupFull(JSON.stringify([project()])).files).toEqual({});
  });

  it("refuses a backup from a newer version instead of dropping what it doesn't know", () => {
    expect(() => parseBackupFull(JSON.stringify({ version: 3, projects: [project()] }))).toThrow(/newer version/);
  });

  it.each(["", "not json", "{}", "[]", '{"version":2,"projects":[]}', '{"version":2,"projects":[{"id":"x"}]}'])("refuses %j", (text) => {
    expect(() => parseBackupFull(text)).toThrow(/valid autoswitch backup/);
  });
});

describe("a backup file is not trusted", () => {
  const wrap = (files: unknown) => JSON.stringify({ version: 2, projects: [project()], files });

  it("skips damaged files and archives but restores the rest", () => {
    const back = parseBackupFull(
      wrap({
        p1: {
          files: [{ id: "ok", name: "a.md", content: "fine", addedAt: 1 }, { id: "", name: "b", content: "x" }, { id: "n", name: "c", content: 7 }, "junk", { id: "bin", name: "d", content: "a\u0000b" }],
          archive: [{ id: "a", kind: "roadmap", content: "r" }, { id: "b", kind: "nonsense", content: "r" }, null],
        },
      }),
    );
    expect(back.files.p1.files.map((f) => f.name)).toEqual(["a.md"]);
    expect(back.files.p1.archive.map((a) => a.kind)).toEqual(["roadmap"]);
    expect(back.skipped).toBe(6);
  });

  it("applies the same limits as adding files by hand", () => {
    const big = (id: string, n: number) => ({ id, name: `${id}.txt`, content: "x".repeat(n), addedAt: 1 });
    const many = Array.from({ length: LIMITS.count + 5 }, (_, i) => big(`m${i}`, 10));
    expect(parseBackupFull(wrap({ p1: { files: many, archive: [] } })).files.p1.files).toHaveLength(LIMITS.count);

    const tooBig = parseBackupFull(wrap({ p1: { files: [big("a", LIMITS.file + 1), big("b", 5)], archive: [] } }));
    expect(tooBig.files.p1.files.map((f) => f.id)).toEqual(["b"]);

    const sevenFiles = Array.from({ length: 8 }, (_, i) => big(`s${i}`, LIMITS.file));
    expect(parseBackupFull(wrap({ p1: { files: sevenFiles, archive: [] } })).files.p1.files.length).toBeLessThanOrEqual(Math.floor(LIMITS.total / LIMITS.file));

    const old = Array.from({ length: LIMITS.archivePerKind + 3 }, (_, i) => ({ id: `o${i}`, kind: "handoff", content: `v${i}`, archivedAt: i }));
    expect(parseBackupFull(wrap({ p1: { files: [], archive: old } })).files.p1.archive).toHaveLength(LIMITS.archivePerKind);
  });

  it("cleans file names: no folders, no duplicates", () => {
    const back = parseBackupFull(wrap({ p1: { files: [{ id: "1", name: "../../etc/passwd", content: "a" }, { id: "2", name: "x/notes.md", content: "b" }, { id: "3", name: "notes.md", content: "c" }], archive: [] } }));
    expect(back.files.p1.files.map((f) => f.name)).toEqual(["passwd", "notes.md", "notes (2).md"]);
  });

  it("ignores files for projects that aren't in the backup", () => {
    const back = parseBackupFull(wrap({ other: store(), p1: store() }));
    expect(Object.keys(back.files)).toEqual(["p1"]);
    expect(back.skipped).toBe(2);
  });

  it("never turns an archive's name into something else", () => {
    const back = parseBackupFull(wrap({ p1: { files: [], archive: [{ id: "a", kind: "handoff", name: "../../x", content: "c", archivedAt: 1 }] } }));
    expect(back.files.p1.archive[0].name).toBe("HANDOFF.md");
  });
});

describe("describeBackup", () => {
  it("counts what's inside", () => {
    expect(describeBackup(parseBackupFull(buildBackup([project()], { p1: store() })))).toBe("1 project, 1 file, 1 archived version");
    expect(describeBackup({ projects: [project(), project({ id: "p2" })], files: {}, skipped: 0 })).toBe("2 projects");
  });
});

describe("needsBackup", () => {
  const DAY = 86_400_000;
  const now = 100 * DAY;
  const linked = project({ github: { repo: "a/b", autoSync: false }, createdAt: 0, updatedAt: 99 * DAY });

  it("stays quiet with nothing at risk: projects saved on GitHub and no files", () => {
    expect(needsBackup([linked], {}, null, now)).toBe(false);
  });

  it("asks when a project with no repo is more than a day old and never backed up", () => {
    expect(needsBackup([project({ createdAt: 0 })], {}, null, now)).toBe(true);
    expect(needsBackup([project({ createdAt: now - DAY / 2 })], {}, null, now)).toBe(false);
  });

  it("counts a linked project's files and archives as at risk", () => {
    expect(needsBackup([linked], { p1: store() }, null, now)).toBe(true);
  });

  it("asks again only for changes after the last backup, and after a week", () => {
    const p = project({ createdAt: 0, updatedAt: 95 * DAY });
    expect(needsBackup([p], {}, 90 * DAY, now)).toBe(true);
    expect(needsBackup([p], {}, 96 * DAY, now)).toBe(false); // nothing changed since
    expect(needsBackup([p], {}, 94 * DAY, 96 * DAY)).toBe(false); // changed, but backed up two days ago
  });
});
