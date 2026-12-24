import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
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

/**
 * `openPdf` asks pdf.js to make the large images smaller. For images of one bit, as most scans in black and white, it does so by a way that leaves
 * the letters pale and saves no time: they stay whole, unless they are larger than a tablet can hold. For those in layers, whose letters are such an
 * image, it takes most of the time of a page: `ink.ts` does the same faster.
 */
const wholeScans: Plugin = {
  name: 'whole-scans',
  transform(code, id) {
    if (!/pdf\.worker\.mjs/.test(id)) return
    const large = (width: string, height: string) => `(${width} * ${height} > 1e8 || Math.max(${width}, ${height}) > 32767)`
    for (const [was, now] of [
      ['isOffscreenCanvasSupported && ImageResizer.needsToBeResized(drawWidth, drawHeight);', `isOffscreenCanvasSupported && (bpc > 1 || ${large('drawWidth', 'drawHeight')}) && ImageResizer.needsToBeResized(drawWidth, drawHeight);`],
      ['if (ImageResizer.needsToBeResized(width, height)) {', `if (${large('width', 'height')} && ImageResizer.needsToBeResized(width, height)) {`], // in `createMask`, whose images are all of one bit
      ['  async _fillDownscaledRgba(dest, width, height) {\n', '  async _fillDownscaledRgba(dest, width, height) {\n    if (await inked(this, dest, width, height)) return;\n'],
    ]) {
      if (code.split(was).length !== 2) throw new Error(`pdf.js changed: see what became of “${was}”`)
      code = code.replace(was, () => now)
    }
    return { code: `import { inked } from ${JSON.stringify(resolve('src/ink.ts').replaceAll('\\', '/'))};\n${code}`, map: null }
  },
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), oneFile],
  build: { assetsInlineLimit: () => true, cssCodeSplit: false, modulePreload: false, chunkSizeWarningLimit: 10000, target: 'es2022' },
  worker: { format: 'iife', plugins: () => [wholeScans] },
})
