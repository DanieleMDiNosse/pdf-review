// Only a pending, user-initiated open in the current window can authorize a file.
export function grantBroker() {
  const pending = new Map()
  return {
    issue(sid, grant) {
      const request = crypto.randomUUID()
      pending.set(request, { sid, grant })
      return { request, drop: () => pending.delete(request) }
    },
    async answer({ sessionId, payload, windowShowsSession, windowServesProfile, signal, decline }) {
      const request = payload?.request,
        entry = pending.get(request)
      if (!entry || !windowShowsSession || !windowServesProfile || signal.aborted || entry.sid !== sessionId)
        return decline()
      const challenge = payload.challenge
      if (typeof challenge !== 'string' || !/^[a-f0-9]{64}$/.test(challenge)) return decline()
      pending.delete(request)
      const result = await entry.grant(challenge)
      return signal.aborted || !result ? decline() : result
    },
  }
}
const BLOCK = 512 * 1024
export function rangedDocument(Base, size, read, failure, close = () => {}, first = null) {
  class Ranges extends Base {
    stopped = false
    abort() {
      if (!this.stopped) {
        this.stopped = true
        close()
      }
    }
    async requestDataRange(begin, end) {
      if (this.stopped) return
      try {
        if (
          !Number.isSafeInteger(begin) ||
          !Number.isSafeInteger(end) ||
          begin < 0 ||
          end > size ||
          begin >= end
        )
          throw Error('Invalid PDF byte range')
        // PDF.js can merge adjacent chunks; it expects exactly one response for each requested span.
        let data = end - begin > BLOCK ? new Uint8Array(end - begin) : null
        for (let i = begin; i < end; i += BLOCK) {
          const limit = Math.min(end, i + BLOCK),
            chunk = await read(i, limit)
          if (this.stopped) return
          if (chunk.length !== limit - i) throw Error('Incomplete PDF range. Reload the document.')
          if (data) data.set(chunk, i - begin)
          else data = chunk
        }
        this.onDataRange(begin, data)
      } catch (e) {
        if (!this.stopped) {
          this.abort()
          failure(e)
        }
      }
    }
  }
  return {
    range: new Ranges(size, first, true),
    rangeChunkSize: 128 * 1024,
    disableAutoFetch: true,
    disableStream: true,
  }
}
