/** Help that stays out of the way: hover hints that name their key, the shortcut sheet, and a one-time welcome. */

const esc = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/**
 * Replaces native title tooltips everywhere with one soft hint. A title like "Pause (Space)" shows the key as a
 * keycap, so every control quietly teaches its shortcut.
 */
export function startTooltips(tip: HTMLElement) {
  let current: HTMLElement | null = null
  let timer = 0
  const hide = () => {
    window.clearTimeout(timer)
    current = null
    tip.dataset.show = 'false'
  }
  const show = (el: HTMLElement, text: string) => {
    if (!el.isConnected || document.body.dataset.idle === 'true') return
    const m = /^(.*?)\s*\(([^)]{1,6})\)$/.exec(text)
    tip.innerHTML = m ? `${esc(m[1]!)}<kbd>${esc(m[2]!)}</kbd>` : esc(text)
    tip.hidden = false
    const r = el.getBoundingClientRect()
    const t = tip.getBoundingClientRect()
    const x = Math.min(innerWidth - t.width - 8, Math.max(8, r.left + r.width / 2 - t.width / 2))
    const above = r.top - t.height - 10
    tip.dataset.side = above < 8 ? 'below' : 'above'
    tip.style.left = `${Math.round(x)}px`
    tip.style.top = `${Math.round(above < 8 ? r.bottom + 10 : above)}px`
    tip.dataset.show = 'true'
  }
  document.addEventListener('pointerover', (e) => {
    const el = (e.target as Element).closest<HTMLElement>('[title], [data-tip]')
    if (el === current) return
    hide()
    if (!el) return
    if (el.title) {
      el.dataset.tip = el.title
      el.removeAttribute('title')
    }
    const text = el.dataset.tip
    if (!text) return
    current = el
    timer = window.setTimeout(() => show(el, text), 450)
  })
  document.addEventListener('pointerdown', hide)
  document.addEventListener('keydown', hide)
}

const closing = new WeakMap<HTMLElement, number>()

/** Fades an overlay in; clicking its backdrop or any [data-close] inside closes it. */
export function openSheet(el: HTMLElement) {
  window.clearTimeout(closing.get(el))
  el.hidden = false
  void el.offsetWidth
  el.dataset.open = 'true'
  if (!el.dataset.bound) {
    el.dataset.bound = 'true'
    el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement
      if (t === el || t.closest('[data-close]')) closeSheet(el)
    })
  }
}

export function closeSheet(el: HTMLElement) {
  if (el.hidden) return
  el.dataset.open = 'false'
  closing.set(
    el,
    window.setTimeout(() => (el.hidden = true), 320),
  )
}

export const sheetOpen = (el: HTMLElement) => !el.hidden && el.dataset.open !== 'false'

const SEEN_KEY = 'atmo.welcome.v1'

const ART = {
  room: '<svg viewBox="0 0 48 48"><path d="M17 30h14l-3-14h-8z"/><path d="M24 30v8M18 38h12"/><path d="M14 22c-3 0-5-2-5-5M34 22c3 0 5-2 5-5M24 10V6" class="ray"/></svg>',
  focus: '<svg viewBox="0 0 48 48"><circle cx="24" cy="26" r="14"/><path d="M24 26V17M20 8h8M24 8v4"/><path d="M24 12a14 14 0 0 1 14 14" class="ray"/></svg>',
  music: '<svg viewBox="0 0 48 48"><path d="M19 33V13l18-4v20"/><circle cx="15" cy="33" r="4"/><circle cx="33" cy="29" r="4"/><path d="M19 19l18-4" class="ray"/></svg>',
}

type Step = { art: keyof typeof ART; title: string; body: string; chips?: string[] }

const STEPS: Step[] = [
  {
    art: 'room',
    title: 'A quiet room for your spare screen',
    body: 'The weather outside is your real weather, and the light follows the time of day. Leave it running and it looks after itself.',
    chips: ['Click the lamp', 'Hover the clock', 'Press C to look around'],
  },
  {
    art: 'focus',
    title: 'Stay in flow',
    body: 'Start a 25-minute focus round from the top right and the room quiets down around you. Write down what you’re working on so it stays in view.',
    chips: ['T starts the timer', 'A adds a task'],
  },
  {
    art: 'music',
    title: 'Bring your music',
    body: 'Connect Spotify to see what’s playing, with synced lyrics, Up next and the album’s colours in the room. Until then, a demo playlist keeps you company.',
  },
]

export class Welcome {
  el: HTMLElement
  onConnect: () => void
  connected: () => boolean
  step = 0

  constructor(el: HTMLElement, onConnect: () => void, connected: () => boolean) {
    this.el = el
    this.onConnect = onConnect
    this.connected = connected
    el.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act
      if (act === 'next') this.go(this.step + 1)
      if (act === 'back') this.go(this.step - 1)
      if (act === 'skip' || act === 'done') this.close()
      if (act === 'connect') {
        this.close()
        this.onConnect()
      }
      if (act === 'dot') this.go(Number((e.target as HTMLElement).dataset.i))
    })
  }

  get firstRun() {
    return !localStorage.getItem(SEEN_KEY)
  }

  get isOpen() {
    return sheetOpen(this.el)
  }

  open() {
    this.step = 0
    this.render()
    openSheet(this.el)
  }

  close() {
    localStorage.setItem(SEEN_KEY, '1')
    closeSheet(this.el)
  }

  key(e: KeyboardEvent) {
    if (e.key === 'ArrowRight' || e.key === 'Enter') this.go(this.step + 1)
    else if (e.key === 'ArrowLeft') this.go(this.step - 1)
    else if (e.key === 'Escape') this.close()
    else return
    e.preventDefault()
  }

  private go(i: number) {
    if (i >= STEPS.length) return this.close()
    this.step = Math.max(0, i)
    this.render()
  }

  private render() {
    const s = STEPS[this.step]!
    const last = this.step === STEPS.length - 1
    const live = this.connected()
    const body = last && live ? 'Spotify is connected. What you play shows up here with synced lyrics, Up next and the album’s colours in the room.' : s.body
    const actions = last
      ? live
        ? '<button type="button" class="btn primary" data-act="done">Start</button>'
        : '<button type="button" class="btn ghost" data-act="done">Maybe later</button><button type="button" class="btn primary" data-act="connect">Connect Spotify</button>'
      : `<button type="button" class="btn ghost" data-act="${this.step ? 'back' : 'skip'}">${this.step ? 'Back' : 'Skip'}</button><button type="button" class="btn primary" data-act="next">Next</button>`
    this.el.innerHTML = `
      <div class="sheet-card wl-card" role="dialog" aria-label="Welcome to Atmo">
        <div class="wl-art" data-art="${s.art}">${ART[s.art]}</div>
        <p class="eyebrow">Welcome to Atmo</p>
        <h2>${s.title}</h2>
        <p class="wl-body">${body}</p>
        ${s.chips ? `<div class="wl-chips">${s.chips.map((c) => `<span>${c}</span>`).join('')}</div>` : ''}
        <footer>
          <div class="wl-dots">${STEPS.map((_, i) => `<button type="button" data-act="dot" data-i="${i}" class="${i === this.step ? 'on' : ''}" aria-label="Step ${i + 1}"></button>`).join('')}</div>
          <div class="wl-actions">${actions}</div>
        </footer>
        ${last ? '<p class="wl-foot">Press <kbd>?</kbd> any time to see every shortcut.</p>' : ''}
      </div>`
  }
}
