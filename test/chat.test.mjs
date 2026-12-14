import test from 'node:test'
import assert from 'node:assert/strict'
import { abs, localPdf, resolveGrant, sameChat, makeInbox } from '../chat.mjs'
import { deliver, versionKey } from '../review.mjs'
const folders = [
  { id: 'p', path: '/docs' },
  { id: 's', path: '/docs/work/' },
]
test('use the most specific grant, no partial prefix or filename guessing', () => {
  assert.deepEqual(resolveGrant('/docs/work/My paper.PDF', folders), {
    folder: folders[1],
    path: 'My paper.PDF',
  })
  assert.equal(resolveGrant('/docs-other/test.pdf', folders), null)
  assert.equal(resolveGrant('/docs/work/../test.pdf', folders), null)
  assert.equal(resolveGrant('C:/work/a.pdf', [{ id: 'c', path: 'C:\\work' }]).path, 'a.pdf')
})
test('overlapping Windows grants identify the same PDF and review version', () => {
  const parent = { id: 'p', path: 'C:\\work' },
    nested = { id: 's', path: 'C:\\work\\docs\\' }
  const target = resolveGrant('C:/work/docs/My paper.PDF', [parent, nested])
  assert.deepEqual(target, { folder: nested, path: 'My paper.PDF' })
  const fromBrowse = abs(parent, 'docs/My paper.PDF'),
    fromChat = abs(target.folder, target.path)
  assert.equal(fromBrowse, 'C:/work/docs/My paper.PDF')
  assert.equal(fromChat, fromBrowse)
  assert.equal(versionKey('chat', fromChat, 'hash'), versionKey('chat', fromBrowse, 'hash'))
})
test('reject URLs, relative paths, traversal, ambiguous separators and spoofed names', () => {
  for (const path of [
    null,
    1,
    {},
    'doc.pdf',
    '//server/d.pdf',
    'https://a/b.pdf',
    'file:///a.pdf',
    '/x/./d.pdf',
    '/x//d.pdf',
    '/x/a.pdf.exe',
    '/x/a.pdf#b',
    '/x/a\u0000.pdf',
    '/x/\u202ed.pdf',
    '/x/..\\d.pdf',
    'C:/work/a:bad.pdf',
  ])
    assert.equal(localPdf(path), null, String(path))
})
test('only the chat that owns the card can open it', () => {
  assert.ok(sameChat('stored', 'stored', 'live'))
  assert.ok(sameChat('live', null, 'live'))
  assert.ok(!sameChat('other', 'stored', 'live'))
  assert.ok(!sameChat(null, null, null))
  assert.ok(!sameChat('live', 'stored', 'live'))
})
test('one delivery on mount or panel reuse, never across sessions', () => {
  const box = makeInbox(),
    seen = []
  box.send({ scope: 'A', path: '1' })
  const off = box.connect('A', (x) => seen.push(x.path))
  off()
  box.connect('A', (x) => seen.push(x.path))
  box.send({ scope: 'A', path: '2' })
  box.send({ scope: 'B', path: '3' })
  box.connect('C', () => assert.fail())
  box.connect('B', () => assert.fail())
  assert.deepEqual(seen, ['1', '2'])
})
test('ask for a chat button only on a successful rebuild, never on a review-only request', async () => {
  for (const tex of ['/docs/a.tex', null]) {
    let text
    await deliver(
      { pdf: '/docs/a.pdf', tex, notes: [] },
      () => true,
      () => {},
      (s) => (text = s),
    )
    assert.equal(text.includes('::reviewpdf{path="/docs/a.pdf"}'), !!tex)
  }
})
