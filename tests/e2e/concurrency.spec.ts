import { expect, test, type APIRequestContext } from "@playwright/test";
import { repo, uniqueName } from "./helpers";

// These talk to the API directly, so they test the server's write path without a browser page.
async function signedInRepo(request: APIRequestContext, base: string) {
  const name = uniqueName(base);
  expect((await request.post("/api/auth/token", { data: { token: "ghp_faketoken1234567890" } })).ok()).toBe(true);
  const made = await request.post("/api/github/repos", { data: { name, private: false, files: [{ path: "HANDOFF.md", content: "# start\n" }] } });
  expect(made.ok()).toBe(true);
  return { name, full: `tester/${name}`, put: (data: object) => request.put("/api/github/files", { data }) };
}

test("several writers at once all land, and none overwrite another's files", async ({ request }) => {
  const { name, full, put } = await signedInRepo(request, "race");
  const writers = Array.from({ length: 6 }, (_, i) => i);

  const results = await Promise.all(
    writers.map((i) => put({ repo: full, message: `writer ${i}`, files: [{ path: `notes/${i}.md`, content: `from writer ${i}\n` }] })),
  );

  expect(results.map((r) => r.status())).toEqual(writers.map(() => 200));
  const files = (await repo(name))!.files;
  for (const i of writers) expect(files[`notes/${i}.md`]).toBe(`from writer ${i}\n`);
  expect(files["HANDOFF.md"]).toBe("# start\n"); // untouched files survive every retry
});

test("a writer who reviewed an old version of a file is refused, even in a race", async ({ request }) => {
  const { name, full, put } = await signedInRepo(request, "stale");
  const seen = await request.get(`/api/github/files?repo=${encodeURIComponent(full)}&paths=HANDOFF.md`);
  const reviewed = (await seen.json()).files["HANDOFF.md"].sha as string;

  // Someone else changes HANDOFF.md while others write elsewhere at the same moment.
  const [mine, theirs, other] = await Promise.all([
    put({ repo: full, message: "mine", files: [{ path: "HANDOFF.md", content: "# mine\n" }], expect: { "HANDOFF.md": reviewed } }),
    put({ repo: full, message: "theirs", files: [{ path: "HANDOFF.md", content: "# theirs\n" }] }),
    put({ repo: full, message: "other", files: [{ path: "other.md", content: "other\n" }] }),
  ]);

  expect(theirs.status()).toBe(200);
  expect(other.status()).toBe(200);
  // "mine" either went in just before "theirs" (which then replaced it, as an unchecked write may) or was
  // refused. It can never land on top of "theirs", because its review no longer matches.
  const files = (await repo(name))!.files;
  expect(files["other.md"]).toBe("other\n");
  expect(files["HANDOFF.md"]).toBe("# theirs\n");
  expect([200, 409]).toContain(mine.status());
  if (mine.status() === 409) expect((await mine.json()).error).toMatch(/changed on GitHub since you reviewed it/);
});

test("a write with an out-of-date review is refused and commits nothing", async ({ request }) => {
  const { name, full, put } = await signedInRepo(request, "conflict");
  const before = (await repo(name))!.log.length;
  const res = await put({ repo: full, message: "stale", files: [{ path: "HANDOFF.md", content: "# stale\n" }], expect: { "HANDOFF.md": "0".repeat(40) } });
  expect(res.status()).toBe(409);
  expect((await repo(name))!.log).toHaveLength(before);
  expect((await repo(name))!.files["HANDOFF.md"]).toBe("# start\n");
});
