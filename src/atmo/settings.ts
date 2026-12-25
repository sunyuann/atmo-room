import type { AtmoSettings } from './types'

const KEY = 'atmo.settings.v1'

export const DEFAULT_SETTINGS: AtmoSettings = {
  locationMode: 'auto',
  latitude: -33.8688,
  longitude: 151.2093,
  motion: 1,
  quality: 'hd',
  showHud: true,
  lampOn: true,
  spotifyClientId: (import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined) ?? '',
  showLyrics: true,
  albumGlow: true,
  showNowPlaying: true,
  lyricHud: true,
  topWidget: 'pomodoro',
  focusMin: 25,
  breakMin: 5,
  timerMin: 10,
  visualiser: 'aurora',
  showQueue: true,
  focusMode: true,
  keepAwake: true,
}

export function loadSettings(): AtmoSettings {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<AtmoSettings>
    const merged = { ...DEFAULT_SETTINGS, ...parsed }
    if (merged.visualiser !== 'off') merged.visualiser = 'aurora'
    if (!merged.spotifyClientId) merged.spotifyClientId = DEFAULT_SETTINGS.spotifyClientId
    return merged
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: AtmoSettings) {
  localStorage.setItem(KEY, JSON.stringify(settings))
}

/** A row of choices that drives a hidden <select>, so the select's change handler stays the one source of truth. */
function seg(id: string, options: [value: string, label: string][]) {
  return `<div class="seg" data-for="${id}" role="radiogroup">${options
    .map(([v, label]) => `<button type="button" role="radio" data-v="${v}">${label}</button>`)
    .join('')}</div>
    <select id="${id}" hidden>${options.map(([v, label]) => `<option value="${v}">${label}</option>`).join('')}</select>`
}

function toggle(id: string, label: string, hint = '') {
  return `<label class="row">
          <span>${label}${hint ? `<small class="${hint.length > 3 ? 'sub' : 'key'}">${hint}</small>` : ''}</span>
          <input type="checkbox" class="switch" id="${id}" />
        </label>`
}

export const SHORTCUTS: [group: string, keys: [key: string, what: string][]][] = [
  [
    'Music',
    [
      ['Space', 'Play or pause'],
      ['N', 'Next track'],
      ['B', 'Previous track'],
      ['L', 'Like the song'],
      ['P', 'Playlists & devices'],
      ['Y', 'Floating lyrics'],
      ['V', 'Ambient glow'],
    ],
  ],
  [
    'Focus',
    [
      ['T', 'Start or pause'],
      ['R', 'Reset'],
      ['K', 'Skip ahead'],
      ['A', 'Add a task'],
      ['M', 'Switch widget'],
    ],
  ],
  [
    'Room',
    [
      ['C', 'Change view'],
      ['W', 'Forecast'],
      ['F', 'Fullscreen'],
      ['S', 'Settings'],
      ['?', 'This list'],
      ['Esc', 'Close'],
    ],
  ],
]

export function mountShell(root: HTMLElement): {
  canvas: HTMLCanvasElement
  viz: HTMLCanvasElement
  hud: HTMLElement
  nowPlaying: HTMLElement
  lyricHud: HTMLElement
  sky: HTMLElement
  tasks: HTMLElement
  picker: HTMLElement
  panel: HTMLElement
  toast: HTMLElement
  keys: HTMLElement
  welcome: HTMLElement
  tip: HTMLElement
} {
  root.innerHTML = `
    <canvas id="atmo-canvas" aria-label="Atmo generative atmosphere"></canvas>
    <canvas class="viz" id="viz" aria-hidden="true" hidden></canvas>
    <div class="hud" id="hud" aria-live="polite"></div>
    <div class="corner" id="corner">
      <aside class="sky" id="sky" aria-label="Top-right widget" hidden></aside>
      <section class="tasks" id="tasks" aria-label="Tasks"></section>
    </div>
    <section class="picker" id="picker" aria-label="Spotify library" hidden></section>
    <div class="lyr" id="lyr" aria-hidden="true" hidden></div>
    <section class="np" id="np" aria-label="Now playing" hidden></section>
    <div class="toast" id="toast" role="status" hidden></div>
    <div class="tip" id="tip" role="tooltip" hidden></div>
    <button type="button" class="fab" id="fab" title="Settings (S)">Settings</button>

    <div class="sheet-wrap keys" id="keys" hidden>
      <div class="sheet-card" role="dialog" aria-label="Keyboard shortcuts">
        <header>
          <h2>Shortcuts</h2>
          <button type="button" class="icon-btn" data-close aria-label="Close" title="Close (Esc)">×</button>
        </header>
        <div class="keys-grid">${SHORTCUTS.map(
          ([group, keys]) => `<section><h3>${group}</h3><dl>${keys
            .map(([k, what]) => `<div><dt><kbd>${k}</kbd></dt><dd>${what}</dd></div>`)
            .join('')}</dl></section>`,
        ).join('')}</div>
        <p class="keys-foot">You can also click things in the room: the lamp, the window, the cat, and the keys on the Stream Deck.</p>
      </div>
    </div>

    <div class="sheet-wrap welcome" id="welcome" hidden></div>

    <aside class="panel" id="panel" hidden>
      <header class="pn-head">
        <div>
          <p class="eyebrow">Second monitor</p>
          <h1>Atmo</h1>
        </div>
        <button type="button" class="icon-btn" id="close-panel" aria-label="Close" title="Close (Esc)">×</button>
      </header>
      <nav class="pn-tabs" role="tablist">
        <button type="button" role="tab" data-tab="room">Room</button>
        <button type="button" role="tab" data-tab="music">Music</button>
        <button type="button" role="tab" data-tab="focus">Focus</button>
        <button type="button" role="tab" data-tab="display">Display</button>
      </nav>

      <div class="pn-pane" data-pane="room">
        <h2>Weather</h2>
        ${seg('location-mode', [
          ['auto', 'Near me'],
          ['sydney', 'Sydney'],
          ['manual', 'Custom'],
        ])}
        <div class="coords" id="coords" hidden>
          <label class="stack">
            <span>Latitude</span>
            <input type="number" id="lat" step="0.01" />
          </label>
          <label class="stack">
            <span>Longitude</span>
            <input type="number" id="lon" step="0.01" />
          </label>
        </div>
        <button type="button" class="btn ghost" id="refresh-weather">Refresh weather</button>
        <h2>On screen</h2>
        ${toggle('show-hud', 'Clock and weather')}
        <p class="hint">Click the lamp, window, plant or cat. Hover the clock for the forecast.</p>
      </div>

      <div class="pn-pane" data-pane="music" hidden>
        <div class="sp-card">
          <p class="status" id="spotify-status">Not connected</p>
          <p class="sp-sub" id="spotify-sub">A demo playlist plays until you connect.</p>
          <button type="button" class="btn primary" id="spotify-connect">Connect Spotify</button>
        </div>
        <details class="setup" id="spotify-setup">
          <summary>Use your own Spotify app</summary>
          <label class="stack" id="spotify-client-row">
            <span>Client ID</span>
            <input type="text" id="spotify-client" placeholder="Paste from developer.spotify.com" spellcheck="false" autocomplete="off" />
          </label>
          <ol>
            <li>Create an app at <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer">developer.spotify.com/dashboard</a>.</li>
            <li>Add the redirect URI <code id="spotify-redirect"></code> and tick <em>Web API</em>.</li>
            <li>Paste its Client ID above and press Connect.</li>
          </ol>
          <p>Controlling playback needs Spotify Premium. Lyrics come from LRCLIB.</p>
        </details>
        <h2>On screen</h2>
        ${toggle('show-np', 'Now-playing card')}
        ${toggle('show-queue', 'Up next on the card')}
        ${toggle('show-lyric-hud', 'Floating lyrics', 'Y')}
        ${toggle('show-lyrics', 'Lyrics on the left monitor')}
        <h2>Light</h2>
        ${toggle('album-glow', 'Album colour lights the room')}
        <div class="row">
          <span>Ambient glow<small class="key">V</small></span>
          ${seg('visualiser', [
            ['aurora', 'On'],
            ['off', 'Off'],
          ])}
        </div>
      </div>

      <div class="pn-pane" data-pane="focus" hidden>
        <h2>Top-right widget</h2>
        ${seg('top-widget', [
          ['pomodoro', 'Pomodoro'],
          ['timer', 'Timer'],
          ['stopwatch', 'Stopwatch'],
          ['moon', 'Moon'],
          ['off', 'None'],
        ])}
        <div class="coords" id="pomo-fields">
          <label class="stack">
            <span>Focus (min)</span>
            <input type="number" id="focus-min" min="1" max="180" step="1" />
          </label>
          <label class="stack">
            <span>Break (min)</span>
            <input type="number" id="break-min" min="1" max="60" step="1" />
          </label>
        </div>
        <label class="stack" id="timer-field">
          <span>Timer length (min)</span>
          <input type="number" id="timer-min" min="1" max="600" step="1" />
        </label>
        ${toggle('focus-mode', 'Quiet the room while focusing', 'Pomodoro only')}
        <p class="hint">Press <kbd>T</kbd> to start and <kbd>A</kbd> to add a task. Click a task to make it the one you're working on.</p>
      </div>

      <div class="pn-pane" data-pane="display" hidden>
        <h2>Picture</h2>
        ${seg('quality', [
          ['standard', 'Standard'],
          ['hd', 'Crisp'],
          ['ultra', 'Ultra'],
        ])}
        <label class="stack">
          <span>Motion <em id="motion-val">1.0</em></span>
          <input type="range" id="motion" min="0.3" max="1.8" step="0.1" />
        </label>
        ${toggle('keep-awake', 'Keep the display awake')}
        <h2>Help</h2>
        <div class="pn-links">
          <button type="button" class="btn ghost" id="show-keys">Keyboard shortcuts <kbd>?</kbd></button>
          <button type="button" class="btn ghost" id="show-welcome">Replay the welcome</button>
        </div>
      </div>

      <footer>
        <kbd>?</kbd> shortcuts · <kbd>F</kbd> fullscreen · <kbd>Esc</kbd> close
      </footer>
    </aside>
  `

  return {
    canvas: root.querySelector('#atmo-canvas')!,
    viz: root.querySelector('#viz')!,
    hud: root.querySelector('#hud')!,
    nowPlaying: root.querySelector('#np')!,
    lyricHud: root.querySelector('#lyr')!,
    sky: root.querySelector('#sky')!,
    tasks: root.querySelector('#tasks')!,
    picker: root.querySelector('#picker')!,
    panel: root.querySelector('#panel')!,
    toast: root.querySelector('#toast')!,
    keys: root.querySelector('#keys')!,
    welcome: root.querySelector('#welcome')!,
    tip: root.querySelector('#tip')!,
  }
}
