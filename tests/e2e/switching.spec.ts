import { expect, test } from "@playwright/test";
import { createProject, device, record, repo, sessions, switchBar, switchTo, uniqueName } from "./helpers";

test("warns before losing work, and reopens an earlier chat", async ({ browser }) => {
  const name = uniqueName("switch");
  const page = await device(browser);
  await createProject(page, name, "ChatGPT");
  const bar = switchBar(page);

  await page.getByLabel(/To come back to this chat/).fill("https://chatgpt.com/c/abc123");
  await bar.getByRole("button", { name: "Save chat" }).click();

  // Nothing from ChatGPT is on GitHub yet, so the switch is held.
  await bar.locator("div.grid button", { hasText: "Grok" }).click();
  await expect(bar.getByRole("alert")).toContainText("Nothing from ChatGPT");
  expect(await sessions(page)).toHaveLength(1);

  await page.getByLabel("Last AI reply").fill("FILE: index.html\n````\n<h1>fixed</h1>\n````\n");
  await bar.getByRole("button", { name: /Commit 1 file to GitHub/ }).click();
  await expect(bar.getByText(/work is on GitHub. Click Grok/)).toBeVisible();
  expect((await repo(name))!.files["index.html"]).toContain("fixed");

  await switchTo(page, "Grok");
  await expect(bar.locator("div.grid button", { hasText: "ChatGPT" })).toContainText("Back to your chat");
  await switchTo(page, "ChatGPT");
  const opened = await page.evaluate(() => (window as unknown as { opened: string[] }).opened);
  expect(opened.at(-1)).toBe("https://chatgpt.com/c/abc123");
  await expect.poll(async () => (await record(name)).sessions.at(-1).chatUrl).toBe("https://chatgpt.com/c/abc123");
});

test("undoes a wrong switch and pauses the timer", async ({ browser }) => {
  const name = uniqueName("undo");
  const page = await device(browser);
  await createProject(page, name);

  await switchTo(page, "Gemini");
  await page.getByRole("button", { name: "Undo switch to Gemini" }).click();
  await expect.poll(async () => (await sessions(page)).map((s) => [s.agentId, s.endedAt])).toEqual([["claude", undefined]]);

  await page.getByRole("button", { name: "Pause timer" }).click();
  await expect(switchBar(page).getByRole("heading", { name: "Resume with" })).toBeVisible();
  await expect.poll(async () => (await record(name)).sessions.find((s: { removed?: boolean }) => !s.removed).endReason).toBe("Paused");
});
