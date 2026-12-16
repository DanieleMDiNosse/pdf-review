import test from 'node:test'
import assert from 'node:assert/strict'
import { grantBroker, rangedDocument } from '../ranges.mjs'
import { PDFDataRangeTransport } from 'pdfjs-dist/legacy/build/pdf.mjs'

test('only the right live chat can redeem a pending request, once', async () => {
  const broker = grantBroker(),
    target = { path: 'a.pdf' },
    decline = () => false
  const challenge = 'b'.repeat(64)
  const { request, drop } = broker.issue('A', async (value) => value === challenge && target)
  const q = {
    windowShowsSession: true,
    windowServesProfile: true,
    signal: new AbortController().signal,
    sessionId: 'A',
    payload: { request, challenge },
    decline,
  }
  for (const field of [
    { sessionId: 'B' },
    { payload: { request, challenge: '../file' } },
    { windowServesProfile: false },
    { windowShowsSession: false },
    { signal: AbortSignal.abort() },
  ])
    assert.equal(await broker.answer({ ...q, ...field }), false)
  assert.deepEqual(await broker.answer(q), target)
  assert.equal(await broker.answer(q), false)
  drop()
})
test('reject truncated chunks and suppress a stale response after closing', async () => {
  const events = [],
    errors = [],
    q = Promise.withResolvers()
  let closes = 0
  const t = rangedDocument(
    PDFDataRangeTransport,
    100,
    () => q.promise,
    (e) => errors.push(e.message),
    () => closes++,
  ).range
  t.transportReady((data) => events.push(data))
  const waiting = t.requestDataRange(0, 42)
  t.abort()
  q.resolve(new Uint8Array(42))
  await waiting
  assert.equal(closes, 1)
  assert.deepEqual(events, [])
  assert.deepEqual(errors, [])
  const broken = rangedDocument(
    PDFDataRangeTransport,
    100,
    async () => new Uint8Array(1),
    (e) => errors.push(e.message),
  ).range
  broken.transportReady((data) => events.push(data))
  await broken.requestDataRange(0, 42)
  assert.match(errors[0], /Incomplete/)
  assert.deepEqual(events, [])
})
test('PDF.js ranges are served in bounded blocks; errors stop delivery', async () => {
  const reads = [],
    replies = [],
    errors = []
  const config = rangedDocument(
    PDFDataRangeTransport,
    2 ** 21,
    async (a, b) => {
      reads.push([a, b])
      if (a === 0) throw Error('revoked')
      return new Uint8Array(b - a).fill(7)
    },
    (e) => errors.push(e.message),
  )
  assert.ok(config.disableAutoFetch && config.disableStream)
  const t = config.range
  t.transportReady((q) => replies.push(q))
  await t.requestDataRange(7, 2 ** 21)
  assert.ok(reads.length > 1)
  assert.ok(reads.every(([a, b]) => b - a <= 2 ** 19))
  assert.equal(replies.length, 1)
  assert.equal(replies[0].begin, 7)
  assert.equal(replies[0].chunk.length, 2 ** 21 - 7)
  await t.requestDataRange(0, 19)
  assert.deepEqual(errors, ['revoked'])
  await t.requestDataRange(1, 2)
  assert.equal(replies.length, 1)
})
