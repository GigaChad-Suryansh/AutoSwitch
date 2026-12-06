import { expect, test } from "@playwright/test";

// A fresh `page` has no GitHub cookie: nobody is signed in.
const dialog = (page: import("@playwright/test").Page) => page.getByRole("dialog", { name: "Connect GitHub" });

test("signed out, 'New project' asks you to sign in instead of opening the form", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: /GitHub/ }).first()).toBeVisible(); // status has loaded
  await page.getByRole("link", { name: "New project" }).click();
  await expect(dialog(page)).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { name: "New project" })).toBeHidden();
});

test("signed out, the new-project and project pages can't be opened by URL", async ({ page }) => {
  for (const url of ["/new", "/p/anything"]) {
    await page.goto(url);
    await expect(dialog(page)).toBeVisible();
    await expect(page).toHaveURL(/\/$/); // the ?connect param is tidied away
    await expect(page.getByPlaceholder(/Expense splitter/)).toHaveCount(0);
  }
});

test("signed out, the GitHub API refuses everything", async ({ request }) => {
  const calls = [
    request.get("/api/github/repos"),
    request.post("/api/github/repos", { data: { name: "x", private: false, files: [] } }),
    request.put("/api/github/files", { data: { repo: "tester/x", files: [{ path: "a.txt", content: "a" }], message: "m" } }),
    request.get("/api/github/tree?repo=tester/x"),
    request.post("/api/github/review", { data: { repo: "tester/x", head: "autoswitch" } }),
  ];
  for (const res of await Promise.all(calls)) expect(res.status()).toBe(401);
});

test("after signing in, you land on the page you were trying to reach", async ({ page }) => {
  await page.goto("/new");
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByLabel("GitHub token").fill("ghp_faketoken1234567890");
  await dialog(page).getByRole("button", { name: "Connect with token" }).click();
  await expect(page).toHaveURL(/\/new$/);
  await expect(page.getByRole("heading", { name: "New project" })).toBeVisible();
});
