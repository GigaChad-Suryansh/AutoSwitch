import { expect, test } from "@playwright/test";
import { createProject, device, editRepo, pull, repo, switchBar, uniqueName } from "./helpers";

const file = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n") + "\n";
const reply = (body: string) => `FILE: index.html\n\`\`\`\`\n${body}\n\`\`\`\`\n`;

test("shows the changes, and holds a risky commit until you confirm", async ({ browser }) => {
  const name = uniqueName("diff");
  const page = await device(browser);
  await createProject(page, name);
  await editRepo(name, "index.html", file, "AI work");

  await page.getByLabel("AI reply", { exact: true }).fill(reply("line 0"));
  const commit = page.getByRole("button", { name: "Commit 1 file to GitHub" });
  await expect(page.getByText(/only part of the file/)).toBeVisible();
  await expect(commit).toBeDisabled();
  await page.getByLabel(/checked the warnings/).check();
  await expect(commit).toBeEnabled();

  // The file changes on GitHub after the review: the commit is refused.
  await editRepo(name, "index.html", `${file}more\n`, "AI work again");
  await commit.click();
  await expect(page.getByText(/changed on GitHub since you reviewed it/)).toBeVisible();
  expect((await repo(name))!.files["index.html"]).toContain("line 29");

  await page.getByLabel(/checked the warnings/).check();
  await commit.click();
  await expect.poll(async () => (await repo(name))!.files["index.html"]).toBe("line 0\n");
});

test("points out a handoff that doesn't match the repo", async ({ browser }) => {
  const name = uniqueName("verify");
  const page = await device(browser);
  await createProject(page, name);
  await editRepo(name, "HANDOFF.md", "# HANDOFF\n## Next steps\n1. x\n## Key files\n- missing.js: gone\n", "AI handoff");
  await pull(page);
  await page.reload();
  await expect(switchBar(page).getByRole("group", { name: "Handoff check" })).toContainText("missing.js");
});

test("protects the server and explains privacy", async ({ page, request }) => {
  const blocked = await request.post("/api/auth/logout", { headers: { origin: "https://evil.example" } });
  expect(blocked.status()).toBe(403);
  const res = await page.goto("/");
  expect(res!.headers()["x-frame-options"]).toBe("DENY");
  await page.getByRole("link", { name: "Privacy and security" }).click();
  await expect(page.getByRole("heading", { name: "Your GitHub token" })).toBeVisible();

  // The token cookie can't be read by page scripts.
  await page.request.post("/api/auth/token", { data: { token: "ghp_faketoken1234567890" } });
  const cookie = (await page.context().cookies()).find((c) => c.name === "as_gh_token")!;
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax" });
});
