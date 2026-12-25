import type { SpotifyDevice, SpotifyLink, SpotifyPlaylist } from './spotify'

type Tab = 'playlists' | 'devices' | 'recent'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const DEVICE_ICON: Record<string, string> = {
  Computer: '<rect x="3" y="4.5" width="18" height="12" rx="1.6"/><path d="M8 20h8M12 16.5V20"/>',
  Smartphone: '<rect x="7.5" y="3" width="9" height="18" rx="2"/><path d="M11 18h2"/>',
  Speaker: '<rect x="6" y="3" width="12" height="18" rx="2"/><circle cx="12" cy="14.5" r="3"/><circle cx="12" cy="7.5" r="1"/>',
  TV: '<rect x="3" y="5" width="18" height="12" rx="1.6"/><path d="M9 20h6"/>',
}

/** Play something else, or somewhere else: playlists, devices and recent tracks from your Spotify. */
export class LibraryPicker {
  private el: HTMLElement
  private link: SpotifyLink
  private tab: Tab = 'playlists'
  private playlists: SpotifyPlaylist[] | null = null
  private devices: SpotifyDevice[] | null = null
  private loading = false
  private loadedAt = 0
  onNeedConnect: (() => void) | null = null

  constructor(el: HTMLElement, link: SpotifyLink) {
    this.el = el
    this.link = link
    el.addEventListener('click', (e) => void this.click(e))
    document.addEventListener('pointerdown', (e) => {
      if (this.el.hidden) return
      const t = e.target as HTMLElement
      if (!this.el.contains(t) && !t.closest('[data-act="library"]')) this.close()
    })
  }

  get isOpen() {
    return !this.el.hidden
  }

  toggle() {
    if (this.isOpen) this.close()
    else void this.open()
  }

  close() {
    this.el.hidden = true
  }

  async open(tab: Tab = this.tab) {
    this.tab = tab
    this.el.hidden = false
    this.render()
    if (!this.link.connected) return
    if (Date.now() - this.loadedAt < 20000 && this.playlists && this.devices) return
    this.loading = true
    this.render()
    const [p, d] = await Promise.all([this.link.playlists(), this.link.devices()])
    this.playlists = p ?? this.playlists
    this.devices = d ?? this.devices
    this.loadedAt = Date.now()
    this.loading = false
    if (this.isOpen) this.render()
  }

  private async click(e: MouseEvent) {
    const t = e.target as HTMLElement
    const tab = t.closest<HTMLElement>('[data-tab]')?.dataset.tab as Tab | undefined
    if (tab) {
      this.tab = tab
      if (tab === 'devices') {
        this.devices = (await this.link.devices()) ?? this.devices
      }
      this.render()
      return
    }
    if (t.closest('[data-close]')) {
      this.close()
      return
    }
    if (t.closest('[data-connect]')) {
      this.close()
      this.onNeedConnect?.()
      return
    }
    const row = t.closest<HTMLElement>('[data-kind]')
    if (!row) return
    const { kind, id } = row.dataset
    let ok = false
    if (kind === 'playlist') ok = await this.link.play({ context: id })
    else if (kind === 'liked') ok = await this.link.playLiked()
    else if (kind === 'track') ok = await this.link.play({ uris: [`spotify:track:${id}`] })
    else if (kind === 'device' && id) {
      ok = await this.link.transfer(id)
      if (ok) {
        this.devices = (await this.link.devices()) ?? this.devices
        this.render()
        return
      }
    }
    if (ok) this.close()
  }

  private render() {
    const tabs = (['playlists', 'devices', 'recent'] as const)
      .map(
        (k) =>
          `<button type="button" data-tab="${k}" class="${this.tab === k ? 'on' : ''}">${k === 'playlists' ? 'Playlists' : k === 'devices' ? 'Devices' : 'Recent'}</button>`,
      )
      .join('')
    let body = ''
    if (!this.link.connected) {
      body = `<div class="pk-empty">Connect Spotify to browse your playlists and switch devices.<button type="button" data-connect>Open settings</button></div>`
    } else if (this.loading) {
      body = '<div class="pk-empty">Loading…</div>'
    } else if (this.tab === 'playlists') {
      const rows = (this.playlists ?? [])
        .map(
          (p) =>
            `<li data-kind="playlist" data-id="${esc(p.uri)}">${cover(p.artUrl)}<div><b>${esc(p.name)}</b><span>${p.count != null ? `${p.count} songs` : 'Playlist'}</span></div></li>`,
        )
        .join('')
      body = `<ul><li data-kind="liked" class="liked"><span class="pk-cover heart"><svg viewBox="0 0 24 24"><path d="M12 20.5s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.8a4.3 4.3 0 0 1 7.5 2.7c0 5.4-7.5 10-7.5 10z"/></svg></span><div><b>Liked Songs</b><span>Your latest 50 saved</span></div></li>${rows}</ul>`
    } else if (this.tab === 'devices') {
      const list = this.devices ?? []
      body = list.length
        ? `<ul>${list
            .map(
              (d) =>
                `<li data-kind="device" data-id="${esc(d.id)}" class="${d.active ? 'active' : ''}"><span class="pk-cover dev"><svg viewBox="0 0 24 24">${DEVICE_ICON[d.type] ?? DEVICE_ICON.Computer}</svg></span><div><b>${esc(d.name)}</b><span>${d.active ? 'Playing here' : d.type}${d.volume != null ? ` · ${d.volume}%` : ''}</span></div></li>`,
            )
            .join('')}</ul>`
        : '<div class="pk-empty">No devices found. Open Spotify on your phone, computer or speaker.</div>'
    } else {
      const rec = this.link.state.recent
      body = rec.length
        ? `<ul>${rec
            .map(
              (r) =>
                `<li data-kind="track" data-id="${esc(r.id)}">${cover(r.artUrl)}<div><b>${esc(r.title)}</b><span>${esc(r.artist)}</span></div></li>`,
            )
            .join('')}</ul>`
        : '<div class="pk-empty">Nothing played recently.</div>'
    }
    this.el.innerHTML = `
      <header><div class="pk-tabs">${tabs}</div><button type="button" class="pk-x" data-close aria-label="Close">×</button></header>
      <div class="pk-body">${body}</div>`
  }
}

function cover(url: string | null) {
  return url
    ? `<img class="pk-cover" src="${esc(url)}" alt="" loading="lazy" />`
    : '<span class="pk-cover blank"></span>'
}
