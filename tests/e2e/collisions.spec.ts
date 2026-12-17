import { expect, test, type APIRequestContext } from "@playwright/test";
import { editRepo, injectFault, repo, uniqueName } from "./helpers";

// API-level tests of the write path: stale versions, simultaneous writers, and GitHub misbehaving mid-write.
async function signedInRepo(request: APIRequestContext, base: string) {
  const name = uniqueName(base);
  expect((await request.post("/api/auth/token", { data: { token: "ghp_faketoken1234567890" } })).ok()).toBe(true);
  const made = await request.post("/api/github/repos", { data: { name, private: false, files: [{ path: "HANDOFF.md", content: "# start\n" }] } });
  expect(made.ok()).toBe(true);
  const full = `tester/${name}`;
  return {
    name,
    full,
    put: (data: object) => request.put("/api/github/files", { data }),
    shaOf: async (path: string) => {
      const r = await request.get(`/api/github/files?repo=${encodeURIComponent(full)}&paths=${encodeURIComponent(path)}`);
      return ((await r.json()).files[path]?.sha ?? null) as string | null;
    },
    commits: async () => (await repo(name))!.log.length,
  };
}

test.describe("stale versions", () => {
  test("a write based on an old version is refused, and nothing is committed", async ({ request }) => {
    const { name, full, put, shaOf, commits } = await signedInRepo(request, "stale1");
    const reviewed = await shaOf("HANDOFF.md");
    await editRepo(name, "HANDOFF.md", "# theirs\n", "someone else"); // changes after the review
    const before = await commits();

    const res = await put({ repo: full, message: "mine", files: [{ path: "HANDOFF.md", content: "# mine\n" }], expect: { "HANDOFF.md": reviewed } });
    expect(res.status()).toBe(409);
    expect((await res.json()).error).toMatch(/changed on GitHub since you reviewed it/);
    expect(await commits()).toBe(before);
    expect((await repo(name))!.files["HANDOFF.md"]).toBe("# theirs\n");
  });

  test("a current version goes through, and its new sha is the next review's baseline", async ({ request }) => {
    const { name, full, put, shaOf } = await signedInRepo(request, "fresh");
    const first = await put({ repo: full, message: "one", files: [{ path: "HANDOFF.md", content: "# one\n" }], expect: { "HANDOFF.md": await shaOf("HANDOFF.md") } });
    expect(first.status()).toBe(200);
    const { shas } = await first.json();
    expect(shas["HANDOFF.md"]).toBe(await shaOf("HANDOFF.md"));

    const second = await put({ repo: full, message: "two", files: [{ path: "HANDOFF.md", content: "# two\n" }], expect: { "HANDOFF.md": shas["HANDOFF.md"] } });
    expect(second.status()).toBe(200);
    expect((await repo(name))!.files["HANDOFF.md"]).toBe("# two\n");
  });

  test("a file that was supposed not to exist, but now does, is refused; one that's really missing is created", async ({ request }) => {
    const { name, full, put } = await signedInRepo(request, "absent");
    await editRepo(name, "notes.md", "someone got here first\n", "someone else");
    const clash = await put({ repo: full, message: "mine", files: [{ path: "notes.md", content: "mine\n" }], expect: { "notes.md": null } });
    expect(clash.status()).toBe(409);
    expect((await repo(name))!.files["notes.md"]).toBe("someone got here first\n");

    const fresh = await put({ repo: full, message: "mine", files: [{ path: "new.md", content: "mine\n" }], expect: { "new.md": null } });
    expect(fresh.status()).toBe(200);
  });

  test("one stale file stops the whole write: the other files in it are not committed either", async ({ request }) => {
    const { name, full, put, shaOf, commits } = await signedInRepo(request, "atomic");
    const reviewed = await shaOf("HANDOFF.md");
    await editRepo(name, "HANDOFF.md", "# theirs\n", "someone else");
    const before = await commits();

    const res = await put({
      repo: full,
      message: "two files",
      files: [{ path: "HANDOFF.md", content: "# mine\n" }, { path: "ROADMAP.md", content: "- [ ] step\n" }],
      expect: { "HANDOFF.md": reviewed, "ROADMAP.md": null },
    });
    expect(res.status()).toBe(409);
    expect(await commits()).toBe(before);
    expect((await repo(name))!.files["ROADMAP.md"]).toBeUndefined();
  });
});

test.describe("simultaneous writers", () => {
  test("six writers holding the same reviewed version: exactly one wins, the others are refused", async ({ request }) => {
    const { name, full, put, shaOf, commits } = await signedInRepo(request, "cas");
    const reviewed = await shaOf("HANDOFF.md");
    const before = await commits();

    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) => put({ repo: full, message: `writer ${i}`, files: [{ path: "HANDOFF.md", content: `# writer ${i}\n` }], expect: { "HANDOFF.md": reviewed } })),
    );
    const statuses = results.map((r) => r.status());
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(5);

    const winner = statuses.indexOf(200);
    expect((await repo(name))!.files["HANDOFF.md"]).toBe(`# writer ${winner}\n`);
    expect(await commits()).toBe(before + 1);
  });

  test("unchecked writers to one file all succeed; the file is exactly one writer's whole content", async ({ request }) => {
    const { name, full, put, commits } = await signedInRepo(request, "last");
    const before = await commits();
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) => put({ repo: full, message: `w${i}`, files: [{ path: "HANDOFF.md", content: `# writer ${i}\nline two ${i}\n` }] })),
    );
    expect(results.map((r) => r.status())).toEqual([200, 200, 200, 200, 200, 200]);
    expect((await repo(name))!.files["HANDOFF.md"]).toMatch(/^# writer (\d)\nline two \1\n$/); // never a mix
    expect(await commits()).toBe(before + 6);
  });
});

test.describe("GitHub moving the branch mid-write", () => {
  test("a collision is retried on top of the other writer's commit, keeping their work", async ({ request }) => {
    const { name, full, put, commits } = await signedInRepo(request, "retry");
    const before = await commits();
    await injectFault(name, { refInterleave: 2 }); // two other writers get in first

    const res = await put({ repo: full, message: "mine", files: [{ path: "mine.md", content: "mine\n" }] });
    expect(res.status()).toBe(200);
    const files = (await repo(name))!.files;
    expect(files["mine.md"]).toBe("mine\n");
    expect(Object.keys(files).filter((f) => f.startsWith("other-writer-"))).toHaveLength(2);
    expect(await commits()).toBe(before + 2 + 1);
  });

  test("a collision that changes the file you reviewed is refused on the retry, not overwritten", async ({ request }) => {
    const { name, full, put, shaOf } = await signedInRepo(request, "retrystale");
    const reviewed = await shaOf("HANDOFF.md");
    await injectFault(name, { refInterleave: 1, interleavePath: "HANDOFF.md" }); // the other writer changes the file I reviewed
    const before = (await repo(name))!.log.length;

    const res = await put({ repo: full, message: "mine", files: [{ path: "HANDOFF.md", content: "# mine\n" }], expect: { "HANDOFF.md": reviewed } });
    expect(res.status()).toBe(409);
    expect((await res.json()).error).toMatch(/changed on GitHub since you reviewed it/);
    expect((await repo(name))!.files["HANDOFF.md"]).toBe("from another writer\n"); // theirs, not overwritten
    expect((await repo(name))!.log).toHaveLength(before + 1); // only their commit
  });

  test("a collision on a different file than the one you reviewed doesn't block you", async ({ request }) => {
    const { name, full, put, shaOf } = await signedInRepo(request, "retryother");
    const reviewed = await shaOf("HANDOFF.md");
    await injectFault(name, { refInterleave: 1 });
    const res = await put({ repo: full, message: "mine", files: [{ path: "HANDOFF.md", content: "# mine\n" }], expect: { "HANDOFF.md": reviewed } });
    expect(res.status()).toBe(200);
    expect((await repo(name))!.files["HANDOFF.md"]).toBe("# mine\n");
  });

  test("when GitHub keeps changing, it gives up cleanly: none of the write lands, the others' work does", async ({ request }) => {
    const { name, full, put, commits } = await signedInRepo(request, "giveup");
    const before = await commits();
    await injectFault(name, { refInterleave: 10 });

    const res = await put({
      repo: full,
      message: "two files",
      files: [{ path: "a.md", content: "a\n" }, { path: "b.md", content: "b\n" }],
    });
    expect(res.status()).toBe(409);
    expect((await res.json()).error).toMatch(/kept changing while saving, so nothing was committed/);
    const files = (await repo(name))!.files;
    expect(files["a.md"]).toBeUndefined();
    expect(files["b.md"]).toBeUndefined();
    expect(await commits()).toBe(before + 4); // only the four other-writer commits (the retry limit)
  });
});

test.describe("GitHub failing mid-write", () => {
  test("a server error while updating the branch leaves the repo untouched", async ({ request }) => {
    const { name, full, put, commits } = await signedInRepo(request, "ref500");
    const before = await commits();
    await injectFault(name, { ref500: 1 });

    const res = await put({ repo: full, message: "mine", files: [{ path: "a.md", content: "a\n" }] });
    expect(res.ok()).toBe(false);
    expect(res.status()).toBe(500);
    expect(await commits()).toBe(before);
    expect((await repo(name))!.files["a.md"]).toBeUndefined();

    // Trying again once GitHub recovers works.
    expect((await put({ repo: full, message: "retry", files: [{ path: "a.md", content: "a\n" }] })).status()).toBe(200);
    expect((await repo(name))!.files["a.md"]).toBe("a\n");
  });

  test("a server error while uploading file contents leaves the repo untouched", async ({ request }) => {
    const { name, full, put, commits } = await signedInRepo(request, "blob500");
    const before = await commits();
    await injectFault(name, { blob500: 1 });

    const res = await put({ repo: full, message: "mine", files: [{ path: "a.md", content: "a\n" }, { path: "b.md", content: "b\n" }] });
    expect(res.ok()).toBe(false);
    expect(await commits()).toBe(before);
    expect((await repo(name))!.files["a.md"]).toBeUndefined();
  });
});
