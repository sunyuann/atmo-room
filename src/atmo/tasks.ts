import type { TaskItem } from './types'

const KEY = 'atmo.tasks.v1'

/** A small, persistent to-do list. The first unfinished task is the one you are focusing on. */
export class TaskStore {
  items: TaskItem[] = []
  version = 0
  onChange: (() => void) | null = null

  constructor() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as TaskItem[]
      if (Array.isArray(raw)) {
        this.items = raw.filter((t) => t && typeof t.text === 'string').slice(0, 60)
      }
    } catch {
      this.items = []
    }
    this.dropStale()
  }

  /** Finished tasks from earlier days quietly disappear. */
  private dropStale() {
    const today = new Date().toDateString()
    this.items = this.items.filter((t) => !t.done || new Date(t.doneAt ?? 0).toDateString() === today)
  }

  get current(): TaskItem | null {
    return this.items.find((t) => !t.done) ?? null
  }

  get open() {
    return this.items.filter((t) => !t.done)
  }

  get doneCount() {
    return this.items.length - this.open.length
  }

  add(text: string) {
    const clean = text.trim().replace(/\s+/g, ' ').slice(0, 90)
    if (!clean) return
    this.items.push({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, text: clean, done: false })
    this.commit()
  }

  toggle(id: string) {
    const t = this.items.find((x) => x.id === id)
    if (!t) return
    t.done = !t.done
    t.doneAt = t.done ? Date.now() : undefined
    this.commit()
  }

  remove(id: string) {
    this.items = this.items.filter((t) => t.id !== id)
    this.commit()
  }

  /** Makes a task the current focus by moving it to the front of the open list. */
  focus(id: string) {
    const t = this.items.find((x) => x.id === id)
    if (!t || t.done) return
    this.items = [t, ...this.items.filter((x) => x.id !== id)]
    this.commit()
  }

  clearDone() {
    this.items = this.items.filter((t) => !t.done)
    this.commit()
  }

  private commit() {
    this.version++
    try {
      localStorage.setItem(KEY, JSON.stringify(this.items))
    } catch {
      /* ignore */
    }
    this.onChange?.()
  }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The quiet to-do card under the top-right widget: tick, focus, remove, and a one-line add box. */
export class TaskPanel {
  private store: TaskStore
  private el: HTMLElement
  private head: HTMLElement
  private list: HTMLElement
  private input: HTMLInputElement
  private key = ''

  constructor(el: HTMLElement, store: TaskStore) {
    this.el = el
    this.store = store
    el.innerHTML = `
      <div class="tk-head"></div>
      <ul class="tk-list"></ul>
      <form class="tk-add" autocomplete="off">
        <input type="text" maxlength="90" placeholder="Add a task  ·  A" aria-label="Add a task" spellcheck="false" />
      </form>`
    this.head = el.querySelector('.tk-head')!
    this.list = el.querySelector('.tk-list')!
    this.input = el.querySelector('input')!

    el.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault()
      store.add(this.input.value)
      this.input.value = ''
    })
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation()
      if (e.key === 'Escape') this.input.blur()
    })
    el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement
      const row = t.closest<HTMLElement>('[data-id]')
      const act = t.closest<HTMLElement>('[data-act]')?.dataset.act
      if (act === 'clear') store.clearDone()
      else if (row && act === 'toggle') store.toggle(row.dataset.id!)
      else if (row && act === 'remove') store.remove(row.dataset.id!)
      else if (row && act === 'focus') store.focus(row.dataset.id!)
    })
    store.onChange = () => this.render()
    this.render()
  }

  focusInput() {
    this.input.focus()
  }

  render() {
    const s = this.store
    const key = `${s.version}`
    if (key === this.key) return
    this.key = key
    const total = s.items.length
    this.el.dataset.empty = String(total === 0)
    this.head.innerHTML = total
      ? `<span>Today</span><span>${s.doneCount} of ${total}${s.doneCount ? ' · <button type="button" data-act="clear">clear</button>' : ''}</span>`
      : ''
    const current = s.current
    this.list.innerHTML = [...s.open, ...s.items.filter((t) => t.done)]
      .slice(0, 8)
      .map(
        (t) => `<li data-id="${t.id}" class="${t.done ? 'done' : t === current ? 'now' : ''}">
          <button type="button" class="tk-check" data-act="toggle" aria-label="${t.done ? 'Mark as not done' : 'Mark as done'}"></button>
          <button type="button" class="tk-text" data-act="focus" title="${t.done ? '' : 'Focus on this'}">${esc(t.text)}</button>
          <button type="button" class="tk-x" data-act="remove" aria-label="Remove">×</button>
        </li>`,
      )
      .join('')
  }
}
