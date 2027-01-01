import { defineConfig, devices } from '@playwright/test'
import { APP_URL, EXTERNAL_SERVER } from './tests/target'

/**
 * Playwright config for the sign-in specs (`tests/sign-in/`, issue #45).
 *
 * They need an instance that has accounts, and an instance that has one never
 * goes back to open, so they cannot share the database of the main suite.
 * They run against their own binary, port and database, which
 * `scripts/test-prod.sh` starts:
 *
 *   cd frontend && pnpm test:sign-in
 *
 * The specs create their accounts with the binary's `account add` command
 * (`tests/sign-in/instance.ts`). There is no global setup: nothing here is
 * wiped, each spec makes the accounts it needs.
 */
if (!EXTERNAL_SERVER) {
  throw new Error('The sign-in specs run against their own instance: use `pnpm test:sign-in`.')
}

export default defineConfig({
  testDir: './tests/sign-in',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: [['list']],
  use: {
    baseURL: APP_URL,
    locale: 'en-US',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'sign-in', use: { ...devices['Desktop Chrome'] } },
    // A phone, as the main config has: the sign-in pages are used on one.
    { name: 'sign-in-mobile', use: { ...devices['Pixel 7'] } },
  ],
})
