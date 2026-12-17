import { expect, test } from "@playwright/test";
import { createProject, device, editRepo, setChecks, uniqueName } from "./helpers";

const status = (page: import("@playwright/test").Page) => page.getByRole("group", { name: "Latest work status" }).or(page.getByLabel("Latest work status"));

test("a landed commit with failing tests is shown as landed but not passing", async ({ browser }) => {
  const name = uniqueName("health");
  const page = await device(browser);
  await createProject(page, name);

  await editRepo(name, "src/app.ts", "export {};\n", "Add app", "autoswitch");
  await editRepo(name, "src/app.ts", "export const a = 1;\n", "Add app (merged)");
  await setChecks(name, [
    { name: "unit tests", status: "completed", conclusion: "failure" },
    { name: "lint", status: "completed", conclusion: "success" },
  ]);
  await page.reload();

  await expect(status(page)).toBeVisible();
  await expect(status(page)).toContainText("Landed on GitHub");
  await expect(status(page)).toContainText("failing (unit tests)");
  await expect(status(page)).toContainText("Not checked"); // the app itself isn't verified
  await expect(status(page).getByText("doesn't mean the code works")).toBeVisible();
  // The failure also goes into the "Handoff check", which is what the next AI is told.
  await expect(page.getByLabel("Handoff check")).toContainText("Checks are failing on the latest commit (unit tests)");
});

test("passing checks show as passing with no warning", async ({ browser }) => {
  const name = uniqueName("green");
  const page = await device(browser);
  await createProject(page, name);
  await editRepo(name, "src/app.ts", "export {};\n", "Add app");
  await setChecks(name, [{ name: "unit tests", status: "completed", conclusion: "success" }]);
  await page.reload();

  await expect(status(page)).toContainText("passing");
  await expect(status(page).getByText("doesn't mean the code works")).toHaveCount(0);
});
