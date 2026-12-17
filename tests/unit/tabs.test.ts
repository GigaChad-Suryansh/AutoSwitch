import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@/lib/types";

// Two tabs share one localStorage but each has its own copy in memory. `tabA` is a fresh module instance;
// the "other tab" saves straight into storage, as a second tab would, without telling tabA (a sleeping tab misses the event).
const project = (over: Partial<Project> = {}): Project => ({
  id: "p1", name: "App", goal: "", stack: "", repoUrl: "", createdAt: 1, updatedAt: 1, sessions: [], log: [], handoff: "", roadmap: [], ...over,
});

function fakeStorage() {
  const data = new Map<string, string>();
  let full = false;
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new DOMException("full", "QuotaExceededError");
      data.set(k, v);
    },
    removeItem: (k: string) => void data.delete(k),
    fill: (on: boolean) => (full = on),
  };
}

describe("a stale tab", () => {
  let storage: ReturnType<typeof fakeStorage>;
  beforeEach(() => {
    vi.resetModules();
    storage = fakeStorage();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
  });

  const otherTabSaves = (list: Project[]) => storage.setItem("autoswitch.projects.v1", JSON.stringify(list));

  it("builds its change on what the other tab saved instead of overwriting it", async () => {
    const tabA = await import("@/lib/store");
    tabA.addProject(project());
    tabA.readProjects(); // tab A now holds a copy in memory

    otherTabSaves([project({ updatedAt: 5, log: [{ id: "l1", at: 5, text: "note from tab B", kind: "note" }] })]);
    tabA.updateProject("p1", (p) => ({ ...p, goal: "set in tab A" }));

    const saved = JSON.parse(storage.getItem("autoswitch.projects.v1")!)[0] as Project;
    expect(saved.goal).toBe("set in tab A");
    expect(saved.log.map((l) => l.text)).toEqual(["note from tab B"]); // not lost
  });

  it("keeps a project the other tab added", async () => {
    const tabA = await import("@/lib/store");
    tabA.addProject(project());
    otherTabSaves([project({ id: "p2", name: "From B" }), project()]);
    tabA.addProject(project({ id: "p3", name: "From A" }));
    expect(tabA.readProjects().map((p) => p.id).sort()).toEqual(["p1", "p2", "p3"]);
  });

  it("doesn't bring back a project the other tab deleted", async () => {
    const tabA = await import("@/lib/store");
    tabA.addProject(project());
    tabA.addProject(project({ id: "p2" }));
    otherTabSaves([project({ id: "p2" })]); // tab B deleted p1
    tabA.updateProject("p2", (p) => ({ ...p, goal: "x" }));
    expect(JSON.parse(storage.getItem("autoswitch.projects.v1")!).map((p: Project) => p.id)).toEqual(["p2"]);
  });

  it("reads the newest data for code that runs after an await", async () => {
    const tabA = await import("@/lib/store");
    tabA.addProject(project());
    otherTabSaves([project({ name: "Renamed in B" })]);
    expect(tabA.readProject("p1")?.name).toBe("Renamed in B");
  });

  it("keeps changes that couldn't be saved, since storage hasn't moved on", async () => {
    const tabA = await import("@/lib/store");
    tabA.addProject(project());
    storage.fill(true);
    tabA.updateProject("p1", (p) => ({ ...p, goal: "only in memory" })); // save refused
    tabA.updateProject("p1", (p) => ({ ...p, stack: "next change" }));
    expect(tabA.readProject("p1")).toMatchObject({ goal: "only in memory", stack: "next change" });
  });

  it("works the same for My Files and Archives", async () => {
    const files = await import("@/lib/files");
    const file = (id: string) => ({ id, name: `${id}.md`, content: id, addedAt: 1 });
    expect(files.updateFileStore("p1", (s) => ({ ...s, files: [file("a")] }))).toBe(true);
    storage.setItem("autoswitch.files.v1", JSON.stringify({ p1: { files: [file("a"), file("from-b")], archive: [] }, p2: { files: [file("b2")], archive: [] } }));
    files.updateFileStore("p1", (s) => ({ ...s, files: [...s.files, file("from-a")] }));
    const saved = JSON.parse(storage.getItem("autoswitch.files.v1")!);
    expect(saved.p1.files.map((f: { id: string }) => f.id)).toEqual(["a", "from-b", "from-a"]);
    expect(saved.p2.files).toHaveLength(1);
  });
});
