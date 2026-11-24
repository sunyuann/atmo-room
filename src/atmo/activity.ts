import type { ActivitySnapshot } from './types'

export class ActivityTracker {
  private lastInput = performance.now()
  private burst = 0
  private focused = document.hasFocus()
  private visible = document.visibilityState === 'visible'
  private busy = 0

  constructor() {
    const bump = () => {
      this.lastInput = performance.now()
      this.burst = Math.min(1, this.burst + 0.12)
    }
    window.addEventListener('pointermove', bump, { passive: true })
    window.addEventListener('pointerdown', bump, { passive: true })
    window.addEventListener('keydown', bump, { passive: true })
    window.addEventListener('wheel', bump, { passive: true })
    window.addEventListener('focus', () => {
      this.focused = true
    })
    window.addEventListener('blur', () => {
      this.focused = false
    })
    document.addEventListener('visibilitychange', () => {
      this.visible = document.visibilityState === 'visible'
    })
  }

  update(): ActivitySnapshot {
    const now = performance.now()
    const idleMs = now - this.lastInput
    const idleSeconds = idleMs / 1000
    this.burst = Math.max(0, this.burst - 0.01)
    const presence = this.visible && this.focused ? 1 : this.visible ? 0.35 : 0.1
    const idleFactor = idleSeconds < 8 ? 1 : idleSeconds < 60 ? 0.45 : idleSeconds < 180 ? 0.15 : 0.05
    const targetBusy = Math.min(1, this.burst * 0.7 + idleFactor * 0.5) * presence
    this.busy += (targetBusy - this.busy) * 0.06

    return {
      busy: this.busy,
      idleSeconds,
      focused: this.focused,
      visible: this.visible,
    }
  }
}
