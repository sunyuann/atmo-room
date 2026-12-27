import './style.css'
import { ActivityTracker } from './atmo/activity'
import { AtmoScene } from './atmo/scene'
import {
  DEFAULT_SETTINGS,
  loadSettings,
  mountShell,
  saveSettings,
} from './atmo/settings'
import { SpotifyLink, demoMusic, lyricIndex, progressNow, spotifyRedirectUri, type SpotifyAction } from './atmo/spotify'
import type { AtmoSettings, MusicState, MusicTrack, WeatherSnapshot } from './atmo/types'
import { fetchWeather, resolveLocation, sampleWeather } from './atmo/weather'
import { moonPhaseName, moonState } from './atmo/moon'
import { TimerWidget } from './atmo/timer'
import { Visualiser } from './atmo/visualiser'
import { TaskPanel, TaskStore } from './atmo/tasks'
import { LibraryPicker } from './atmo/picker'
import { startAmbientCare } from './atmo/ambient'
import { Welcome, closeSheet, openSheet, sheetOpen, startTooltips } from './atmo/guide'

const root = document.querySelector<HTMLElement>('#app')
if (!root) throw new Error('#app missing')

const ui = mountShell(root)
const scene = new AtmoScene(ui.canvas)
const boot = bindBoot(scene)
scene.start()
const activity = new ActivityTracker()
const spotify = new SpotifyLink()

let settings: AtmoSettings = loadSettings()
let weather: WeatherSnapshot = sampleWeather()
let panelOpen = false
let toastTimer = 0
let weatherSheetOpen = false
let weatherSheetTimer = 0
let musicDirty = true

const taskStore = new TaskStore()
const taskPanel = new TaskPanel(ui.tasks, taskStore)
const picker = new LibraryPicker(ui.picker, spotify)
picker.onNeedConnect = () => setPanel(true, 'music')
const welcome = new Welcome(ui.welcome, () => connectSpotify(), () => spotify.connected)
startTooltips(ui.tip)
const timerWidget = new TimerWidget(
  ui.sky,
  () => ({ focusMin: settings.focusMin, breakMin: settings.breakMin, timerMin: settings.timerMin }),
  (message) => showToast(message),
  () => taskStore.current?.text ?? null,
)
window.setInterval(() => timerWidget.tick(), 1000)
const visualiser = new Visualiser(ui.viz)
const SILENT = { level: 0, bass: 0, mid: 0, treble: 0, active: false }

bindSettingsUi()
applySettingsToEngine()
void refreshWeather()

const fab = document.querySelector<HTMLButtonElement>('#fab')!
const closeBtn = document.querySelector<HTMLButtonElement>('#close-panel')!
fab.addEventListener('click', () => setPanel(!panelOpen))
closeBtn.addEventListener('click', () => setPanel(false))

ui.panel.querySelector('.pn-tabs')!.addEventListener('click', (e) => {
  const tab = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]')?.dataset.tab
  if (tab) showTab(tab)
})

ui.panel.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.seg button')
  if (!btn) return
  const select = document.getElementById(btn.parentElement!.dataset.for!) as HTMLSelectElement
  if (select.value === btn.dataset.v) return
  select.value = btn.dataset.v!
  select.dispatchEvent(new Event('change'))
  syncSegs()
})

document.querySelector('#show-keys')!.addEventListener('click', () => {
  setPanel(false)
  openSheet(ui.keys)
})
document.querySelector('#show-welcome')!.addEventListener('click', () => {
  setPanel(false)
  welcome.open()
})

boot.whenReady(() => {
  window.setTimeout(() => welcome.firstRun && !panelOpen && welcome.open(), 1600)
})

document.querySelector('#motion')!.addEventListener('input', (e) => {
  settings.motion = Number((e.target as HTMLInputElement).value)
  document.querySelector('#motion-val')!.textContent = settings.motion.toFixed(1)
  scene.setMotion(settings.motion)
  persist()
})

document.querySelector('#quality')!.addEventListener('change', (e) => {
  settings.quality = (e.target as HTMLSelectElement).value as AtmoSettings['quality']
  scene.setQuality(settings.quality)
  persist()
})

function setTopWidget(mode: AtmoSettings['topWidget']) {
  settings.topWidget = mode
  skyKey = ''
  ui.sky.innerHTML = ''
  timerWidget.invalidate()
  ui.sky.dataset.mode = mode
  persist()
  syncForm()
}

document.querySelector('#top-widget')!.addEventListener('change', (e) => {
  setTopWidget((e.target as HTMLSelectElement).value as AtmoSettings['topWidget'])
})

for (const [id, key, lo, hi] of [
  ['#focus-min', 'focusMin', 1, 180],
  ['#break-min', 'breakMin', 1, 60],
  ['#timer-min', 'timerMin', 1, 600],
] as const) {
  document.querySelector(id)!.addEventListener('change', (e) => {
    const v = Math.round(Number((e.target as HTMLInputElement).value))
    settings[key] = Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : DEFAULT_SETTINGS[key]))
    persist()
    syncForm()
  })
}

document.querySelector('#show-hud')!.addEventListener('change', (e) => {
  settings.showHud = (e.target as HTMLInputElement).checked
  ui.hud.dataset.hidden = settings.showHud ? 'false' : 'true'
  persist()
})

document.querySelector('#location-mode')!.addEventListener('change', (e) => {
  settings.locationMode = (e.target as HTMLSelectElement).value as AtmoSettings['locationMode']
  const coords = document.querySelector<HTMLElement>('#coords')!
  coords.hidden = settings.locationMode !== 'manual'
  persist()
  void refreshWeather()
})

document.querySelector('#lat')!.addEventListener('change', (e) => {
  settings.latitude = Number((e.target as HTMLInputElement).value)
  persist()
})
document.querySelector('#lon')!.addEventListener('change', (e) => {
  settings.longitude = Number((e.target as HTMLInputElement).value)
  persist()
})

document.querySelector('#refresh-weather')!.addEventListener('click', () => {
  void refreshWeather(true)
})

document.querySelector('#spotify-client')!.addEventListener('change', (e) => {
  settings.spotifyClientId = (e.target as HTMLInputElement).value.trim()
  persist()
})

document.querySelector('#spotify-connect')!.addEventListener('click', () => {
  if (spotify.connected) {
    spotify.disconnect()
    showToast('Spotify disconnected')
    syncSpotifyUi()
    return
  }
  connectSpotify()
})

/** One click from anywhere: straight to Spotify when we know the app, otherwise to the setup steps. */
function connectSpotify() {
  const field = document.querySelector<HTMLInputElement>('#spotify-client')!
  const id = (field.value || settings.spotifyClientId).trim()
  if (!/^[0-9a-f]{32}$/i.test(id)) {
    setPanel(true, 'music')
    document.querySelector<HTMLDetailsElement>('#spotify-setup')!.open = true
    field.focus()
    showToast('Paste your Spotify app Client ID to connect')
    return
  }
  settings.spotifyClientId = id
  persist()
  showToast('Opening Spotify…')
  void spotify.connect(id)
}

document.querySelector('#show-lyrics')!.addEventListener('change', (e) => {
  settings.showLyrics = (e.target as HTMLInputElement).checked
  persist()
})

document.querySelector('#show-lyric-hud')!.addEventListener('change', (e) => {
  settings.lyricHud = (e.target as HTMLInputElement).checked
  persist()
})

document.querySelector('#keep-awake')!.addEventListener('change', (e) => {
  settings.keepAwake = (e.target as HTMLInputElement).checked
  persist()
})

document.querySelector('#focus-mode')!.addEventListener('change', (e) => {
  settings.focusMode = (e.target as HTMLInputElement).checked
  persist()
})

document.querySelector('#show-queue')!.addEventListener('change', (e) => {
  settings.showQueue = (e.target as HTMLInputElement).checked
  persist()
})

document.querySelector('#visualiser')!.addEventListener('change', (e) => {
  settings.visualiser = (e.target as HTMLSelectElement).value as AtmoSettings['visualiser']
  persist()
})

document.querySelector('#show-np')!.addEventListener('change', (e) => {
  settings.showNowPlaying = (e.target as HTMLInputElement).checked
  persist()
})

document.querySelector('#album-glow')!.addEventListener('change', (e) => {
  settings.albumGlow = (e.target as HTMLInputElement).checked
  persist()
})

spotify.onNotice = (message, error) => {
  showToast(message, error)
  syncSpotifyUi()
}
spotify.onChange = () => {
  musicDirty = true
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    spotify.nudge()
    refreshWeatherIfStale()
  }
})
void spotify.init().then(syncSpotifyUi)

let demoCache: { at: number; state: MusicState } | null = null

function currentMusic(): MusicState {
  if (spotify.connected) return spotify.state
  // The demo only changes once a second; reuse it so frames don't allocate.
  const now = Date.now()
  if (!demoCache || now - demoCache.at >= 1000) demoCache = { at: now, state: demoMusic(now) }
  return demoCache.state
}

function musicAction(kind: SpotifyAction, frac = 0) {
  if (!spotify.connected) {
    showToast('This is the demo playlist — connect Spotify to control your music')
    return
  }
  if (!spotify.state.track) {
    showToast('Nothing is playing on Spotify right now')
    return
  }
  void spotify.action(kind, frac)
}

let hoverPending = false
let pointerX = 0
let pointerY = 0
ui.canvas.addEventListener('pointermove', (e) => {
  pointerX = e.clientX
  pointerY = e.clientY
  if (hoverPending) return
  hoverPending = true
  requestAnimationFrame(() => {
    hoverPending = false
    const key = scene.deckKeyAt(pointerX, pointerY)
    scene.setHover(
      scene.hitTest(pointerX, pointerY),
      !!scene.spotifyControlAt(pointerX, pointerY) || (key !== null && key in DECK_ACTIONS),
    )
  })
})

ui.canvas.addEventListener('pointerleave', () => {
  scene.setHover(null)
})

/** What each Stream Deck key on the desk does (row by row; the rest are for show). */
const DECK_ACTIONS: Record<number, () => void> = {
  0: () => {
    const m = settings.topWidget
    if (m !== 'pomodoro' && m !== 'timer' && m !== 'stopwatch') setTopWidget('pomodoro')
    timerWidget.act('toggle', settings.topWidget as 'pomodoro' | 'timer' | 'stopwatch')
    showToast(timerWidget.focusing ? 'Focus started' : 'Timer paused')
  },
  1: () => cycleView(),
  2: () => {
    settings.lyricHud = !settings.lyricHud
    persist()
    syncForm()
    showToast(settings.lyricHud ? 'Floating lyrics on' : 'Floating lyrics off')
  },
  3: () => cycleVisualiser(),
  4: () => {
    settings.lampOn = !scene.getLampOn()
    scene.setLampOn(settings.lampOn)
    persist()
    showToast(settings.lampOn ? 'Lamp on' : 'Lamp off')
  },
  5: () => musicAction('previous'),
  6: () => musicAction('toggle'),
  7: () => musicAction('next'),
}

function cycleView() {
  const v = scene.cycleView()
  showToast(`View: ${v === 'room' ? 'whole room' : v === 'desk' ? 'desk' : 'window'}`)
}

function cycleVisualiser() {
  const order: AtmoSettings['visualiser'][] = ['aurora', 'off']
  settings.visualiser = order[(order.indexOf(settings.visualiser) + 1) % order.length]!
  persist()
  syncForm()
  showToast(settings.visualiser === 'aurora' ? 'Glow on' : 'Glow off')
}

ui.canvas.addEventListener('click', (e) => {
  const control = scene.spotifyControlAt(e.clientX, e.clientY)
  if (control) {
    musicAction(control.id, control.frac)
    return
  }
  const deckKey = scene.deckKeyAt(e.clientX, e.clientY)
  if (deckKey !== null && deckKey in DECK_ACTIONS) {
    DECK_ACTIONS[deckKey]!()
    return
  }
  const spot = scene.hitTest(e.clientX, e.clientY)
  if (!spot) return
  const result = scene.interact(spot)
  if (result && 'lampOn' in result) {
    settings.lampOn = result.lampOn
    persist()
    showToast(result.lampOn ? 'Lamp on' : 'Lamp off')
  }
})

ui.hud.addEventListener('pointerenter', () => openWeatherSheet(false))
ui.hud.addEventListener('pointerleave', () => scheduleCloseWeatherSheet())
ui.hud.addEventListener('click', () => openWeatherSheet(true))

ui.nowPlaying.addEventListener('click', (e) => {
  const target = e.target as HTMLElement
  const act = target.closest<HTMLElement>('[data-act]')?.dataset.act
  if (act === 'library') {
    picker.toggle()
    return
  }
  if (act === 'connect') {
    connectSpotify()
    return
  }
  if (act) {
    musicAction(act as SpotifyAction)
    return
  }
  const bar = target.closest<HTMLElement>('.np-bar')
  if (bar) {
    const r = bar.getBoundingClientRect()
    musicAction('seek', Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)))
  }
})

const NP_ICON = {
  library:
    '<svg viewBox="0 0 24 24"><path d="M4 6h11M4 11h11M4 16h6M17.5 14.5V6.5l4-1M17.5 14.5a2 2 0 1 1-2-2 2 2 0 0 1 2 2z"/></svg>',
  shuffle:
    '<svg viewBox="0 0 24 24"><path d="M3 7h3.5c2.2 0 3.4 1 4.6 2.8l1.8 2.4c1.2 1.8 2.4 2.8 4.6 2.8H21M3 17h3.5c2.2 0 3.4-1 4.6-2.8M14.5 8.6C15.6 7.6 16.8 7 18.6 7H21M18.5 4.5 21 7l-2.5 2.5M18.5 14.5 21 17l-2.5 2.5"/></svg>',
  prev: '<svg viewBox="0 0 24 24" class="fill"><path d="M6 5h2v14H6zM20 5v14L9 12z"/></svg>',
  next: '<svg viewBox="0 0 24 24" class="fill"><path d="M16 5h2v14h-2zM4 5l11 7L4 19z"/></svg>',
  play: '<svg viewBox="0 0 24 24" class="fill"><path d="M7 4.5v15l13-7.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" class="fill"><path d="M6 4h4.2v16H6zM13.8 4H18v16h-4.2z"/></svg>',
  repeat:
    '<svg viewBox="0 0 24 24"><path d="M17 3.5 20 6.5l-3 3M4 11V9.5c0-1.7 1.3-3 3-3h13M7 20.5 4 17.5l3-3M20 13v1.5c0 1.7-1.3 3-3 3H4"/></svg>',
  repeatOne:
    '<svg viewBox="0 0 24 24"><path d="M17 3.5 20 6.5l-3 3M4 11V9.5c0-1.7 1.3-3 3-3h13M7 20.5 4 17.5l3-3M20 13v1.5c0 1.7-1.3 3-3 3H4"/><path d="M10.6 10.4 12.4 9v6.2" class="one"/></svg>',
  like: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>',
  liked: '<svg viewBox="0 0 24 24" class="fill"><circle cx="12" cy="12" r="10"/><path d="m7.5 12.3 3 3 6-6.6" class="check"/></svg>',
}

function artHtml(t: MusicTrack, cls: string) {
  if (t.artUrl) return `<img class="${cls}" src="${escapeHtml(t.artUrl)}" alt="" crossorigin="anonymous" />`
  const hue = t.hue
  return `<div class="${cls}" style="background:linear-gradient(135deg,${hue?.[0] ?? '#555'},${hue?.[1] ?? '#333'} 55%,${hue?.[2] ?? '#111'})"></div>`
}

let npKey = ''
let npTrack = ''
let npFill: HTMLElement | null = null
let npCur: HTMLElement | null = null
let npLeft: HTMLElement | null = null
let npCurText = ''

/** Glass now-playing card: art, title, seekable progress and the transport controls. */
function updateNowPlaying(m: MusicState, now: number) {
  const el = ui.nowPlaying
  const t = m.track
  if (!settings.showNowPlaying || !t) {
    if (!el.hidden) el.hidden = true
    npKey = ''
    return
  }
  const live = m.source === 'spotify'
  const upNext = settings.showQueue ? m.queue.slice(0, 4) : []
  const key = [
    t.id,
    t.artUrl,
    m.isPlaying,
    m.liked,
    m.shuffle,
    m.repeat,
    m.palette?.vivid,
    m.context,
    live,
    upNext.map((q) => q.id).join(','),
  ].join('|')
  if (key !== npKey) {
    npKey = key
    el.hidden = false
    el.dataset.playing = String(m.isPlaying)
    el.dataset.demo = String(!live)
    el.style.setProperty('--np-vivid', m.palette?.vivid ?? '#7a7f94')
    el.style.setProperty('--np-dark', m.palette?.dark ?? '#1a1b22')
    const art = artHtml(t, 'np-art')
    const next = upNext.length
      ? `<div class="np-next">
          <div class="np-next-h">Up next${upNext.length > 1 ? `<span>+${upNext.length - 1} more</span>` : ''}</div>
          <ol>${upNext
            .map(
              (q) => `<li>${artHtml(q, 'np-qart')}<div class="np-qmeta"><b>${escapeHtml(q.title)}</b><span>${escapeHtml(q.artist)}</span></div><em>${fmt(q.durationMs)}</em></li>`,
            )
            .join('')}</ol>
        </div>`
      : ''
    const eq = '<span class="np-eq"><i></i><i></i><i></i><i></i></span>'
    el.innerHTML = `
      <div class="np-top">
        ${art}
        <div class="np-meta">
          <div class="np-ctx">${eq}<span>${escapeHtml(m.context ?? (live ? (m.isPlaying ? 'Now playing' : 'Paused') : 'Demo playlist'))}</span></div>
          <div class="np-title">${escapeHtml(t.title)}</div>
          <div class="np-artist">${escapeHtml(t.artist)}</div>
        </div>
        ${
          live
            ? `<button type="button" class="np-lib" data-act="library" aria-label="Playlists and devices" title="Playlists &amp; devices (P)">${NP_ICON.library}</button>`
            : '<button type="button" class="np-connect" data-act="connect" title="Show your own music">Connect</button>'
        }
      </div>
      <div class="np-prog">
        <span class="np-time" data-role="cur">0:00</span>
        <div class="np-bar" role="slider" aria-label="Seek"><div class="np-fill"></div></div>
        <span class="np-time np-left" data-role="left">-0:00</span>
      </div>
      <div class="np-ctl">
        <button type="button" data-act="shuffle" class="${m.shuffle ? 'on' : ''}" aria-label="Shuffle" title="${m.shuffle ? 'Shuffle on' : 'Shuffle off'}">${NP_ICON.shuffle}</button>
        <button type="button" data-act="previous" aria-label="Previous" title="Previous (B)">${NP_ICON.prev}</button>
        <button type="button" data-act="toggle" class="main" aria-label="${m.isPlaying ? 'Pause' : 'Play'}" title="${m.isPlaying ? 'Pause' : 'Play'} (Space)">${m.isPlaying ? NP_ICON.pause : NP_ICON.play}</button>
        <button type="button" data-act="next" aria-label="Next" title="Next (N)">${NP_ICON.next}</button>
        <button type="button" data-act="repeat" class="${m.repeat !== 'off' ? 'on' : ''}" aria-label="${m.repeat === 'track' ? 'Repeat one' : m.repeat === 'context' ? 'Repeat all' : 'Repeat'}" title="${m.repeat === 'track' ? 'Repeat one' : m.repeat === 'context' ? 'Repeat all' : 'Repeat off'}">${m.repeat === 'track' ? NP_ICON.repeatOne : NP_ICON.repeat}</button>
        <button type="button" data-act="like" class="${m.liked ? 'on liked' : ''}" aria-label="${m.liked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}" title="${m.liked ? 'In Liked Songs (L)' : 'Add to Liked Songs (L)'}">${m.liked ? NP_ICON.liked : NP_ICON.like}</button>
      </div>
      ${next}`
    if (npTrack && npTrack !== t.id) {
      el.classList.remove('swap')
      void el.offsetWidth
      el.classList.add('swap')
    }
    npTrack = t.id
    npFill = el.querySelector('.np-fill')
    npCur = el.querySelector('[data-role="cur"]')
    npLeft = el.querySelector('[data-role="left"]')
    npCurText = ''
  }
  const pos = progressNow(m, now)
  if (npFill) npFill.style.transform = `scaleX(${Math.min(1, pos / Math.max(1, t.durationMs)).toFixed(4)})`
  const cur = fmt(pos)
  if (cur !== npCurText && npCur && npLeft) {
    npCurText = cur
    npCur.textContent = cur
    npLeft.textContent = `-${fmt(t.durationMs - pos)}`
  }
}

let lyrKey = ''

/**
 * Lyrics drifting over the room like subtitles for the whole space: the sung line large and bright,
 * its neighbours fading away, all tinted by the album. Only re-renders when the line changes.
 */
function updateLyricHud(m: MusicState, now: number) {
  const el = ui.lyricHud
  const lines = m.lyrics
  if (!settings.lyricHud || !m.track || !lines || m.source !== 'spotify') {
    if (!el.hidden) el.hidden = true
    lyrKey = ''
    return
  }
  const idx = lyricIndex(lines, progressNow(m, now) + 250)
  const key = `${m.track.id}|${idx}|${m.isPlaying}`
  if (key === lyrKey) return
  const newTrack = !lyrKey.startsWith(`${m.track.id}|`)
  lyrKey = key
  el.hidden = false
  el.dataset.playing = String(m.isPlaying)
  el.style.setProperty('--lyr-vivid', m.palette?.vivid ?? '#b9c4ff')
  el.style.setProperty('--lyr-light', m.palette?.light ?? '#eef0ff')
  const row = (i: number, cls: string) => {
    const text = lines[i]?.text
    return `<div class="lyr-line ${cls}">${text ? escapeHtml(text) : i === idx && idx >= 0 ? '♪' : '&nbsp;'}</div>`
  }
  el.innerHTML = `<div class="lyr-stack">${row(idx - 2, 'far')}${row(idx - 1, 'near')}${row(idx, 'now')}${row(idx + 1, 'near')}${row(idx + 2, 'far')}</div>`
  const stack = el.firstElementChild as HTMLElement
  stack.classList.remove('shift', 'fresh')
  void stack.offsetWidth
  stack.classList.add(newTrack ? 'fresh' : 'shift')
}

function fmt(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function typingInField(e: KeyboardEvent) {
  const t = e.target
  return t instanceof HTMLElement && t.matches('input, textarea, select')
}

window.addEventListener('keydown', (e) => {
  if (welcome.isOpen) {
    welcome.key(e)
    return
  }
  if (e.key === 'Escape') {
    setPanel(false)
    picker.close()
    closeWeatherSheet()
    closeSheet(ui.keys)
  }
  if (typingInField(e)) return
  if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
    if (sheetOpen(ui.keys)) closeSheet(ui.keys)
    else openSheet(ui.keys)
    return
  }
  if (e.key === 's' || e.key === 'S') setPanel(!panelOpen)
  if (e.key === 'w' || e.key === 'W') {
    if (weatherSheetOpen) closeWeatherSheet()
    else openWeatherSheet(true)
  }
  if (e.key === 'f' || e.key === 'F') void toggleFullscreen()
  if (e.key === ' ') {
    e.preventDefault()
    musicAction('toggle')
  }
  if (e.key === 'n' || e.key === 'N') musicAction('next')
  if (e.key === 'b' || e.key === 'B') musicAction('previous')
  if (e.key === 'l' || e.key === 'L') musicAction('like')
  const tm = settings.topWidget
  if (tm === 'pomodoro' || tm === 'timer' || tm === 'stopwatch') {
    if (e.key === 't' || e.key === 'T') timerWidget.act('toggle', tm)
    if (e.key === 'r' || e.key === 'R') timerWidget.act('reset', tm)
    if (e.key === 'k' || e.key === 'K') timerWidget.act('skip', tm)
  }
  if (e.key === 'm' || e.key === 'M') {
    const order: AtmoSettings['topWidget'][] = ['pomodoro', 'timer', 'stopwatch', 'moon', 'off']
    const next = order[(order.indexOf(settings.topWidget) + 1) % order.length]
    setTopWidget(next)
    showToast(`Top right: ${next === 'off' ? 'nothing' : next === 'moon' ? 'moon & date' : next}`)
  }
  if (e.key === 'v' || e.key === 'V') cycleVisualiser()
  if (e.key === 'c' || e.key === 'C') cycleView()
  if (e.key === 'p' || e.key === 'P') picker.toggle()
  if (e.key === 'a' || e.key === 'A') {
    e.preventDefault()
    taskPanel.focusInput()
  }
  if (e.key === 'y' || e.key === 'Y') {
    settings.lyricHud = !settings.lyricHud
    persist()
    syncForm()
    showToast(settings.lyricHud ? 'Floating lyrics on' : 'Floating lyrics off')
  }
})

let last = performance.now()
let lastHudMinute = -1
let lastWeatherStamp = 0
let lastSheet = false

let place = { latitude: settings.latitude, longitude: settings.longitude }

const DEV_WEATHER: Record<string, Partial<WeatherSnapshot>> = {
  clear: { weatherCode: 0, cloudCover: 6, precipitation: 0, windSpeed: 8, label: 'Clear', temperatureC: 24, feelsLikeC: 24 },
  cloud: { weatherCode: 3, cloudCover: 88, precipitation: 0, windSpeed: 14, label: 'Overcast', temperatureC: 17, feelsLikeC: 16 },
  rain: { weatherCode: 63, cloudCover: 92, precipitation: 2.6, windSpeed: 18, label: 'Rain', temperatureC: 14, feelsLikeC: 12 },
  storm: { weatherCode: 95, cloudCover: 100, precipitation: 6, windSpeed: 30, label: 'Thunderstorm', temperatureC: 16, feelsLikeC: 14 },
  snow: { weatherCode: 73, cloudCover: 90, precipitation: 1.6, windSpeed: 10, label: 'Snow', temperatureC: -1, feelsLikeC: -5 },
  fog: { weatherCode: 45, cloudCover: 95, precipitation: 0, windSpeed: 4, label: 'Fog', temperatureC: 9, feelsLikeC: 8 },
}

let devOverride: Partial<{ weather: Partial<WeatherSnapshot>; hour: number }> | null = null
let devMusic: MusicState | null = null
if (import.meta.env.DEV) {
  ;(window as unknown as Record<string, unknown>).__atmo = {
    scene,
    setOverride(next: typeof devOverride) {
      devOverride = next
    },
    spotify,
    setMusic(next: MusicState | null) {
      devMusic = next
    },
    /** Pin the weather to a preset (clear, cloud, rain, storm, snow, fog) for demos and screenshots. */
    setWeather(name: string) {
      weather = { ...sampleWeather(), ...DEV_WEATHER[name]!, source: 'live', placeLabel: 'Sydney', fetchedAt: Date.now() }
      lastWeatherStamp = 0
    },
  }
  applyDevQuery()
}

/**
 * Dev-only URL switches that put the app in a known state, so screenshots and the demo video can be reproduced:
 *   ?wx=clear|cloud|rain|storm|snow|fog   fixed weather (no network)      ?view=room|desk|window   camera
 *   ?timer=run                            start a focus round             ?tasks=demo              sample tasks
 *   ?show=keys|welcome|settings:<tab>     open an overlay                 ?widget=pomodoro|timer|stopwatch|moon
 * See docs/development.md and scripts/capture-media.mjs.
 */
function applyDevQuery() {
  const q = new URLSearchParams(location.search)
  if (![...q.keys()].length) return
  localStorage.setItem('atmo.welcome.v1', '1')
  const wx = q.get('wx')
  if (wx && DEV_WEATHER[wx]) {
    weather = { ...sampleWeather(), ...DEV_WEATHER[wx]!, source: 'live', placeLabel: 'Sydney', fetchedAt: Date.now() }
    lastWeatherStamp = 0
  }
  if (q.get('widget')) setTopWidget(q.get('widget') as AtmoSettings['topWidget'])
  if (q.get('tasks') === 'demo') {
    for (const t of ['Write the project brief', 'Review the pull request', 'Book dentist', 'Water the plants']) taskStore.add(t)
    taskStore.focus(taskStore.items[0]!.id)
    taskStore.toggle(taskStore.items[3]!.id)
  }
  window.setTimeout(() => {
    const view = q.get('view')
    if (view === 'room' || view === 'desk' || view === 'window') {
      scene.setView(view)
      ;(scene as unknown as { stepView(dt: number): void }).stepView(5)
    }
    if (q.get('timer') === 'run') timerWidget.act('toggle', 'pomodoro')
    const show = q.get('show')
    if (show === 'keys') openSheet(ui.keys)
    else if (show === 'welcome') welcome.open()
    else if (show?.startsWith('settings')) setPanel(true, show.split(':')[1] ?? 'room')
  }, 300)
}


function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now

  const act = activity.update()
  const date = new Date()
  const activeWeather = devOverride?.weather ? { ...weather, ...devOverride.weather } : weather
  const activeHour = devOverride?.hour ?? date.getHours() + date.getMinutes() / 60
  const music = devMusic ?? currentMusic()
  scene.render(
    {
      weather: activeWeather,
      audio: SILENT,
      activity: act,
      now: date.getTime(),
      hour: activeHour,
      latitude: place.latitude,
      longitude: place.longitude,
      music,
      showLyrics: settings.showLyrics,
      albumGlow: settings.albumGlow,
    },
    dt,
  )
  updateNowPlaying(music, date.getTime())
  updateLyricHud(music, date.getTime())
  updateSky(date)
  scene.setTasks(taskStore.items, taskStore.version)
  const focusing = settings.focusMode && settings.topWidget === 'pomodoro' && timerWidget.focusing
  if ((document.body.dataset.focus === 'true') !== focusing) document.body.dataset.focus = String(focusing)
  const hue = music?.track?.hue
  visualiser.update(
    {
      style: settings.visualiser,
      playing: !!music?.isPlaying && !!music.track,
      color: music?.palette?.vivid ?? hue?.[0] ?? '#e8b48c',
      glow: music?.palette?.light ?? hue?.[1] ?? '#f6e2cf',
      now: date.getTime(),
    },
    dt,
  )

  const minute = date.getMinutes()
  if (
    minute !== lastHudMinute ||
    weather.fetchedAt !== lastWeatherStamp ||
    weatherSheetOpen !== lastSheet ||
    musicDirty
  ) {
    lastHudMinute = minute
    document.body.dataset.night = String(activeHour >= 21 || activeHour < 6)
    lastWeatherStamp = weather.fetchedAt
    lastSheet = weatherSheetOpen
    if (musicDirty && panelOpen) syncSpotifyUi()
    musicDirty = false
    updateHud()
  }

  refreshWeatherIfStale()

  requestAnimationFrame(frame)
}

requestAnimationFrame(frame)

startAmbientCare({
  keepAwake: () => settings.keepAwake,
  onWake: () => {
    void refreshWeather()
    spotify.nudge(100)
    timerWidget.tick()
  },
})

/** Open-Meteo updates current conditions every 15 minutes. */
const WEATHER_MS = 15 * 60 * 1000
const WEATHER_RETRY_MS = 2 * 60 * 1000
let weatherDueAt = 0
let weatherBusy = false
let weatherAgain = false

function refreshWeatherIfStale() {
  if (!weatherBusy && Date.now() >= weatherDueAt) void refreshWeather()
}

async function refreshWeather(manual = false) {
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('wx')) return // pinned for screenshots
  if (weatherBusy) {
    weatherAgain = true
    return
  }
  weatherBusy = true
  weatherDueAt = Date.now() + WEATHER_MS
  try {
    const loc = await resolveLocation(settings.locationMode, {
      latitude: settings.latitude,
      longitude: settings.longitude,
    })
    place = { latitude: loc.latitude, longitude: loc.longitude }
    weather = await fetchWeather(loc)
    weatherDueAt = Date.now() + WEATHER_MS
    if (manual) showToast(`Weather updated · ${weather.label}`)
  } catch {
    const wasLive = weather.source === 'live'
    if (!wasLive) weather = sampleWeather()
    weatherDueAt = Date.now() + WEATHER_RETRY_MS
    if (manual || wasLive) showToast('Using sample sky — weather unreachable', true)
  } finally {
    weatherBusy = false
  }
  lastWeatherStamp = 0
  updateHud()
  if (weatherAgain) {
    weatherAgain = false
    void refreshWeather()
  }
}

function bindBoot(target: AtmoScene) {
  const el = document.querySelector<HTMLElement>('#boot')
  const status = document.querySelector<HTMLElement>('#boot-status')
  const fill = document.querySelector<HTMLElement>('#boot-fill')
  const readyFns: Array<() => void> = []
  let settled = false

  const setProgress = (ratio: number) => {
    if (fill) fill.style.transform = `scaleX(${Math.max(0.08, Math.min(1, ratio))})`
  }
  const finish = () => {
    if (settled) return
    settled = true
    setProgress(1)
    if (status) status.textContent = 'The room is ready'
    window.setTimeout(() => {
      el?.setAttribute('data-done', '')
      window.setTimeout(() => el?.remove(), 950)
      for (const fn of readyFns) fn()
    }, 280)
  }

  target.onProgress = (ratio) => {
    setProgress(ratio)
    if (status && ratio < 1) status.textContent = 'Bringing the room in'
  }
  target.onReady = finish
  target.onFail = () => {
    el?.setAttribute('data-fail', '')
    if (status) status.textContent = 'The room could not load — refresh to try again'
  }

  return {
    whenReady(fn: () => void) {
      if (settled) fn()
      else readyFns.push(fn)
    },
  }
}

let skyKey = ''
let moonEvent: { key: string; text: string } = { key: '', text: '' }

/** When the moon next rises or sets here, found by scanning its altitude over the next day. */
function nextMoonEvent(at: Date) {
  const key = `${Math.floor(at.getTime() / 600000)}|${place.latitude.toFixed(1)}|${place.longitude.toFixed(1)}`
  if (moonEvent.key === key) return moonEvent.text
  const up = moonState(at, place.latitude, place.longitude).altitude > 0
  let text = ''
  for (let m = 5; m <= 26 * 60; m += 5) {
    const t = new Date(at.getTime() + m * 60000)
    const nowUp = moonState(t, place.latitude, place.longitude).altitude > 0
    if (nowUp !== up) {
      const when = t.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
      text = `${up ? 'sets' : 'rises'} ${when}`
      break
    }
  }
  moonEvent = { key, text }
  return text
}

/** Moon glyph drawn from today's real phase: the lit part follows the true bright-limb angle. */
function moonGlyph(phaseAngle: number, limbAngle: number) {
  const r = 20
  const k = Math.cos(phaseAngle)
  const ry = Math.abs(k) * r
  const lit = `M ${-r} 0 A ${r} ${r} 0 0 1 ${r} 0 A ${r} ${ry.toFixed(2)} 0 0 ${k > 0 ? 1 : 0} ${-r} 0 Z`
  const rot = (-limbAngle * 180) / Math.PI
  return `<svg viewBox="-24 -24 48 48" class="moon-glyph" aria-hidden="true">
    <circle r="${r}" class="dark"/>
    <path d="${lit}" class="lit" transform="rotate(${rot.toFixed(1)})"/>
    <circle r="${r}" class="rim"/>
  </svg>`
}

function updateSky(now: Date) {
  const el = ui.sky
  const mode = settings.topWidget
  if (!settings.showHud || mode === 'off') {
    el.hidden = true
    skyKey = ''
    return
  }
  if (mode !== 'moon') {
    el.hidden = false
    skyKey = ''
    timerWidget.render(mode, now.getTime())
    return
  }
  const key = `${Math.floor(now.getTime() / 60000)}|${place.latitude.toFixed(1)}|${place.longitude.toFixed(1)}`
  if (key === skyKey) return
  skyKey = key
  const m = moonState(now, place.latitude, place.longitude)
  el.dataset.mode = 'moon'
  el.hidden = false
  const date = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })
  const event = nextMoonEvent(now)
  el.innerHTML = `
    <div class="sky-text">
      <div class="sky-date">${escapeHtml(date)}</div>
      <div class="sky-phase">${escapeHtml(moonPhaseName(now))}</div>
      <div class="sky-meta">${Math.round(m.fraction * 100)}% lit${event ? ` · ${escapeHtml(event)}` : ''}</div>
    </div>
    ${moonGlyph(m.phaseAngle, m.limbAngle)}`
}

function updateHud() {
  updateSky(new Date())
  if (!settings.showHud) return
  const now = new Date()
  const time = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const temp = Math.round(weather.temperatureC)
  const feels = Math.round(weather.feelsLikeC)
  const whisper = [
    weather.label,
    `${temp}°`,
    feels !== temp ? `feels ${feels}°` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  let sheet = ''
  if (weatherSheetOpen) {
    const uv =
      weather.uvIndexMax == null
        ? 'UV —'
        : `UV ${weather.uvIndexMax.toFixed(weather.uvIndexMax >= 10 ? 0 : 1)} · ${weather.uvLabel}`
    const hours = weather.hourly
      .slice(0, 6)
      .map((h) => {
        const wet = h.precipChance >= 40 || h.precipitation > 0.1 || h.weatherCode >= 51
        const detail = wet
          ? `${escapeHtml(h.label)}${h.precipChance ? ` ${Math.round(h.precipChance)}%` : ''}`
          : escapeHtml(h.label)
        return `<div class="hour${wet ? ' is-wet' : ''}">
          <span class="h-time">${escapeHtml(h.hourLabel)}</span>
          <span class="h-cond">${detail}</span>
          <span class="h-temp">${Math.round(h.temperatureC)}°</span>
        </div>`
      })
      .join('')
    sheet = `
      <div class="sheet" aria-label="Weather details">
        <div class="sheet-meta">${escapeHtml(uv)} · ${escapeHtml(weather.placeLabel)}</div>
        <div class="forecast">${hours}</div>
      </div>
    `
  }

  ui.hud.innerHTML = `
    <div class="clock">${escapeHtml(time)}</div>
    <div class="meta">${escapeHtml(whisper)}</div>
    ${sheet}
  `
  ui.hud.dataset.sheet = weatherSheetOpen ? 'true' : 'false'
}

function openWeatherSheet(sticky: boolean) {
  weatherSheetOpen = true
  window.clearTimeout(weatherSheetTimer)
  if (sticky) {
    weatherSheetTimer = window.setTimeout(() => closeWeatherSheet(), 8000)
  }
  updateHud()
}

function scheduleCloseWeatherSheet() {
  window.clearTimeout(weatherSheetTimer)
  weatherSheetTimer = window.setTimeout(() => closeWeatherSheet(), 400)
}

function closeWeatherSheet() {
  weatherSheetOpen = false
  window.clearTimeout(weatherSheetTimer)
  updateHud()
}

let panelTimer = 0

function setPanel(open: boolean, tab?: string) {
  if (tab) showTab(tab)
  if (open === panelOpen) return
  panelOpen = open
  window.clearTimeout(panelTimer)
  if (open) {
    ui.panel.hidden = false
    ui.panel.dataset.closing = 'false'
    syncSpotifyUi()
  } else {
    ui.panel.dataset.closing = 'true'
    panelTimer = window.setTimeout(() => (ui.panel.hidden = true), 260)
  }
}

function showTab(tab: string) {
  localStorage.setItem('atmo.tab', tab)
  for (const b of ui.panel.querySelectorAll<HTMLElement>('[data-tab]')) {
    b.classList.toggle('on', b.dataset.tab === tab)
    b.setAttribute('aria-selected', String(b.dataset.tab === tab))
  }
  for (const p of ui.panel.querySelectorAll<HTMLElement>('[data-pane]')) p.hidden = p.dataset.pane !== tab
}
showTab(localStorage.getItem('atmo.tab') ?? 'room')

function syncSegs() {
  for (const s of ui.panel.querySelectorAll<HTMLElement>('.seg')) {
    const value = (document.getElementById(s.dataset.for!) as HTMLSelectElement).value
    for (const b of s.querySelectorAll<HTMLElement>('button')) {
      b.classList.toggle('on', b.dataset.v === value)
      b.setAttribute('aria-checked', String(b.dataset.v === value))
    }
  }
}

function syncSpotifyUi() {
  const status = document.querySelector<HTMLElement>('#spotify-status')!
  const sub = document.querySelector<HTMLElement>('#spotify-sub')!
  const btn = document.querySelector<HTMLButtonElement>('#spotify-connect')!
  const setup = document.querySelector<HTMLElement>('#spotify-setup')!
  const m = spotify.state
  if (!spotify.connected) {
    status.textContent = 'Not connected'
    status.dataset.live = 'false'
    sub.textContent = 'A demo playlist plays until you connect.'
    btn.textContent = 'Connect Spotify'
    btn.className = 'btn primary'
    setup.hidden = false
    return
  }
  status.dataset.live = 'true'
  status.textContent = 'Spotify connected'
  sub.textContent = m.track
    ? `${m.isPlaying ? 'Playing' : 'Paused'} · ${m.track.title}${m.device ? ` on ${m.device.name}` : ''}`
    : 'Nothing playing right now'
  btn.textContent = 'Disconnect'
  btn.className = 'btn ghost'
  setup.hidden = true
}

function persist() {
  saveSettings(settings)
}

function applySettingsToEngine() {
  scene.setMotion(settings.motion)
  scene.setQuality(settings.quality)
  scene.setLampOn(settings.lampOn)
  ui.hud.dataset.hidden = settings.showHud ? 'false' : 'true'
  syncForm()
}

function syncForm() {
  const motion = document.querySelector<HTMLInputElement>('#motion')!
  const quality = document.querySelector<HTMLSelectElement>('#quality')!
  const hud = document.querySelector<HTMLInputElement>('#show-hud')!
  const mode = document.querySelector<HTMLSelectElement>('#location-mode')!
  const lat = document.querySelector<HTMLInputElement>('#lat')!
  const lon = document.querySelector<HTMLInputElement>('#lon')!
  motion.value = String(settings.motion)
  quality.value = settings.quality
  hud.checked = settings.showHud
  document.querySelector<HTMLSelectElement>('#top-widget')!.value = settings.topWidget
  document.querySelector<HTMLInputElement>('#focus-min')!.value = String(settings.focusMin)
  document.querySelector<HTMLInputElement>('#break-min')!.value = String(settings.breakMin)
  document.querySelector<HTMLInputElement>('#timer-min')!.value = String(settings.timerMin)
  document.querySelector<HTMLElement>('#pomo-fields')!.hidden = settings.topWidget !== 'pomodoro'
  document.querySelector<HTMLElement>('#timer-field')!.hidden = settings.topWidget !== 'timer'
  mode.value = settings.locationMode
  lat.value = String(settings.latitude)
  lon.value = String(settings.longitude)
  document.querySelector('#motion-val')!.textContent = settings.motion.toFixed(1)
  document.querySelector<HTMLElement>('#coords')!.hidden = settings.locationMode !== 'manual'
  document.querySelector<HTMLInputElement>('#spotify-client')!.value = settings.spotifyClientId
  document.querySelector<HTMLInputElement>('#show-lyrics')!.checked = settings.showLyrics
  document.querySelector<HTMLInputElement>('#album-glow')!.checked = settings.albumGlow
  document.querySelector<HTMLInputElement>('#show-np')!.checked = settings.showNowPlaying
  document.querySelector<HTMLInputElement>('#show-lyric-hud')!.checked = settings.lyricHud
  document.querySelector<HTMLInputElement>('#show-queue')!.checked = settings.showQueue
  document.querySelector<HTMLInputElement>('#focus-mode')!.checked = settings.focusMode
  document.querySelector<HTMLInputElement>('#keep-awake')!.checked = settings.keepAwake
  document.querySelector<HTMLSelectElement>('#visualiser')!.value = settings.visualiser
  document.querySelector('#spotify-redirect')!.textContent = spotifyRedirectUri()
  syncSegs()
}

function bindSettingsUi() {
  settings = { ...DEFAULT_SETTINGS, ...settings }
}

function showToast(message: string, error = false) {
  ui.toast.dataset.error = error ? 'true' : 'false'
  ui.toast.textContent = message
  window.clearTimeout(toastTimer)
  if (ui.toast.hidden) {
    ui.toast.hidden = false
    void ui.toast.offsetWidth
  }
  ui.toast.dataset.show = 'true'
  toastTimer = window.setTimeout(
    () => {
      ui.toast.dataset.show = 'false'
      toastTimer = window.setTimeout(() => (ui.toast.hidden = true), 400)
    },
    error ? 4200 : 2600,
  )
}

async function toggleFullscreen() {
  if (!document.fullscreenElement) {
    await document.documentElement.requestFullscreen()
  } else {
    await document.exitFullscreen()
  }
}

function escapeHtml(s: string) {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
