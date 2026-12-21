import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  use: { baseURL: 'http://localhost:4183' },
  webServer: [
    { command: 'node tests/e2e/relay.mjs', port: 7447 },
    { command: 'npx vite preview --port 4183 --strictPort', port: 4183 },
  ],
})
