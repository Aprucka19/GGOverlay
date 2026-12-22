import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'
import pkg from './package.json' with { type: 'json' }

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [preact()],
  build: { outDir: 'dist', target: 'es2022' },
  server: { port: 5183 },
})
