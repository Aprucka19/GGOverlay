import { defineConfig } from '@playwright/test'
import { RELAY_PORT, WEB_PORT } from './tests/e2e/ports'

// The desktop tests launch the real app. Keep it invisible; GG_SHOW=1 to watch a run.
if (!process.env.GG_SHOW && !process.env.CI) process.env.GG_QUIET = '1'

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  use: { baseURL: `http://localhost:${WEB_PORT}` },
  webServer: [
    { command: `node tests/e2e/relay.mjs ${RELAY_PORT}`, port: RELAY_PORT },
    { command: `npx vite preview --port ${WEB_PORT} --strictPort`, port: WEB_PORT },
  ],
})
