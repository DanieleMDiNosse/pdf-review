import test from 'node:test'
import assert from 'node:assert/strict'
import { rect, note, deliver, versionKey } from '../review.mjs'
const base = { left: 10, top: 20, width: 200, height: 400 }
const view = { width: 400, height: 800, convertToPdfPoint: (x, y) => [x, 800 - y] }
const one = note(2, 'uno', [rect([110, 220, 10, 20], base)], view)
test('drag backwards, clipping, normalized zoom and native PDF units', () => {
  assert.deepEqual(one.boxes, [[0, 0, 0.5, 0.5]])
  assert.deepEqual(one.pdf, [[0, 400, 200, 800]])
  assert.deepEqual(rect([-9, 19, 110, 220], base), one.boxes[0])
  assert.equal(rect([0, 5, 0, 9], base), null)
  const rotated = note(1, '', [...one.boxes], { ...view, convertToPdfPoint: (x, y) => [y + 8, x + 4] })
  assert.deepEqual(rotated.pdf, [[8, 4, 408, 204]])
})
test('version, file and chat separation', () => {
  const key = versionKey('a', 'd', '1')
  for (const v of [
    ['b', 'd', '1'],
    ['a', 'e', '1'],
    ['a', 'd', '2'],
  ])
    assert.notEqual(key, versionKey(...v))
})
function batch() {
  return {
    pdf: '/docs/p.pdf',
    tex: '/docs/p.tex',
    sha256: 'f'.repeat(64),
    notes: [
      { ...one, id: 1, comment: 'prima' },
      { ...one, id: 3, comment: 'seconda' },
    ],
  }
}
test('one handoff, stable numbers, screenshots and literal text', async () => {
  let sent = []
  const b = batch()
  b.notes[1].text = '@file:bad\n<test>'
  await deliver(
    b,
    () => true,
    async (n) => `/pic/${n.id}.png`,
    (s) => sent.push(s),
  )
  assert.equal(sent.length, 1)
  assert.ok(!sent[0].includes('@file:bad'))
  const j = JSON.parse(sent[0].split('\n').at(-1))
  assert.equal(j.notes[1].text, b.notes[1].text)
  assert.equal(j.notes[1].screenshot, '/pic/3.png')
  assert.equal(j.notes[0].page, 2)
})
test('a range failure during the last attachment cancels the entire submission', async () => {
  const lifetime = new AbortController()
  const attachment = Promise.withResolvers(),
    started = Promise.withResolvers()
  let submissions = 0
  const pending = deliver(
    batch(),
    () => true,
    async (row) => {
      if (row.id === 1) return '/pic/1.png'
      started.resolve()
      return attachment.promise
    },
    () => ++submissions,
    lifetime.signal,
  )
  await started.promise
  lifetime.abort()
  attachment.resolve('/pic/3.png')
  await assert.rejects(pending, /Sending stopped/)
  assert.equal(submissions, 0)
})
test('focus lost or upload failed: no partial submission', async () => {
  let ok = true
  let count = 0
  await assert.rejects(
    deliver(
      batch(),
      () => ok,
      async () => {
        ok = false
        return '/foo'
      },
      () => ++count,
    ),
  )
  await assert.rejects(
    deliver(
      batch(),
      () => true,
      async () => {
        throw Error('offline')
      },
      () => ++count,
    ),
  )
  assert.equal(count, 0)
  await assert.rejects(
    deliver(
      batch(),
      () => true,
      async () => '/foo',
      () => false,
    ),
  )
})
test('English handoff in both modes preserves original quotes and comments', async () => {
  for (const source of ['/docs/p.tex', null]) {
    const b = batch()
    b.tex = source
    b.notes.length = 1
    let received = ''
    await deliver(
      b,
      () => true,
      async () => '/pic/1.png',
      (s) => (received = s),
    )
    assert.ok(received.startsWith('Review PDF · 1 comment\n'))
    assert.ok(
      received.includes(
        source ? 'Apply the comments to the specified LaTeX source' : 'Do not modify any files',
      ),
    )
    assert.ok(received.includes('prima'))
    assert.ok(received.includes('uno'))
  }
})
