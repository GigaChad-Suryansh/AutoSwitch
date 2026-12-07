import { expect, test, type Page } from "@playwright/test";
import { createProject, device, editRepo, uniqueName } from "./helpers";

const brain = (page: Page) => page.getByRole("region", { name: "Project brain" });

async function addStep(page: Page, text: string) {
  await page.getByLabel("New roadmap step").fill(text);
  await page.getByRole("button", { name: "Add", exact: true }).click();
}

test("the brain follows the roadmap: empty, then progress, then next step", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("brain"));

  await expect(brain(page)).toContainText("Not planned yet");
  await expect(brain(page)).toContainText("Add a roadmap step");

  await addStep(page, "Build the login page");
  await addStep(page, "Build the logout page");
  await expect(brain(page)).toContainText("Just starting, 0 of 2 steps done");
  await expect(brain(page)).toContainText("Next up: Build the login page");

  await page.getByRole("checkbox", { name: "Build the login page" }).check();
  await expect(brain(page)).toContainText("Building, 1 of 2 steps done");
  await expect(brain(page)).toContainText("Next up: Build the logout page");
  await expect(brain(page).getByRole("progressbar", { name: "Project progress" })).toHaveAttribute("aria-valuenow", "50");

  await page.getByRole("checkbox", { name: "Build the logout page" }).check();
  await expect(brain(page)).toContainText("Roadmap complete");
  await expect(brain(page)).toContainText("Every roadmap step is done");
});

test("shows the time each AI has had", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("time"), "Claude");
  await expect(brain(page)).toContainText(/Time by AI:\s*Claude/);
});

test("puts a push that skipped the review branch at the top of what needs attention", async ({ browser }) => {
  const name = uniqueName("attn");
  const page = await device(browser);
  await createProject(page, name);
  await addStep(page, "Build the login page");

  await editRepo(name, "src/login.ts", "export {};\n", "Add login page"); // an AI pushing to main
  await page.reload();

  await expect(brain(page).getByRole("list", { name: "Needs attention" })).toContainText("1 commit was pushed straight to the default branch.");
  await expect(brain(page)).toContainText("Look at the commits pushed straight to the default branch.");
});
