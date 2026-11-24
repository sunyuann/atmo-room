import './style.css'
import { ActivityTracker } from './atmo/activity'
import { MicAnalyser } from './atmo/audio'
import { AtmoScene } from './atmo/scene'
import {
  DEFAULT_SETTINGS,
  loadSettings,
  mountShell,
  saveSettings,
} from './atmo/settings'
import type { AtmoSettings, WeatherSnapshot } from './atmo/types'
import { fetchWeather, resolveLocation, sampleWeather } from './atmo/weather'

const root = document.querySelector<HTMLElement>('#app')
if (!root) throw new Error('#app missing')

const ui = mountShell(root)
const scene = new AtmoScene(ui.canvas)
const mic = new MicAnalyser()
const activity = new ActivityTracker()

let settings: AtmoSettings = loadSettings()
let weather: WeatherSnapshot = sampleWeather()
let panelOpen = false
let toastTimer = 0

bindSettingsUi()
applySettingsToEngine()
void refreshWeather()

const fab = document.querySelector<HTMLButtonElement>('#fab')!
const closeBtn = document.querySelector<HTMLButtonElement>('#close-panel')!
fab.addEventListener('click', () => setPanel(!panelOpen))
closeBtn.addEventListener('click', () => setPanel(false))

document.querySelector('#mic-enabled')!.addEventListener('change', async (e) => {
  const on = (e.target as HTMLInputElement).checked
  settings.micEnabled = on
  persist()
  if (on) {
    try {
      await mic.enable()
      showToast('Listening to room sound')
    } catch {
      settings.micEnabled = false
      persist()
      syncForm()
      showToast('Microphone permission blocked', true)
    }
  } else {
    mic.disable()
    showToast('Mic off')
  }
})

document.querySelector('#sensitivity')!.addEventListener('input', (e) => {
  settings.sensitivity = Number((e.target as HTMLInputElement).value)
  document.querySelector('#sens-val')!.textContent = settings.sensitivity.toFixed(1)
  mic.setSensitivity(settings.sensitivity)
  persist()
})

document.querySelector('#motion')!.addEventListener('input', (e) => {
  settings.motion = Number((e.target as HTMLInputElement).value)
  document.querySelector('#motion-val')!.textContent = settings.motion.toFixed(1)
  scene.setMotion(settings.motion)
  persist()
})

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

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') setPanel(false)
  if (e.key === 's' || e.key === 'S') {
    if ((e.target as HTMLElement).matches('input, textarea, select')) return
    setPanel(!panelOpen)
  }
  if (e.key === 'f' || e.key === 'F') {
    if ((e.target as HTMLElement).matches('input, textarea, select')) return
    void toggleFullscreen()
  }
})

if (settings.micEnabled) {
  mic.enable().catch(() => {
    settings.micEnabled = false
    persist()
    syncForm()
  })
}

let last = performance.now()
let weatherAge = 0

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now
  weatherAge += dt

  mic.update()
  const act = activity.update()
  const date = new Date()
  scene.render(
    {
      weather,
      audio: mic.bands,
      activity: act,
      now: date.getTime(),
      hour: date.getHours() + date.getMinutes() / 60,
    },
    dt,
  )
  updateHud(act)

  if (weatherAge > 15 * 60) {
    weatherAge = 0
    void refreshWeather()
  }

  requestAnimationFrame(frame)
}

requestAnimationFrame(frame)

async function refreshWeather(manual = false) {
  try {
    const loc = await resolveLocation(settings.locationMode, {
      latitude: settings.latitude,
      longitude: settings.longitude,
    })
    weather = await fetchWeather(loc)
    weatherAge = 0
    if (manual) showToast(`Weather updated · ${weather.label}`)
  } catch {
    if (weather.source !== 'live') weather = sampleWeather()
    showToast('Using sample sky — weather unreachable', true)
  }
  updateHud(activity.update())
}

function updateHud(act: ReturnType<ActivityTracker['update']>) {
  if (!settings.showHud) return
  const audio = mic.bands
  ui.hud.innerHTML = `
    <div class="brand">Atmo</div>
    <div class="meta">
      ${escapeHtml(weather.placeLabel)} · ${escapeHtml(weather.label)} · ${Math.round(weather.temperatureC)}°C
      ${weather.source === 'sample' ? ' · sample' : ''}<br />
      ${mic.isEnabled ? 'Listening' : 'Mic off'}
      · ${act.idleSeconds > 60 ? `idle ${Math.floor(act.idleSeconds / 60)}m` : 'present'}
    </div>
    <div class="bars">
      ${bar('Sound', audio.level)}
      ${bar('Bass', audio.bass)}
      ${bar('Sky', Math.min(1, weather.cloudCover / 100))}
      ${bar('Busy', act.busy)}
    </div>
  `
}

function bar(label: string, value: number) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100)
  return `<div class="bar"><span>${label}</span><i><span style="width:${pct}%"></span></i></div>`
}

function setPanel(open: boolean) {
  panelOpen = open
  ui.panel.hidden = !open
}

function persist() {
  saveSettings(settings)
}

function applySettingsToEngine() {
  mic.setSensitivity(settings.sensitivity)
  scene.setMotion(settings.motion)
  ui.hud.dataset.hidden = settings.showHud ? 'false' : 'true'
  syncForm()
}

function syncForm() {
  const micEl = document.querySelector<HTMLInputElement>('#mic-enabled')!
  const sens = document.querySelector<HTMLInputElement>('#sensitivity')!
  const motion = document.querySelector<HTMLInputElement>('#motion')!
  const hud = document.querySelector<HTMLInputElement>('#show-hud')!
  const mode = document.querySelector<HTMLSelectElement>('#location-mode')!
  const lat = document.querySelector<HTMLInputElement>('#lat')!
  const lon = document.querySelector<HTMLInputElement>('#lon')!
  micEl.checked = settings.micEnabled
  sens.value = String(settings.sensitivity)
  motion.value = String(settings.motion)
  hud.checked = settings.showHud
  mode.value = settings.locationMode
  lat.value = String(settings.latitude)
  lon.value = String(settings.longitude)
  document.querySelector('#sens-val')!.textContent = settings.sensitivity.toFixed(1)
  document.querySelector('#motion-val')!.textContent = settings.motion.toFixed(1)
  document.querySelector<HTMLElement>('#coords')!.hidden = settings.locationMode !== 'manual'
}

function bindSettingsUi() {
  settings = { ...DEFAULT_SETTINGS, ...settings }
}

function showToast(message: string, error = false) {
  ui.toast.hidden = false
  ui.toast.dataset.error = error ? 'true' : 'false'
  ui.toast.textContent = message
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    ui.toast.hidden = true
  }, 2800)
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
