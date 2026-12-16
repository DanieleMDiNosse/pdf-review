import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
const base = 'node_modules/pdfjs-dist/'
const result = await build({
  entryPoints: ['plugin.jsx'],
  bundle: true,
  write: false,
  format: 'esm',
  target: 'chrome140',
  minify: true,
  legalComments: 'inline',
  jsx: 'automatic',
  external: ['react', 'react/jsx-runtime', '@hermes/plugin-sdk'],
  loader: { '.css': 'text' },
  define: { PDF_WORKER: JSON.stringify(readFileSync(base + 'build/pdf.worker.min.mjs', 'utf8')) },
})
const buf = result.outputFiles[0].contents
if (buf.length > 16 * 1024 * 1024) throw Error('Desktop plugin too large')
mkdirSync('desktop', { recursive: true })
writeFileSync('desktop/plugin.js', buf)
copyFileSync(base + 'LICENSE', 'desktop/PDFJS-LICENSE')
copyFileSync('LICENSE', 'desktop/LICENSE')
copyFileSync('LICENSE', 'agent/LICENSE')
copyFileSync('plugin.yaml', 'agent/plugin.yaml')
console.log('plugin.js', buf.length)
