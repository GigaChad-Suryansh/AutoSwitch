import { expect, test } from "@playwright/test";
import { addNote, createProject, device, editRepo, repo, sessions, stored, switchBar, uniqueName } from "./helpers";

const fakeToken = "ghp_" + "a1".repeat(18);

test("AI work on the review branch waits until you merge it", async ({ browser }) => {
  const name = uniqueName("branch");
  const page = await device(browser);
  await createProject(page, name, "Grok");
  await editRepo(name, "config.js", `const t = "${fakeToken}"\n`, "AI work", "autoswitch");
  await page.reload();

  const review = page.getByRole("group", { name: "AI work to review" });
  await expect(review).toContainText("1 commit on the autoswitch branch");
  await switchBar(page).locator("div.grid button", { hasText: "Claude" }).click();
  await expect(switchBar(page).getByRole("alert")).toContainText("Review and merge");
  expect(await sessions(page)).toHaveLength(1);

  const merge = review.getByRole("button", { name: "Merge into main" });
  await expect(review).toContainText("looks like a GitHub token");
  await expect(merge).toBeDisabled();
  expect((await repo(name))!.files["config.js"]).toBeUndefined();
  await review.getByLabel(/checked these/).check();
  await merge.click();
  await expect(review).toBeHidden();
  expect((await repo(name))!.files["config.js"]).toContain(fakeToken);
});

test("a key typed into a note is not auto-synced", async ({ browser }) => {
  const name = uniqueName("secret");
  const page = await device(browser);
  await createProject(page, name);
  await addNote(page, `token ${fakeToken}`);
  await expect(page.getByText(/Not pushed: .* looks like a GitHub token/)).toBeVisible();
  expect(JSON.stringify((await repo(name))!.files)).not.toContain(fakeToken);
});

test("a backup can't switch on syncing to a repo", async ({ browser }) => {
  const page = await device(browser);
  await page.goto("/");
  const backup = [
    { id: "imported1", name: "From a file", goal: "", stack: "", repoUrl: "", createdAt: 1, updatedAt: 1, sessions: [], log: [], handoff: "x", roadmap: [], github: { repo: "tester/anything", autoSync: true } },
  ];
  await page.locator("input[type=file]").setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(page.getByRole("link", { name: /From a file/ })).toBeVisible();
  expect((await stored(page)).github).toEqual({ repo: "tester/anything", autoSync: false });

  await page.locator("input[type=file]").setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from('[{"id":"x"}]') });
  await expect(page.getByText("That file isn't a valid autoswitch backup")).toBeVisible();
});
