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
  spotifyClientId: '',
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
    return merged
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: AtmoSettings) {
  localStorage.setItem(KEY, JSON.stringify(settings))
}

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
    <div class="toast" id="toast" hidden></div>
    <button type="button" class="fab" id="fab" title="Settings (S)">Settings</button>
    <aside class="panel" id="panel" hidden>
      <header>
        <div>
          <p class="eyebrow">Second monitor</p>
          <h1>Atmo</h1>
        </div>
        <button type="button" class="icon-btn" id="close-panel" aria-label="Close">×</button>
      </header>
      <p class="lede">
        A quiet room for your spare display — weather settles into the whole room, a lamp you can click, and a calm clock.
      </p>

      <section>
        <h2>Weather</h2>
        <label class="stack">
          <span>Location</span>
          <select id="location-mode">
            <option value="auto">Near me (browser)</option>
            <option value="sydney">Sydney</option>
            <option value="manual">Manual coordinates</option>
          </select>
        </label>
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
        <button type="button" class="btn" id="refresh-weather">Refresh weather</button>
      </section>

      <section>
        <h2>Spotify</h2>
        <p class="status" id="spotify-status">Not connected · showing a demo playlist</p>
        <label class="stack" id="spotify-client-row">
          <span>Client ID</span>
          <input type="text" id="spotify-client" placeholder="Paste from developer.spotify.com" spellcheck="false" autocomplete="off" />
        </label>
        <button type="button" class="btn" id="spotify-connect">Connect Spotify</button>
        <label class="row">
          <span>Now-playing card on screen</span>
          <input type="checkbox" id="show-np" />
        </label>
        <label class="row">
          <span>Up next on the card</span>
          <input type="checkbox" id="show-queue" />
        </label>
        <label class="stack">
          <span>Ambient glow (<kbd>V</kbd>)</span>
          <select id="visualiser">
            <option value="aurora">Soft glow</option>
            <option value="off">Off</option>
          </select>
        </label>
        <p class="hint">A slow wash of album colour along the bottom edge while music plays.</p>
        <label class="row">
          <span>Lyrics float over the room (<kbd>Y</kbd>)</span>
          <input type="checkbox" id="show-lyric-hud" />
        </label>
        <label class="row">
          <span>Synced lyrics on the monitor</span>
          <input type="checkbox" id="show-lyrics" />
        </label>
        <label class="row">
          <span>Album colour lights the room</span>
          <input type="checkbox" id="album-glow" />
        </label>
        <details class="hint setup" id="spotify-setup">
          <summary>First-time setup (2 minutes)</summary>
          <ol>
            <li>Open <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noreferrer">developer.spotify.com/dashboard</a> and create an app.</li>
            <li>Add the redirect URI <code id="spotify-redirect"></code> and tick <em>Web API</em>.</li>
            <li>Copy the app's Client ID here and press Connect.</li>
          </ol>
          <p>Playback controls (play, skip, seek, volume) need Spotify Premium. Lyrics come from LRCLIB.</p>
        </details>
        <p class="hint">Click the player on the left monitor, or use <kbd>Space</kbd> play/pause · <kbd>N</kbd> next · <kbd>B</kbd> back · <kbd>L</kbd> like.</p>
      </section>

      <section>
        <h2>Top-right widget</h2>
        <label class="stack">
          <span>Show</span>
          <select id="top-widget">
            <option value="pomodoro">Pomodoro</option>
            <option value="timer">Timer</option>
            <option value="stopwatch">Stopwatch</option>
            <option value="moon">Moon &amp; date</option>
            <option value="off">Nothing</option>
          </select>
        </label>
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
        <label class="row">
          <span>Focus mode: quiet the room during a focus round</span>
          <input type="checkbox" id="focus-mode" />
        </label>
        <p class="hint">Tasks live under the widget — press <kbd>A</kbd> to add one, click a task to focus on it. <kbd>C</kbd> changes the camera view.</p>
        <p class="hint"><kbd>T</kbd> start / pause · <kbd>R</kbd> reset · <kbd>K</kbd> skip · <kbd>M</kbd> switch widget. Or hover it and click. A soft chime plays when time is up.</p>
      </section>

      <section>
        <h2>Presence</h2>
        <label class="stack">
          <span>Render quality</span>
          <select id="quality">
            <option value="standard">Standard (1×)</option>
            <option value="hd">HD Crisp (1.5×)</option>
            <option value="ultra">Ultra HD (2×)</option>
          </select>
        </label>
        <label class="stack">
          <span>Motion <em id="motion-val">1.0</em></span>
          <input type="range" id="motion" min="0.3" max="1.8" step="0.1" />
        </label>
        <label class="row">
          <span>Keep the display awake</span>
          <input type="checkbox" id="keep-awake" />
        </label>
        <label class="row">
          <span>Show clock</span>
          <input type="checkbox" id="show-hud" />
        </label>
        <p class="hint">Click the lamp, window, plant, or cat. Hover the clock (or press <kbd>W</kbd>) for forecast.</p>
      </section>

      <footer>
        <p>Fullscreen <kbd>F</kbd> · settings <kbd>S</kbd> · weather <kbd>W</kbd> · Esc closes</p>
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
  }
}
