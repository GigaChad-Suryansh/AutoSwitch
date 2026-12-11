import { expect, test } from "@playwright/test";
import { addStep, createProject, device, editRepo, openTab, uniqueName } from "./helpers";

const folder = (page: import("@playwright/test").Page, title: string) => page.getByRole("button", { name: new RegExp(`^${title}, \\d+ items?$`) });

test("the Files tab shows the folders, with counts", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("files"));
  await openTab(page, "Files");

  await expect(page.getByRole("list", { name: "Folders" }).getByRole("listitem")).toHaveCount(4); // the three folders, and the repo's own
  await expect(folder(page, "My Files")).toHaveAccessibleName("My Files, 0 items");
  await expect(folder(page, "Archives")).toHaveAccessibleName("Archives, 0 items");
  await expect(folder(page, "Project docs")).toBeVisible();
});

test("project docs list the handoff and roadmap, ready to view", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("docs"));
  await addStep(page, "Build the login page");
  await openTab(page, "Files");

  await expect(folder(page, "Project docs")).toHaveAccessibleName("Project docs, 1 item"); // just the roadmap so far
  await page.getByRole("button", { name: "View ROADMAP.md" }).click();
  await expect(page.getByText("- [ ] Build the login page")).toBeVisible();
});

test("adds, views, keeps and deletes my own files; they survive a reload", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("mine"));
  await openTab(page, "Files");

  await page.getByLabel("Choose files to add").setInputFiles([
    { name: "spec.md", mimeType: "text/markdown", buffer: Buffer.from("# Spec\nLogin must be fast.") },
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("remember the milk") },
  ]);
  await expect(folder(page, "My Files")).toHaveAccessibleName("My Files, 2 items");
  await page.getByRole("button", { name: "View spec.md" }).click();
  await expect(page.getByText("Login must be fast.")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("tab", { name: "Files" })).toHaveAttribute("aria-selected", "true");
  await expect(folder(page, "My Files")).toHaveAccessibleName("My Files, 2 items");
  await folder(page, "My Files").click();

  await page.getByRole("button", { name: "Delete notes.txt" }).click(); // the dialog is accepted by the helper
  await expect(folder(page, "My Files")).toHaveAccessibleName("My Files, 1 item");
  await expect(page.getByRole("button", { name: "View notes.txt" })).toHaveCount(0);
});

test("refuses a file that isn't text, and says why", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("binary"));
  await openTab(page, "Files");

  await page.getByLabel("Choose files to add").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]) });
  await expect(page.getByText("photo.png isn't a text file, so it wasn't added.")).toBeVisible();
  await expect(folder(page, "My Files")).toHaveAccessibleName("My Files, 0 items");
});

test("archives the handoff each time it changes", async ({ browser }) => {
  const page = await device(browser);
  await createProject(page, uniqueName("archive"));

  await openTab(page, "Roadmap & history");
  const save = async (text: string) => {
    if (await page.getByRole("button", { name: "Edit", exact: true }).isVisible()) await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("textbox").first().fill(text);
    await page.getByRole("button", { name: "Save handoff" }).click();
  };
  await save("# HANDOFF\nversion one");
  await save("# HANDOFF\nversion two");

  await openTab(page, "Files");
  await expect(folder(page, "Archives")).toHaveAccessibleName("Archives, 1 item");
  await folder(page, "Archives").click();
  await page.getByRole("button", { name: "View HANDOFF.md" }).click();
  await expect(page.getByRole("tabpanel").locator("pre")).toContainText("version one");
});

test("browses the repo's files from GitHub, grouped, and reads one on demand", async ({ browser }) => {
  const name = uniqueName("repo");
  const page = await device(browser);
  await createProject(page, name);
  await editRepo(name, "src/app.ts", "export const answer = 42;\n", "Add app");
  await openTab(page, "Files");

  await expect(folder(page, "GitHub repo")).toHaveAccessibleName(/^GitHub repo, \d+ items?$/);
  await folder(page, "GitHub repo").click();
  await expect(page.getByText("Top level")).toBeVisible();
  await expect(page.getByText("src/", { exact: false }).first()).toBeVisible();

  await page.getByRole("button", { name: "View ROADMAP.md" }).click();
  await expect(page.getByRole("tabpanel").locator("pre")).toContainText("ROADMAP");

  await page.getByLabel("Filter repo files").fill("app.ts");
  await expect(page.getByRole("button", { name: "View src/app.ts" })).toBeVisible();
  await expect(page.getByRole("button", { name: "View ROADMAP.md" })).toHaveCount(0);
  await page.getByRole("button", { name: "View src/app.ts" }).click();
  await expect(page.getByRole("tabpanel").locator("pre")).toContainText("answer = 42");
  await expect(page.getByRole("link", { name: "Open src/app.ts on GitHub" })).toHaveAttribute("href", /\/blob\/HEAD\/src\/app\.ts$/);
});
