import type { AtmoSettings } from './types'

const KEY = 'atmo.settings.v1'

export const DEFAULT_SETTINGS: AtmoSettings = {
  locationMode: 'auto',
  latitude: -33.8688,
  longitude: 151.2093,
  micEnabled: false,
  sensitivity: 1.1,
  motion: 1,
  showHud: true,
}

export function loadSettings(): AtmoSettings {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return { ...DEFAULT_SETTINGS }
    const parsed = JSON.parse(raw) as Partial<AtmoSettings>
    return { ...DEFAULT_SETTINGS, ...parsed }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(settings: AtmoSettings) {
  localStorage.setItem(KEY, JSON.stringify(settings))
}

export function mountShell(root: HTMLElement): {
  canvas: HTMLCanvasElement
  hud: HTMLElement
  panel: HTMLElement
  toast: HTMLElement
} {
  root.innerHTML = `
    <canvas id="atmo-canvas" aria-label="Atmo generative atmosphere"></canvas>
    <div class="hud" id="hud" aria-live="polite"></div>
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
        A living sky for your spare display — weather outside, sound in the room, and how busy you are, painted as atmosphere.
      </p>

      <section>
        <h2>Sound</h2>
        <label class="row">
          <span>Listen to room / speakers</span>
          <input type="checkbox" id="mic-enabled" />
        </label>
        <label class="stack">
          <span>Sensitivity <em id="sens-val">1.1</em></span>
          <input type="range" id="sensitivity" min="0.4" max="2.4" step="0.1" />
        </label>
        <p class="hint">Uses the microphone so music from speakers can move the scene. Nothing is recorded.</p>
      </section>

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
        <h2>Presence</h2>
        <label class="stack">
          <span>Motion <em id="motion-val">1.0</em></span>
          <input type="range" id="motion" min="0.3" max="1.8" step="0.1" />
        </label>
        <label class="row">
          <span>Show corner readout</span>
          <input type="checkbox" id="show-hud" />
        </label>
        <p class="hint">Idle on this page calms the scene. Move or type to wake filaments.</p>
      </section>

      <footer>
        <p>Fullscreen on monitor 2 · press <kbd>F</kbd> · settings <kbd>S</kbd> · Esc closes</p>
      </footer>
    </aside>
  `

  return {
    canvas: root.querySelector('#atmo-canvas')!,
    hud: root.querySelector('#hud')!,
    panel: root.querySelector('#panel')!,
    toast: root.querySelector('#toast')!,
  }
}
