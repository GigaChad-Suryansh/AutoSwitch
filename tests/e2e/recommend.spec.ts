import { expect, test, type Page } from "@playwright/test";
import { createProject, device, uniqueName } from "./helpers";

async function addStep(page: Page, text: string) {
  await page.getByLabel("New roadmap step").fill(text);
  await page.getByRole("button", { name: "Add", exact: true }).click();
}

test("suggests one AI for the next roadmap step, and follows the step", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("rec"));

  await addStep(page, "Fix the login bug");
  await expect(page.getByText(/Suggested for fixing a bug:/)).toBeVisible();
  await expect(page.getByText("Suggested", { exact: true })).toHaveCount(1);

  await page.getByRole("checkbox", { name: "Fix the login bug" }).check();
  await addStep(page, "Write tests for login");
  await expect(page.getByText(/Suggested for writing tests:/)).toBeVisible();
});

test("makes no suggestion when there is no next step", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("rec-none"));
  await expect(page.getByText(/Suggested for/)).toHaveCount(0);
});
