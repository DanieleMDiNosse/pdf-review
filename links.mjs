import { rect } from './review.mjs'

// Only GoTo destinations in this document. Never execute PDF actions or URLs.
export function isInternal(item) {
  return (
    !item.url &&
    !item.unsafeUrl &&
    !item.action &&
    !item.attachment &&
    (typeof item.dest === 'string' ? !!item.dest : Array.isArray(item.dest))
  )
}

export function internalLinks(annotations, view) {
  const links = []
  for (const a of annotations) {
    if (a.subtype !== 'Link' || !isInternal(a) || a.hidden || a.noView) continue
    const r = a.rect
    if (!r || r.length !== 4 || !r.every(Number.isFinite) || r[0] === r[2] || r[1] === r[3]) continue
    const box = rect(
      [...view.convertToViewportPoint(r[0], r[1]), ...view.convertToViewportPoint(r[2], r[3])],
      { left: 0, top: 0, width: view.width, height: view.height },
    )
    if (box) links.push({ dest: a.dest, box, label: a.overlaidText })
  }
  return links
}

const clamp = (n) => Math.max(0, Math.min(1, n))
export async function destination(doc, dest) {
  const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest
  if (!Array.isArray(explicit)) throw Error('Destination not found')
  const [ref, mode, a, b, , top] = explicit
  const page = (Number.isInteger(ref) ? ref : await doc.getPageIndex(ref)) + 1
  if (!Number.isInteger(page) || page < 1 || page > doc.numPages) throw Error('Page not found')
  const view = (await doc.getPage(page)).getViewport({ scale: 1 })
  let x, y
  switch (mode?.name) {
    case 'XYZ':
      x = a
      y = b
      break
    case 'FitBH':
    case 'FitH':
      y = a
      break
    case 'FitBV':
    case 'FitV':
      x = a
      break
    case 'FitR':
      x = a
      y = top
      break
    default:
      return [page, null]
  }
  const [u, v] = view.convertToViewportPoint(
    Number.isFinite(x) ? x : view.viewBox[0],
    Number.isFinite(y) ? y : view.viewBox[3],
  )
  return [page, [clamp(u / view.width), clamp(v / view.height)]]
}
