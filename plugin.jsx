import { abs, legacyAbs, localPdf, resolveGrant, sameChat, makeInbox } from './chat.mjs'
import { host, PALETTE_AREA, TRANSCRIPT_DIRECTIVE_AREA, useValue } from '@hermes/plugin-sdk'
import { useEffect, useRef, useState } from 'react'
import { grantBroker, rangedDocument } from './ranges.mjs'
import { getDocument, GlobalWorkerOptions, PDFDataRangeTransport } from 'pdfjs-dist/build/pdf.mjs'
import { Page, crop } from './page.jsx'
import { versionKey, deliver } from './review.mjs'
import baseCss from './style.css'
import linkCss from './links.css'
const css = baseCss + '\n' + linkCss
const id = 'pdf-review',
  title = 'Review PDF'
const ok = (r) => {
  if (!r.ok) throw Error(r.message || r.error)
  return r
}
const stamp = (s) => `${s.mtimeMs}/${s.size}`

const broker = grantBroker()
async function snapshot(files, folder, path, session) {
  const before = ok(await files.stat(folder.id, path))
  if (!before.exists) throw Error('PDF not found')
  if (before.size > 16 * 1024 * 1024) {
    const { ready, owner, sid } = session
    const route = (await host.profileRoutes()).find(
      (r) => r.mode === 'local' && r.profile === owner.profile && r.connectionId === owner.connectionId,
    )
    if (!ready() || !route) throw Error('Large PDFs require the current local chat.')
    const request = async (op, params) => {
      const answer = await host.requestProfile(
        route,
        'plugin.pdf-review.document',
        { session_id: sid, op, ...params },
        60000,
      )
      if (!answer || answer.error) throw Error(answer?.error || 'Cannot read this PDF.')
      return answer
    }
    const verify = async () => {
      if (!ready()) throw Error('The active chat changed.')
      const now = ok(await files.stat(folder.id, path))
      if (!ready() || !now.exists || stamp(now) !== stamp(before))
        throw Error('The PDF changed. Reload it to continue.')
    }
    const ticket = broker.issue(sid, async (challenge) => {
      await verify()
      const message = JSON.stringify([sid, ticket.request, folder.path, path, before.size])
      const proof = new Uint8Array(
        await crypto.subtle.digest('SHA-256', new TextEncoder().encode(message)),
      ).toHex()
      ok(await files.writeText('data', `access-${challenge}.txt`, proof, { exclusive: true }))
      await verify()
      return { folder: folder.path, path, size: before.size }
    })
    let info
    try {
      info = await request('open', { request: ticket.request })
    } catch (e) {
      if (e.message?.startsWith('Cannot verify')) throw e
      throw Error(
        `Enable the Review PDF agent component for this local profile and reload plugins. ${e.message}`,
      )
    } finally {
      ticket.drop()
    }
    const { key, sha256: hash, size } = info
    let closed = false
    const close = () => {
      if (!closed) {
        closed = true
        void request('close', { key }).catch(() => {})
      }
    }
    try {
      if (!key || !/^([a-f0-9]{64})$/.test(hash) || size !== before.size) throw Error('Invalid PDF snapshot.')
      await verify()
      const read = async (begin, end) => {
        await verify()
        const { data } = await request('read', { key, begin, end })
        await verify()
        return Uint8Array.fromBase64(data)
      }
      return {
        hash,
        stamp: stamp(before),
        close,
        source: async (fail) => {
          // Confirm that the first read works before starting the PDF.js worker.
          const first = await read(0, 128 * 1024)
          return rangedDocument(PDFDataRangeTransport, size, read, fail, close, first)
        },
      }
    } catch (e) {
      close()
      throw e
    }
  }
  const { url } = ok(await files.readDataUrl(folder.id, path)),
    bytes = Uint8Array.fromBase64(url.slice(url.indexOf(',') + 1))
  if (stamp(before) !== stamp(ok(await files.stat(folder.id, path))) || bytes.length !== before.size)
    throw Error('The file is being written. Please wait.')
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).toHex()
  return { hash, source: () => ({ data: bytes }), stamp: stamp(before) }
}
function Browse({ files, folder, mode, pick, cancel, error }) {
  const [folders, setFolders] = useState([]),
    [dir, setDir] = useState(''),
    [root, setRoot] = useState(folder),
    [list, setList] = useState([]),
    [query, filter] = useState('')
  useEffect(() => {
    let active = true
    files.folders().then(
      (folders) => {
        if (active) setFolders(folders)
      },
      (e) => {
        if (active) error(e?.message || 'Cannot load folders. Choose a folder to continue.')
      },
    )
    return () => {
      active = false
    }
  }, [files])
  useEffect(() => {
    let active = true
    setList([])
    filter('')
    if (root)
      files
        .list(root.id, dir)
        .then((r) => {
          if (!active) return
          ok(r)
          if (r.truncated) error('This list is incomplete. Choose a subfolder.')
          setList(
            r.entries
              .filter((e) => e.isDirectory || e.name.toLowerCase().endsWith('.' + mode))
              .sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name)),
          )
        })
        .catch((e) => {
          if (active) error(e.message)
        })
    return () => {
      active = false
    }
  }, [dir, root])
  async function grant() {
    try {
      const { folder: f } = ok(await files.requestFolder())
      if (f) {
        setRoot(f)
        setDir('')
        error('')
      }
    } catch (e) {
      error(e.message)
    }
  }
  return (
    <div className="browse">
      <h2>{mode === 'tex' ? 'LaTeX source' : 'Open a PDF'}</h2>
      <div className="minor">
        {mode === 'tex'
          ? 'Choose the main file to compile.'
          : 'Only grant access to the project folder. Comments stay on this device until you send them.'}
      </div>
      <div className="row" style={{ margin: '14px 0' }}>
        <button className="primary" onClick={grant}>
          Choose folder
        </button>
        {cancel && <button onClick={cancel}>Back</button>}
        {mode === 'tex' && <button onClick={() => pick(root, '')}>Review only</button>}
      </div>
      {!root &&
        folders.map((f) => (
          <button className="file" key={f.id} onClick={() => setRoot(f)}>
            {f.path}
          </button>
        ))}
      {root && (
        <>
          <div className="minor">{abs(root, dir)}</div>
          <div className="row pad">
            <button onClick={() => (dir ? setDir(dir.split('/').slice(0, -1).join('/')) : setRoot(null))}>
              ↑
            </button>
            <input
              className="grow"
              placeholder="Filter by name"
              value={query}
              onChange={(e) => filter(e.target.value)}
            />
          </div>
          {list
            .filter((e) => e.name.toLowerCase().includes(query.toLowerCase()))
            .map((e) => (
              <button
                key={e.path}
                className="file"
                onClick={() => (e.isDirectory ? setDir(e.path) : pick(root, e.path))}
              >
                {e.isDirectory ? '› ' + e.name : e.name}
              </button>
            ))}
        </>
      )}
    </div>
  )
}
function Session({ ctx, owner, sid, scope, inbox }) {
  const { files, storage } = ctx
  const [previous, archive] = useState(null),
    [history, toggleHistory] = useState(false)
  const [file, setFile] = useState(null),
    [mode, browse] = useState('pdf'),
    [msg, say] = useState(''),
    [err, error] = useState(''),
    [loading, load] = useState(false)
  const [review, setReview] = useState({ notes: [], next: 1 }),
    [draft, write] = useState(null),
    [remove, ask] = useState(0),
    [expanded, expand] = useState(true)
  const navigate = useRef(null)
  const [num, go] = useState(1),
    [zoom, scale] = useState(1),
    [area, draw] = useState(false),
    [changed, flag] = useState(false),
    [invalid, setInvalid] = useState(false),
    [watchError, setWatchError] = useState('')
  const live = useRef(false),
    lock = useRef(false),
    current = useRef(null),
    state = host.state,
    busy = useValue(state.busy)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      current.current?.destroy()
    }
  }, [])
  const ready = () => live.current && state.focusedSessionId.get() === sid && identity() === scope
  const capture = (folder, path) => snapshot(files, folder, path, { ready, owner, sid })
  function save(r, key = file.key) {
    setReview(r)
    storage.set(key, r)
    if (storage.get(key, null)?.rev !== r.rev) error('Local storage is full. Keep this panel open.')
  }
  function update(fields) {
    toggleHistory(false)
    save({ ...review, ...fields, sent: false, rev: crypto.randomUUID() })
    ask(0)
    say('')
  }
  async function open(folder, path, refresh = false) {
    if (lock.current) return
    lock.current = true
    load(true)
    error('')
    let task,
      snap,
      accepted = false
    try {
      snap = await capture(folder, path)
      if (!ready()) return
      if (refresh && file.hash === snap.hash && !snap.close) {
        setFile({ ...file, stamp: snap.stamp })
        setWatchError('')
        flag(false)
        say('PDF unchanged')
        return
      }
      const lifetime = new AbortController()
      const stopped = Promise.withResolvers()
      const source = await snap.source((e) => {
        // Synchronous even while the last screenshot is still being attached.
        lifetime.abort(e)
        if (accepted) {
          if (current.current === task && live.current) {
            setInvalid(true)
            error(e.message + ' Reload to retry.')
            task.destroy().catch(() => {})
          }
        } else stopped.reject(e)
      })
      if (!ready()) return
      task = getDocument({
        ...source,
        isEvalSupported: false,
        useWasm: false,
        useWorkerFetch: false,
        enableXfa: false,
        stopAtErrors: true,
      })
      task.onPassword = () => stopped.reject(Error('This PDF is password-protected. Open an unlocked copy.'))
      const doc = await Promise.race([task.promise, stopped.promise]),
        first = (await Promise.race([doc.getPage(1), stopped.promise])).getViewport({ scale: 1 })
      const full = abs(folder, path),
        legacy = legacyAbs(folder, path),
        key = versionKey(scope, full, snap.hash),
        paired = path.replace(/\.pdf$/i, '.tex')
      const tex = refresh ? review.tex : (await files.stat(folder.id, paired)).exists ? paired : ''
      lifetime.signal.throwIfAborted()
      if (!ready()) {
        task.destroy()
        return
      }
      // Older Windows reviews used the grant's native separators in storage keys.
      const readVersion = (hash, fallback = versionKey(scope, legacy, hash)) => {
        const canonical = versionKey(scope, full, hash)
        return storage.get(canonical, null) ?? (canonical !== fallback ? storage.get(fallback, null) : null)
      }
      const historyKey = versionKey(scope, full, 'previous')
      if (refresh && file.hash !== snap.hash && review.notes.length) {
        const previousKey = storage.get(file.key, null)
          ? file.key
          : versionKey(scope, legacyAbs(file.folder, file.path), file.hash)
        storage.set(historyKey, { key: previousKey, hash: file.hash })
      }
      const last = readVersion('previous')
      const past = last && last.hash !== snap.hash ? readVersion(last.hash, last.key) : null
      archive(past?.notes?.length ? { notes: past.notes, hash: last.hash } : null)
      toggleHistory(false)
      const restored = (refresh && file.hash === snap.hash ? review : readVersion(snap.hash)) ?? {
        notes: [],
        next: 1,
        tex,
        texFolder: refresh ? review.texFolder : folder,
      }
      current.current?.destroy()
      current.current = task
      accepted = true
      setFile({
        folder,
        path,
        doc,
        signal: lifetime.signal,
        key,
        firstRatio: first.height / first.width,
        hash: snap.hash,
        stamp: snap.stamp,
      })
      setInvalid(false)
      setReview(restored)
      setWatchError('')
      write(null)
      ask(0)
      flag(false)
      browse('')
      go(refresh ? Math.min(num, doc.numPages) : 1)
      if (!refresh) {
        scale(1)
        draw(false)
      }
      say(
        refresh
          ? file.hash === snap.hash
            ? 'PDF unchanged'
            : 'PDF updated. Previous comments stay with the original version.'
          : '',
      )
    } catch (e) {
      if (!accepted) task?.destroy().catch(() => {})
      error(e.message)
      if (refresh) setWatchError('Automatic checks paused. Reload to retry.')
    } finally {
      if (!accepted) snap?.close?.()
      load(false)
      lock.current = false
    }
  }
  useEffect(() => {
    return inbox.connect(scope, ({ folder, path }) => {
      if (!ready()) return
      if (lock.current || draft) {
        error('Finish the current action before opening a PDF from chat.')
        return
      }
      const same = file && abs(folder, path) === abs(file.folder, file.path)
      if (same) {
        browse('')
        if (review.notes.length && !review.sent) {
          say('Already open. Use Reload to review a newer version.')
          return
        }
      }
      void open(folder, path, !!same)
    })
  }, [scope, sid, file, draft, review, num])
  useEffect(() => {
    if (!file || mode || draft || loading || changed || watchError) return
    let valid = true,
      pending = false,
      seen = ''
    const timer = setInterval(async () => {
      if (!valid || pending || lock.current) return
      pending = true
      let r
      try {
        r = ok(await files.stat(file.folder.id, file.path))
      } catch (e) {
        if (!valid || lock.current) return
        clearInterval(timer)
        setWatchError(`${e?.message || 'Cannot check the PDF.'} Automatic checks paused. Reload to retry.`)
        return
      } finally {
        pending = false
      }
      if (!valid || lock.current) return
      if (!r.exists || !r.size || stamp(r) === file.stamp) {
        seen = ''
        return
      }
      if (seen !== stamp(r)) {
        seen = stamp(r)
        return
      }
      if (review.notes.length && !review.sent) flag(true)
      else open(file.folder, file.path, true)
    }, 1250)
    return () => {
      valid = false
      clearInterval(timer)
    }
  }, [file, mode, draft, loading, changed, watchError, review, num])
  async function send() {
    if (invalid || !ready() || lock.current) return
    lock.current = true
    load(true)
    error('')
    say('Preparing screenshots…')
    try {
      const { folder, path, hash, doc } = file
      const route = (await host.profileRoutes()).find(
        (r) => r.mode === 'local' && r.profile === owner.profile && r.connectionId === owner.connectionId,
      )
      if (!route) throw Error('Open a local chat to edit the source.')
      if (review.tex && !ok(await files.stat((review.texFolder || folder).id, review.tex)).exists)
        throw Error('Source not found. Choose the .tex file.')
      const verified = await capture(folder, path)
      verified.close?.()
      if (verified.hash !== hash || verified.stamp !== file.stamp) {
        flag(true)
        throw Error('The PDF changed. Reload it before sending.')
      }
      const batch = {
        pdf: abs(folder, path),
        tex: review.tex ? abs(review.texFolder || folder, review.tex) : null,
        sha256: hash,
        notes: review.notes,
      }
      await deliver(
        batch,
        () => ready() && !state.busy.get(),
        async (n, guard) => {
          const data_url = await crop(doc, n)
          guard()
          const r = await host.requestProfile(route, 'file.attach', {
            session_id: sid,
            name: `review-${hash.slice(0, 8)}-p${n.page}-${n.id}.png`,
            data_url,
          })
          if (!r.attached || !r.path) throw Error('Hermes could not save screenshot #' + n.id)
          if (n === review.notes.at(-1) && stamp(ok(await files.stat(folder.id, path))) !== file.stamp)
            throw Error('The file changed while sending. Check the version.')
          return r.path
        },
        (text) => host.composer.submit(sid, text),
        file.signal,
      )
      save({ ...review, sent: true, rev: crypto.randomUUID() })
      say('Submitted to the composer. Check the chat.')
    } catch (e) {
      say('')
      error(e.message)
    } finally {
      lock.current = false
      load(false)
    }
  }
  function commit() {
    const row = { ...draft, comment: draft.comment.trim() }
    if (!row.comment) return
    const fresh = row.id === review.next
    update({
      notes: fresh ? [...review.notes, row] : review.notes.map((n) => (n.id === row.id ? row : n)),
      next: review.next + Number(fresh),
    })
    write(null)
    expand(true)
  }
  const jump = (n, box) => !invalid && navigate.current?.(n, box)
  const edit = (n) => {
    ask(0)
    write(n)
  }
  const disabled = loading || !!draft,
    notes = review.notes
  const marks = draft ? [...notes.filter((n) => n.id !== draft.id), draft] : notes
  return (
    <>
      <div className="row pad rule">
        <b className="grow cut" title={file && abs(file.folder, file.path)}>
          {file?.path || 'Review PDF'}
        </b>
        <span className="minor">
          {owner.profile} · {sid.slice(-6)}
        </span>
        {file && !mode && (
          <>
            <button
              disabled={disabled}
              onClick={() => {
                browse('pdf')
                error('')
              }}
            >
              Open
            </button>
            <button disabled={disabled} onClick={() => open(file.folder, file.path, true)}>
              Reload
            </button>
          </>
        )}
      </div>
      {loading && (
        <div role="status" className="pad minor">
          Checking PDF and preparing pages…
        </div>
      )}
      {err && (
        <div className="warn" role="status">
          {err}
        </div>
      )}
      {mode ? (
        <Browse
          key={mode}
          files={files}
          folder={file?.folder}
          mode={mode}
          error={error}
          cancel={file ? () => browse('') : null}
          pick={(f, p) => {
            if (mode === 'pdf') open(f, p)
            else {
              update({ tex: p, texFolder: f })
              browse('')
              error('')
            }
          }}
        />
      ) : (
        <>
          {!invalid && (
            <div className="row pad rule">
              <button
                disabled={disabled || num <= 1}
                aria-label="Previous page"
                onClick={() => jump(num - 1)}
              >
                ‹
              </button>
              <input
                aria-label="Page"
                key={num}
                style={{ width: 48 }}
                defaultValue={num}
                onBlur={(e) => {
                  const n = Math.max(1, Math.min(file.doc.numPages, parseInt(e.target.value) || num))
                  e.target.value = n
                  if (n !== num) jump(n)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.target.blur()
                }}
                disabled={disabled}
              />{' '}
              / {file.doc.numPages}
              <button
                aria-label="Next page"
                disabled={disabled || num === file.doc.numPages}
                onClick={() => jump(num + 1)}
              >
                ›
              </button>
              <button aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => scale(zoom - 0.25)}>
                −
              </button>
              <button title="Fit to width" onClick={() => scale(1)}>
                {Math.round(zoom * 100)}%
              </button>
              <button aria-label="Zoom in" disabled={zoom >= 4} onClick={() => scale(zoom + 0.25)}>
                +
              </button>
              <span className="grow" />
              <button disabled={disabled} className={!area ? 'chosen' : ''} onClick={() => draw(false)}>
                Text
              </button>
              <button disabled={disabled} className={area ? 'chosen' : ''} onClick={() => draw(true)}>
                Area
              </button>
            </div>
          )}
          {watchError && (
            <div className="warn" role="status">
              {watchError}
            </div>
          )}
          {changed && (
            <div className="warn">
              A new PDF is available. Reload to view it. Your comments will stay with the previous version.
            </div>
          )}
          {!invalid && (
            <Page
              key={file.key}
              doc={file.doc}
              num={num}
              zoom={zoom}
              area={area}
              marks={marks}
              firstRatio={file.firstRatio}
              navigate={navigate}
              onPage={go}
              disabled={disabled}
              select={(n) => edit({ ...n, id: review.next, comment: '' })}
              edit={edit}
              error={(message) => {
                if (!file.signal.aborted) error(message)
              }}
            />
          )}
          {draft ? (
            <div className="pad">
              <div className="cut">
                #{draft.id} · p. {draft.page} · {draft.text || 'Area'}
              </div>
              <textarea
                autoFocus
                value={draft.comment}
                placeholder="What would you like to change?"
                onChange={(e) => write({ ...draft, comment: e.target.value })}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Escape') write(null)
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) commit()
                }}
              />
              <div className="row">
                <button className="primary" onClick={commit} disabled={!draft.comment.trim()}>
                  Save
                </button>
                <button onClick={() => write(null)}>Cancel</button>
              </div>
            </div>
          ) : (
            <>
              <div className="row pad">
                <button
                  className="cut"
                  style={{ maxWidth: '62%' }}
                  disabled={loading}
                  onClick={() => browse('tex')}
                  title={
                    review.tex
                      ? abs(review.texFolder || file.folder, review.tex)
                      : 'Choose the main source file or review only'
                  }
                >
                  {review.tex ? 'TeX · ' + review.tex : 'Link .tex'}
                </button>
                <span className="grow" />
                {previous && (
                  <button
                    aria-pressed={history}
                    className={history ? 'chosen' : ''}
                    onClick={() => toggleHistory(!history)}
                  >
                    Previous comments
                  </button>
                )}
                <button
                  onClick={() => {
                    toggleHistory(false)
                    expand(history || !expanded)
                  }}
                >
                  Comments ({notes.length}) {expanded ? '⌄' : '⌃'}
                </button>
              </div>
              {history && previous && (
                <div className="cards">
                  <div className="pad minor">Version {previous.hash.slice(0, 10)} · read-only</div>
                  {previous.notes.map((n) => (
                    <div className="card" key={n.id}>
                      <div className="minor">
                        #{n.id} · p. {n.page} · {n.text || 'Area'}
                      </div>
                      {n.comment}
                    </div>
                  ))}
                </div>
              )}
              {!history && expanded && !!notes.length && (
                <div className="cards">
                  {notes.map((n) => (
                    <div key={n.id} className="card">
                      <div className="row">
                        <button onClick={() => jump(n.page, n.boxes[0])}>
                          #{n.id} · p. {n.page}
                        </button>
                        <span className="grow cut minor">{n.text || 'Area'}</span>
                        <button
                          disabled={loading}
                          aria-label={'Edit ' + n.id}
                          onClick={() => {
                            jump(n.page, n.boxes[0])
                            edit(n)
                          }}
                        >
                          Edit
                        </button>
                        {remove === n.id ? (
                          <>
                            <button
                              disabled={loading}
                              onClick={() => update({ notes: notes.filter((m) => m.id !== n.id) })}
                            >
                              Confirm
                            </button>
                            <button onClick={() => ask(0)}>No</button>
                          </>
                        ) : (
                          <button aria-label={'Delete ' + n.id} disabled={loading} onClick={() => ask(n.id)}>
                            Delete
                          </button>
                        )}
                      </div>
                      {n.comment}
                    </div>
                  ))}
                </div>
              )}
              <div className="row pad">
                <span className="grow minor">
                  {msg ||
                    (notes.length
                      ? review.tex
                        ? 'Request changes and recompile'
                        : 'Review only. No files will be changed.'
                      : area
                        ? 'Drag to select an area.'
                        : 'Select text on the page.')}
                </span>
                <button
                  className="primary"
                  disabled={invalid || busy || loading || changed || !notes.length || review.sent}
                  onClick={send}
                >
                  {review.sent ? 'Sent' : busy ? 'Chat busy' : 'Send to chat'}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </>
  )
}
function identity() {
  const s = host.state,
    o = s.focusedSessionOwner.get()
  return JSON.stringify([
    o?.connectionId,
    o?.profile,
    s.focusedStoredSessionId.get() || s.focusedSessionId.get(),
  ])
}
function ReviewCard({ ctx, attrs, sessionId, streaming, launch }) {
  const [message, setMessage] = useState(''),
    [waiting, setWaiting] = useState(false),
    busy = useRef(false)
  const full = localPdf(attrs?.path)
  if (!full) return null
  async function handle() {
    if (busy.current || streaming) return
    busy.current = true
    setWaiting(true)
    setMessage('')
    const state = host.state,
      scope = identity(),
      owner = state.focusedSessionOwner.get()
    function check() {
      if (
        !sameChat(sessionId, state.focusedStoredSessionId.get(), state.focusedSessionId.get()) ||
        identity() !== scope ||
        !owner
      )
        throw Error('Focus this chat and try again.')
    }
    try {
      check()
      const routes = await host.profileRoutes()
      check()
      if (
        !routes.some(
          (r) => r.mode === 'local' && r.profile === owner.profile && r.connectionId === owner.connectionId,
        )
      )
        throw Error('Open this document in a local chat.')
      let target = resolveGrant(full, await ctx.files.folders())
      check()
      if (!target) {
        const { folder } = ok(await ctx.files.requestFolder())
        check()
        if (!folder) throw Error('Folder access cancelled.')
        target = resolveGrant(full, [folder])
        if (!target) throw Error('Choose a project folder containing this PDF.')
      }
      launch({ ...target, scope })
    } catch (e) {
      setMessage(e.message || 'Cannot open this document.')
    } finally {
      busy.current = false
      setWaiting(false)
    }
  }
  return (
    <span
      style={{
        display: 'inline-flex',
        flexWrap: 'wrap',
        maxWidth: '100%',
        gap: 8,
        alignItems: 'center',
        border: '1px solid var(--border)',
        borderRadius: 10,
        padding: '8px 12px',
      }}
    >
      <button
        type="button"
        className="review-pdf-open"
        onClick={handle}
        disabled={waiting || streaming || !sessionId || !ctx.files}
        style={{
          borderRadius: 6,
          padding: '5px 10px',
          background: 'var(--foreground)',
          color: 'var(--background)',
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        Review PDF
      </button>
      <bdi dir="ltr" style={{ fontSize: '0.92em', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
        {full}
      </bdi>
      {message && <span role="status">{message}</span>}
    </span>
  )
}
function Panel({ ctx, inbox }) {
  const s = host.state,
    sid = useValue(s.focusedSessionId),
    owner = useValue(s.focusedSessionOwner)
  useValue(s.focusedStoredSessionId)
  const scope = identity()
  return (
    <div className="pdfrev">
      <style>{css}</style>
      {sid && owner && ctx.files && host.composer?.submit ? (
        <Session inbox={inbox} key={scope} ctx={ctx} scope={scope} sid={sid} owner={owner} />
      ) : (
        <div className="pad">
          Open an existing local chat to review a document. Hermes Desktop must support plugin file access.
        </div>
      )}
    </div>
  )
}
export default {
  id,
  name: 'Review PDF',
  description: 'Annotate text and areas in a PDF, then send comments to the chat for LaTeX edits.',
  register(ctx) {
    const inbox = makeInbox()
    ctx.onRequest?.('authorize', broker.answer)
    let close,
      url,
      disposed = false
    const run = () => {
      if (close) {
        host.revealPane('plugin-workspace:' + id)
        return
      }
      url ??= URL.createObjectURL(new Blob([PDF_WORKER], { type: 'text/javascript' }))
      GlobalWorkerOptions.workerSrc = url
      close = host.openWorkspace(id, {
        title,
        surface: 'tool-panel',
        minWidth: '21rem',
        dock: { pane: 'workspace', pos: 'right' },
        render: () => <Panel ctx={ctx} inbox={inbox} />,
        onClose: () => {
          close = null
          inbox.clear()
        },
      })
    }
    ctx.register({
      id: 'open',
      area: PALETTE_AREA,
      data: { id: 'pdf-review.open', label: title, keywords: ['latex', 'annotate', 'comments'], run },
    })
    ctx.register({
      id: 'attach',
      area: 'composer.attachments',
      data: { label: title, icon: 'file-pdf', run },
    })
    function launch(request) {
      if (disposed || request.scope !== identity()) return
      run()
      inbox.send(request)
    }
    ctx.register({
      id: 'reviewpdf',
      area: TRANSCRIPT_DIRECTIVE_AREA,
      data: { name: 'reviewpdf', render: (props) => <ReviewCard {...props} ctx={ctx} launch={launch} /> },
    })
    ctx.onDispose(() => {
      disposed = true
      inbox.clear()
      close?.()
      if (url) URL.revokeObjectURL(url)
    })
  },
}
