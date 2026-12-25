// Bundles smoke.entry.jsx for node with the store and router replaced by fakes, so every state of
// the game UI can be rendered to a string without a browser.
//   SMOKE_OUT=/some/tmp/dir npx vite build -c src/features/game/test/smoke.config.mjs && node $SMOKE_OUT/smoke.entry.js
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const here = path.dirname(fileURLToPath(import.meta.url))
const out = process.env.SMOKE_OUT || path.join(os.tmpdir(), 'kings-smoke')

export default defineConfig({
  root: path.resolve(here, '../../../..'),
  plugins: [
    react(),
    {
      // app code gets a portal that renders in place; react-dom/server keeps the real react-dom
      name: 'smoke-portal',
      enforce: 'pre',
      resolveId(source, importer) {
        if (source === 'react-dom' && importer && !importer.includes('node_modules')) {
          return path.join(here, 'smoke.portal.js')
        }
        return null
      },
    },
  ],
  logLevel: 'warn',
  resolve: {
    alias: [
      { find: /^.*\/lib\/store\.js$/, replacement: path.join(here, 'smoke.store.js') },
      { find: /^.*\/lib\/router\.js$/, replacement: path.join(here, 'smoke.router.js') },
    ],
  },
  ssr: { noExternal: true },
  build: {
    ssr: path.join(here, 'smoke.entry.jsx'),
    outDir: out,
    emptyOutDir: true,
    minify: false,
  },
})
