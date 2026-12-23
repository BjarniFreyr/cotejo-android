import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/** Puts the script and the styles inside the page, so that the reader is one file, which opens without a server. */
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
    page.source = html
  },
}

export default defineConfig({
  plugins: [react(), tailwindcss(), oneFile],
  build: { assetsInlineLimit: () => true, cssCodeSplit: false, modulePreload: false, chunkSizeWarningLimit: 10000, target: 'es2022' },
  worker: { format: 'iife' },
})
