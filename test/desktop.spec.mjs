import { createRequire } from 'node:module'
const require = createRequire(import.meta.url),
  __dirname = import.meta.dirname
const fs = require('node:fs'),
  path = require('node:path'),
  { execFileSync } = require('node:child_process')
const D = process.env.DESKTOP_ROOT
require('tsx/cjs')
const { test, expect } = require(D + '/e2e/test.ts'),
  fx = require(D + '/e2e/fixtures.ts')
const home = path.resolve(__dirname, '..'),
  out = process.env.REVIEW_OUT || fs.mkdtempSync(path.join(process.env.TMPDIR, 'review-evidence-'))
fs.mkdirSync(out, { recursive: true })
console.log('evidence', out)
test('PDF review, real desktop + gateway, isolated inference fixture', async () => {
  test.setTimeout(process.env.MANUAL_REVIEW ? 530000 : 230000)
  const { startMockServer } = require(D + '/../../tests-js/scripts/mock-server.ts')
  const { writeMockProviderConfig, writeEnvFile } = require(
    D + '/../../tests-js/scripts/mock-provider-config.ts',
  )
  const sandbox = fx.createSandbox('review'),
    mock = await startMockServer({
      replyForPrompt: () =>
        `Ready for review.\n\n::reviewpdf{path="${sandbox.root}/project/paper.pdf"}\n\n::reviewpdf{path="${sandbox.root}/project/../bad.pdf"}`,
    })
  const orig = sandbox.hermesHome
  sandbox.hermesHome = path.join(sandbox.root, '.hermes')
  fs.renameSync(orig, sandbox.hermesHome)
  writeMockProviderConfig(sandbox.hermesHome, mock.url, undefined, 'gateway:\n  multiplex_profiles: false\n')
  writeEnvFile(sandbox.hermesHome)
  const env = fx.buildAppEnv(sandbox, { HERMES_DISABLE_LAZY_INSTALLS: '1' })
  const { app, page: p } = await fx.launchDesktop(env)
  const f = {
    app,
    page: p,
    cleanup: async () => {
      await app.close().catch(() => {})
      await mock.close()
      require(D + '/e2e/run-tmp-reaper.ts').stopSandboxGatewayDaemons(sandbox.root, sandbox.hermesHome)
      sandbox.cleanup()
    },
  }
  const dir = path.join(sandbox.root, 'project')
  fs.mkdirSync(dir)
  const tex = dir + '/paper.tex'
  fs.copyFileSync(home + '/demo/paper.tex', tex)
  function compile() {
    execFileSync(
      'pdflatex',
      ['-no-shell-escape', '-synctex=1', '-halt-on-error', '-interaction=batchmode', 'paper.tex'],
      { cwd: dir },
    )
  }
  const ui = p.locator('.pdfrev'),
    btn = (name) => ui.getByRole('button', { name, exact: true }),
    click = (name) => btn(name).click({ timeout: 4500 })

  p.on('pageerror', (e) => console.log('page error', e.message.slice(0, 200)))
  p.on('console', (m) => {
    if (/plugin|worker|pdfrev/i.test(m.text())) console.log('console', m.text().slice(0, 200))
  })
  try {
    compile()
    await fx.waitForAppReady(f, 150000)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1550, 950))
    const folder = sandbox.hermesHome + '/desktop-plugins/pdf-review'
    fs.mkdirSync(folder, { recursive: true })
    fs.copyFileSync(
      (process.env.REVIEW_PLUGIN_DIR || home + '/desktop') + '/plugin.js',
      folder + '/plugin.js',
    )
    await p.waitForTimeout(2400)
    const c = p.locator('[data-slot="composer-root"] [contenteditable=true]:visible').first()
    await c.click()
    await p.keyboard.type('sessione di prova')
    await p.keyboard.press('Enter')
    await expect.poll(() => mock.receivedPrompts.join(' '), { timeout: 30000 }).toContain('sessione di prova')
    await p.waitForTimeout(5000)
    const card = p.locator('.review-pdf-open')
    await expect(card).toHaveCount(1)
    await expect(ui).toHaveCount(0)
    // Only the OS picker is automated: the real plugin permission checks run.
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
    }, dir)
    await card.first().click()
    await expect(ui).toBeVisible()
    const text = ui.locator('.textLayer span').filter({ hasText: 'Valore' }).first()
    await expect(text).toBeVisible({ timeout: 10000 })
    const drag = async (x, y, x2, y2) => {
      await p.mouse.move(x, y)
      await p.mouse.down()
      await p.mouse.move(x2, y2, { steps: 10 })
      await p.mouse.up()
    }
    let r = await text.boundingBox()
    await drag(r.x + 1, r.y + r.height * 0.5, r.x + r.width - 1, r.y + r.height * 0.5)
    const save = async (msg) => {
      await ui.locator('textarea').fill(msg, { timeout: 3500 })
      await click('Save')
    }
    await card.first().click()
    await expect(ui).toContainText('Finish the current action')
    await expect(ui.locator('textarea')).toBeVisible()
    await save('bozza')
    await click('Edit 1')
    await save('Sostituisci 42 con 43 e preliminare con definitivo.')
    const scroller = ui.locator('.pr-scroll'),
      counter = ui.getByLabel('Page', { exact: true })
    const wheel = async (dy) => {
      await scroller.hover()
      await p.mouse.wheel(0, dy)
    }
    await wheel(500)
    await expect(counter).toHaveValue('2', { timeout: 3500 })
    const second = ui.locator('[data-page="2"]')
    await expect(second.locator('.textLayer')).toContainText('Figura')
    await wheel(-500)
    await expect(counter).toHaveValue('1')
    await expect(ui.locator('[data-page="1"] [data-pin="1"]')).toBeInViewport()
    await wheel(180)
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(30)
    await expect(second).toBeInViewport()
    await expect(ui.locator('[data-page="1"]')).toBeInViewport()
    await scroller.screenshot({ path: out + '/scroll.png' })
    await wheel(600)
    await expect(counter).toHaveValue('2')
    await click('Area')
    async function area(msg) {
      const b = await second.locator('canvas').boundingBox()
      await drag(b.x + b.width * 0.69, b.y + b.width * 0.32, b.x + b.width * 0.11, b.y + b.width * 0.19)
      await save(msg)
    }
    await area('da cancellare')
    await click('Delete 2')
    await click('Confirm')
    await area('Riduci la larghezza della barra da 7 a 5 cm.')
    await click('Zoom in')
    await expect(ui.locator('[data-pin="3"]')).toBeVisible()
    await expect(ui.locator('[data-pin="2"]')).toHaveCount(0)
    await click('Open')
    await click('paper.pdf')
    await expect(ui).toContainText('Comments (2)')
    await expect(ui).toContainText('Riduci la larghezza')
    await click('Next page')
    await expect(counter).toHaveValue('2')
    await expect(second.locator('.textLayer')).toContainText('Figura')
    await click('Zoom in')
    await expect(ui.locator('[data-pin="3"]')).toBeVisible()
    await expect(counter).toHaveValue('2')
    await expect(second.locator('[data-pin="3"]')).toBeInViewport()
    await counter.fill('1')
    await counter.press('Enter')
    await expect(ui.locator('[data-pin="1"]')).toBeInViewport()
    await click('#3 · p. 2')
    await expect(second.locator('[data-pin="3"]')).toBeInViewport()
    await expect(counter).toHaveValue('2')
    await p.screenshot({ path: out + '/before.png' })
    await ui.screenshot({ path: out + '/panel.png' })
    await click('Send to chat')
    await expect
      .poll(() => mock.receivedPrompts.find((s) => s.includes('Review PDF')) || '', { timeout: 18000 })
      .toContain('Sostituisci 42')
    const prompt = mock.receivedPrompts.find((s) => s.includes('Review PDF'))
    fs.writeFileSync(out + '/received.txt', prompt)
    expect(prompt).toContain('Review PDF · 2 comments')
    expect(prompt).toContain('Apply the comments to the specified LaTeX source')
    expect(prompt).toContain('Sostituisci 42')
    const data = JSON.parse(prompt.split('\n').find((l) => l.startsWith('{"pdf":')))
    expect(data.tex).toBe(tex)
    expect(data.notes.map((n) => n.id)).toEqual([1, 3])
    expect(data.notes[0].text).toContain('Valore')
    expect(data.notes[1].page).toBe(2)
    expect(prompt).not.toContain('da cancellare')
    for (const n of data.notes) {
      expect(n.pdf[0].length).toBe(4)
      const img = fs.readFileSync(n.screenshot)
      expect(img.subarray(1, 4).toString()).toBe('PNG')
      fs.copyFileSync(n.screenshot, out + '/' + n.id + '.png')
    }
    if (process.env.MANUAL_REVIEW) {
      console.log('HANDOFF', tex)
      await expect.poll(() => fs.readFileSync(tex, 'utf8'), { timeout: 330000 }).toContain('definitivo')
    } else {
      fs.writeFileSync(
        tex,
        fs.readFileSync(tex, 'utf8').replace('preliminare: 42', 'definitivo: 43').replace('7cm', '5cm'),
      )
      compile()
    }
    await expect(ui).toContainText('PDF updated', { timeout: process.env.MANUAL_REVIEW ? 120000 : 20000 })
    await expect(ui.locator('[data-pin]')).toHaveCount(0)
    await click('Previous page')
    await expect(counter).toHaveValue('1')
    await expect(ui.locator('[data-page="1"] .textLayer')).toContainText('definitivo: 43')
    await p.screenshot({ path: out + '/after.png' })
    for (const ext of ['tex', 'pdf']) fs.copyFileSync(dir + '/paper.' + ext, out + '/updated.' + ext)
    await click('Previous comments')
    await expect(ui).toContainText('Riduci la larghezza')
    await expect(ui.locator('[data-pin]')).toHaveCount(0)
    expect(mock.receivedPrompts.filter((s) => s.includes('Review PDF'))).toHaveLength(1)
    console.log(
      'OK',
      data.notes.map((n) => [n.page, n.text, n.pdf]),
      mock.receivedPrompts.filter((s) => s.includes('Review PDF')).length,
    )
    // Exercise a jump beyond the render window, wheel navigation and remounts.
    const longTex =
      String.raw`\documentclass{article}\usepackage[paperwidth=15cm,paperheight=19cm,margin=18mm]{geometry}\begin{document}` +
      Array.from({ length: 24 }, (_, i) => `Pagina di prova ${i + 1}.\\newpage`).join('\n') +
      String.raw`\end{document}`
    fs.writeFileSync(dir + '/lungo.tex', longTex)
    execFileSync('pdflatex', ['-no-shell-escape', '-halt-on-error', '-interaction=batchmode', 'lungo.tex'], {
      cwd: dir,
    })
    await click('Open')
    await click('lungo.pdf')
    await expect(counter).toHaveValue('1')
    await expect(ui.locator('[data-page="1"] .textLayer')).toContainText('Pagina di prova 1.')
    const jump = async (n) => {
      await counter.fill(String(n))
      await counter.press('Enter')
      await expect(counter).toHaveValue(String(n))
      await expect(ui.locator(`[data-page="${n}"] .textLayer`)).toBeInViewport()
    }
    await jump(16)
    await wheel(450)
    await expect(counter).toHaveValue('17')
    await expect(ui.locator('[data-page="17"] .textLayer')).toContainText('Pagina di prova 17.')
    await click('Zoom in')
    await expect(ui.locator('[data-page="17"] .textLayer')).toBeInViewport()
    expect(await ui.locator('canvas').count()).toBeLessThan(8)
    await jump(24)
    await wheel(-500)
    await expect(counter).toHaveValue('23')
    await jump(1)
    await expect(ui.locator('[data-page="1"] .textLayer')).toContainText('Pagina di prova 1.')
    console.log('Scroll: 24 pages, direct jumps, wheel, zoom, render window OK')
    await expect(btn('Outline')).toBeDisabled()
    fs.copyFileSync(home + '/demo/indice.pdf', dir + '/indice.pdf')
    await click('Open')
    await click('indice.pdf')
    await expect(btn('Outline')).toBeEnabled()
    await click('Outline')
    const index = ui.getByRole('navigation', { name: 'Document outline' })
    await expect(index).toContainText('Introduzione')
    await expect(index).toContainText('Confronto')
    await ui.screenshot({ path: out + '/indice.png' })
    await index.getByRole('button', { name: /Confronto/ }).click()
    await expect(counter).toHaveValue('4')
    await expect(index).toBeHidden()
    await click('Go back')
    await expect(counter).toHaveValue('1')
    const span = (n, label) =>
      ui.locator(`[data-page="${n}"] .textLayer span`).filter({ hasText: label }).first()
    const target = span(1, 'Introduzione')
    await expect(target).toBeInViewport()
    await target.hover()
    await expect(ui.locator('.pr-link.hot')).toHaveCount(1)
    await target.click()
    await expect(counter).toHaveValue('2')
    await click('Zoom in')
    const cross = span(2, 'Vai ai risultati')
    await expect(cross).toBeInViewport() // The text span contains both links AND the unlinked words between them.
    const secLink = ui.locator('[data-page="2"] .pr-link').first()
    const center = async (link) => {
      const b = await link.boundingBox()
      return [b.x + b.width / 2, b.y + b.height / 2]
    }
    await p.mouse.move(...(await center(secLink)))
    await expect(secLink).toHaveClass(/hot/)
    const q = await secLink.boundingBox()
    await drag(q.x + 2, q.y + q.height / 2, q.x + q.width - 2, q.y + q.height / 2)
    await expect(ui.locator('textarea')).toBeVisible()
    await click('Cancel')
    await expect(counter).toHaveValue('2')
    await p.mouse.click(...(await center(secLink)))
    await expect(counter).toHaveValue('4')
    await click('Go back')
    await expect(counter).toHaveValue('2')
    await click('Area')
    await expect(ui.locator('.pr-link')).toHaveCount(0)
    await click('Text')
    await expect(ui.locator('[data-page="2"] .pr-link')).toHaveCount(2)
    await ui.locator('[data-page="2"] .pr-link').last().press('Enter')
    await expect(counter).toHaveValue('5')
    await expect(span(5, 'Barra di prova')).toBeInViewport()
    await app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async () => {
        throw Error('unexpected picker')
      }
    })
    await card.first().click()
    await expect(ui.locator('[data-page="1"] .textLayer')).toContainText('definitivo: 43')
    await expect(ui).toHaveCount(1)
    console.log('Chat directive, grant reuse, draft guard and panel reuse OK')
    console.log('Outline, TOC, hyperref, drag selection, area, back and figure OK')
  } catch (e) {
    console.log('UI', await ui.allInnerTexts())
    await p.screenshot({ path: out + '/failure.png' }).catch(() => {})
    throw e
  } finally {
    await f.cleanup()
  }
})
