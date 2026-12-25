import type { TopWidgetMode } from './types'

type Phase = 'focus' | 'break' | 'long'
type TimerMode = Exclude<TopWidgetMode, 'moon' | 'off'>

/** One timer's persisted state. Wall-clock timestamps keep it exact across reloads. */
type Run = {
  running: boolean
  /** Untouched since reset, so the length follows the settings. */
  fresh: boolean
  endsAt: number
  remaining: number
  startedAt: number
  acc: number
  phase: Phase
  round: number
  done: boolean
}

export type TimerConfig = { focusMin: number; breakMin: number; timerMin: number }

const STORE = 'atmo.timer.v1'
const FOCUS_LOG = 'atmo.focus.v1'
const CIRC = 2 * Math.PI * 26

const ICON = {
  play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>',
  reset: '<svg viewBox="0 0 24 24" class="line"><path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5"/><path d="M4 4v4.5h4.5"/></svg>',
  skip: '<svg viewBox="0 0 24 24"><path d="M6 6v12l8-6zM16 6h2.5v12H16z"/></svg>',
}

const fresh = (): Run => ({
  running: false,
  fresh: true,
  endsAt: 0,
  remaining: 0,
  startedAt: 0,
  acc: 0,
  phase: 'focus',
  round: 0,
  done: false,
})

function fmt(ms: number, hours: boolean) {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const two = (n: number) => String(n).padStart(2, '0')
  return hours || h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${two(m)}:${two(sec)}`
}

/** Pomodoro, countdown and stopwatch that live quietly in the top-right corner. */
export class TimerWidget {
  private states: Record<TimerMode, Run> = { pomodoro: fresh(), timer: fresh(), stopwatch: fresh() }
  private mode: TimerMode = 'pomodoro'
  private key = ''
  private audio: AudioContext | null = null

  private el: HTMLElement
  private config: () => TimerConfig
  private notify: (message: string) => void
  private task: () => string | null

  constructor(el: HTMLElement, config: () => TimerConfig, notify: (message: string) => void, task: () => string | null = () => null) {
    this.task = task
    this.el = el
    this.config = config
    this.notify = notify
    try {
      const raw = localStorage.getItem(STORE)
      if (raw) this.states = { ...this.states, ...(JSON.parse(raw) as Record<TimerMode, Run>) }
    } catch {
      /* start fresh */
    }
    el.addEventListener('click', (e) => {
      const btn = (e.target as Element).closest<HTMLElement>('[data-act]')
      if (btn) this.act(btn.dataset.act as 'toggle' | 'reset' | 'skip' | 'add')
    })
  }

  act(kind: 'toggle' | 'reset' | 'skip' | 'add', mode: TimerMode = this.mode, now = Date.now()) {
    this.mode = mode
    this.unlock()
    if (kind === 'toggle') this.toggle(now)
    else if (kind === 'reset') this.reset()
    else if (kind === 'skip') this.skip()
    else this.add(5, now)
    this.save()
    this.key = ''
  }

  /** True while a pomodoro focus round is counting down. */
  get focusing() {
    const r = this.states.pomodoro
    return r.running && r.phase === 'focus'
  }

  invalidate() {
    this.key = ''
  }

  private get run() {
    return this.states[this.mode]
  }

  private totalMs(r: Run) {
    const c = this.config()
    if (this.mode === 'timer') return c.timerMin * 60000
    if (r.phase === 'focus') return c.focusMin * 60000
    if (r.phase === 'break') return c.breakMin * 60000
    return Math.round(c.breakMin * 3 * 60000)
  }

  private left(r: Run, now: number) {
    if (r.running) return Math.max(0, r.endsAt - now)
    if (r.fresh) return this.totalMs(r)
    return r.remaining
  }

  private toggle(now: number) {
    const r = this.run
    if (this.mode === 'stopwatch') {
      if (r.running) {
        r.acc += now - r.startedAt
        r.running = false
      } else {
        r.startedAt = now
        r.running = true
        r.fresh = false
      }
      return
    }
    if (r.running) {
      r.remaining = Math.max(0, r.endsAt - now)
      r.running = false
      return
    }
    if (r.done) {
      this.states[this.mode] = fresh()
    }
    const s = this.run
    const left = this.left(s, now)
    s.remaining = left
    s.endsAt = now + left
    s.running = true
    s.fresh = false
    s.done = false
  }

  private reset() {
    this.states[this.mode] = fresh()
  }

  /** Pomodoro only: jump to the next phase, paused. */
  private skip() {
    if (this.mode !== 'pomodoro') return
    const r = this.run
    if (r.phase === 'focus') {
      r.round++
      r.phase = r.round % 4 === 0 ? 'long' : 'break'
    } else {
      r.phase = 'focus'
    }
    r.running = false
    r.fresh = true
    r.done = false
  }

  private add(min: number, now: number) {
    if (this.mode === 'stopwatch') return
    const r = this.run
    const left = this.left(r, now) + min * 60000
    r.remaining = left
    r.endsAt = now + left
    r.fresh = false
    r.done = false
  }

  /** Finishes any countdown that has run out; safe to call often. */
  tick(now = Date.now()) {
    for (const mode of ['timer', 'pomodoro'] as const) {
      const r = this.states[mode]
      if (!r.running || r.endsAt > now) continue
      this.mode = mode
      this.chime()
      if (mode === 'timer') {
        r.running = false
        r.remaining = 0
        r.done = true
        this.notify('Timer finished')
      } else if (r.phase === 'focus') {
        this.logFocus(this.config().focusMin)
        r.round++
        r.phase = r.round % 4 === 0 ? 'long' : 'break'
        r.endsAt = now + this.totalMs(r)
        this.notify(r.phase === 'long' ? 'Focus done — long break' : 'Focus done — break time')
      } else {
        r.phase = 'focus'
        r.running = false
        r.fresh = true
        this.notify('Break over — ready to focus')
      }
      this.save()
      this.key = ''
    }
  }

  /** Browsers only allow sound after a gesture, so prepare audio on the first click or key. */
  unlock() {
    try {
      this.audio ??= new AudioContext()
      if (this.audio.state === 'suspended') void this.audio.resume()
    } catch {
      this.audio = null
    }
  }

  private chime() {
    const ctx = this.audio
    if (!ctx || ctx.state !== 'running') return
    const t0 = ctx.currentTime
    ;[659.25, 880, 1318.5].forEach((f, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = f
      const t = t0 + i * 0.22
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(0.16, t + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.6)
      osc.connect(gain).connect(ctx.destination)
      osc.start(t)
      osc.stop(t + 1.7)
    })
  }

  /** Today's finished focus rounds, kept per calendar day. */
  private today() {
    const day = new Date().toDateString()
    try {
      const raw = JSON.parse(localStorage.getItem(FOCUS_LOG) ?? 'null') as { day: string; sessions: number; minutes: number } | null
      if (raw && raw.day === day) return raw
    } catch {
      /* new day */
    }
    return { day, sessions: 0, minutes: 0 }
  }

  private logFocus(minutes: number) {
    const t = this.today()
    t.sessions++
    t.minutes += minutes
    try {
      localStorage.setItem(FOCUS_LOG, JSON.stringify(t))
    } catch {
      /* ignore */
    }
  }

  private save() {
    try {
      localStorage.setItem(STORE, JSON.stringify(this.states))
    } catch {
      /* ignore */
    }
  }

  /** Draws the widget for `mode`; cheap enough to call every frame. */
  render(mode: TimerMode, now = Date.now()) {
    this.mode = mode
    const r = this.run
    const stop = mode === 'stopwatch'
    const ms = stop ? (r.running ? r.acc + now - r.startedAt : r.acc) : this.left(r, now)
    const total = stop ? 60000 : this.totalMs(r)
    const frac = stop ? (ms % 60000) / 60000 : total > 0 ? 1 - ms / total : 1
    const text = fmt(ms, stop && ms >= 3600000)

    const state = r.done ? 'done' : r.running ? 'running' : r.fresh ? 'idle' : 'paused'
    const structure = [mode, r.phase, state, r.round, mode === 'pomodoro' ? this.task() : ''].join('|')
    if (structure !== this.key) {
      this.key = structure
      this.build(mode, r, state)
    }
    const timeEl = this.el.querySelector<HTMLElement>('[data-time]')
    if (timeEl && timeEl.textContent !== text) timeEl.textContent = text
    const ring = this.el.querySelector<SVGCircleElement>('.tm-prog')
    if (ring) ring.style.strokeDashoffset = String(CIRC * (1 - Math.min(1, Math.max(0, frac))))
    const label = stop ? 'Stopwatch' : mode === 'timer' ? 'Timer' : this.phaseLabel(r.phase)
    document.title = r.running ? `${text} · ${label} — Atmo` : 'Atmo'
  }

  private phaseLabel(phase: Phase) {
    return phase === 'focus' ? 'Focus' : phase === 'break' ? 'Break' : 'Long break'
  }

  private build(mode: TimerMode, r: Run, state: string) {
    const stop = mode === 'stopwatch'
    let label = stop ? 'Stopwatch' : mode === 'timer' ? 'Timer' : this.phaseLabel(r.phase)
    if (state === 'done') label = "Time's up"
    else if (state === 'idle' && !stop) label += ' · ready'
    else if (state === 'paused') label += ' · paused'

    let dots = ''
    if (mode === 'pomodoro') {
      const filled = r.phase === 'long' ? 4 : r.round % 4
      dots = `<div class="tm-dots" aria-label="${filled} of 4 focus rounds">${[0, 1, 2, 3]
        .map((i) => `<i class="${i < filled ? 'on' : i === filled && r.phase === 'focus' && r.running ? 'now' : ''}"></i>`)
        .join('')}</div>`
      const today = this.today()
      if (today.sessions > 0) {
        const time = today.minutes >= 60 ? `${Math.floor(today.minutes / 60)}h ${today.minutes % 60}m` : `${today.minutes}m`
        dots += `<div class="tm-today">${today.sessions} focus · ${time} today</div>`
      }
    }
    const extras = [
      `<button type="button" data-act="reset" title="Reset (R)" aria-label="Reset">${ICON.reset}</button>`,
      mode === 'pomodoro'
        ? `<button type="button" data-act="skip" title="Skip phase (K)" aria-label="Skip">${ICON.skip}</button>`
        : '',
      !stop ? `<button type="button" data-act="add" class="txt" title="Add 5 minutes" aria-label="Add 5 minutes">+5</button>` : '',
    ].join('')
    const playing = r.running
    const task = mode === 'pomodoro' && r.phase === 'focus' ? this.task() : null
    const taskLine = task ? `<div class="tm-task">${task.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</div>` : ''

    this.el.dataset.mode = mode
    this.el.dataset.phase = r.phase
    this.el.dataset.state = state
    this.el.innerHTML = `
      <div class="tm-text">
        <div class="tm-label">${label}</div>${taskLine}
        <div class="tm-time" data-time></div>
        ${dots}
        <div class="tm-extras">${extras}</div>
      </div>
      <button type="button" class="tm-ring" data-act="toggle" title="${playing ? 'Pause' : 'Start'} (T)" aria-label="${playing ? 'Pause' : 'Start'}">
        <svg viewBox="0 0 60 60" aria-hidden="true">
          <circle class="tm-track" cx="30" cy="30" r="26"/>
          <circle class="tm-prog" cx="30" cy="30" r="26" stroke-dasharray="${CIRC.toFixed(2)}" transform="rotate(-90 30 30)"/>
        </svg>
        <span class="tm-icon">${playing ? ICON.pause : ICON.play}</span>
      </button>`
  }
}
