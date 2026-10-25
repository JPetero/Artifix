import { defineConfig } from "@playwright/test"

import { E2E } from "./e2e/stack/config"

/**
 * Playwright E2E (brief §12 "Verification scenarios", decision 13.35).
 *
 * - `pnpm e2e` (project "local"): the global setup starts the local stack
 *   (dev MongoDB, a fresh `artifix-e2e` database with db:init and seeds, the
 *   mock Higgsfield API, the mock providers and `next dev` on port 3310 with
 *   NEXT_DIST_DIR=.next-e2e) and every scenario runs.
 * - `E2E_BASE_URL=https://… pnpm e2e --project=remote`: the same suite
 *   against a deployment. Stack startup is skipped, and so are the
 *   scenarios tagged @mock (they need the mocks, the dev mail transport or
 *   control of the database).
 *
 * The browser is the installed Microsoft Edge (`channel: "msedge"`), so no
 * browser download is needed.
 */

const remote = Boolean(process.env.E2E_BASE_URL)

export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.spec\.ts$/,
  outputDir: "./test-results",
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  fullyParallel: false,
  workers: remote ? 2 : 3,
  retries: 0,
  // Generous: `next dev` compiles a route on its first request.
  timeout: 180_000,
  expect: { timeout: 30_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: process.env.E2E_BASE_URL || E2E.appUrl,
    channel: "msedge",
    headless: true,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 45_000,
    navigationTimeout: 60_000,
  },
  // One project per mode, so a plain `pnpm e2e` never runs both.
  projects: remote
    ? [{ name: "remote", grepInvert: /@mock/ }]
    : [{ name: "local" }],
})
