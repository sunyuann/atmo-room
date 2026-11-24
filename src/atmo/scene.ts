import type { AtmoSignals } from './types'

type Mote = {
  x: number
  y: number
  r: number
  speed: number
  phase: number
  layer: number
}

type Streak = {
  x: number
  y: number
  len: number
  speed: number
  alpha: number
}

export class AtmoScene {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private motes: Mote[] = []
  private streaks: Streak[] = []
  private w = 1
  private h = 1
  private dpr = 1
  private time = 0
  private motionScale = 1

  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('Canvas 2D unavailable')
    this.canvas = canvas
    this.ctx = ctx
    this.resize()
    window.addEventListener('resize', () => this.resize())
  }

  setMotion(scale: number) {
    this.motionScale = Math.max(0.2, Math.min(2, scale))
  }

  private resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.w = window.innerWidth
    this.h = window.innerHeight
    this.canvas.width = Math.floor(this.w * this.dpr)
    this.canvas.height = Math.floor(this.h * this.dpr)
    this.canvas.style.width = `${this.w}px`
    this.canvas.style.height = `${this.h}px`
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    this.seed(Math.floor((this.w * this.h) / 14000) + 40)
  }

  private seed(count: number) {
    this.motes = Array.from({ length: count }, () => ({
      x: Math.random() * this.w,
      y: Math.random() * this.h,
      r: 0.6 + Math.random() * 2.4,
      speed: 0.08 + Math.random() * 0.35,
      phase: Math.random() * Math.PI * 2,
      layer: Math.random(),
    }))
    this.streaks = Array.from({ length: 48 }, () => ({
      x: Math.random() * this.w,
      y: Math.random() * this.h,
      len: 18 + Math.random() * 50,
      speed: 2.5 + Math.random() * 5,
      alpha: 0.08 + Math.random() * 0.18,
    }))
  }

  render(signals: AtmoSignals, dt: number) {
    this.time += dt * this.motionScale
    const { weather, audio, activity, hour } = signals
    const rain = Math.min(1, weather.precipitation / 4 + (weather.weatherCode >= 61 ? 0.45 : 0))
    const cloud = clamp01(weather.cloudCover / 100)
    const wind = clamp01(weather.windSpeed / 40)
    const energy = audio.level * 0.85 + audio.bass * 0.35
    const calm = clamp01(1 - activity.busy * 0.7 - energy * 0.5)
    const dayness = dayFactor(hour, weather.isDay)

    const palette = skyPalette(dayness, cloud, rain, weather.temperatureC)
    this.paintSky(palette, cloud, dayness)
    this.paintSunOrMoon(palette, dayness, cloud)
    this.paintHills(palette, wind, energy)
    this.paintFog(palette, cloud, calm, energy)
    this.paintMotes(palette, wind, energy, calm, dt)
    if (rain > 0.05) this.paintRain(palette, rain, wind, dt)
    this.paintVignette(calm)
  }

  private paintSky(
    palette: Palette,
    cloud: number,
    dayness: number,
  ) {
    const g = this.ctx.createLinearGradient(0, 0, 0, this.h)
    g.addColorStop(0, palette.zenith)
    g.addColorStop(0.45, palette.mid)
    g.addColorStop(1, palette.horizon)
    this.ctx.fillStyle = g
    this.ctx.fillRect(0, 0, this.w, this.h)

    // Soft cloud veil
    const veil = this.ctx.createRadialGradient(
      this.w * 0.5,
      this.h * 0.2,
      this.w * 0.1,
      this.w * 0.5,
      this.h * 0.15,
      this.w * 0.7,
    )
    veil.addColorStop(0, `rgba(230,236,240,${0.04 + cloud * 0.14 * dayness})`)
    veil.addColorStop(1, 'rgba(230,236,240,0)')
    this.ctx.fillStyle = veil
    this.ctx.fillRect(0, 0, this.w, this.h)
  }

  private paintSunOrMoon(palette: Palette, dayness: number, cloud: number) {
    const x = this.w * (0.72 - dayness * 0.1)
    const y = this.h * (0.22 + (1 - dayness) * 0.08 + cloud * 0.05)
    const r = Math.min(this.w, this.h) * (0.07 + dayness * 0.02)
    const glow = this.ctx.createRadialGradient(x, y, r * 0.2, x, y, r * 3.2)
    glow.addColorStop(0, palette.orbCore)
    glow.addColorStop(0.35, palette.orbGlow)
    glow.addColorStop(1, 'rgba(0,0,0,0)')
    this.ctx.fillStyle = glow
    this.ctx.fillRect(0, 0, this.w, this.h)

    this.ctx.beginPath()
    this.ctx.arc(x, y, r * 0.55, 0, Math.PI * 2)
    this.ctx.fillStyle = palette.orb
    this.ctx.globalAlpha = 0.75 - cloud * 0.35
    this.ctx.fill()
    this.ctx.globalAlpha = 1
  }

  private paintHills(palette: Palette, wind: number, energy: number) {
    const baseY = this.h * 0.72
    for (let layer = 0; layer < 3; layer++) {
      const t = layer / 2
      const amp = (18 + layer * 10) * (1 + energy * 0.25)
      const yOff = layer * this.h * 0.05
      this.ctx.beginPath()
      this.ctx.moveTo(0, this.h)
      for (let x = 0; x <= this.w; x += 8) {
        const n =
          Math.sin(x * 0.004 + this.time * (0.05 + wind * 0.04) + layer) * amp +
          Math.sin(x * 0.01 + this.time * 0.08 + layer * 2) * (amp * 0.35)
        this.ctx.lineTo(x, baseY + yOff + n)
      }
      this.ctx.lineTo(this.w, this.h)
      this.ctx.closePath()
      this.ctx.fillStyle = mixHex(palette.landFar, palette.landNear, t)
      this.ctx.globalAlpha = 0.55 + t * 0.35
      this.ctx.fill()
      this.ctx.globalAlpha = 1
    }
  }

  private paintFog(palette: Palette, cloud: number, calm: number, energy: number) {
    const bands = 4
    for (let i = 0; i < bands; i++) {
      const y = this.h * (0.45 + i * 0.12)
      const drift = Math.sin(this.time * (0.07 + i * 0.02) + i) * this.w * 0.08
      const g = this.ctx.createRadialGradient(
        this.w * 0.5 + drift,
        y,
        this.w * 0.05,
        this.w * 0.5 + drift,
        y,
        this.w * (0.35 + cloud * 0.2),
      )
      const a = (0.03 + cloud * 0.05 + calm * 0.04 + energy * 0.03) * (1 - i * 0.12)
      g.addColorStop(0, rgba(palette.fog, a))
      g.addColorStop(1, rgba(palette.fog, 0))
      this.ctx.fillStyle = g
      this.ctx.fillRect(0, 0, this.w, this.h)
    }
  }

  private paintMotes(
    palette: Palette,
    wind: number,
    energy: number,
    calm: number,
    dt: number,
  ) {
    const speedMul = (0.35 + wind * 0.8 + energy * 1.4) * this.motionScale * (0.4 + (1 - calm) * 0.8)
    for (const m of this.motes) {
      m.phase += dt * 0.4
      m.x += Math.cos(m.phase * 0.7 + m.layer) * m.speed * speedMul * 12 * dt
      m.y += Math.sin(m.phase + m.layer * 3) * m.speed * speedMul * 6 * dt - energy * 4 * dt
      if (m.x < -10) m.x = this.w + 10
      if (m.x > this.w + 10) m.x = -10
      if (m.y < -10) m.y = this.h + 10
      if (m.y > this.h + 10) m.y = -10

      const pulse = 0.35 + energy * 0.55 + Math.sin(m.phase) * 0.15
      this.ctx.beginPath()
      this.ctx.arc(m.x, m.y, m.r * (1 + energy * 0.8), 0, Math.PI * 2)
      this.ctx.fillStyle = rgba(palette.mote, 0.15 + pulse * 0.35 * (0.4 + m.layer * 0.6))
      this.ctx.fill()
    }
  }

  private paintRain(palette: Palette, rain: number, wind: number, dt: number) {
    const count = Math.floor(this.streaks.length * clamp01(rain * 1.4))
    this.ctx.strokeStyle = rgba(palette.rain, 0.35)
    this.ctx.lineWidth = 1
    for (let i = 0; i < count; i++) {
      const s = this.streaks[i]!
      s.y += s.speed * (1.2 + rain) * this.motionScale * 60 * dt
      s.x += wind * 40 * dt
      if (s.y > this.h + 20) {
        s.y = -20
        s.x = Math.random() * this.w
      }
      if (s.x > this.w + 20) s.x = -20
      this.ctx.globalAlpha = s.alpha * (0.5 + rain)
      this.ctx.beginPath()
      this.ctx.moveTo(s.x, s.y)
      this.ctx.lineTo(s.x + wind * 8, s.y + s.len)
      this.ctx.stroke()
    }
    this.ctx.globalAlpha = 1
  }

  private paintVignette(calm: number) {
    const g = this.ctx.createRadialGradient(
      this.w * 0.5,
      this.h * 0.45,
      this.h * 0.2,
      this.w * 0.5,
      this.h * 0.5,
      this.h * 0.85,
    )
    g.addColorStop(0, 'rgba(0,0,0,0)')
    g.addColorStop(1, `rgba(6,10,14,${0.28 + calm * 0.22})`)
    this.ctx.fillStyle = g
    this.ctx.fillRect(0, 0, this.w, this.h)
  }
}

type Palette = {
  zenith: string
  mid: string
  horizon: string
  landFar: string
  landNear: string
  orb: string
  orbCore: string
  orbGlow: string
  fog: string
  mote: string
  rain: string
}

function skyPalette(dayness: number, cloud: number, rain: number, tempC: number): Palette {
  const warm = clamp01((tempC - 8) / 22)
  const nightZenith = '#070b12'
  const dayZenith = mixHex('#7eb0c9', '#4a6d82', cloud * 0.55 + rain * 0.25)
  const zenith = mixHex(nightZenith, dayZenith, dayness)

  const nightMid = '#121925'
  const dayMid = mixHex('#b7c9d1', '#8fa3ad', cloud * 0.4)
  const mid = mixHex(nightMid, dayMid, dayness)

  const nightHorizon = mixHex('#1a2430', '#2a3340', warm * 0.3)
  const dayHorizon = mixHex(
    mixHex('#d9c4a5', '#c4d0d6', 1 - warm),
    '#9aadb8',
    cloud * 0.5 + rain * 0.3,
  )
  const horizon = mixHex(nightHorizon, dayHorizon, Math.pow(dayness, 0.85))

  const landFar = mixHex('#1b2830', '#3d524c', dayness)
  const landNear = mixHex('#101820', '#2a3a36', dayness)

  const orb = dayness > 0.45 ? mixHex('#f0d9a8', '#e8c989', warm) : '#dfe7f0'
  const orbCore = dayness > 0.45 ? 'rgba(255,236,200,0.55)' : 'rgba(220,230,245,0.35)'
  const orbGlow = dayness > 0.45 ? 'rgba(220,180,110,0.18)' : 'rgba(160,180,210,0.12)'

  return {
    zenith,
    mid,
    horizon,
    landFar,
    landNear,
    orb,
    orbCore,
    orbGlow,
    fog: dayness > 0.5 ? '#e8eef2' : '#9aa8b8',
    mote: dayness > 0.5 ? '#fff6e8' : '#c9d6e4',
    rain: '#c5d4de',
  }
}

function dayFactor(hour: number, isDay: boolean): number {
  // Smooth twilight around sunrise/sunset; prefer clock, nudge with API isDay
  let d: number
  if (hour < 5) d = 0
  else if (hour < 7) d = (hour - 5) / 2
  else if (hour < 17) d = 1
  else if (hour < 20) d = 1 - (hour - 17) / 3
  else d = 0
  return clamp01(d * 0.85 + (isDay ? 0.15 : 0))
}

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v))
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function mixHex(a: string, b: string, t: number): string {
  const tt = clamp01(t)
  const [ar, ag, ab] = hexToRgb(a)
  const [br, bg, bb] = hexToRgb(b)
  const r = Math.round(ar + (br - ar) * tt)
  const g = Math.round(ag + (bg - ag) * tt)
  const bl = Math.round(ab + (bb - ab) * tt)
  return `#${[r, g, bl].map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

function rgba(hexOrRgb: string, a: number): string {
  if (hexOrRgb.startsWith('#')) {
    const [r, g, b] = hexToRgb(hexOrRgb)
    return `rgba(${r},${g},${b},${a})`
  }
  return hexOrRgb
}
