import { expect, test } from "@playwright/test";
import { addStep, createProject, device, tickStep, uniqueName } from "./helpers";

test("suggests one AI for the next roadmap step, and follows the step", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("rec"));

  await addStep(page, "Fix the login bug");
  await expect(page.getByText(/Suggested for fixing a bug:/)).toBeVisible();
  await expect(page.getByText("Suggested", { exact: true })).toHaveCount(1);

  await tickStep(page, "Fix the login bug");
  await addStep(page, "Write tests for login");
  await expect(page.getByText(/Suggested for writing tests:/)).toBeVisible();
});

test("makes no suggestion when there is no next step", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("rec-none"));
  await expect(page.getByText(/Suggested for/)).toHaveCount(0);
});
