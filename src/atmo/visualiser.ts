import type { VisualiserStyle } from './types'

const HEIGHT = 220
const BLOBS = 6

export type VizInput = {
  style: VisualiserStyle
  playing: boolean
  color: string
  glow: string
  now: number
}

/**
 * A slow wash of album-coloured light along the bottom edge. It swells while music plays and fades
 * away when it stops. It doesn't react to sound, so it stays calm enough to leave on all day.
 */
export class Visualiser {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private level = 0
  private w = 0
  private h = 0
  private blank = true
  private tint = [232, 180, 140]
  private tint2 = [246, 226, 207]
  private tintKey = ''

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')!
    this.resize()
    window.addEventListener('resize', () => this.resize())
  }

  private resize() {
    // Soft light needs very little resolution; it is stretched by CSS.
    this.w = Math.max(320, Math.round(window.innerWidth / 3))
    this.h = Math.round((HEIGHT / window.innerWidth) * this.w * 3) / 3
    this.canvas.width = this.w
    this.canvas.height = Math.round(this.h)
    this.blank = false
  }

  update({ style, playing, color, glow, now }: VizInput, dt: number) {
    if (style === 'off') {
      if (!this.canvas.hidden) this.canvas.hidden = true
      this.level = 0
      return
    }
    this.canvas.hidden = false

    const key = color + glow
    if (key !== this.tintKey) {
      this.tintKey = key
      this.tint = parse(color)
      this.tint2 = parse(glow)
    }

    this.level += ((playing ? 1 : 0) - this.level) * (1 - Math.exp(-dt * (playing ? 0.9 : 1.4)))
    const ctx = this.ctx
    if (this.level < 0.01) {
      if (!this.blank) {
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
        this.blank = true
      }
      return
    }
    this.blank = false

    const t = now / 1000
    const w = this.canvas.width
    const h = this.canvas.height
    ctx.clearRect(0, 0, w, h)
    ctx.globalCompositeOperation = 'lighter'

    for (let i = 0; i < BLOBS; i++) {
      const f = i / (BLOBS - 1)
      const x = w * (0.04 + 0.92 * f) + Math.sin(t * 0.11 + i * 1.7) * w * 0.05
      const swell = 0.55 + 0.45 * Math.sin(t * (0.23 + 0.04 * i) + i * 2.1)
      const rx = w * (0.17 + 0.05 * Math.sin(t * 0.07 + i))
      const ry = h * (0.62 + 0.3 * swell)
      const c = i % 2 === 0 ? this.tint : this.tint2
      const a = this.level * (0.4 + 0.4 * swell) * (0.75 + 0.25 * Math.sin(f * Math.PI))
      ctx.save()
      ctx.translate(x, h + h * 0.08)
      ctx.scale(rx, ry)
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
      g.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`)
      g.addColorStop(0.55, `rgba(${c[0]},${c[1]},${c[2]},${(a * 0.35).toFixed(3)})`)
      g.addColorStop(1, `rgba(${c[0]},${c[1]},${c[2]},0)`)
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(0, 0, 1, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }

    // A faint line of light right at the edge ties the blobs together.
    const edge = ctx.createLinearGradient(0, h, 0, h - 22)
    edge.addColorStop(0, `rgba(${this.tint[0]},${this.tint[1]},${this.tint[2]},${(this.level * 0.16).toFixed(3)})`)
    edge.addColorStop(1, `rgba(${this.tint[0]},${this.tint[1]},${this.tint[2]},0)`)
    ctx.fillStyle = edge
    ctx.fillRect(0, h - 22, w, 22)
    ctx.globalCompositeOperation = 'source-over'
  }
}

function parse(css: string): number[] {
  const hex = /^#([0-9a-f]{6})$/i.exec(css.trim())
  if (hex) {
    const n = parseInt(hex[1]!, 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  const rgb = /rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(css)
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : [232, 180, 140]
}
