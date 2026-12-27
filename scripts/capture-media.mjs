#!/usr/bin/env node
/**
 * Renders the screenshots and demo clips in docs/media from the running dev server.
 *
 *   npm run dev                                  (in one terminal)
 *   node scripts/capture-media.mjs stills        (all screenshots)
 *   node scripts/capture-media.mjs clips         (all demo clips)
 *   node scripts/capture-media.mjs stills hero   (just one, by name)
 *
 * No dependencies: it drives a headless Edge/Chrome over the DevTools protocol and encodes with ffmpeg.
 * Time is virtual, so every frame is rendered exactly 1/24 s apart however slow the machine is, and the
 * clock inside the page is pinned (Sydney, an April evening) so the output is reproducible.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'docs', 'media')
const BASE = process.env.ATMO_URL ?? 'http://127.0.0.1:4729/'
const PORT = Number(process.env.CAPTURE_PORT ?? 9333)
const FPS = 24

const BROWSERS = [
  process.env.BROWSER_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean)

/** The page believes it is an April day in Sydney. Each capture starts at its own hour of that day; time-lapses add a skew. */
const START_HOUR = 17 + 5 / 60

/** Render on the real GPU by default (~0.15 s a frame). CAPTURE_GL=swiftshader forces CPU rendering for machines without one (~15 s a frame). */
const GL_FLAGS =
  process.env.CAPTURE_GL === 'swiftshader'
    ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    : ['--enable-gpu', '--ignore-gpu-blocklist']

const DATE_SKEW = `(() => {
  // Each capture starts from a clean slate: no saved settings, tasks or timers from the previous one.
  if (!sessionStorage.getItem('atmo.capture')) { localStorage.clear(); sessionStorage.setItem('atmo.capture', '1') }
  const Real = Date
  let skew = 0
  window.__skew = (ms) => { skew = ms }
  class Skewed extends Real {
    constructor(...a) { a.length ? super(...a) : super(Real.now() + skew) }
    static now() { return Real.now() + skew }
  }
  window.Date = Skewed
})()`

// ---------------------------------------------------------------- DevTools plumbing

class Cdp {
  constructor(url) {
    this.id = 0
    this.pending = new Map()
    this.waiters = []
    this.ws = new WebSocket(url)
    this.ready = new Promise((res, rej) => {
      this.ws.onopen = res
      this.ws.onerror = rej
    })
    this.ws.onmessage = (m) => {
      const msg = JSON.parse(m.data)
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        msg.error ? rej(new Error(`${msg.error.message}`)) : res(msg.result)
      } else if (msg.method) {
        this.waiters = this.waiters.filter((w) => !(w.method === msg.method && (w.res(msg.params), true)))
      }
    }
  }
  send(method, params = {}) {
    const id = ++this.id
    this.ws.send(JSON.stringify({ id, method, params }))
    return new Promise((res, rej) => this.pending.set(id, { res, rej }))
  }
  once(method) {
    return new Promise((res) => this.waiters.push({ method, res }))
  }
}

let browser = null

async function launch() {
  const exe = BROWSERS.find((p) => existsSync(p))
  if (!exe) throw new Error('No Edge or Chrome found. Set BROWSER_PATH to its executable.')
  const profile = mkdtempSync(join(tmpdir(), 'atmo-capture-'))
  const proc = spawn(
    exe,
    [
      '--headless=new',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${profile}`,
      ...GL_FLAGS,
      '--hide-scrollbars',
      '--mute-audio',
      '--no-first-run',
      '--disable-extensions',
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
  browser = { proc, profile }
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(`http://127.0.0.1:${PORT}/json/version`)
      return
    } catch {
      await new Promise((r) => setTimeout(r, 200))
    }
  }
  throw new Error('Browser did not start')
}

function shutdown() {
  if (!browser) return
  browser.proc.kill()
  try {
    rmSync(browser.profile, { recursive: true, force: true })
  } catch {}
  browser = null
}

/** One page with virtual time: nothing advances until we say so, which makes every frame deterministic. */
async function openPage(query, { width = 1920, height = 1080, at = START_HOUR, day = '2026-04-18' } = {}) {
  const start = Date.parse(`${day}T00:00:00+10:00`) + Math.round(at * 3600_000)
  const res = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })
  const target = await res.json()
  const cdp = new Cdp(target.webSocketDebuggerUrl)
  await cdp.ready
  await cdp.send('Page.enable')
  await cdp.send('Runtime.enable')
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await cdp.send('Emulation.setTimezoneOverride', { timezoneId: 'Australia/Sydney' })
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: DATE_SKEW })
  await cdp.send('Emulation.setVirtualTimePolicy', { policy: 'pause', initialVirtualTime: start / 1000 })
  const page = {
    cdp,
    async advance(ms) {
      const done = cdp.once('Emulation.virtualTimeBudgetExpired')
      await cdp.send('Emulation.setVirtualTimePolicy', { policy: 'pauseIfNetworkFetchesPending', budget: ms })
      await done
    },
    async eval(expression) {
      const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
      return r.result.value
    },
    async shot(format = 'png', quality = 92) {
      const r = await cdp.send('Page.captureScreenshot', { format, quality, fromSurface: true })
      return Buffer.from(r.data, 'base64')
    },
    close: () => fetch(`http://127.0.0.1:${PORT}/json/close/${target.id}`).catch(() => {}),
  }
  await cdp.send('Page.navigate', { url: BASE + query })
  await page.advance(500)
  // The room model streams in on real time; keep nudging virtual time until it has arrived.
  for (let i = 0; i < 400; i++) {
    if (await page.eval('Boolean(window.__atmo && window.__atmo.scene.ready)')) break
    await page.advance(100)
    await new Promise((r) => setTimeout(r, 150))
  }
  if (!(await page.eval('Boolean(window.__atmo && window.__atmo.scene.ready)'))) throw new Error('Room never loaded. Is the dev server running?')
  return page
}

const clock = (page, hours) => page.eval(`window.__skew(${Math.round(hours * 3600_000)})`)
const key = (page, k, extra = {}) =>
  page.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true, ...${JSON.stringify(extra)} }))`)

// ---------------------------------------------------------------- stills

/** name, query, what to do after load, time to settle (virtual ms) */
const STILLS = {
  hero: { q: '?wx=clear&tasks=demo', settle: 4500, at: 18.7 },
  desk: { q: '?wx=clear&view=desk', settle: 3500, at: 16.5 },
  'window-rain': { q: '?wx=rain&view=window', settle: 4500, at: 18.4 },
  night: { q: '?wx=clear', settle: 4500, at: 22.7, day: '2026-05-01' },
  focus: { q: '?wx=clear&tasks=demo&timer=run', settle: 7000, at: 10.2 },
  'settings-music': { q: '?wx=clear&show=settings:music', settle: 2500 },
  'settings-focus': { q: '?wx=clear&show=settings:focus', settle: 2500 },
  shortcuts: { q: '?wx=clear&show=keys', settle: 2500 },
  welcome: { q: '?wx=clear&show=welcome', settle: 2500 },
  storm: { q: '?wx=storm', settle: 4500, at: 15.5, w: 1280, h: 720 },
  snow: { q: '?wx=snow&view=window', settle: 4500, at: 13.5, w: 1280, h: 720 },
  fog: { q: '?wx=fog', settle: 4500, at: 7.5, w: 1280, h: 720 },
  dawn: { q: '?wx=clear', settle: 4500, at: 6.3, w: 1280, h: 720 },
  noon: { q: '?wx=clear', settle: 4500, at: 12, w: 1280, h: 720 },
}

async function stills(names) {
  const list = names.length ? names : Object.keys(STILLS)
  for (const name of list) {
    const s = STILLS[name]
    if (!s) throw new Error(`Unknown still "${name}". Known: ${Object.keys(STILLS).join(', ')}`)
    process.stdout.write(`still ${name} … `)
    const page = await openPage(s.q, { width: s.w ?? 1920, height: s.h ?? 1080, at: s.at ?? START_HOUR, day: s.day })
    await page.advance(s.settle)
    writeFileSync(join(OUT, `${name}.png`), await page.shot('png'))
    await page.close()
    console.log('ok')
  }
}

// ---------------------------------------------------------------- clips

/**
 * Each clip is a list of beats: [seconds, each, once]. `once` runs as the beat starts (key presses, clicks);
 * `each` runs on every frame with t going 0..1 across the beat (time-lapses).
 */
const CLIPS = {
  tour: {
    q: '?wx=clear&tasks=demo',
    at: 18.6,
    beats: async (p) => [
      [2.2],
      [0.1, null, () => key(p, 'c')],
      [3.6],
      [0.1, null, () => key(p, 'c')],
      [3.4],
      [0.1, null, () => key(p, 'c')],
      [2.2],
    ],
  },
  day: {
    q: '?wx=clear',
    at: 5.5,
    beats: async (p) => [
      [
        7,
        (t) => clock(p, t * 16.3), // 05:30 to 21:50
      ],
    ],
  },
  weather: {
    q: '?wx=clear&view=window',
    at: 14,
    beats: async (p) => [
      [1.4],
      ...['rain', 'storm', 'snow', 'fog', 'clear'].map((w) => [1.6, null, () => p.eval(`window.__atmo.setWeather('${w}')`)]),
    ],
  },
  focus: {
    q: '?wx=clear&tasks=demo',
    at: 10.2,
    beats: async (p) => [
      [1.8],
      [0.1, null, () => key(p, 't')],
      [5.2],
    ],
  },
  ui: {
    q: '?wx=clear',
    at: 17.3,
    beats: async (p) => [
      [1.4],
      [0.1, null, () => key(p, '?')],
      [2.4],
      [0.1, null, () => key(p, 'Escape')],
      [0.8],
      [0.1, null, () => key(p, 's')],
      [1.6],
      [0.1, null, () => p.eval(`document.querySelector('[data-tab=music]').click()`)],
      [1.8],
      [0.1, null, () => p.eval(`document.querySelector('[data-tab=focus]').click()`)],
      [1.8],
      [0.1, null, () => key(p, 'Escape')],
      [1.2],
    ],
  },
}

async function clip(name) {
  const c = CLIPS[name]
  if (!c) throw new Error(`Unknown clip "${name}". Known: ${Object.keys(CLIPS).join(', ')}`)
  const frames = mkdtempSync(join(tmpdir(), `atmo-frames-${name}-`))
  const page = await openPage(c.q, { width: 1280, height: 720, at: c.at })
  await page.advance(2500)
  const beats = await c.beats(page)
  let n = 0
  const total = beats.reduce((a, [s]) => a + Math.round(s * FPS), 0)
  for (const [seconds, each, once] of beats) {
    const count = Math.max(1, Math.round(seconds * FPS))
    if (once) await once()
    for (let i = 0; i < count; i++) {
      if (each) await each(count > 1 ? i / (count - 1) : 1)
      await page.advance(1000 / FPS)
      writeFileSync(join(frames, `f${String(n++).padStart(5, '0')}.jpg`), await page.shot('jpeg', 93))
      if (n % 24 === 0) process.stdout.write(`\r${name}: ${n}/${total} frames`)
    }
  }
  console.log(`\r${name}: ${n}/${total} frames, encoding`)
  await page.close()
  encode(frames, name)
  rmSync(frames, { recursive: true, force: true })
}

function ffmpeg(args) {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' })
  if (r.status !== 0) throw new Error('ffmpeg failed. Is it installed and on PATH?')
}

function encode(frames, name) {
  const input = ['-framerate', String(FPS), '-i', join(frames, 'f%05d.jpg')]
  ffmpeg([...input, '-vf', 'scale=in_range=full:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-profile:v', 'main', '-level', '4.0', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-crf', '21', '-preset', 'slow', '-movflags', '+faststart', join(OUT, `${name}.mp4`)])
  // GIF for the README: smaller, palette tuned per clip.
  const vf = 'fps=12,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=160:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle'
  ffmpeg([...input, '-vf', vf, '-loop', '0', join(OUT, `${name}.gif`)])
}

// ---------------------------------------------------------------- main

const [mode, ...names] = process.argv.slice(2)
if (!['stills', 'clips'].includes(mode)) {
  console.log('usage: node scripts/capture-media.mjs <stills|clips> [name…]')
  console.log(`stills: ${Object.keys(STILLS).join(', ')}\nclips:  ${Object.keys(CLIPS).join(', ')}`)
  process.exit(1)
}
mkdirSync(OUT, { recursive: true })
process.on('SIGINT', () => (shutdown(), process.exit(130)))
try {
  await launch()
  if (mode === 'stills') await stills(names)
  else for (const n of names.length ? names : Object.keys(CLIPS)) await clip(n)
} finally {
  shutdown()
}
