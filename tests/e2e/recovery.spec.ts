import { expect, test, type Page } from "@playwright/test";
import { createProject, deleteInRepo, device, editRepo, repo, uniqueName } from "./helpers";

const ROADMAP = "ROADMAP.md";
const aiRoadmap = (name: string) => `# ROADMAP — ${name}\n\n- [ ] AI step\n`;
const banner = (page: Page) => page.getByText(/GitHub has a newer HANDOFF.md or ROADMAP.md, and this page has changes too/);

async function addStep(page: Page, text: string) {
  await page.getByLabel("New roadmap step").fill(text);
  await page.getByRole("button", { name: "Add", exact: true }).click();
}

test("auto-sync never overwrites an AI's newer file; it asks which to keep", async ({ browser }) => {
  const name = uniqueName("clash");
  const page = await device(browser);
  await createProject(page, name);

  // An AI updates ROADMAP.md on GitHub; this page hasn't pulled yet and gets its own edit.
  await editRepo(name, ROADMAP, aiRoadmap(name), "AI work");
  await addStep(page, "my step");

  await expect(banner(page)).toBeVisible();
  expect((await repo(name))!.files[ROADMAP]).toBe(aiRoadmap(name)); // not pushed over

  await page.getByRole("button", { name: "Use GitHub's version" }).click();
  await expect(banner(page)).toBeHidden();
  await expect(page.getByRole("checkbox", { name: "AI step" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "my step" })).toHaveCount(0);
  expect((await repo(name))!.files[ROADMAP]).toBe(aiRoadmap(name));
});

test("'Keep mine and push it' does overwrite, once you've chosen it", async ({ browser }) => {
  const name = uniqueName("keepmine");
  const page = await device(browser);
  await createProject(page, name);
  await editRepo(name, ROADMAP, aiRoadmap(name), "AI work");
  await addStep(page, "my step");
  await expect(banner(page)).toBeVisible();

  await page.getByRole("button", { name: "Keep mine and push it" }).click();
  await expect(banner(page)).toBeHidden();
  await expect.poll(async () => (await repo(name))!.files[ROADMAP]).toContain("my step");
  await expect(page.getByText("Sync failed")).toHaveCount(0);
});

test("'Push now' with nothing changed here takes GitHub's newer file instead of replacing it", async ({ browser }) => {
  const name = uniqueName("pushnow");
  const page = await device(browser);
  await createProject(page, name);
  await editRepo(name, ROADMAP, aiRoadmap(name), "AI work");

  await page.getByRole("button", { name: "Push now" }).click();
  await expect(page.getByRole("checkbox", { name: "AI step" })).toBeVisible();
  expect((await repo(name))!.files[ROADMAP]).toBe(aiRoadmap(name));
  await expect(page.getByText("Sync failed")).toHaveCount(0);
});

test("a file deleted on GitHub is put back, not treated as a conflict", async ({ browser }) => {
  const name = uniqueName("deleted");
  const page = await device(browser);
  await createProject(page, name);
  await addStep(page, "first step");
  await expect.poll(async () => (await repo(name))!.files[ROADMAP]).toContain("first step");

  await deleteInRepo(name, ROADMAP, "removed");
  expect((await repo(name))!.files[ROADMAP]).toBeUndefined();
  await addStep(page, "second step");
  await expect.poll(async () => (await repo(name))!.files[ROADMAP]).toContain("second step");
  await expect(banner(page)).toHaveCount(0);
});
