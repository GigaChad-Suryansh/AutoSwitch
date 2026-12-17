import { expect, test, type Page } from "@playwright/test";
import { addStep, createProject, device, editRepo, repo, uniqueName } from "./helpers";

const warning = (page: Page) => page.getByRole("alert", { name: "Pushed to the default branch" });

test("warns when an AI commits straight to the default branch with review on", async ({ browser }) => {
  const name = uniqueName("direct");
  const page = await device(browser);
  await createProject(page, name);
  await expect(warning(page)).toHaveCount(0); // autoswitch's own setup commits are not reported

  await editRepo(name, "src/login.ts", "export {};\n", "Add login page"); // what Grok did: no branch, no merge
  await page.reload();

  await expect(warning(page)).toBeVisible();
  await expect(warning(page)).toContainText("A commit was pushed straight to the default branch");
  await expect(warning(page)).toContainText("Add login page");

  await warning(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(warning(page)).toHaveCount(0);
  await page.reload();
  await expect(warning(page)).toHaveCount(0); // stays dismissed
});

test("autoswitch's own pushes never trigger the warning", async ({ browser }) => {
  const name = uniqueName("own");
  const page = await device(browser);
  await createProject(page, name);
  await addStep(page, "a step");
  await page.getByRole("button", { name: "Push now" }).click();
  await expect(page.getByText(/Synced/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Push now" })).toBeVisible();
  await expect(warning(page)).toHaveCount(0);
});

test("is not shown when you chose to let the AI push to the default branch", async ({ browser }) => {
  const name = uniqueName("allowed");
  const page = await device(browser);
  await createProject(page, name);
  await page.getByLabel("Review AI pushes first").uncheck();

  await editRepo(name, "src/login.ts", "export {};\n", "Add login page");
  await page.reload();
  await expect(page.getByRole("button", { name: "Push now" })).toBeVisible();
  await expect(warning(page)).toHaveCount(0);
});

test("work that arrives on the review branch is not reported as a direct push", async ({ browser }) => {
  const name = uniqueName("branch");
  const page = await device(browser);
  await createProject(page, name);

  await editRepo(name, "src/login.ts", "export {};\n", "Add login page", "autoswitch");
  await page.reload();
  await expect(page.getByText("AI work is waiting for your review below.")).toBeVisible();
  await expect(warning(page)).toHaveCount(0);
});

test("moves a direct push to the review branch so it can be reviewed", async ({ browser }) => {
  const name = uniqueName("recover");
  const page = await device(browser);
  await createProject(page, name);

  await editRepo(name, "src/login.ts", "export {};\n", "Add login page");
  await page.reload();
  await expect(warning(page)).toBeVisible();

  await warning(page).getByRole("button", { name: /Move to .*autoswitch.* for review/ }).click();
  await expect(page.getByText(/Moved 1 commit to "autoswitch"/)).toBeVisible();

  // The default branch has the code as it was; nothing was deleted.
  const after = await repo(name);
  expect(after?.files["src/login.ts"]).toBeUndefined();
  expect(after?.log[0].message).toContain("Move 1 unreviewed commit");

  // The work now waits for review, and the warning doesn't come back, even after a reload.
  await page.reload();
  await expect(warning(page)).toHaveCount(0);
  await expect(page.getByText("AI work is waiting for your review below.")).toBeVisible();
  await expect(page.getByText("src/login.ts")).toBeVisible();
});
