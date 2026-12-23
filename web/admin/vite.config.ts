import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const root = import.meta.dirname
const outDir = path.resolve(root, '../../app/static/owner')

// Ghi mã băm của mã nguồn vào bản build. app/tests/test_owner_admin.py so lại để không ai quên build sau khi sửa.
function sourceStamp(): Plugin {
  return {
    name: 'source-stamp',
    apply: 'build',
    closeBundle() {
      const src = readdirSync(path.join(root, 'src'), { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile())
        .map((f) => path.relative(root, path.join(f.parentPath, f.name)).replaceAll('\\', '/'))
      const files = [...src, 'index.html', 'package-lock.json', 'vite.config.ts', '../../app/static/brand/brand.css'].sort()
      const hash = createHash('sha256')
      for (const f of files) hash.update(`${f}\n`).update(readFileSync(path.join(root, f), 'utf8').replaceAll('\r\n', '\n'))
      writeFileSync(path.join(outDir, 'source.sha256'), `${hash.digest('hex')}\n`)
    },
  }
}

export default defineConfig({
  base: '/admin/',
  plugins: [react(), tailwindcss(), sourceStamp()],
  resolve: { alias: { '@': path.join(root, 'src') } },
  // CSP của /admin không cho script chèn thẳng vào trang hay ảnh, phông dạng data: ngoài img-src.
  build: { outDir, emptyOutDir: true, assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  server: {
    port: 5173,
    proxy: Object.fromEntries(['/v1', '/brand'].map((p) => [p, process.env.API_URL ?? 'http://localhost:8000'])),
  },
  test: { environment: 'jsdom', setupFiles: './src/test/setup.ts' },
})
