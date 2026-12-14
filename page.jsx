import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { TextLayer } from 'pdfjs-dist/build/pdf.mjs'
import { destination, internalLinks, isInternal } from './links.mjs'
import { note, rect } from './review.mjs'
const pct = (n) => `${100 * n}%`
const position = ([x, y, u, v]) => ({ left: pct(x), top: pct(y), width: pct(u - x), height: pct(v - y) })

// Always render a crop from the version being reviewed, not from a screen
// (which may be scrolled, resized or showing a different page).
export async function crop(doc, n) {
  const page = await doc.getPage(n.page),
    base = page.getViewport({ scale: 1 })
  const scale = Math.min(2.6, 2400 / Math.max(base.width, base.height)),
    v = page.getViewport({ scale })
  const min = (k, s) => Math.max(0, Math.floor(Math.min(...n.boxes.map((b) => b[k])) * s) - 58)
  const max = (k, s) => Math.min(Math.ceil(s), Math.ceil(Math.max(...n.boxes.map((b) => b[k])) * s) + 58)
  const x = min(0, v.width),
    y = min(1, v.height),
    c = document.createElement('canvas')
  c.width = max(2, v.width) - x
  c.height = max(3, v.height) - y
  const ctx = c.getContext('2d')
  await page.render({ canvasContext: ctx, viewport: v, transform: [1, 0, 0, 1, -x, -y], annotationMode: 0 })
    .promise
  ctx.strokeStyle = '#c45510'
  ctx.lineWidth = 2
  ctx.fillStyle = '#ffae281e'
  for (const [a, b, u, w] of n.boxes) {
    const args = [a * v.width - x, b * v.height - y, (u - a) * v.width, (w - b) * v.height]
    ctx.fillRect(...args)
    ctx.strokeRect(...args)
  }
  return c.toDataURL('image/png')
}
// The spacer gives Chromium a native scrollbar for the whole document. Only
// the visible pages and their neighbours need canvases and selectable text.
const gap = 14
function at(layout, y) {
  let lo = 0,
    hi = layout.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (layout[mid].top <= y) lo = mid
    else hi = mid - 1
  }
  return lo
}
function Outline({ items, follow, depth = 0 }) {
  return items.map((item, i) => (
    <div key={i}>
      <button
        style={{ paddingLeft: 12 + Math.min(depth, 8) * 14, fontWeight: depth ? 400 : 650 }}
        disabled={!isInternal(item)}
        onClick={() => follow(item.dest)}
      >
        {item.title || 'Untitled'}
      </button>
      {item.items?.length > 0 && <Outline items={item.items} follow={follow} depth={depth + 1} />}
    </div>
  ))
}
export function Page({ doc, num, zoom, marks, navigate, onPage, firstRatio, ...props }) {
  const [outline, setOutline] = useState([]),
    [shown, show] = useState(false),
    [stack, store] = useState([])
  const ticket = useRef(0)
  useEffect(() => {
    let active = true
    doc
      .getOutline()
      .then((items) => {
        if (active) setOutline(items || [])
      })
      .catch(() => {
        if (active) setOutline([])
      })
    return () => {
      active = false
      ticket.current++
    }
  }, [doc])
  useEffect(() => {
    if (props.disabled) {
      ticket.current++
      show(false)
    }
  }, [props.disabled])
  const scroll = useRef(null),
    last = useRef(null),
    initial = useRef(num)
  const [width, setWidth] = useState(0),
    [ratios, setRatios] = useState({})
  const [range, setRange] = useState([num - 1, num - 1])
  const size = width * zoom
  const layout = useMemo(() => {
    let top = 0
    return Array.from({ length: doc.numPages }, (_, i) => {
      const height = size * (ratios[i + 1] || firstRatio)
      const slot = { top, height }
      top += height + gap
      return slot
    })
  }, [doc, size, ratios, firstRatio])
  const end = layout.at(-1),
    height = end.top + end.height
  const measure = useRef((n, ratio) =>
    setRatios((prev) => (prev[n] === ratio ? prev : { ...prev, [n]: ratio })),
  )
  useLayoutEffect(() => {
    const el = scroll.current
    function resize() {
      if (el.clientWidth > 30) setWidth(el.clientWidth - 24)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (!size) return
    const el = scroll.current,
      old = last.current
    // Keep the same point near the top while zooming, resizing, or replacing
    // an estimated page height with the real aspect ratio of a mixed-size PDF.
    const anchor = { layout, size, y: 0, x: 0 }
    if (old) {
      const i = at(old.layout, old.y),
        before = old.layout[i]
      el.scrollTop = layout[i].top + ((old.y - before.top) * layout[i].height) / before.height
      el.scrollLeft = (old.x * size) / old.size
    } else el.scrollTop = layout[initial.current - 1].top
    last.current = anchor
    function sync() {
      const y = el.scrollTop,
        h = el.clientHeight
      anchor.y = y
      anchor.x = el.scrollLeft
      const start = Math.max(0, at(layout, y) - 1),
        stop = Math.min(layout.length - 1, at(layout, y + h) + 1)
      setRange((r) => (r[0] === start && r[1] === stop ? r : [start, stop]))
      if (!h || el.scrollHeight <= h + 1) return
      const page =
        y < 1 ? 1 : y + h >= el.scrollHeight - 1 ? layout.length : at(layout, y + h / 2 - 10 + gap / 2) + 1
      onPage(page)
    }
    navigate.current = (page, box) => {
      const slot = layout[page - 1]
      const y = box ? Math.max(0, slot.height * box[1] - el.clientHeight * 0.3) : 0
      el.scrollTop = slot.top + y
      el.scrollLeft = box ? Math.max(0, size * box[0] - el.clientWidth * 0.25) : 0
      sync()
      onPage(page)
    }
    el.addEventListener('scroll', sync, { passive: true })
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    sync()
    return () => {
      navigate.current = null
      el.removeEventListener('scroll', sync)
      observer.disconnect()
    }
  }, [layout, size, onPage, navigate])
  async function follow(dest) {
    if (props.disabled) return
    const request = ++ticket.current
    try {
      const target = await destination(doc, dest)
      if (request !== ticket.current || !navigate.current) return
      const el = scroll.current,
        i = at(layout, el.scrollTop),
        slot = layout[i]
      const origin = { page: i + 1, y: (el.scrollTop - slot.top) / slot.height, x: el.scrollLeft / size }
      store((s) => [...s.slice(-49), origin])
      show(false)
      navigate.current(...target)
      el.focus({ preventScroll: true })
    } catch {
      if (request === ticket.current) props.error('This link has no valid destination in this PDF.')
    }
  }
  function back() {
    ticket.current++
    show(false)
    const entry = stack.at(-1),
      slot = layout[entry.page - 1]
    store(stack.slice(0, -1))
    scroll.current.scrollTo(entry.x * size, slot.top + entry.y * slot.height)
    scroll.current.focus({ preventScroll: true })
  }
  const sheets = []
  if (size)
    for (let i = range[0]; i <= range[1]; i++) {
      const n = i + 1
      sheets.push(
        <Sheet
          key={n}
          {...props}
          doc={doc}
          num={n}
          width={size}
          slot={layout[i]}
          measure={measure.current}
          follow={follow}
          marks={marks.filter((m) => m.page === n)}
        />,
      )
    }
  return (
    <div
      className="pr-reader"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && shown) {
          show(false)
          e.stopPropagation()
        }
      }}
    >
      <div className="row pr-nav rule">
        <button
          aria-expanded={shown}
          className={shown ? 'chosen' : ''}
          disabled={props.disabled || !outline.length}
          title={outline.length ? 'Chapters and sections' : 'This PDF has no bookmarks'}
          onClick={() => show(!shown)}
        >
          Outline
        </button>
        <button
          aria-label="Go back"
          title="Return to the previous position"
          disabled={props.disabled || !stack.length}
          onClick={back}
        >
          ← Back
        </button>
      </div>
      <div className="pr-pages">
        {shown && (
          <nav aria-label="Document outline" className="pr-index">
            <Outline items={outline} follow={follow} />
          </nav>
        )}
        <div ref={scroll} className="pr-scroll" tabIndex={0} aria-label="PDF pages">
          <div
            style={{ position: 'relative', width: size, height, margin: '0 auto', overflowAnchor: 'none' }}
          >
            {sheets}
          </div>
        </div>
      </div>
    </div>
  )
}
function Sheet({ doc, num, width, slot, measure, area, marks, disabled, select, edit, error, follow }) {
  const [links, setLinks] = useState([]),
    [hot, hover] = useState(-1),
    press = useRef(null)
  useEffect(() => {
    let active = true
    doc
      .getPage(num)
      .then(async (page) => {
        const items = await page.getAnnotations({ intent: 'display' })
        if (active) setLinks(internalLinks(items, page.getViewport({ scale: 1 })))
      })
      .catch(() => {
        if (active) setLinks([])
      })
    return () => {
      active = false
    }
  }, [doc, num])
  function hit(e) {
    if (area || disabled || !view || !links.length) return -1
    const b = sheet.current.getBoundingClientRect(),
      x = (e.clientX - b.left) / b.width,
      y = (e.clientY - b.top) / b.height
    return links.findIndex(({ box: [l, t, r, d] }) => x >= l && x <= r && y >= t && y <= d)
  }
  function move(e) {
    if (start.current) setGhost(drag(e))
    else if (!e.buttons) {
      const i = hit(e)
      if (i !== hot) hover(i)
    }
  }
  const sheet = useRef(),
    content = useRef(),
    start = useRef(),
    [ghost, setGhost] = useState(null)
  const [view, setView] = useState(null)
  useEffect(() => {
    if (!width) return
    let stop = false,
      task,
      layer
    setView(null)
    setGhost(null)
    start.current = null
    async function paint() {
      const page = await doc.getPage(num)
      if (stop) return
      const raw = page.getViewport({ scale: 1 }),
        v = page.getViewport({ scale: width / raw.width })
      const ratio = Math.min(Math.max(1.5, devicePixelRatio), 3900 / Math.max(v.width, v.height))
      const c = document.createElement('canvas'),
        t = document.createElement('div')
      t.className = 'textLayer'
      c.width = Math.ceil(v.width * ratio)
      c.height = Math.ceil(v.height * ratio)
      measure(num, raw.height / raw.width)
      t.style.setProperty('--total-scale-factor', v.scale * v.userUnit)
      content.current.replaceChildren(c, t)
      task = page.render({
        canvasContext: c.getContext('2d'),
        viewport: v,
        transform: [ratio, 0, 0, ratio, 0, 0],
        annotationMode: 0,
      })
      await task.promise
      if (stop) return
      setView(v)
      layer = new TextLayer({ viewport: v, textContentSource: page.streamTextContent(), container: t })
      await layer.render()
    }
    paint().catch((e) => {
      if (!stop) error(e.message)
    })
    return () => {
      stop = true
      task?.cancel()
      layer?.cancel()
    }
  }, [doc, num, width, measure])
  function drag(e) {
    return rect([...start.current, e.clientX, e.clientY], sheet.current.getBoundingClientRect())
  }
  function down(e) {
    if (disabled || !view || e.button !== 0) return
    if (!area) {
      press.current = { i: hit(e), x: e.clientX, y: e.clientY }
      return
    }
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    start.current = [e.clientX, e.clientY]
  }
  function up(e) {
    if (!view || disabled) return
    if (area) {
      if (!start.current) return
      const b = drag(e)
      start.current = null
      setGhost(null)
      if (b && (b[2] - b[0]) * view.width > 3 && (b[3] - b[1]) * view.height > 3)
        select(note(num, '', [b], view))
      return
    }
    const pointer = press.current
    press.current = null
    const s = window.getSelection()
    if (
      pointer &&
      pointer.i >= 0 &&
      pointer.i === hit(e) &&
      Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) < 4 &&
      (!s || s.isCollapsed)
    ) {
      hover(-1)
      follow(links[pointer.i].dest)
      return
    }
    if (
      !s?.rangeCount ||
      s.isCollapsed ||
      !content.current.contains(s.anchorNode) ||
      !content.current.contains(s.focusNode)
    )
      return
    const text = s.toString().trim(),
      page = sheet.current.getBoundingClientRect()
    const boxes = Array.from(s.getRangeAt(0).getClientRects(), (r) =>
      rect([r.left, r.top, r.right, r.bottom], page),
    ).filter(Boolean)
    if (text && boxes.length) {
      s.removeAllRanges()
      select(note(num, text, boxes, view))
    }
  }
  return (
    <div
      ref={sheet}
      data-page={num}
      style={{ position: 'absolute', top: slot.top, width, height: slot.height }}
      className={'pr-sheet' + (area ? ' pr-area' : '')}
    >
      <div
        ref={content}
        onPointerDown={down}
        className={hot >= 0 && !area && !disabled ? 'pr-over-link' : ''}
        onPointerMove={move}
        onPointerLeave={() => hover(-1)}
        onPointerCancel={() => {
          start.current = null
          press.current = null
          setGhost(null)
        }}
        onPointerUp={up}
      />
      {!disabled &&
        !area &&
        links.map(({ dest, box, label }, i) => (
          <button
            type="button"
            role="link"
            key={i}
            aria-label={'Go to ' + (label || (typeof dest === 'string' ? dest : 'destination ' + (i + 1)))}
            style={position(box)}
            className={'pr-link' + (hot === i ? ' hot' : '')}
            onClick={() => follow(dest)}
          />
        ))}
      {marks.flatMap((n) =>
        n.boxes.map((b, i) => <i key={n.id + ':' + i} className="pr-box" style={position(b)} />),
      )}
      {ghost && <i className="pr-box" style={position(ghost)} />}
      {marks.map((n) => (
        <button
          key={n.id}
          data-pin={n.id}
          title={n.comment}
          style={{ left: pct(n.boxes[0][0]), top: pct(n.boxes[0][1]) }}
          disabled={disabled}
          onClick={() => edit(n)}
        >
          {n.id}
        </button>
      ))}
    </div>
  )
}
