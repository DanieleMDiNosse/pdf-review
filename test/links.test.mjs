import test from 'node:test'
import assert from 'node:assert/strict'
import { destination, internalLinks } from '../links.mjs'
const view = {
  width: 400,
  height: 600,
  viewBox: [5, 10, 405, 610],
  convertToViewportPoint: (x, y) => [x - 5, 610 - y],
}
const doc = {
  numPages: 5,
  getDestination: async (label) => (label === 'sec' ? [{ num: 42 }, { name: 'XYZ' }, 45, 460, null] : null),
  getPageIndex: async (r) => (r.num === 42 ? 2 : -1),
  getPage: async () => ({ getViewport: () => view }),
}
test('named destinations, indirect references and explicit zero-based pages', async () => {
  assert.deepEqual(await destination(doc, 'sec'), [3, [0.1, 0.25]])
  assert.deepEqual(await destination(doc, [0, { name: 'FitH' }, 310]), [1, [0, 0.5]])
  assert.deepEqual(await destination(doc, [4, { name: 'FitR' }, 45, 10, 230, 460]), [5, [0.1, 0.25]])
  assert.deepEqual(await destination(doc, [1, { name: 'Fit' }]), [2, null])
  await assert.rejects(destination(doc, 'bad'))
  await assert.rejects(destination(doc, [5, { name: 'XYZ' }]))
})
test('only internal links; correct rectangle after rotation', () => {
  const a = { subtype: 'Link', dest: 'sec', rect: [5, 10, 205, 160] }
  const links = internalLinks(
    [
      a,
      { ...a, subtype: 'Widget' },
      { ...a, url: 'https://example.org' },
      { ...a, dest: null, action: 'Print' },
      { ...a, rect: [0, 0, 0, 0] },
    ],
    { width: 600, height: 400, convertToViewportPoint: (x, y) => [160 - y, x - 5] },
  )
  assert.deepEqual(
    links.map((l) => l.box),
    [[0, 0, 0.25, 0.5]],
  )
})
test('real PDF.js: printed contents, bookmarks and figure links', async () => {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { readFileSync } = await import('node:fs')
  const task = getDocument({
    data: new Uint8Array(readFileSync(new URL('../demo/indice.pdf', import.meta.url))),
  })
  try {
    const pdf = await task.promise
    for (const [n, pages] of [
      [1, [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4]],
      [2, [4, 5]],
    ]) {
      const p = await pdf.getPage(n)
      const links = internalLinks(await p.getAnnotations(), p.getViewport({ scale: 1.75 }))
      assert.deepEqual(await Promise.all(links.map(async (l) => (await destination(pdf, l.dest))[0])), pages)
    }
  } finally {
    await task.destroy()
  }
})
