import { expect, test } from "@playwright/test";
import { addStep, createProject, device, openTab, switchTo, uniqueName } from "./helpers";

test("the project opens on a tree of its AIs, with the roadmap and history on a second tab", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("tree"), "Claude");

  await expect(page.getByRole("tab", { name: "Tree" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("img", { name: /Fractal tree of the AIs that worked on .*: Claude/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Where it stands" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Roadmap", exact: true })).toHaveCount(0);

  await openTab(page, "Roadmap & history");
  await expect(page.getByRole("heading", { name: "Where it stands" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Roadmap", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What happened" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your project tree" })).toHaveCount(0);

  // the tab survives a reload
  await page.reload();
  await expect(page.getByRole("tab", { name: "Roadmap & history" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "What happened" })).toBeVisible();
});

test("every AI is on the tree, and a branch grows when you switch to it", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("grow"), "Claude");
  const names = page.getByRole("list", { name: "AIs on the tree" });

  await expect(names.getByRole("button")).toHaveCount(8);
  await expect(names.getByRole("button", { name: /^Claude\s*, 1 session/ })).toBeVisible();
  await expect(names.getByRole("button", { name: /^ChatGPT\s*, not used yet/ })).toBeVisible();
  await expect(page.getByText("Claude · 1 session")).toBeVisible();
  await expect(page.getByText("working now")).toBeVisible();

  await switchTo(page, "ChatGPT");
  await expect(names.getByRole("button", { name: /^ChatGPT\s*, 1 session/ })).toBeVisible();
  await expect(page.getByText("ChatGPT · 1 session")).toBeVisible(); // the newest AI is the one shown
});

test("picking an AI that hasn't been used says so and leads to its switch button", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("bud"), "Claude");

  await page.getByRole("list", { name: "AIs on the tree" }).getByRole("button", { name: /^Gemini/ }).click();
  await expect(page.getByText("Gemini hasn't worked on this project yet.")).toBeVisible();
  await page.getByRole("button", { name: "Go to Gemini below" }).click();
  await expect(page.locator('[data-agent="gemini"]')).toBeFocused();
});

test("clicking a limb on the tree itself picks that AI", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("click"), "Claude");
  await switchTo(page, "ChatGPT");
  const names = page.getByRole("list", { name: "AIs on the tree" });
  await names.getByRole("button", { name: /^Claude/ }).click();
  await expect(page.getByText("Claude · 1 session")).toBeVisible();

  // Sweep the pointer over the tree: some click must land on ChatGPT's limb.
  const box = (await page.locator("canvas").boundingBox())!;
  let found = false;
  for (let fx = 0.15; fx < 0.9 && !found; fx += 0.03) {
    for (let fy = 0.2; fy < 0.9 && !found; fy += 0.05) {
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
      found = await page.getByText("ChatGPT · 1 session").isVisible();
    }
  }
  expect(found).toBe(true);
});

test("the roadmap still feeds the switch bar from the other tab", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("tabs"), "Claude");
  await addStep(page, "Fix the login bug");
  await expect(page.getByText("Next up: Fix the login bug")).toBeVisible();
});
