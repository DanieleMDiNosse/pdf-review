const { execFileSync } = require('node:child_process'),
  fs = require('node:fs'),
  path = require('node:path')
const desktop =
  process.env.DESKTOP_ROOT || path.join(require('node:os').homedir(), '.hermes/hermes-agent/apps/desktop')
const pn = path.resolve(desktop, '../../node_modules/.pnpm')
const env = {
  ...process.env,
  DESKTOP_ROOT: desktop,
  NODE_PATH: [
    path.join(desktop, 'node_modules'),
    path.join(
      pn,
      fs.readdirSync(pn).find((x) => x.startsWith('zod@4.')),
      'node_modules',
    ),
  ].join(':'),
}
delete env.WAYLAND_DISPLAY
env.XDG_SESSION_TYPE = 'x11'
env.HERMES_DESKTOP_PYTHON ||= execFileSync('python', ['-c', 'import sys,aiohttp;print(sys.executable)'], {
  encoding: 'utf8',
}).trim()
execFileSync(
  'xvfb-run',
  [
    '-a',
    '-s',
    '-screen 0 1650x1050x24',
    desktop + '/node_modules/.bin/playwright',
    'test',
    'test/desktop.spec.mjs',
    '--workers=1',
    '--reporter=list',
    '--output=' + fs.mkdtempSync(path.join(process.env.TMPDIR, 'pw-review-')),
  ],
  { env, stdio: 'inherit' },
)
