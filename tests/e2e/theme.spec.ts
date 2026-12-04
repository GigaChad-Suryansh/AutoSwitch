import { expect, test } from "@playwright/test";

test("the theme choice overrides the system and is remembered", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await background();

  await page.getByLabel("Theme").selectOption("dark");
  await expect.poll(background).toBe("rgb(0, 0, 0)");
  await page.reload();
  await expect(page.getByLabel("Theme")).toHaveValue("dark");
  expect(await background()).toBe("rgb(0, 0, 0)");

  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByLabel("Theme").selectOption("light");
  await expect.poll(background).toBe(light);

  await page.getByLabel("Theme").selectOption("system");
  await expect.poll(background).toBe("rgb(0, 0, 0)");
});

test("the header fits a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  await expect(page.getByLabel("Theme")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
