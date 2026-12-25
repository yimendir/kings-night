// Render smoke test: builds the real screen for node with a fake store, then prints the text of
// every state. From the project root:
//   npx vite build --config src/features/missions/test/render.config.mjs --outDir <scratch dir>
//   node <scratch dir>/render.entry.js
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const here = (file) => fileURLToPath(new URL(file, import.meta.url))

export default defineConfig({
  root: here('../../../..'),
  plugins: [
    react(),
    {
      // only the UI kit's createPortal is swapped: sheets then render in place
      name: 'sheets-in-place',
      enforce: 'pre',
      resolveId(source, importer) {
        if (source === 'react-dom' && importer?.endsWith('/ui/index.jsx')) return here('./render-fake-dom.js')
        return null
      },
    },
  ],
  logLevel: 'warn',
  resolve: {
    alias: [
      { find: /^.*\/lib\/store\.js$/, replacement: here('./render-fake-store.js') },
      { find: /^.*\/lib\/router\.js$/, replacement: here('./render-fake-router.js') },
    ],
  },
  build: { ssr: here('./render.entry.jsx'), emptyOutDir: true },
  ssr: { noExternal: true },
})
