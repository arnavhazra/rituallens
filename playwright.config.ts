import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  retries: 1,
  use: {
    baseURL: process.env.SMOKE_BASE_URL ?? "http://localhost:3000",
    viewport: { width: 1440, height: 900 },
  },
  webServer: process.env.SMOKE_BASE_URL
    ? undefined
    : { command: "pnpm start", port: 3000, reuseExistingServer: true, timeout: 120_000 },
});
