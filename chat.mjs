// Model-generated paths are labels, not permissions. The Desktop file API
// remains responsible for containment, symlinks, revocation and read limits.
export function localPdf(value) {
  if (
    typeof value !== 'string' ||
    value.length > 1950 ||
    /[\x00-\x1f\x7f"{}\u202a-\u202e\u2066-\u2069]/u.test(value)
  )
    return null
  const drive = /^[a-z]:[\\/]/i.test(value)
  const path = drive ? value.replaceAll('\\', '/') : value
  if (!drive && !path.startsWith('/')) return null
  const parts = path.slice(drive ? 3 : 1).split('/')
  if (parts.some((p) => !p || p === '.' || p === '..' || /[\\:]/.test(p) || (drive && /[. ]$/.test(p))))
    return null
  return /\.pdf$/i.test(path) ? path : null
}
const normalizeDrive = (path) => (/^[a-z]:/i.test(path) ? path.replaceAll('\\', '/') : path)
export const legacyAbs = (folder, path) => folder.path.replace(/[/\\]$/, '') + '/' + path
export const abs = (folder, path) => normalizeDrive(legacyAbs(folder, path))
export function resolveGrant(value, folders) {
  const full = localPdf(value)
  if (!full) return null
  let best = null
  for (const folder of folders) {
    if (!folder?.id || !folder.path) continue
    const root = normalizeDrive(folder.path)
    const prefix = root.replace(/\/$/, '') + '/'
    if (full.startsWith(prefix) && (!best || best.path.length > full.length - prefix.length))
      best = { folder, path: full.slice(prefix.length) }
  }
  return best
}
export const sameChat = (session, stored, runtime) =>
  !!runtime && !!session && session === (stored || runtime)
export function makeInbox() {
  let pending, receiver
  return {
    send(request) {
      if (receiver?.scope === request.scope) receiver.accept(request)
      else pending = request
    },
    connect(scope, accept) {
      const entry = { scope, accept }
      receiver = entry
      const first = pending
      pending = null
      if (first?.scope === scope) accept(first)
      return () => {
        if (receiver === entry) receiver = null
      }
    },
    clear() {
      pending = null
      receiver = null
    },
  }
}
