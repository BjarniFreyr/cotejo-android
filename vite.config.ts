import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/** Puts the script and the styles inside the page, so that the program is one file, and marks it and its service worker with a version made from what they are. */
const oneFile: Plugin = {
  name: 'one-file',
  enforce: 'post',
  generateBundle(_, bundle) {
    const page = bundle['index.html']
    if (page?.type !== 'asset') throw new Error('index.html is missing')
    let html = String(page.source).replace(/<script[^>]*src=[^>]*><\/script>|<link[^>]*rel="(stylesheet|modulepreload)"[^>]*>/g, '')
    for (const [name, file] of Object.entries(bundle)) {
      if (file === page) continue
      // The replacement is a function because `$&` in the code would mean something in a string.
      if (file.type === 'chunk') html = html.replace('</body>', () => `<script type="module">${file.code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')}</script></body>`)
      else if (name.endsWith('.css')) html = html.replace('</head>', () => `<style>${file.source}</style></head>`)
      else throw new Error(`${name} would be left out of the page`)
      delete bundle[name]
    }
    const worker = readFileSync('src/sw.js', 'utf8')
    const version = createHash('sha256').update(html).update(worker)
    for (const name of readdirSync('public').sort()) version.update(readFileSync(`public/${name}`))
    const mark = (text: string) => text.replaceAll('__VERSION__', short)
    const short = version.digest('hex').slice(0, 10)
    page.source = mark(html)
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: mark(worker) })
  },
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), oneFile],
  build: { assetsInlineLimit: () => true, cssCodeSplit: false, modulePreload: false, chunkSizeWarningLimit: 10000, target: 'es2022' },
  worker: { format: 'iife' },
})
