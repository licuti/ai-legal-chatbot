import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const root = import.meta.dirname
// Hai trang dùng chung mã trong src/, mỗi trang dựng riêng: `vite build --mode admin` hoặc `--mode partner`.
const PAGES = {
  admin: { base: '/admin/', out: 'owner', port: 5173 },
  partner: { base: '/dashboard/', out: 'dashboard', port: 5174 },
}

// Ghi mã băm của mã nguồn vào bản build. app/tests/test_web_build.py so lại để không ai quên build sau khi sửa.
function sourceStamp(outDir: string): Plugin {
  return {
    name: 'source-stamp',
    apply: 'build',
    closeBundle() {
      const src = readdirSync(path.join(root, 'src'), { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile() && !f.name.includes('.test.'))
        .map((f) => path.relative(root, path.join(f.parentPath, f.name)).replaceAll('\\', '/'))
      const files = [...src, 'package-lock.json', 'vite.config.ts', '../app/static/brand/brand.css'].sort()
      const hash = createHash('sha256')
      for (const f of files) hash.update(`${f}\n`).update(readFileSync(path.join(root, f), 'utf8').replaceAll('\r\n', '\n'))
      writeFileSync(path.join(outDir, 'source.sha256'), `${hash.digest('hex')}\n`)
    },
  }
}

// sonner tự chèn thẻ <style> lúc chạy, bị CSP chặn. CSS của nó đã nằm trong src/index.css nên bỏ phần chèn.
function sonnerWithoutStyleTag(): Plugin {
  const start = 'function __insertCSS(code) {'
  return {
    name: 'sonner-without-style-tag',
    apply: 'build',
    transform(code, id) {
      if (!/sonner[\\/]dist[\\/]index\.mjs/.test(id)) return
      if (!code.includes(start)) throw new Error('sonner đã đổi cách chèn CSS, xem lại vite.config.ts')
      return { code: code.replace(start, `${start} return;`), map: null }
    },
  }
}

export default defineConfig(({ mode }) => {
  const shared = { resolve: { alias: { '@': path.join(root, 'src') } } }
  if (mode === 'test') return { ...shared, plugins: [react()], test: { environment: 'jsdom', setupFiles: './src/test/setup.ts' } }
  const page = PAGES[mode as keyof typeof PAGES]
  if (!page) throw new Error('Cần chọn trang: --mode admin hoặc --mode partner')
  const outDir = path.resolve(root, '../app/static', page.out)
  return {
    ...shared,
    root: path.join(root, 'src', mode),
    base: page.base,
    plugins: [react(), tailwindcss(), sonnerWithoutStyleTag(), sourceStamp(outDir)],
    // CSP của hai trang không cho script chèn thẳng vào trang hay ảnh, phông dạng data: ngoài img-src.
    build: { outDir, emptyOutDir: true, assetsInlineLimit: 0, modulePreload: { polyfill: false } },
    // Lấy cả mã nhúng /widget.js từ API để bấm thử được trên máy.
    server: {
      port: page.port,
      proxy: Object.fromEntries(['/v1', '/brand', '/widget.js'].map((p) => [p, process.env.API_URL ?? 'http://localhost:8000'])),
    },
  }
})
