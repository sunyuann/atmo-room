/**
 * Looking after a screen that stays on all day: keeps the display awake, nudges the HUD around so
 * nothing burns in, hides an idle cursor, and recovers from sleep, lost connections and GPU resets.
 */

type Options = {
  keepAwake: () => boolean
  /** Called after the machine wakes from sleep or the network comes back. */
  onWake: () => void
}

// A slow walk of a few pixels; every HUD element shifts together.
const DRIFT: Array<[number, number]> = [
  [0, 0],
  [4, -3],
  [7, 2],
  [3, 6],
  [-3, 4],
  [-6, -1],
  [-2, -5],
]

const bootedAt = Date.now()

export function startAmbientCare(opts: Options) {
  const root = document.documentElement
  const body = document.body

  // Pixel drift every few minutes, eased over 20 s so nobody sees it move.
  let step = 0
  const drift = () => {
    const [x, y] = DRIFT[step++ % DRIFT.length]!
    root.style.setProperty('--dx', `${x}px`)
    root.style.setProperty('--dy', `${y}px`)
  }
  drift()
  window.setInterval(drift, 4 * 60 * 1000)

  // Cursor and chrome tuck away when nobody is touching the mouse.
  let idleTimer = 0
  const wake = () => {
    if (body.dataset.idle === 'true') body.dataset.idle = 'false'
    window.clearTimeout(idleTimer)
    idleTimer = window.setTimeout(settle, 4000)
  }
  const settle = () => {
    const busy =
      document.activeElement?.matches('input, textarea, select') ||
      document.querySelector('.panel:not([hidden]), .picker:not([hidden]), .sheet-wrap:not([hidden])')
    if (busy) idleTimer = window.setTimeout(settle, 4000)
    else body.dataset.idle = 'true'
  }
  for (const ev of ['pointermove', 'pointerdown', 'keydown'] as const) window.addEventListener(ev, wake, { passive: true })
  wake()

  // Keep the display from sleeping while Atmo is the thing on it.
  let lock: WakeLockSentinel | null = null
  const syncLock = async () => {
    try {
      if (opts.keepAwake() && document.visibilityState === 'visible' && !lock) {
        lock = (await navigator.wakeLock?.request('screen')) ?? null
        lock?.addEventListener('release', () => (lock = null))
      } else if (!opts.keepAwake() && lock) {
        await lock.release()
        lock = null
      }
    } catch {
      lock = null
    }
  }
  document.addEventListener('visibilitychange', () => void syncLock())
  window.setInterval(() => void syncLock(), 60 * 1000)
  window.addEventListener('pointerdown', () => void syncLock(), { once: true })
  void syncLock()

  // A long gap between ticks means the computer was asleep: refresh everything that went stale.
  let lastTick = Date.now()
  window.setInterval(() => {
    const now = Date.now()
    if (now - lastTick > 45 * 1000) opts.onWake()
    lastTick = now
  }, 5000)
  window.addEventListener('online', () => opts.onWake())

  // After a GPU reset the scene can't draw itself back, so start fresh.
  const canvas = document.querySelector<HTMLCanvasElement>('#atmo-canvas')
  canvas?.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    window.setTimeout(() => location.reload(), 3000)
  })
  canvas?.addEventListener('webglcontextrestored', () => location.reload())

  // One quiet restart in the small hours keeps a days-long session fresh. Timers survive it.
  window.setInterval(() => {
    const d = new Date()
    const busy = document.activeElement instanceof HTMLInputElement
    if (d.getHours() === 4 && d.getMinutes() < 5 && Date.now() - bootedAt > 4 * 3600 * 1000 && !busy) location.reload()
  }, 60 * 1000)
}
