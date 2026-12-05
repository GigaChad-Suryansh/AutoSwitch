import { expect, test } from "@playwright/test";
import { addNote, createProject, device, editRepo, openFromGitHub, pull, record, RECORD, repo, sessions, switchTo, uniqueName } from "./helpers";

test("two devices share one project without overwriting each other", async ({ browser }) => {
  const name = uniqueName("sync");
  const a = await device(browser);
  await createProject(a, name);
  const b = await device(browser);
  await openFromGitHub(b, name);
  await b.waitForURL(/\/p\//);

  // An AI pushes a handoff while B is out of date; B only adds a note.
  await editRepo(name, "HANDOFF.md", "# HANDOFF\n## Next steps\n1. From the AI\n", "AI work");
  await addNote(b, "note from B");
  await addNote(a, "note from A");
  await expect.poll(async () => (await record(name)).log.map((l: { text: string }) => l.text)).toEqual(expect.arrayContaining(["note from A", "note from B"]));
  expect((await repo(name))!.files["HANDOFF.md"]).toContain("From the AI");

  // Both switch at about the same time, then catch up.
  await switchTo(a, "Grok");
  await switchTo(b, "Gemini");
  await expect(async () => {
    await pull(a);
    await pull(b);
    expect(await sessions(a)).toHaveLength(3);
    expect(await sessions(a)).toEqual(await sessions(b));
  }).toPass({ intervals: [3000] });
  expect((await sessions(a)).filter((s) => !s.endedAt)).toHaveLength(1);

  // Syncing settles instead of committing forever.
  await a.waitForTimeout(5000);
  const count = (await repo(name))!.log.length;
  await a.waitForTimeout(5000);
  expect((await repo(name))!.log.length).toBe(count);
});

test("a broken project record is reported, not overwritten", async ({ browser }) => {
  const name = uniqueName("broken");
  const a = await device(browser);
  await createProject(a, name);
  await editRepo(name, RECORD, "{broken", "oops");
  await addNote(a, "after the break");
  await expect(a.getByText(/can't be read/)).toBeVisible();
  expect((await repo(name))!.files[RECORD]).toBe("{broken");

  const b = await device(browser);
  await openFromGitHub(b, name);
  await expect(b.getByText(/can't be read/)).toBeVisible();
});
