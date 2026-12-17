import { expect, type Browser, type Page } from "@playwright/test";
import type { Project } from "../../src/lib/types";

const FAKE = "http://localhost:4599";
export const RECORD = ".autoswitch/project.json";

type Repo = { files: Record<string, string>; log: { message: string; files: string[] }[] };

export const repo = async (name: string): Promise<Repo | undefined> => (await (await fetch(`${FAKE}/_state`)).json())[`tester/${name}`];
export const record = async (name: string) => JSON.parse((await repo(name))?.files[RECORD] ?? "null");
export const editRepo = (name: string, path: string, content: string, message: string, branch?: string) =>
  fetch(`${FAKE}/_edit`, { method: "POST", body: JSON.stringify({ repo: `tester/${name}`, path, content, message, branch }) });

export const deleteInRepo = (name: string, path: string, message: string) =>
  fetch(`${FAKE}/_edit`, { method: "POST", body: JSON.stringify({ repo: `tester/${name}`, path, message, delete: true }) });

export const stored = (page: Page): Promise<Project> => page.evaluate(() => JSON.parse(localStorage.getItem("autoswitch.projects.v1")!)[0]);
export const sessions = async (page: Page) => (await stored(page)).sessions.filter((s) => !s.removed);

/** A separate browser with GitHub connected. AI websites are never actually opened. */
export async function device(browser: Browser) {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    const w = window as unknown as { opened: string[] };
    w.opened = [];
    window.open = (url) => {
      w.opened.push(String(url));
      return null;
    };
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const res = await context.request.post("/api/auth/token", { data: { token: "ghp_faketoken1234567890" } });
  expect(res.ok()).toBe(true);
  const page = await context.newPage();
  page.on("dialog", (d) => d.accept());
  return page;
}

export const uniqueName = (base: string) => `${base}-${Date.now().toString(36)}`;

export async function createProject(page: Page, name: string, ai = "Claude") {
  await page.goto("/new");
  await page.getByPlaceholder(/Expense splitter/).fill(name);
  await page.getByRole("radio", { name: new RegExp(`^${ai}`) }).click();
  await page.getByRole("button", { name: /Create repo and start/ }).click();
  await page.waitForURL(/\/p\//);
  await expect.poll(() => record(name)).not.toBeNull();
}

export async function openFromGitHub(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open a project from GitHub" }).click();
  await page.getByLabel("Repo to open").fill(`tester/${name}`);
  await page.getByRole("button", { name: "Open", exact: true }).click();
}

export const switchBar = (page: Page) => page.locator("section[aria-labelledby=switch]");

/** Switches AI, confirming if autoswitch warns that nothing has reached GitHub. */
export async function switchTo(page: Page, ai: string) {
  const bar = switchBar(page);
  const tile = bar.locator("div.grid button", { hasText: ai });
  const before = (await sessions(page)).length;
  await tile.click();
  await expect(async () => {
    if ((await sessions(page)).length > before) return;
    const skip = bar.getByRole("button", { name: `Switch to ${ai} without it` });
    if (await skip.isVisible()) await skip.click({ timeout: 1000 });
    else if (await bar.getByRole("status").filter({ hasText: `Click ${ai}` }).isVisible()) await tile.click({ timeout: 1000 });
    expect((await sessions(page)).length).toBeGreaterThan(before);
  }).toPass();
}

export async function pull(page: Page) {
  await page.getByRole("button", { name: "Pull from GitHub" }).click();
}

export const openTab = (page: Page, name: "Tree" | "Roadmap & history" | "Files") => page.getByRole("tab", { name }).click();

/** The roadmap, notes and handoff live on the second tab; these go there and come back to the tree. */
export async function addNote(page: Page, text: string) {
  await openTab(page, "Roadmap & history");
  await page.getByLabel("New note").fill(text);
  await page.getByRole("button", { name: "Add note" }).click();
  await openTab(page, "Tree");
}

export async function addStep(page: Page, text: string) {
  await openTab(page, "Roadmap & history");
  await page.getByLabel("New roadmap step").fill(text);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await openTab(page, "Tree");
}

export async function tickStep(page: Page, text: string) {
  await openTab(page, "Roadmap & history");
  await page.getByRole("checkbox", { name: text }).check();
  await openTab(page, "Tree");
}

/** Makes the fake GitHub misbehave for the next N updates: see `/_fault` in fake-github.mjs. */
export const injectFault = (name: string, faults: { refInterleave?: number; interleavePath?: string; ref500?: number; blob500?: number }) =>
  fetch(`${FAKE}/_fault`, { method: "POST", body: JSON.stringify({ repo: `tester/${name}`, faults }) });
