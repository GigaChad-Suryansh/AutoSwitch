import { defineConfig } from "@playwright/test";

const APP = "http://localhost:3999";
const FAKE = "http://localhost:4599";

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: { baseURL: APP, trace: "retain-on-failure" },
  webServer: [
    { command: "node tests/e2e/fake-github.mjs", url: `${FAKE}/_state` },
    {
      // Stop any `npm run dev` of your own first: both write to .next.
      command: "npx next dev -p 3999",
      url: APP,
      timeout: 120_000,
      env: { GITHUB_API_URL: FAKE },
    },
  ],
});
