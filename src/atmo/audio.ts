import type { AudioBands } from './types'

const EMPTY: AudioBands = {
  level: 0,
  bass: 0,
  mid: 0,
  treble: 0,
  active: false,
}

export class MicAnalyser {
  private ctx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private stream: MediaStream | null = null
  private data: Uint8Array<ArrayBuffer> | null = null
  private smoothed: AudioBands = { ...EMPTY }
  private enabled = false
  private sensitivity = 1

  get bands(): AudioBands {
    return this.smoothed
  }

  get isEnabled(): boolean {
    return this.enabled
  }

  setSensitivity(value: number) {
    this.sensitivity = Math.max(0.2, Math.min(3, value))
  }

  async enable(): Promise<void> {
    if (this.enabled) return
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      video: false,
    })
    const ctx = new AudioContext()
    const source = ctx.createMediaStreamSource(stream)
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 1024
    analyser.smoothingTimeConstant = 0.82
    source.connect(analyser)

    this.stream = stream
    this.ctx = ctx
    this.analyser = analyser
    this.data = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount))
    this.enabled = true
  }

  disable() {
    this.stream?.getTracks().forEach((t) => t.stop())
    void this.ctx?.close()
    this.stream = null
    this.ctx = null
    this.analyser = null
    this.data = null
    this.enabled = false
    this.smoothed = { ...EMPTY }
  }

  update() {
    if (!this.analyser || !this.data) {
      this.smoothed = {
        ...this.smoothed,
        level: lerp(this.smoothed.level, 0, 0.08),
        bass: lerp(this.smoothed.bass, 0, 0.08),
        mid: lerp(this.smoothed.mid, 0, 0.08),
        treble: lerp(this.smoothed.treble, 0, 0.08),
        active: false,
      }
      return
    }

    if (this.ctx?.state === 'suspended') void this.ctx.resume()

    this.analyser.getByteFrequencyData(this.data)
    const bins = this.data
    const n = bins.length
    const bass = avgRange(bins, 0, Math.floor(n * 0.08))
    const mid = avgRange(bins, Math.floor(n * 0.08), Math.floor(n * 0.35))
    const treble = avgRange(bins, Math.floor(n * 0.35), Math.floor(n * 0.7))
    const level = (bass * 0.45 + mid * 0.35 + treble * 0.2) * this.sensitivity

    const target = {
      level: clamp01(level),
      bass: clamp01(bass * this.sensitivity),
      mid: clamp01(mid * this.sensitivity),
      treble: clamp01(treble * this.sensitivity),
      active: true,
    }

    this.smoothed = {
      level: lerp(this.smoothed.level, target.level, 0.18),
      bass: lerp(this.smoothed.bass, target.bass, 0.18),
      mid: lerp(this.smoothed.mid, target.mid, 0.18),
      treble: lerp(this.smoothed.treble, target.treble, 0.18),
      active: true,
    }
  }
}

function avgRange(bins: Uint8Array, start: number, end: number): number {
  let sum = 0
  const a = Math.max(0, start)
  const b = Math.min(bins.length, end)
  if (b <= a) return 0
  for (let i = a; i < b; i++) sum += bins[i]!
  return sum / ((b - a) * 255)
}

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v))
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t
}
