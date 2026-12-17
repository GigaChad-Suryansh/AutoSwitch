import { expect, test } from "@playwright/test";
import { addStep, createProject, device, stored, uniqueName } from "./helpers";

test("a tab that missed another tab's save doesn't overwrite it", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("tabs"));

  // Another tab saves a goal. Writing localStorage from this page doesn't notify this page, like a sleeping tab missing the event.
  await page.evaluate(() => {
    const list = JSON.parse(localStorage.getItem("autoswitch.projects.v1")!);
    list[0].goal = "Set in the other tab";
    localStorage.setItem("autoswitch.projects.v1", JSON.stringify(list));
  });

  await addStep(page, "a step from this tab"); // this tab still holds the old copy in memory
  const p = await stored(page);
  expect(p.goal).toBe("Set in the other tab");
  expect(p.roadmap.map((r) => r.text)).toContain("a step from this tab");
});
