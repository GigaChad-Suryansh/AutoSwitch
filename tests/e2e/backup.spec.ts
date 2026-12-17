import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { addStep, createProject, device, openTab, uniqueName } from "./helpers";

const folder = (page: Page, title: string) => page.getByRole("button", { name: new RegExp(`^${title}, \\d+ items?$`) });

test("a backup brings back My Files and Archives, not just the project", async ({ browser }) => {
  const name = uniqueName("restore");
  const page = await device(browser);
  await createProject(page, name);
  await addStep(page, "first step");
  await addStep(page, "second step"); // changing the steps archives the earlier roadmap
  await openTab(page, "Files");
  await page.getByLabel("Choose files to add").setInputFiles({ name: "spec.md", mimeType: "text/markdown", buffer: Buffer.from("# Spec\nLogin must be fast.") });
  await expect(folder(page, "My Files")).toHaveAccessibleName("My Files, 1 item");
  const archived = await folder(page, "Archives").getAttribute("aria-label");
  expect(archived).not.toBe("Archives, 0 items");

  await page.goto("/");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download backup" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^autoswitch-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const saved = JSON.parse(readFileSync(await download.path(), "utf8"));
  expect(saved.version).toBe(2);
  expect(Object.values<{ files: unknown[] }>(saved.files)[0].files).toHaveLength(1);

  // The browser forgets everything (cleared site data), then the backup is restored.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByText("Start your first project")).toBeVisible();
  await page.locator("input[type=file]").setInputFiles({ name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(saved)) });
  page.once("dialog", (d) => d.dismiss()); // "link to this repo?" - restore without the link
  await expect(page.getByText(/Restored 1 project, 1 file, \d+ archived version/)).toBeVisible();

  await page.getByRole("link", { name: new RegExp(name) }).click();
  await openTab(page, "Files");
  await expect(folder(page, "My Files")).toHaveAccessibleName("My Files, 1 item");
  await expect(folder(page, "Archives")).toHaveAttribute("aria-label", archived!);
  await folder(page, "My Files").click();
  await page.getByRole("button", { name: "View spec.md" }).click();
  await expect(page.getByText("Login must be fast.")).toBeVisible();
});

test("says so when the browser can't save, and clears once it can", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("full"));
  const banner = page.getByRole("alert", { name: "Your browser couldn't save" });
  await expect(banner).toHaveCount(0);

  await page.evaluate(() => {
    const real = Storage.prototype.setItem;
    (window as unknown as { __real: typeof real }).__real = real;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k.startsWith("autoswitch.projects")) throw new DOMException("full", "QuotaExceededError");
      return real.call(this, k, v);
    };
  });
  await addStep(page, "a step that can't be saved");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("couldn't save your latest changes");

  await page.evaluate(() => {
    Storage.prototype.setItem = (window as unknown as { __real: typeof Storage.prototype.setItem }).__real;
  });
  await addStep(page, "a step that can");
  await expect(banner).toHaveCount(0);
});
