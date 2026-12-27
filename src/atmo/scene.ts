import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { AtmoSignals, MusicState, MusicTrack, QualityMode, TaskItem, ViewName, WeatherSnapshot } from './types'
import { coverImage, demoMusic, lyricIndex, progressNow, type SpotifyAction } from './spotify'
import { LOOK, dressSurface, paintMaterial } from './surfaces'
import { WindowOutside } from './outside'
import { moonState } from './moon'

export type Hotspot = 'lamp' | 'window' | 'plant' | 'cat'

/**
 * Doorway view of the Blender bedroom.
 * The forecast drives the photorealistic coastal ocean & sky vista outside the window
 * and spills matching sun, golden-hour, overcast, rain, or moonlight into the room.
 */
export class AtmoScene {
  private canvas: HTMLCanvasElement
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private controls: OrbitControls
  private raycaster = new THREE.Raycaster()
  private pointer = new THREE.Vector2()
  private motionScale = 1
  private lampOn = true
  private room: THREE.Object3D | null = null
  private hotspots: THREE.Object3D[] = []
  private lampLight: THREE.PointLight
  private hemi: THREE.HemisphereLight
  private sun: THREE.DirectionalLight
  private moon: THREE.SpotLight
  private ambient: THREE.AmbientLight
  private windowLight: THREE.SpotLight
  private quality: QualityMode = 'hd'
  private lastSunY = NaN
  private phoneCanvas: HTMLCanvasElement | null = null
  private phoneTex: THREE.CanvasTexture | null = null
  private phoneStamp = ''
  private watchCanvas: HTMLCanvasElement | null = null
  private watchTex: THREE.CanvasTexture | null = null
  private watchStamp = ''
  private desktopKeyL = ''
  private desktopKeyR = ''
  private tasksKey = 0
  private screens: THREE.Mesh[] = []
  private deckMeshes: THREE.Mesh[] = []
  private views: Partial<Record<ViewName, { pos: THREE.Vector3; target: THREE.Vector3 }>> = {}
  private viewName: ViewName = 'room'
  private viewAnim: {
    t: number
    fromPos: THREE.Vector3
    fromTarget: THREE.Vector3
    toPos: THREE.Vector3
    toTarget: THREE.Vector3
  } | null = null
  private spotifyScreen: THREE.Mesh | null = null
  private musicGlow: THREE.PointLight
  private glowColor = new THREE.Color('#ffffff')
  private glowTarget = new THREE.Color()
  private glowPlaced = false
  private isReady = false
  /** Download progress of the room model, 0 to 1. */
  onProgress: ((ratio: number) => void) | null = null
  /** Fires once the room is dressed and the first frame can be drawn. */
  onReady: (() => void) | null = null
  onFail: (() => void) | null = null
  private sunHome = new THREE.Vector3(2.2, 4, 1.5)
  private roomHeight = 2
  private outside: WindowOutside | null = null
  private moonKey = ''
  private moonDir = new THREE.Vector3(0.1, 0.14, 1).normalize()
  private moonLight = new THREE.Vector3(0, 0, 1)
  private moonFraction = 1
  private moonUp = 1

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      stencil: true,
      powerPreference: 'high-performance',
    })
    this.applyPixelRatio()
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 0.96
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.shadowMap.autoUpdate = false

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.05, 80)
    this.scene.background = new THREE.Color('#8eb6d4')
    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.085).texture
    pmrem.dispose()

    this.hemi = new THREE.HemisphereLight('#c5d7e8', '#6d5a48', 0.55)
    this.sun = new THREE.DirectionalLight('#fff0d4', 0.8)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(4096, 4096)
    this.sun.shadow.bias = -0.00025
    this.sun.shadow.normalBias = 0.006
    this.sun.shadow.radius = 0.65
    const shadow = this.sun.shadow.camera
    shadow.near = 0.25
    shadow.far = 7.5
    shadow.left = -1.75
    shadow.right = 1.75
    shadow.top = 1.75
    shadow.bottom = -1.75

    this.moon = new THREE.SpotLight('#c5d6f5', 0, 10, Math.PI / 2.15, 0.82, 1.1)
    this.ambient = new THREE.AmbientLight('#d5e2ef', 0.16)
    this.scene.add(this.hemi, this.sun, this.sun.target, this.moon, this.moon.target, this.ambient)

    // Wide, soft directional skylight pouring inward through the window opening.
    this.windowLight = new THREE.SpotLight('#dfe9f2', 0, 7.5, Math.PI * 0.46, 0.92, 1.05)
    this.windowLight.castShadow = false
    this.scene.add(this.windowLight, this.windowLight.target)

    this.lampLight = new THREE.PointLight('#ffc48a', 0, 2.2, 2)
    this.lampLight.castShadow = false
    this.scene.add(this.lampLight)

    this.musicGlow = new THREE.PointLight('#ffffff', 0, 1.8, 2)
    this.musicGlow.castShadow = false
    // Stays visible at zero intensity: toggling a light changes the light count and recompiles every shader.
    this.musicGlow.visible = true
    this.scene.add(this.musicGlow)

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.06
    this.controls.enablePan = false
    this.controls.autoRotate = false
    this.controls.minPolarAngle = 0.4
    this.controls.maxPolarAngle = 1.5

    this.resize()
    window.addEventListener('resize', () => this.resize())
  }

  /** Starts loading the room. Call after `onProgress`, `onReady` and `onFail` are set. */
  start() {
    this.loadRoom()
  }

  setMotion(scale: number) {
    this.motionScale = Math.max(0.2, Math.min(2, scale))
    this.controls.autoRotateSpeed = 0
  }

  setQuality(quality: QualityMode) {
    this.quality = quality
    this.applyPixelRatio()
    this.resize()
  }

  private applyPixelRatio() {
    const dpr = window.devicePixelRatio || 1
    if (this.quality === 'standard') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.25))
    } else if (this.quality === 'ultra') {
      this.renderer.setPixelRatio(Math.min(Math.max(dpr * 1.5, 2), 2.25))
    } else {
      // HD Crisp: 1.4x internal supersampling on 1x monitors (~60 FPS on iGPU), up to 2x on HiDPI displays.
      this.renderer.setPixelRatio(Math.min(Math.max(dpr, 1.4), 2))
    }
  }

  /** The to-do list shown on the right monitor. */
  setTasks(tasks: TaskItem[], version: number) {
    deskTasks = tasks
    this.tasksKey = version
  }

  setLampOn(on: boolean) {
    this.lampOn = on
    this.applyLamp()
  }

  getLampOn() {
    return this.lampOn
  }

  hitTest(clientX: number, clientY: number): Hotspot | null {
    if (!this.hotspots.length) return null
    const rect = this.canvas.getBoundingClientRect()
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hits = this.raycaster.intersectObjects(this.hotspots, false)
    const name = (hits[0]?.object.name ?? '').toLowerCase()
    if (!name) return null
    if (/lamp|bulb/.test(name)) return 'lamp'
    if (/plant|pot|leaf/.test(name)) return 'plant'
    if (/cat/.test(name)) return 'cat'
    return 'window'
  }

  setHover(spot: Hotspot | null, control = false) {
    this.canvas.style.cursor = spot || control ? 'pointer' : 'grab'
  }

  /** Spotify player control under the pointer on the desk monitor, if any. */
  spotifyControlAt(clientX: number, clientY: number): { id: SpotifyAction; frac: number } | null {
    const mesh = this.spotifyScreen
    if (!mesh) return null
    const rect = this.canvas.getBoundingClientRect()
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const uv = this.raycaster.intersectObject(mesh, false)[0]?.uv
    if (!uv) return null
    // The desktop canvas is painted rotated 180° into a flipY texture.
    return spotifyHitAt((1 - uv.x) * 1920, uv.y * 1080)
  }

  /** Soft album-coloured spill from the monitors while music plays. */
  private updateMusicGlow(music: MusicState, enabled: boolean, night: number, dt: number) {
    if (!this.glowPlaced && this.spotifyScreen) {
      const box = new THREE.Box3().setFromObject(this.spotifyScreen)
      const c = box.getCenter(new THREE.Vector3())
      const toCam = this.camera.position.clone().sub(c).setY(0).normalize()
      this.musicGlow.position.copy(c).addScaledVector(toCam, 0.32).setX(0.5)
      this.glowPlaced = true
    }
    const on = enabled && music.isPlaying && !!music.track
    const target = on ? 0.18 + night * 0.55 : 0
    const k = 1 - Math.exp(-dt * 2.5)
    this.glowColor.lerp(this.glowTarget.set(music.palette?.vivid ?? '#9fb4ff'), k)
    this.musicGlow.color.copy(this.glowColor)
    this.musicGlow.intensity += (target - this.musicGlow.intensity) * k
  }

  interact(spot: Hotspot) {
    if (spot === 'lamp') {
      this.lampOn = !this.lampOn
      this.applyLamp()
      return { lampOn: this.lampOn }
    }
    return null
  }

  render(signals: AtmoSignals, dt: number) {
    const { weather, hour } = signals
    const dayness = dayFactor(hour, weather.isDay)
    const cloud = Math.min(1, weather.cloudCover / 100)
    const wet = isWet(weather.weatherCode, weather.precipitation)
    const night = 1 - dayness
    const gloom = Math.min(1, cloud * 0.75 + (wet ? 0.4 : 0))
    const gold = goldenFactor(hour) * (1 - gloom * 0.7)

    const daySky = mix('#8ec4ea', '#6e8798', gloom)
    const nightSky = mix('#101a38', '#171d2a', wet ? 0.65 : cloud * 0.45)
    const sky = daySky.clone().lerp(nightSky, night).lerp(mix('#e07a42', '#a86a52', gloom), gold * 0.82)
    const ground = mix('#8a7058', '#3a4558', night * 0.7).lerp(mix('#c48452', '#8a5c40', gloom * 0.35), gold * 0.75)
    const hemiSky = daySky
      .clone()
      .lerp(new THREE.Color('#6a94c2'), gloom * 0.75)
      .lerp(mix('#5d86c8', '#1c2c48', wet ? 0.6 : 0.25), night)
      .lerp(mix('#ffc48a', '#d09a72', gloom), gold)

    this.hemi.color.copy(hemiSky)
    this.hemi.groundColor.copy(ground)
    this.hemi.intensity = 0.16 + dayness * 0.2 * (1 - gloom * 0.45) + night * 0.34 + gold * 0.1

    this.sun.color.copy(mix('#e7f0f8', '#8eabca', Math.max(night * 0.35, gloom * 0.85))).lerp(mix('#ff9a3c', '#e0a060', gloom), gold)
    this.sun.intensity = Math.max(
      dayness * (wet ? 0.1 : 0.38) * (1 - cloud * 0.55),
      gold * (wet ? 0.35 : 1.1),
    )
    this.sun.position.y = this.sunHome.y - gold * this.roomHeight * 0.48

    this.moon.color.copy(mix('#d5e2ff', '#9aadc4', wet ? 0.45 : cloud * 0.25))
    this.moon.intensity = night * (1 - gold) * (wet ? 4.5 : 8.5) * (1 - cloud * 0.15)

    this.ambient.color.copy(mix('#f4efe4', '#6d7c96', night)).lerp(new THREE.Color('#ffd2a4'), gold * 0.65)
    this.ambient.intensity = 0.08 + dayness * 0.1 + night * (this.lampOn ? 0.06 : 0.14)

    this.scene.background = sky.clone().lerp(new THREE.Color('#0d1218'), night * 0.35 * (1 - gold))
    this.renderer.toneMappingExposure = 0.7 + dayness * 0.08 + gold * 0.06

    if (LOOK === 'real') {
      this.hemi.intensity = 0.12 + dayness * 0.16 * (1 - gloom * 0.4) + night * 0.22 + gold * 0.08
      this.ambient.intensity = 0.04 + dayness * 0.05 + night * (this.lampOn ? 0.04 : 0.08)
      this.sun.intensity *= 3.4
      this.scene.environmentIntensity = 0.08 + dayness * 0.14 * (1 - gloom * 0.4) + gold * 0.05
      this.windowLight.color.copy(hemiSky).lerp(new THREE.Color('#ffffff'), 0.35 * (1 - night))
      this.windowLight.intensity = dayness * (3.6 - gloom * 1.6) + gold * 1.8 + night * 0.28
      this.renderer.toneMappingExposure = 0.92
    } else {
      this.windowLight.intensity = 0
    }

    this.lampLight.intensity = this.lampOn ? 0.22 + night * 1.05 * (1 - gold * 0.4) : 0
    this.sun.visible = this.sun.intensity > 0.002
    this.moon.visible = this.moon.intensity > 0.005
    this.windowLight.visible = this.windowLight.intensity > 0.005
    this.lampLight.visible = this.lampLight.intensity > 0.005

    if (this.isReady && Math.abs(this.sun.position.y - this.lastSunY) > 0.004) {
      this.lastSunY = this.sun.position.y
      this.sun.shadow.needsUpdate = true
      this.renderer.shadowMap.needsUpdate = true
    }

    const music = signals.music
    this.paintPhone(signals.now, music)
    this.paintWatch(signals.now, music)
    if (desktopLeft && desktopRight) {
      // Repaint (and re-upload the 2K texture) only when something visible changed:
      // the progress clock once a second, a new lyric line, or any player state change.
      const lineNow = signals.showLyrics && music.lyrics ? lyricIndex(music.lyrics, progressNow(music, signals.now) + 250) : -2
      const tick = music.isPlaying ? Math.floor(signals.now / 1000) : 0
      const leftKey = `${music.source}|${music.version}|${tick}|${lineNow}|${signals.showLyrics}|${music.track?.id}`
      if (leftKey !== this.desktopKeyL) {
        this.desktopKeyL = leftKey
        paintDesktop('left', signals.now, signals.weather, music, signals.showLyrics)
      }
      const rightKey = `${Math.floor(signals.now / 60000)}|${music.topTracks.length}|${music.topTracks[0]?.id}|${weather.fetchedAt}|${this.tasksKey}`
      if (rightKey !== this.desktopKeyR) {
        this.desktopKeyR = rightKey
        paintDesktop('right', signals.now, signals.weather, music, signals.showLyrics)
      }
    }
    this.updateMusicGlow(music, signals.albumGlow, night, dt)
    this.updateMoon(signals)
    this.moon.intensity *= 0.25 + 0.75 * this.moonFraction * this.moonUp

    this.outside?.update({
      moonDir: this.moonDir,
      moonLight: this.moonLight,
      moonFraction: this.moonFraction,
      moonUp: this.moonUp,
      hour,
      dayness,
      night,
      gold,
      gloom,
      cloud,
      wet,
      windKph: weather.windSpeed,
      precipitation: weather.precipitation,
      timeSec: performance.now() * 0.001 * this.motionScale,
    })

    this.stepView(dt)
    this.controls.update()
    if (this.isReady) this.renderer.render(this.scene, this.camera)
  }

  get ready() {
    return this.isReady
  }

  get view(): ViewName {
    return this.viewName
  }

  /** Glides the camera to a preset view: the whole room, the desk with both monitors, or the window. */
  setView(name: ViewName) {
    const to = this.views[name]
    if (!to || !this.isReady) return
    this.viewName = name
    this.viewAnim = {
      t: 0,
      fromPos: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      toPos: to.pos.clone(),
      toTarget: to.target.clone(),
    }
    // Free the orbit limits while travelling; they lock again around the new view on arrival.
    const c = this.controls
    c.minDistance = 0
    c.maxDistance = Infinity
    c.minAzimuthAngle = -Infinity
    c.maxAzimuthAngle = Infinity
    c.minPolarAngle = 0
    c.maxPolarAngle = Math.PI
  }

  cycleView(): ViewName {
    const order: ViewName[] = ['room', 'desk', 'window']
    const next = order[(order.indexOf(this.viewName) + 1) % order.length]!
    this.setView(next)
    return next
  }

  private stepView(dt: number) {
    const a = this.viewAnim
    if (!a) return
    a.t = Math.min(1, a.t + dt / 1.4)
    const e = a.t < 0.5 ? 4 * a.t ** 3 : 1 - (-2 * a.t + 2) ** 3 / 2
    this.camera.position.lerpVectors(a.fromPos, a.toPos, e)
    this.controls.target.lerpVectors(a.fromTarget, a.toTarget, e)
    if (a.t >= 1) {
      this.viewAnim = null
      this.camera.position.copy(a.toPos)
      this.controls.target.copy(a.toTarget)
      this.controls.update()
      this.lockOrbit()
    }
  }

  /** Keeps the camera in a gentle parallax range around wherever it currently looks. */
  private lockOrbit() {
    const c = this.controls
    const dist = c.getDistance()
    c.minDistance = dist * 0.86
    c.maxDistance = dist * 1.06
    const az = c.getAzimuthalAngle()
    const pol = c.getPolarAngle()
    c.minAzimuthAngle = az - 0.1
    c.maxAzimuthAngle = az + 0.1
    c.minPolarAngle = Math.max(0.05, pol - 0.06)
    c.maxPolarAngle = pol + 0.05
  }

  /** Works out the three preset views from where the monitors and window actually are. */
  private buildViews(root: THREE.Object3D) {
    root.updateMatrixWorld(true)
    const home = { pos: this.camera.position.clone(), target: this.controls.target.clone() }
    this.views.room = home
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)
    const fit = (box: THREE.Box3, pad: number) => {
      const s = box.getSize(new THREE.Vector3())
      return Math.max((s.y / 2) * pad / half, (s.x / 2) * pad / (half * this.camera.aspect))
    }

    if (this.screens.length) {
      const box = new THREE.Box3()
      for (const m of this.screens) box.expandByObject(m)
      const c = box.getCenter(new THREE.Vector3())
      const size = box.getSize(new THREE.Vector3())
      // Aim a little below the screens so the keyboard and deck stay in frame.
      const target = c.clone().setY(c.y - size.y * 0.7)
      const dir = home.pos.clone().sub(c).setY(0).normalize()
      const d = Math.max(fit(box, 1.62), 0.9)
      this.views.desk = { target, pos: target.clone().addScaledVector(dir, d).setY(c.y + size.y * 0.15) }
    }

    const glass = root.getObjectByName('Window')
    if (glass) {
      const box = new THREE.Box3().setFromObject(glass)
      const c = box.getCenter(new THREE.Vector3())
      const dir = home.pos.clone().sub(c).setY(0).normalize()
      const d = Math.max(fit(box, 1.0), 0.8)
      this.views.window = { target: c, pos: c.clone().addScaledVector(dir, d).setY(c.y - 0.05) }
    }

    const deck = root.getObjectByName('StreamDeck')
    this.deckMeshes = []
    deck?.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) this.deckMeshes.push(o as THREE.Mesh)
    })
  }

  /** Which of the Stream Deck's 15 keys (row by row) is under the pointer, if any. */
  deckKeyAt(clientX: number, clientY: number): number | null {
    if (!this.deckMeshes.length) return null
    const rect = this.canvas.getBoundingClientRect()
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hits = this.raycaster.intersectObjects(this.deckMeshes, false)
    const matName = (h: THREE.Intersection) => {
      const mat = (h.object as THREE.Mesh).material
      const m = Array.isArray(mat) ? mat[h.face?.materialIndex ?? 0] : mat
      return m?.name ?? ''
    }
    const first = hits[0]
    if (!first || !/streamdeckscreen|deckkeylens/i.test(matName(first))) return null
    const screen = hits.find((h) => /streamdeckscreen/i.test(matName(h)))
    const uv = screen?.uv
    if (!uv) return null
    const col = Math.min(4, Math.max(0, Math.floor(uv.x * 5)))
    const row = Math.min(2, Math.max(0, Math.floor(uv.y * 3)))
    return row * 5 + col
  }

  /** Dev aid: renders one frame and returns it as a JPEG data URL. */
  debugShot(): string {
    this.renderer.render(this.scene, this.camera)
    return this.canvas.toDataURL('image/jpeg', 0.82)
  }

  /**
   * Real moon for the current place and time. The window faces north, so east sits on the right;
   * the compass bearing is squeezed into the pane the same way the sun's path is.
   */
  private updateMoon(signals: AtmoSignals) {
    const at = new Date(signals.now)
    at.setHours(Math.floor(signals.hour), Math.round((signals.hour % 1) * 60), 0, 0)
    const key = `${at.getTime()}|${signals.latitude.toFixed(2)}|${signals.longitude.toFixed(2)}`
    if (key === this.moonKey) return
    this.moonKey = key

    const m = moonState(at, signals.latitude, signals.longitude)
    const rel = Math.atan2(Math.sin(m.bearing), Math.cos(m.bearing))
    const x = Math.max(-1, Math.min(1, rel / (Math.PI / 2))) * 0.26
    const y = 0.03 + 0.24 * Math.max(0, Math.min(1, m.altitude / (Math.PI / 3)))
    this.moonDir.set(x, y, 1).normalize()
    this.moonUp = THREE.MathUtils.smoothstep(m.altitude, -0.03, 0.04)
    this.moonFraction = m.fraction

    const s = Math.sin(m.phaseAngle)
    this.moonLight.set(-Math.sin(m.limbAngle) * s, Math.cos(m.limbAngle) * s, Math.cos(m.phaseAngle)).normalize()
  }

  private watchTexture() {
    if (this.watchTex) return this.watchTex
    const canvas = document.createElement('canvas')
    canvas.width = 416
    canvas.height = 506
    this.watchCanvas = canvas
    this.watchTex = new THREE.CanvasTexture(canvas)
    this.watchTex.flipY = true
    this.watchTex.colorSpace = THREE.SRGBColorSpace
    this.watchTex.anisotropy = this.renderer.capabilities.getMaxAnisotropy()
    this.paintWatch(Date.now())
    return this.watchTex
  }

  /** Apple Watch "Modular Compact"-style face: date, large digital time, and activity rings. */
  private paintWatch(now: number, music: MusicState | null = null) {
    const date = new Date(now)
    const playing = music?.isPlaying && music.track ? music.track : null
    const stamp = `${date.getHours()}:${date.getMinutes()}|${playing?.id ?? ''}`
    if (stamp === this.watchStamp || !this.watchCanvas || !this.watchTex) return
    this.watchStamp = stamp
    const ctx = this.watchCanvas.getContext('2d')
    if (!ctx) return
    const W = this.watchCanvas.width
    const H = this.watchCanvas.height

    ctx.save()
    // The dial UV runs mirrored left-to-right when seen from above, so draw through a mirror.
    ctx.translate(W, 0)
    ctx.scale(-1, 1)
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, W, H)

    const font = '-apple-system, BlinkMacSystemFont, "SF Pro Rounded", "Segoe UI", system-ui, sans-serif'
    const day = date.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase()
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'
    ctx.fillStyle = '#ff453a'
    ctx.font = `700 34px ${font}`
    ctx.fillText(`${day} ${date.getDate()}`, 52, 110)

    const twelve = date.getHours() % 12 || 12
    const minute = String(date.getMinutes()).padStart(2, '0')
    ctx.fillStyle = '#ffffff'
    ctx.font = `600 132px ${font}`
    ctx.textAlign = 'center'
    ctx.fillText(`${twelve}:${minute}`, W / 2, 268)

    // Move / exercise / stand rings.
    const ringC = { x: 112, y: 382 }
    const rings: Array<[string, number]> = [
      ['#fa114f', 0.72],
      ['#92e82a', 0.48],
      ['#1eeaef', 0.83],
    ]
    rings.forEach(([col, frac], i) => {
      const r = 50 - i * 15
      ctx.lineWidth = 12
      ctx.lineCap = 'round'
      ctx.strokeStyle = col + '40'
      ctx.beginPath()
      ctx.arc(ringC.x, ringC.y, r, 0, Math.PI * 2)
      ctx.stroke()
      ctx.strokeStyle = col
      ctx.beginPath()
      ctx.arc(ringC.x, ringC.y, r, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2)
      ctx.stroke()
    })
    ctx.textAlign = 'left'
    if (playing) {
      // Now Playing complication.
      ctx.fillStyle = SPOTIFY_GREEN
      ctx.font = `700 24px ${font}`
      ctx.fillText('♪ NOW PLAYING', 186, 352)
      ctx.fillStyle = '#ffffff'
      ctx.font = `600 30px ${font}`
      ctx.fillText(ellipsize(ctx, playing.title, W - 214), 186, 390)
      ctx.fillStyle = '#9a9aa0'
      ctx.font = `500 24px ${font}`
      ctx.fillText(ellipsize(ctx, playing.artist, W - 214), 186, 422)
    } else {
      ctx.fillStyle = '#fa114f'
      ctx.font = `600 30px ${font}`
      ctx.fillText('412/570', 190, 370)
      ctx.fillStyle = '#9a9aa0'
      ctx.font = `500 26px ${font}`
      ctx.fillText('KCAL', 190, 404)
    }
    ctx.restore()
    this.watchTex.needsUpdate = true
  }

  private phoneTexture() {
    if (this.phoneTex) return this.phoneTex
    const canvas = document.createElement('canvas')
    canvas.width = 780
    canvas.height = 1688
    this.phoneCanvas = canvas
    this.phoneTex = new THREE.CanvasTexture(canvas)
    this.phoneTex.flipY = true
    this.phoneTex.colorSpace = THREE.SRGBColorSpace
    this.phoneTex.anisotropy = this.renderer.capabilities.getMaxAnisotropy()
    this.paintPhone(new Date())
    return this.phoneTex
  }

  private paintPhone(now: Date | number, music: MusicState | null = null) {
    const date = now instanceof Date ? now : new Date(now)
    const track = music?.track ?? null
    const pos = music && track ? progressNow(music, date.getTime()) : 0
    const stamp = `${date.getHours()}:${date.getMinutes()}|${track?.id ?? ''}|${music?.isPlaying}|${music?.version}|${Math.floor(pos / 8000)}`
    if (stamp === this.phoneStamp || !this.phoneCanvas || !this.phoneTex) return
    this.phoneStamp = stamp
    const canvas = this.phoneCanvas
    const tex = this.phoneTex
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.save()
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    ctx.translate(195, 422)
    ctx.rotate(Math.PI)
    ctx.translate(-195, -422)

    ctx.drawImage(getPhoneWallpaper(), 0, 0, 390, 844)

    // Subtle top & bottom vignette so iOS lock-screen typography reads with crisp optical depth
    const vig = ctx.createLinearGradient(0, 0, 0, 844)
    vig.addColorStop(0, 'rgba(6, 10, 22, 0.28)')
    vig.addColorStop(0.38, 'rgba(6, 10, 22, 0.04)')
    vig.addColorStop(0.74, 'rgba(8, 8, 16, 0.08)')
    vig.addColorStop(1, 'rgba(5, 6, 12, 0.42)')
    ctx.fillStyle = vig
    ctx.fillRect(0, 0, 390, 844)

    // Dynamic Island pill
    ctx.fillStyle = '#050609'
    roundRect(ctx, 136, 20, 118, 34, 17)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.08)'
    ctx.lineWidth = 1
    roundRect(ctx, 136, 20, 118, 34, 17)
    ctx.stroke()

    // iOS top-right status icons (cellular signal bars, Wi-Fi arc, battery)
    ctx.fillStyle = 'rgba(255,255,255,0.92)'
    for (let b = 0; b < 4; b++) {
      const bh = 4.5 + b * 2.4
      roundRect(ctx, 286 + b * 4.5, 41 - bh, 3, bh, 1)
      ctx.fill()
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.92)'
    ctx.lineWidth = 1.8
    ctx.lineCap = 'round'
    for (const r of [3.5, 7, 10.5]) {
      ctx.beginPath()
      ctx.arc(316, 40.5, r, -Math.PI * 0.76, -Math.PI * 0.24)
      ctx.stroke()
    }
    ctx.lineWidth = 1.3
    ctx.strokeStyle = 'rgba(255,255,255,0.65)'
    roundRect(ctx, 332, 30.5, 23, 11.5, 3.2)
    ctx.stroke()
    ctx.fillStyle = 'rgba(255,255,255,0.92)'
    roundRect(ctx, 334, 32.5, 17, 7.5, 1.8)
    ctx.fill()
    roundRect(ctx, 356.5, 34, 1.8, 4.5, 0.9)
    ctx.fill()

    // Centered iOS 18 Lock Screen Date & bold rounded Clock
    const rawH = date.getHours()
    const twelve = rawH % 12 || 12
    const minute = String(date.getMinutes()).padStart(2, '0')
    const dateLine = date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })

    ctx.save()
    ctx.textAlign = 'center'
    ctx.shadowColor = 'rgba(8, 12, 26, 0.36)'
    ctx.shadowBlur = 14
    ctx.shadowOffsetY = 3
    ctx.fillStyle = 'rgba(245, 248, 255, 0.86)'
    ctx.font = '600 20px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif'
    ctx.fillText(dateLine, 195, 134)

    const clkGrad = ctx.createLinearGradient(0, 148, 0, 262)
    clkGrad.addColorStop(0, 'rgba(255, 255, 255, 0.96)')
    clkGrad.addColorStop(1, 'rgba(232, 238, 255, 0.82)')
    ctx.fillStyle = clkGrad
    ctx.font = '700 106px ui-rounded, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif'
    ctx.fillText(`${twelve}:${minute}`, 195, 236)
    ctx.restore()

    if (music && track) this.drawPhoneNowPlaying(ctx, music, track, pos)

    // Frosted-glass bottom Flashlight & Camera quick-action buttons
    for (const [bx, kind] of [[66, 'torch'], [324, 'cam']] as const) {
      const by = 766
      ctx.fillStyle = 'rgba(20, 24, 36, 0.44)'
      ctx.beginPath()
      ctx.arc(bx, by, 24, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
      ctx.lineWidth = 1.2
      ctx.stroke()

      ctx.fillStyle = 'rgba(255, 255, 255, 0.90)'
      if (kind === 'torch') {
        roundRect(ctx, bx - 3.2, by - 4, 6.4, 13, 2)
        ctx.fill()
        ctx.beginPath()
        ctx.moveTo(bx - 5.5, by - 9.5)
        ctx.lineTo(bx + 5.5, by - 9.5)
        ctx.lineTo(bx + 3.4, by - 4.5)
        ctx.lineTo(bx - 3.4, by - 4.5)
        ctx.closePath()
        ctx.fill()
      } else {
        roundRect(ctx, bx - 9.5, by - 6, 19, 13.5, 3.2)
        ctx.fill()
        roundRect(ctx, bx - 4.5, by - 8.5, 9, 3.5, 1.5)
        ctx.fill()
        ctx.fillStyle = 'rgba(20, 24, 36, 0.85)'
        ctx.beginPath()
        ctx.arc(bx, by + 1, 4.2, 0, Math.PI * 2)
        ctx.fill()
      }
    }

    // Bottom iOS Home Indicator pill
    ctx.fillStyle = 'rgba(255,255,255,0.78)'
    roundRect(ctx, 128, 822, 134, 5, 2.5)
    ctx.fill()
    ctx.restore()
    tex.needsUpdate = true
  }

  /** iOS lock-screen media player for the current Spotify track (390x844 point space). */
  private drawPhoneNowPlaying(ctx: CanvasRenderingContext2D, music: MusicState, track: MusicTrack, pos: number) {
    const x = 16
    const y = 532
    const w = 358
    const h = 160
    ctx.save()
    ctx.fillStyle = 'rgba(28, 30, 42, 0.52)'
    roundRect(ctx, x, y, w, h, 26)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,0.12)'
    ctx.lineWidth = 1
    roundRect(ctx, x, y, w, h, 26)
    ctx.stroke()

    drawArt(ctx, track, x + 16, y + 16, 52, 9)
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'
    ctx.fillStyle = '#ffffff'
    ctx.font = `600 16px ${UI_FONT}`
    ctx.fillText(ellipsize(ctx, track.title, w - 130), x + 80, y + 38)
    ctx.fillStyle = 'rgba(255,255,255,0.62)'
    ctx.font = `500 14px ${UI_FONT}`
    ctx.fillText(ellipsize(ctx, track.artist, w - 130), x + 80, y + 58)

    // Spotify badge
    const gx = x + w - 30
    const gy = y + 34
    ctx.fillStyle = SPOTIFY_GREEN
    ctx.beginPath()
    ctx.arc(gx, gy, 11, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#000000'
    ctx.lineCap = 'round'
    ;[
      [5.6, 2.0, -3.4],
      [4.6, 1.7, 0.2],
      [3.6, 1.4, 3.6],
    ].forEach(([half, width, dy]) => {
      ctx.lineWidth = width
      ctx.beginPath()
      ctx.moveTo(gx - half, gy + dy)
      ctx.quadraticCurveTo(gx, gy + dy - 2.4, gx + half, gy + dy + 1)
      ctx.stroke()
    })

    const frac = pos / Math.max(1, track.durationMs)
    const bx = x + 18
    const bw = w - 36
    ctx.fillStyle = 'rgba(255,255,255,0.25)'
    roundRect(ctx, bx, y + 86, bw, 5, 2.5)
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.9)'
    roundRect(ctx, bx, y + 86, Math.max(5, bw * frac), 5, 2.5)
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.55)'
    ctx.font = `500 11px ${UI_FONT}`
    ctx.fillText(fmtTime(pos), bx, y + 106)
    ctx.textAlign = 'right'
    ctx.fillText(`-${fmtTime(track.durationMs - pos)}`, bx + bw, y + 106)

    const cx = x + w / 2
    const cy = y + 134
    ctx.fillStyle = '#ffffff'
    if (music.isPlaying) {
      roundRect(ctx, cx - 9, cy - 11, 6, 22, 2)
      ctx.fill()
      roundRect(ctx, cx + 3, cy - 11, 6, 22, 2)
      ctx.fill()
    } else {
      ctx.beginPath()
      ctx.moveTo(cx - 8, cy - 12)
      ctx.lineTo(cx + 12, cy)
      ctx.lineTo(cx - 8, cy + 12)
      ctx.closePath()
      ctx.fill()
    }
    for (const dir of [-1, 1]) {
      const ax = cx + dir * 74
      for (const off of [0, 12]) {
        ctx.beginPath()
        ctx.moveTo(ax - dir * 10 + dir * off, cy - 9)
        ctx.lineTo(ax + dir * 2 + dir * off, cy)
        ctx.lineTo(ax - dir * 10 + dir * off, cy + 9)
        ctx.closePath()
        ctx.fill()
      }
    }
    ctx.restore()
  }

  private resize() {
    const w = window.innerWidth
    const h = window.innerHeight
    this.camera.aspect = w / Math.max(1, h)
    this.camera.updateProjectionMatrix()
    this.applyPixelRatio()
    this.renderer.setSize(w, h, false)
    this.canvas.style.width = `${w}px`
    this.canvas.style.height = `${h}px`
  }

  private loadRoom() {
    const loader = new GLTFLoader()
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy()
    loader.load(
      '/models/room.glb?v=room80',
      (gltf) => {
        const root = gltf.scene
        this.hotspots = []
        root.traverse((obj) => {
          const mesh = obj as THREE.Mesh
          if (!mesh.isMesh) return
          if (/^(lamp|bulb|lampclamp|pot|plant|cat|window|curtain\d)$/i.test(mesh.name)) {
            this.hotspots.push(mesh)
          }
          const bulk = new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3())
          mesh.castShadow =
            !/^sky$|^window$|glass|^range|downlight|^bulb$|lens|wiring|cable/i.test(mesh.name) &&
            bulk.x * bulk.y * bulk.z > 0.00015
          mesh.receiveShadow = !/sky|window|glass|^range|downlight|^bulb$/i.test(mesh.name)
          dressSurface(mesh, maxAniso)
          if (!/sky|window|glass|^range/i.test(mesh.name)) {
            const rawMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
            const mats = rawMats.map((mat) => {
              if (!(mat && 'name' in mat && 'map' in mat)) return mat
              const lit = mat as THREE.MeshStandardMaterial
              if (/streamdeckscreen/i.test(mat.name)) {
                const tex = streamDeckTexture(maxAniso)
                lit.map = tex
                lit.emissiveMap = tex
                lit.emissive = new THREE.Color('#ffffff')
                lit.emissiveIntensity = 0.92
                lit.color.set('#05070b')
                return lit
              } else if (/deckkeylens/i.test(mat.name)) {
                return new THREE.MeshPhysicalMaterial({
                  name: mat.name,
                  color: new THREE.Color('#f4f9ff'),
                  transparent: true,
                  opacity: 0.34,
                  depthWrite: false,
                  roughness: 0.12,
                  metalness: 0.04,
                  ior: 1.52,
                  reflectivity: 1.0,
                  clearcoat: 0.85,
                  clearcoatRoughness: 0.1,
                  envMapIntensity: 1.1,
                })
              } else if (/kzresin/i.test(mat.name)) {
                lit.transparent = true
                lit.opacity = 0.52
                lit.depthWrite = false
                lit.roughness = 0.14
                lit.metalness = 0.08
                lit.envMapIntensity = 0.9
                return lit
              } else if (/kztip|kzhook/i.test(mat.name)) {
                lit.transparent = true
                lit.depthWrite = false
                lit.envMapIntensity = 0.85
                return lit
              } else if (/^art[23]$/i.test(mat.name)) {
                lit.map = /2$/.test(mat.name) ? botanicalArtTexture(maxAniso) : horizonArtTexture(maxAniso)
                lit.color.set('#ffffff')
                return lit
              } else if (/^art$/i.test(mat.name)) {
                lit.map = artTexture(maxAniso)
                lit.color.set('#ffffff')
                return lit
              } else if (/screen/i.test(mat.name)) {
                const side = /^MonitorR/.test(mesh.name) || mesh.parent?.name === 'MonitorR' ? 'left' : 'right'
                const tex = desktopTexture(side, maxAniso)
                if (side === 'left') this.spotifyScreen = mesh
                if (!this.screens.includes(mesh)) this.screens.push(mesh)
                const screen = lit.clone()
                screen.map = tex
                screen.emissiveMap = tex
                screen.emissive = new THREE.Color('#ffffff')
                screen.emissiveIntensity = 0.68
                screen.roughness = 0.16
                screen.color.set('#ffffff')
                return screen
              } else if (/^watchface$/i.test(mat.name)) {
                const tex = this.watchTexture()
                lit.map = tex
                lit.emissiveMap = tex
                lit.emissive = new THREE.Color('#ffffff')
                lit.emissiveIntensity = 0.9
                lit.color.set('#ffffff')
                lit.roughness = 0.12
                return lit
              } else if (/phoneglass/i.test(mat.name)) {
                const tex = this.phoneTexture()
                lit.map = tex
                lit.emissiveMap = tex
                lit.emissive = new THREE.Color('#ffffff')
                lit.emissiveIntensity = 0.82
                lit.color.set('#ffffff')
                return lit
              }
              return lit
            })
            const painted = mats.map((mat) => paintMaterial(mat))
            mesh.material = painted.length === 1 ? painted[0] : painted
          }
          if (mesh.name === 'Window') {
            const mat = mesh.material
            if (mat && !Array.isArray(mat) && 'opacity' in mat) {
              const std = mat as THREE.MeshStandardMaterial
              std.transparent = true
              std.opacity = 0.05
              std.depthWrite = false
              std.roughness = 0.08
              std.envMapIntensity = 0.18
              std.color.set('#dceaf5')
            }
          }
        })

        root.updateMatrixWorld(true)
        const box = new THREE.Box3()
        root.traverse((obj) => {
          const mesh = obj as THREE.Mesh
          if (!mesh.isMesh || /^Range/.test(mesh.name)) return
          box.expandByObject(mesh)
        })
        const size = box.getSize(new THREE.Vector3())
        const center = box.getCenter(new THREE.Vector3())
        root.position.sub(center)
        root.position.y += size.y / 2
        this.scene.add(root)
        this.room = root

        this.camera.fov = 54
        this.camera.updateProjectionMatrix()
        this.camera.position.set(size.x * 0.16, size.y * 0.52, -size.z * 0.38)
        this.controls.target.set(size.x * 0.1, size.y * 0.5, size.z * 0.28)
        this.controls.update()
        const dist = this.controls.getDistance()
        this.controls.minDistance = dist * 0.86
        this.controls.maxDistance = dist * 1.06
        const az = this.controls.getAzimuthalAngle()
        const pol = this.controls.getPolarAngle()
        this.controls.minAzimuthAngle = az - 0.1
        this.controls.maxAzimuthAngle = az + 0.1
        this.controls.minPolarAngle = pol - 0.06
        this.controls.maxPolarAngle = pol + 0.05
        this.buildViews(root)

        const sky = root.getObjectByName('Sky')
        if (sky) {
          const at = new THREE.Box3().setFromObject(sky).getCenter(new THREE.Vector3())
          const outward = new THREE.Vector3(0, 0, 1)
          sky.visible = false

          this.outside = new WindowOutside(at, outward)
          this.outside.vistaMesh.renderOrder = 2
          this.outside.rainMesh.renderOrder = 3
          this.scene.add(this.outside.group)

          this.clipThroughWindow(root.getObjectByName('Window'), [this.outside.vistaMesh, this.outside.rainMesh])
          this.sun.position.set(at.x + size.x * 0.25, at.y + size.y * 0.7, at.z)
          this.sunHome.copy(this.sun.position)
          this.roomHeight = size.y
          this.sun.target.position.set(-size.x * 0.15, size.y * 0.25, 0)
          this.moon.position.set(at.x + size.x * 0.05, at.y, at.z)
          this.moon.target.position.set(-size.x * 0.2, size.y * 0.22, -size.z * 0.08)
        }
        const pane = root.getObjectByName('Window')
        if (pane) {
          const glassAt = new THREE.Box3().setFromObject(pane).getCenter(new THREE.Vector3())
          this.windowLight.position.set(glassAt.x, glassAt.y + 0.14, glassAt.z + 0.55)
          this.windowLight.target.position.set(-size.x * 0.08, size.y * 0.26, -size.z * 0.2)
        }

        const lamp = root.getObjectByName('Lamp')
        if (lamp) {
          lamp.getWorldPosition(this.lampLight.position)
          this.lampLight.position.y -= size.y * 0.03
        }
        this.applyLamp()
        this.lastSunY = NaN
        this.sun.shadow.needsUpdate = true
        this.renderer.shadowMap.needsUpdate = true
        this.isReady = true
        this.onReady?.()
      },
      (ev) => {
        if (ev.total > 0) this.onProgress?.(Math.min(1, ev.loaded / ev.total))
      },
      (err) => {
        console.error('Room model failed to load', err)
        this.onFail?.()
      },
    )
  }

  /** Exterior ocean, sky, and glass raindrops only draw through the window panes, never beside the walls. */
  private clipThroughWindow(windowMesh: THREE.Object3D | undefined, targets: THREE.Object3D[]) {
    const glass = windowMesh as THREE.Mesh | undefined
    if (!glass?.isMesh) return
    const mask = new THREE.Mesh(
      glass.geometry,
      new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: false,
        side: THREE.DoubleSide,
        stencilWrite: true,
        stencilRef: 1,
        stencilFunc: THREE.AlwaysStencilFunc,
        stencilZPass: THREE.ReplaceStencilOp,
      }),
    )
    mask.name = 'WindowMask'
    mask.renderOrder = 1
    mask.raycast = () => {}
    glass.add(mask)
    for (const target of targets) {
      target.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (!mesh.isMesh) return
        if (!mesh.renderOrder) mesh.renderOrder = 2
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const mat of mats) {
          mat.stencilWrite = true
          mat.stencilRef = 1
          mat.stencilFunc = THREE.EqualStencilFunc
          mat.stencilFail = THREE.KeepStencilOp
          mat.stencilZFail = THREE.KeepStencilOp
          mat.stencilZPass = THREE.KeepStencilOp
        }
      })
    }
  }

  private applyLamp() {
    if (!this.room) return
    this.room.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh) return
      const shade = /^lamp$/i.test(mesh.name)
      const bulb = /^bulb$/i.test(mesh.name)
      if (!shade && !bulb) return
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const mat of mats) {
        if (mat && 'emissive' in mat) {
          const std = mat as THREE.MeshStandardMaterial
          std.emissive = new THREE.Color(this.lampOn ? '#ffd2a4' : '#1a140e')
          std.emissiveIntensity = this.lampOn ? (bulb ? 0.7 : 0.16) : 0
        }
      }
    })
  }
}

/** Low sun after sunrise and again in the hour before dark. */
function goldenFactor(hour: number) {
  const morning = Math.exp(-(((hour - 6.3) / 0.9) ** 2))
  const evening = Math.exp(-(((hour - 19) / 0.95) ** 2))
  return Math.max(morning, evening)
}

function dayFactor(hour: number, isDay: boolean): number {
  let d: number
  if (hour < 5) d = 0
  else if (hour < 7.5) d = (hour - 5) / 2.5
  else if (hour < 17) d = 1
  else if (hour < 20.5) d = 1 - (hour - 17) / 3.5
  else d = 0
  return Math.max(0, Math.min(1, d * 0.85 + (isDay ? 0.15 : 0)))
}

function isWet(code: number, precipitation: number) {
  if (precipitation > 0.05) return true
  return (code >= 51 && code <= 82) || code >= 95
}

let desktopLeft: THREE.CanvasTexture | null = null
let desktopRight: THREE.CanvasTexture | null = null
let desktopPano: HTMLCanvasElement | null = null
let phoneBg: HTMLCanvasElement | null = null
let streamDeckAtlas: THREE.CanvasTexture | null = null
let artPrint: THREE.CanvasTexture | null = null

/** A quiet mid-century abstract: sun, arch, and horizon in clay, sage, and ink on warm paper. */
function artTexture(anisotropy: number) {
  if (artPrint) return artPrint
  const canvas = document.createElement('canvas')
  canvas.width = 960
  canvas.height = 1200
  const ctx = canvas.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(canvas)
  ctx.scale(2, 2)
  ctx.fillStyle = '#efe6d6'
  ctx.fillRect(0, 0, 480, 600)
  ctx.fillStyle = '#c9a27a'
  ctx.fillRect(0, 380, 480, 220)
  ctx.fillStyle = '#b5643f'
  ctx.beginPath()
  ctx.moveTo(90, 520)
  ctx.lineTo(90, 300)
  ctx.arc(200, 300, 110, Math.PI, 0)
  ctx.lineTo(310, 520)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#8c9a84'
  ctx.beginPath()
  ctx.arc(330, 190, 78, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#e9b866'
  ctx.beginPath()
  ctx.arc(330, 190, 30, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#2d2a26'
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.moveTo(40, 380)
  ctx.bezierCurveTo(160, 350, 300, 410, 440, 372)
  ctx.stroke()
  ctx.fillStyle = '#2d2a26'
  ctx.fillRect(360, 430, 14, 120)
  artPrint = new THREE.CanvasTexture(canvas)
  artPrint.flipY = false
  artPrint.colorSpace = THREE.SRGBColorSpace
  artPrint.anisotropy = anisotropy
  return artPrint
}

let artBotanical: THREE.CanvasTexture | null = null
let artHorizon: THREE.CanvasTexture | null = null

function finishArt(canvas: HTMLCanvasElement, anisotropy: number) {
  const tex = new THREE.CanvasTexture(canvas)
  tex.flipY = false
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = anisotropy
  return tex
}

/** Pressed-botanical line print: one eucalyptus-style sprig in sage on warm paper. */
function botanicalArtTexture(anisotropy: number) {
  if (artBotanical) return artBotanical
  const canvas = document.createElement('canvas')
  canvas.width = 960
  canvas.height = 1200
  const ctx = canvas.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(canvas)
  ctx.scale(2, 2)
  ctx.fillStyle = '#f1ebdf'
  ctx.fillRect(0, 0, 480, 600)
  // Soft paper wash behind the stem.
  const wash = ctx.createRadialGradient(240, 300, 20, 240, 300, 330)
  wash.addColorStop(0, 'rgba(214,200,170,0.40)')
  wash.addColorStop(1, 'rgba(214,200,170,0)')
  ctx.fillStyle = wash
  ctx.fillRect(0, 0, 480, 600)

  const stem = (t: number) => ({ x: 240 + Math.sin(t * 2.6) * 34 - t * 14, y: 540 - t * 470 })
  ctx.strokeStyle = '#4f5a46'
  ctx.lineWidth = 3.2
  ctx.lineCap = 'round'
  ctx.beginPath()
  for (let i = 0; i <= 40; i++) {
    const p = stem(i / 40)
    if (i === 0) ctx.moveTo(p.x, p.y)
    else ctx.lineTo(p.x, p.y)
  }
  ctx.stroke()

  const greens = ['#7d8f73', '#8fa085', '#6d8066', '#9aab90']
  for (let k = 0; k < 15; k++) {
    const t = 0.10 + (k / 15) * 0.86
    const p = stem(t)
    for (const side of [-1, 1]) {
      if (k === 14 && side === 1) continue
      const len = (46 - t * 20) * (0.8 + 0.2 * Math.sin(k * 1.7 + side))
      const ang = side * (0.95 - t * 0.35) - Math.PI / 2 + Math.sin(k) * 0.12
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(ang)
      ctx.fillStyle = greens[(k + (side > 0 ? 1 : 0)) % greens.length]
      ctx.beginPath()
      ctx.ellipse(len * 0.5, 0, len * 0.5, len * 0.27, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = 'rgba(48,62,44,0.55)'
      ctx.lineWidth = 1.1
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(len, 0)
      ctx.stroke()
      ctx.restore()
    }
  }
  artBotanical = finishArt(canvas, anisotropy)
  return artBotanical
}

/** Minimal sunset-over-sea print: a low sun and layered tonal bands. */
function horizonArtTexture(anisotropy: number) {
  if (artHorizon) return artHorizon
  const canvas = document.createElement('canvas')
  canvas.width = 960
  canvas.height = 1200
  const ctx = canvas.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(canvas)
  ctx.scale(2, 2)
  const sky = ctx.createLinearGradient(0, 0, 0, 380)
  sky.addColorStop(0, '#e9d3c0')
  sky.addColorStop(1, '#f0c9a6')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, 480, 600)
  ctx.fillStyle = '#d9694a'
  ctx.beginPath()
  ctx.arc(240, 330, 92, 0, Math.PI * 2)
  ctx.fill()
  const bands: Array<[number, string]> = [
    [350, '#c3866a'],
    [395, '#8e6a64'],
    [445, '#52505e'],
    [505, '#2f3445'],
  ]
  for (const [y, col] of bands) {
    ctx.fillStyle = col
    ctx.fillRect(0, y, 480, 600 - y)
  }
  // Warm glint path under the sun.
  ctx.fillStyle = 'rgba(244,196,150,0.55)'
  for (let i = 0; i < 6; i++) {
    const w = 120 - i * 16
    ctx.fillRect(240 - w / 2, 358 + i * 24, w, 4)
  }
  artHorizon = finishArt(canvas, anisotropy)
  return artHorizon
}

function valNoise2(x: number, y: number) {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)
  const h = (px: number, py: number) => {
    const s = Math.sin(px * 127.1 + py * 311.7) * 43758.5453
    return s - Math.floor(s)
  }
  const a = h(ix, iy)
  const b = h(ix + 1, iy)
  const c = h(ix, iy + 1)
  const d = h(ix + 1, iy + 1)
  return a + (b - a) * ux + (c - a + (a - b - c + d) * ux) * uy
}

function fbm2(x: number, y: number, octaves = 4) {
  let v = 0
  let amp = 0.5
  for (let i = 0; i < octaves; i++) {
    v += amp * valNoise2(x, y)
    const nx = x * 1.62 - y * 1.21 + 13.7
    const ny = x * 1.21 + y * 1.62 + 29.3
    x = nx
    y = ny
    amp *= 0.5
  }
  return v
}

function mix3(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  const k = Math.max(0, Math.min(1, t))
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
}

function smoothstepJS(e0: number, e1: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/** Photorealistic iOS 18 Pro twilight desert-dunes & luminous aurora-silk lock-screen wallpaper. */
function getPhoneWallpaper() {
  if (phoneBg) return phoneBg
  const W = 260
  const H = 564
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')
  if (!ctx) return c
  const img = ctx.createImageData(W, H)
  const d = img.data

  for (let py = 0; py < H; py++) {
    const v = py / (H - 1)
    for (let px = 0; px < W; px++) {
      const u = px / (W - 1)

      // Deep sapphire-indigo twilight sky warming to rose-amber above sculpted wind dunes
      let col = mix3([12, 22, 48], [38, 44, 82], smoothstepJS(0.0, 0.38, v))
      col = mix3(col, [118, 78, 108], smoothstepJS(0.28, 0.56, v))
      col = mix3(col, [224, 138, 96], smoothstepJS(0.46, 0.68, v))

      // Soft luminous aurora / high-altitude twilight silk ribbon sweeping diagonally
      const ribbon1 = Math.exp(-Math.pow((v - (0.30 + 0.12 * Math.sin(u * 4.2 + 0.6) - u * 0.08)) / 0.095, 2))
      const ribbon2 = Math.exp(-Math.pow((v - (0.44 + 0.08 * Math.cos(u * 3.4 - 0.5) + u * 0.06)) / 0.075, 2))
      col = mix3(col, [92, 168, 214], ribbon1 * 0.34 * (0.5 + 0.5 * u))
      col = mix3(col, [246, 178, 132], ribbon2 * 0.38 * (1 - u * 0.35))

      // Sun-kissed horizon bloom on the lower-right sky
      const glowD = Math.hypot((u - 0.72) * 1.1, (v - 0.57) * 1.4)
      col = mix3(col, [255, 206, 156], Math.exp(-glowD * glowD * 5.2) * 0.55)

      // Three layered wind-sculpted twilight dunes with crisp sunlit/shadowed S-crests
      const duneBack = 0.565 - 0.055 * Math.sin(u * 3.6 - 0.4) - 0.018 * fbm2(u * 4.5, 1.2, 3)
      if (v > duneBack) {
        const crestDist = (v - duneBack) / 0.22
        const slope = Math.cos(u * 3.6 - 0.4)
        const shade = smoothstepJS(-0.6, 0.7, slope)
        const litDune = mix3([62, 46, 72], [186, 118, 94], shade)
        col = mix3(litDune, [34, 28, 48], Math.min(1, crestDist * 0.85))
      }

      const ridgeCurve = 0.635 + 0.065 * Math.cos(u * 3.1 + 0.55) - 0.022 * Math.sin(u * 6.4)
      if (v > ridgeCurve) {
        // S-curved dune spine splitting warm amber sunlit sand from cool velvet-indigo shadow
        const spineU = 0.54 + 0.18 * Math.sin((v - 0.62) * 7.5)
        const sunSide = smoothstepJS(-0.018, 0.018, u - spineU)
        const ripple = 0.94 + 0.06 * Math.sin((u * 26 + v * 48) + fbm2(u * 8, v * 8, 2) * 2.5)
        const warmFace: [number, number, number] = [196 * ripple, 122 * ripple, 92 * ripple]
        const coolFace: [number, number, number] = [28, 26, 46]
        const duneMid = mix3(coolFace, warmFace, sunSide * Math.exp(-(v - ridgeCurve) * 2.4))
        col = mix3(col, duneMid, smoothstepJS(ridgeCurve - 0.004, ridgeCurve + 0.004, v))
      }

      const duneFore = 0.765 - 0.048 * Math.sin(u * 2.7 + 0.2)
      if (v > duneFore) {
        const foreLit = mix3([18, 18, 34], [58, 42, 62], smoothstepJS(0.2, 0.9, u) * Math.exp(-(v - duneFore) * 5))
        col = mix3(col, foreLit, smoothstepJS(duneFore - 0.004, duneFore + 0.004, v))
      }

      const idx = (py * W + px) * 4
      d[idx] = Math.round(Math.max(0, Math.min(255, col[0])))
      d[idx + 1] = Math.round(Math.max(0, Math.min(255, col[1])))
      d[idx + 2] = Math.round(Math.max(0, Math.min(255, col[2])))
      d[idx + 3] = 255
    }
  }

  ctx.putImageData(img, 0, 0)
  phoneBg = c
  return c
}

/** Seamless dual-monitor panoramic alpine twilight lake photograph (Yosemite / Dolomites style). */
function getDesktopPanorama() {
  if (desktopPano) return desktopPano
  const W = 1280
  const H = 360
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')
  if (!ctx) return c
  const img = ctx.createImageData(W, H)
  const d = img.data

  const horizonY = 0.685
  // Precompute 3 mountain range profiles across W so both sky & lake reflection sample them cleanly!
  const farH = new Float32Array(W)
  const midH = new Float32Array(W)
  const nearH = new Float32Array(W)
  const farSlope = new Float32Array(W)
  const midSlope = new Float32Array(W)

  for (let px = 0; px < W; px++) {
    const u = px / (W - 1)
    // Far high-alpine Dolomite/Sierra peaks spanning across both monitors
    const envFar = 0.14 + 0.15 * Math.exp(-Math.pow((u - 0.30) / 0.22, 2)) + 0.17 * Math.exp(-Math.pow((u - 0.72) / 0.20, 2))
    const cragFar = (1 - Math.abs(valNoise2(u * 9.5, 2.4) * 2 - 1)) * 0.075 + (fbm2(u * 22.0, 5.1, 4) - 0.5) * 0.048
    farH[px] = envFar + cragFar

    // Mid granite & subalpine ridge
    const envMid = 0.07 + 0.12 * Math.exp(-Math.pow((u - 0.16) / 0.18, 2)) + 0.11 * Math.exp(-Math.pow((u - 0.54) / 0.19, 2)) + 0.13 * Math.exp(-Math.pow((u - 0.88) / 0.17, 2))
    midH[px] = envMid + (fbm2(u * 18.0, 11.3, 4) - 0.5) * 0.042

    // Near dark pine-forested lakeshore headlands framing left & right
    const leftWood = smoothstepJS(0.42, 0.02, u) * 0.085
    const rightWood = smoothstepJS(0.56, 0.98, u) * 0.092
    const pinejag = valNoise2(u * 140.0, 3.7) * 0.010
    nearH[px] = Math.max(leftWood, rightWood) + 0.012 + pinejag * (smoothstepJS(0.45, 0.15, u) + smoothstepJS(0.52, 0.82, u))
  }
  for (let px = 0; px < W; px++) {
    const l = Math.max(0, px - 4)
    const r = Math.min(W - 1, px + 4)
    farSlope[px] = (farH[l] - farH[r]) * 26
    midSlope[px] = (midH[l] - midH[r]) * 26
  }

  const evalMountainAt = (px: number, u: number, elevAboveLake: number): [number, number, number] | null => {
    let col: [number, number, number] | null = null

    if (elevAboveLake < farH[px]) {
      const rel = elevAboveLake / Math.max(0.01, farH[px])
      const spur = fbm2(u * 36.0 + elevAboveLake * 14.0, elevAboveLake * 26.0, 3) - fbm2(u * 36.0 + 0.08 + elevAboveLake * 14.0, elevAboveLake * 26.0, 3)
      const lit = Math.max(0, Math.min(1, 0.52 + farSlope[px] * 0.9 + spur * 2.4))
      const snow = smoothstepJS(0.56, 0.84, rel + (fbm2(u * 48, elevAboveLake * 48, 2) - 0.5) * 0.22)
      const shadowRock: [number, number, number] = [66, 80, 112]
      const sunlitRock: [number, number, number] = [212, 162, 142]
      const sunlitSnow: [number, number, number] = [252, 224, 206]
      const shadowSnow: [number, number, number] = [132, 150, 184]
      const rock = mix3(shadowRock, sunlitRock, lit)
      const snw = mix3(shadowSnow, sunlitSnow, lit)
      const raw = mix3(rock, snw, snow)
      // Valley mist near base + aerial perspective
      const baseMist = Math.exp(-rel * 3.2) * 0.52 + 0.26
      col = mix3(raw, [196, 174, 182], baseMist)
    }

    if (elevAboveLake < midH[px]) {
      const rel = elevAboveLake / Math.max(0.01, midH[px])
      const spur = fbm2(u * 44.0 - elevAboveLake * 12.0, elevAboveLake * 32.0 + 7.0, 3) - fbm2(u * 44.0 + 0.07 - elevAboveLake * 12.0, elevAboveLake * 32.0 + 7.0, 3)
      const lit = Math.max(0, Math.min(1, 0.45 + midSlope[px] * 0.85 + spur * 2.2))
      const shadowMid: [number, number, number] = [40, 54, 78]
      const sunlitMid: [number, number, number] = [132, 112, 112]
      const raw = mix3(shadowMid, sunlitMid, lit * smoothstepJS(0.15, 0.95, rel))
      col = mix3(raw, [158, 146, 162], Math.exp(-rel * 3.8) * 0.44 + 0.14)
    }

    if (elevAboveLake < nearH[px]) {
      const canopy = fbm2(u * 95.0, elevAboveLake * 120.0, 3)
      col = mix3([18, 28, 38], [36, 52, 60], canopy * 0.65)
    }
    return col
  }

  const evalSkyAt = (u: number, skyElev: number): [number, number, number] => {
    const y = Math.max(0, Math.min(1, skyElev / horizonY))
    let sky = mix3([22, 38, 68], [58, 84, 126], smoothstepJS(0.0, 0.48, 1 - y))
    sky = mix3(sky, [154, 136, 158], smoothstepJS(0.38, 0.78, 1 - y))
    sky = mix3(sky, [238, 178, 142], smoothstepJS(0.68, 1.0, 1 - y))

    // Warm golden alpenglow centered slightly right of middle behind the saddle
    const sunD = Math.hypot((u - 0.52) * 1.35, y * 1.9)
    sky = mix3(sky, [255, 216, 172], Math.exp(-sunD * sunD * 6.5) * 0.62)

    // Soft illuminated high-altitude clouds
    if (y > 0.03) {
      const cu = (u - 0.5) / (y + 0.22) * 1.4
      const cv = 1.0 / (y + 0.22) * 0.8
      const cld = fbm2(cu * 2.2 + 4.1, cv * 2.2 + 1.8, 4)
      const mask = smoothstepJS(0.48, 0.76, cld) * smoothstepJS(0.02, 0.22, y) * smoothstepJS(0.95, 0.25, y)
      const cldLit = smoothstepJS(0.45, 0.75, fbm2(cu * 2.2 + 4.25, cv * 2.2 + 1.9, 3))
      const cldCol = mix3([92, 98, 128], [252, 206, 178], cldLit * 0.8 + (1 - y) * 0.2)
      sky = mix3(sky, cldCol, mask * 0.68)
    }
    return sky
  }

  for (let py = 0; py < H; py++) {
    const v = py / (H - 1)
    for (let px = 0; px < W; px++) {
      const u = px / (W - 1)
      let col: [number, number, number]

      if (v <= horizonY) {
        const elev = horizonY - v
        const mnt = evalMountainAt(px, u, elev)
        col = mnt ?? evalSkyAt(u, elev)
      } else {
        // Mirror-calm alpine lake reflection with subtle wind ripples & shoreline darkening
        const depthV = (v - horizonY) / (1 - horizonY)
        const ripple = (valNoise2(u * 65.0, Math.pow(depthV, 0.45) * 95.0) - 0.5) * 0.018 * (0.3 + depthV)
        const ru = Math.max(0, Math.min(1, u + ripple))
        const rpx = Math.max(0, Math.min(W - 1, Math.round(ru * (W - 1))))
        const reflElev = (v - horizonY) * 0.92 + Math.abs(ripple) * 0.35
        const reflMnt = evalMountainAt(rpx, ru, reflElev)
        const reflCol = reflMnt ?? evalSkyAt(ru, reflElev)

        const fresnel = 0.38 + 0.54 * Math.pow(1 - depthV, 1.8)
        const deepLake: [number, number, number] = [20, 36, 54]
        col = mix3(deepLake, reflCol, fresnel)

        // Fine horizontal water sheen lines near shore
        const shimmer = valNoise2(u * 90.0, depthV * 140.0)
        if (shimmer > 0.74) {
          col = mix3(col, [244, 198, 166], (shimmer - 0.74) * 0.55 * (1 - depthV * 0.6))
        }
        // Subtle misty waterline glow right at the lakeshore
        col = mix3([188, 176, 186], col, smoothstepJS(0.0, 0.035, depthV))
      }

      const idx = (py * W + px) * 4
      d[idx] = Math.round(Math.max(0, Math.min(255, col[0])))
      d[idx + 1] = Math.round(Math.max(0, Math.min(255, col[1])))
      d[idx + 2] = Math.round(Math.max(0, Math.min(255, col[2])))
      d[idx + 3] = 255
    }
  }

  ctx.putImageData(img, 0, 0)
  desktopPano = c
  return c
}

/**
 * Crisp 1920x1080 dual-monitor macOS Sequoia desktop texture.
 * Note: Monitor UVs mirror X (+X is screen-left) and glTF flips V while CanvasTexture.flipY=true,
 * so rotating 180° (identical to paintPhone) places (0,0) cleanly at screen top-left!
 */
function desktopTexture(side: 'left' | 'right', anisotropy: number) {
  if (side === 'left' && desktopLeft) return desktopLeft
  if (side === 'right' && desktopRight) return desktopRight

  const canvas = document.createElement('canvas')
  canvas.width = 1920
  canvas.height = 1080
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.anisotropy = anisotropy
  if (side === 'left') desktopLeft = tex
  else desktopRight = tex
  paintDesktop(side, Date.now(), null, demoMusic(Date.now()), true)
  return tex
}

/** Repaints one monitor: wallpaper, menu bar clock, and its live widgets (Spotify or day overview). */
function paintDesktop(
  side: 'left' | 'right',
  now: number,
  weather: WeatherSnapshot | null,
  music: MusicState,
  showLyrics: boolean,
) {
  const tex = side === 'left' ? desktopLeft : desktopRight
  if (!tex) return
  const canvas = tex.image as HTMLCanvasElement
  const W = canvas.width
  const H = canvas.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const date = new Date(now)

  ctx.save()
  ctx.translate(W / 2, H / 2)
  ctx.rotate(Math.PI)
  ctx.translate(-W / 2, -H / 2)

  // The left monitor runs Spotify in macOS full screen: no menu bar, no dock, no wallpaper to paint.
  if (side === 'left') {
    drawSpotify(ctx, music, now, showLyrics)
    ctx.restore()
    tex.needsUpdate = true
    return
  }

  // Draw the left or right half of the continuous dual-monitor alpine lake panorama
  const pano = getDesktopPanorama()
  const sx = pano.width / 2
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(pano, sx, 0, pano.width / 2, pano.height, 0, 0, W, H)

  // Authentic translucent macOS Sequoia top Menu Bar
  ctx.fillStyle = 'rgba(18, 24, 36, 0.30)'
  ctx.fillRect(0, 0, W, 32)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.10)'
  ctx.fillRect(0, 31, W, 1)

  const menuAlpha = 0.58
  // Apple menu glyph at left
  ctx.fillStyle = `rgba(255, 255, 255, ${menuAlpha})`
  ctx.beginPath()
  ctx.arc(27, 17.5, 5.2, 0, Math.PI * 2)
  ctx.arc(31.5, 17.5, 5.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(30.5, 10, 2.6, 1.4, -0.55, 0, Math.PI * 2)
  ctx.fill()

  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.font = '700 15px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif'
  ctx.fillText('Finder', 52, 16.5)
  ctx.font = '500 14.5px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif'
  ctx.fillStyle = `rgba(255, 255, 255, ${menuAlpha * 0.88})`
  let mx = 118
  for (const label of ['File', 'Edit', 'View', 'Go', 'Window', 'Help']) {
    ctx.fillText(label, mx, 16.5)
    mx += ctx.measureText(label).width + 24
  }

  // Right status bar items (Wi-Fi, Battery, Control Center, Clock)
  ctx.textAlign = 'right'
  ctx.font = '500 14.5px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif'
  ctx.fillStyle = `rgba(255, 255, 255, ${menuAlpha})`
  const menuClock = `${date.toLocaleDateString('en-US', { weekday: 'short' })} ${date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
  ctx.fillText(menuClock, W - 22, 16.5)

  // Control Center twin toggles
  ctx.strokeStyle = `rgba(255, 255, 255, ${menuAlpha * 0.85})`
  ctx.lineWidth = 1.5
  roundRect(ctx, W - 142, 10, 16, 6, 3)
  ctx.stroke()
  roundRect(ctx, W - 142, 17.5, 16, 6, 3)
  ctx.stroke()

  // Battery pill
  roundRect(ctx, W - 180, 11, 23, 11, 3)
  ctx.stroke()
  ctx.fillStyle = `rgba(255, 255, 255, ${menuAlpha * 0.9})`
  roundRect(ctx, W - 178, 13, 17, 7, 1.5)
  ctx.fill()
  drawDayWidgets(ctx, W, date, weather, music)

  ctx.restore()
  tex.needsUpdate = true
}

const UI_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif'

type HitRect = { id: SpotifyAction; x: number; y: number; w: number; h: number }
let spotifyHits: HitRect[] = []

/** Player control under a point in the Spotify monitor's drawing pixels; `frac` is the x position across the control. */
function spotifyHitAt(x: number, y: number): { id: SpotifyAction; frac: number } | null {
  for (const r of spotifyHits) {
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return { id: r.id, frac: (x - r.x) / r.w }
  }
  return null
}

/** Gradient cover art in the playlist's colours, with soft overlapping orbs. */
function drawCover(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, hue: [string, string, string], r = 8) {
  ctx.save()
  roundRect(ctx, x, y, s, s, r)
  ctx.clip()
  const g = ctx.createLinearGradient(x, y, x + s, y + s)
  g.addColorStop(0, hue[0])
  g.addColorStop(0.55, hue[1])
  g.addColorStop(1, hue[2])
  ctx.fillStyle = g
  ctx.fillRect(x, y, s, s)
  const orb = ctx.createRadialGradient(x + s * 0.68, y + s * 0.34, 0, x + s * 0.68, y + s * 0.34, s * 0.42)
  orb.addColorStop(0, 'rgba(255,255,255,0.55)')
  orb.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = orb
  ctx.fillRect(x, y, s, s)
  ctx.fillStyle = 'rgba(0,0,0,0.22)'
  ctx.beginPath()
  ctx.ellipse(x + s * 0.3, y + s * 0.92, s * 0.55, s * 0.2, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** Real album artwork when it has loaded, otherwise generated cover art. */
function drawArt(ctx: CanvasRenderingContext2D, t: MusicTrack, x: number, y: number, s: number, r = 6) {
  const img = coverImage(t.artUrl)
  if (img) {
    ctx.save()
    roundRect(ctx, x, y, s, s, r)
    ctx.clip()
    ctx.drawImage(img, x, y, s, s)
    ctx.restore()
    return
  }
  drawCover(ctx, x, y, s, t.hue ?? ['#4a4a4f', '#2c2c30', '#18181b'], r)
}

function fmtTime(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  if (ctx.measureText(text).width <= maxW) return text
  let t = text
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1)
  return `${t.trimEnd()}…`
}

/** Word-wraps into at most `maxRows` rows, ellipsizing the last one if text remains. */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxRows: number) {
  const rows: string[] = []
  let row = ''
  const words = text.split(/\s+/)
  for (let i = 0; i < words.length; i++) {
    const next = row ? `${row} ${words[i]}` : words[i]
    if (ctx.measureText(next).width <= maxW || !row) {
      row = next
      continue
    }
    if (rows.length === maxRows - 1) {
      rows.push(ellipsize(ctx, `${row} ${words.slice(i).join(' ')}`, maxW))
      return rows
    }
    rows.push(row)
    row = words[i]
  }
  if (row) rows.push(ellipsize(ctx, row, maxW))
  return rows
}

/** Shrinks the font from `max` toward `min` to fit, then ellipsizes whatever still overflows. */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number, weight: number, max: number, min: number) {
  let size = max
  ctx.font = `${weight} ${size}px ${UI_FONT}`
  while (size > min && ctx.measureText(text).width > maxW) {
    size -= 2
    ctx.font = `${weight} ${size}px ${UI_FONT}`
  }
  return ellipsize(ctx, text, maxW)
}

const SPOTIFY_GREEN = '#1ed760'

function shuffleIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, col: string) {
  ctx.strokeStyle = col
  ctx.fillStyle = col
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  for (const dir of [-1, 1]) {
    ctx.beginPath()
    ctx.moveTo(cx - 10, cy + dir * 6)
    ctx.bezierCurveTo(cx - 2, cy + dir * 6, cx + 1, cy - dir * 6, cx + 8, cy - dir * 6)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(cx + 11, cy - dir * 6)
    ctx.lineTo(cx + 6, cy - dir * 6 - 4)
    ctx.lineTo(cx + 6, cy - dir * 6 + 4)
    ctx.closePath()
    ctx.fill()
  }
}

function repeatIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, col: string, one: boolean) {
  ctx.strokeStyle = col
  ctx.fillStyle = col
  ctx.lineWidth = 2
  roundRect(ctx, cx - 10, cy - 7, 20, 14, 5)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(cx + 3, cy - 11)
  ctx.lineTo(cx + 7, cy - 7)
  ctx.lineTo(cx + 3, cy - 3)
  ctx.closePath()
  ctx.fill()
  if (one) {
    // Repeat-one: a "1" set inside the loop.
    ctx.fillStyle = col
    ctx.font = `800 12px ${UI_FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('1', cx, cy + 0.5)
    ctx.textAlign = 'left'
  }
}

/** Spotify's "add to Liked Songs" control: outlined plus, or a filled green check once liked. */
function likeIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, liked: boolean) {
  ctx.lineWidth = 2
  if (liked) {
    ctx.fillStyle = SPOTIFY_GREEN
    ctx.beginPath()
    ctx.arc(cx, cy, 10, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#000000'
    ctx.beginPath()
    ctx.moveTo(cx - 4.5, cy)
    ctx.lineTo(cx - 1, cy + 3.5)
    ctx.lineTo(cx + 5, cy - 3.5)
    ctx.stroke()
    return
  }
  ctx.strokeStyle = '#b3b3b3'
  ctx.beginPath()
  ctx.arc(cx, cy, 10, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(cx - 4.5, cy)
  ctx.lineTo(cx + 4.5, cy)
  ctx.moveTo(cx, cy - 4.5)
  ctx.lineTo(cx, cy + 4.5)
  ctx.stroke()
}

/** Spotify-style lyrics card: past lines faded, the sung line white, upcoming lines dark. */
function drawLyrics(ctx: CanvasRenderingContext2D, music: MusicState, pos: number, x: number, y: number, w: number, h: number) {
  const bg = music.palette?.vivid ?? '#5a4a8a'
  ctx.save()
  roundRect(ctx, x, y, w, h, 12)
  ctx.clip()
  ctx.fillStyle = bg
  ctx.fillRect(x, y, w, h)
  const shade = ctx.createLinearGradient(0, y, 0, y + h)
  shade.addColorStop(0, 'rgba(0,0,0,0.05)')
  shade.addColorStop(1, 'rgba(0,0,0,0.30)')
  ctx.fillStyle = shade
  ctx.fillRect(x, y, w, h)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.font = `700 20px ${UI_FONT}`
  ctx.fillText('Lyrics', x + 30, y + 40)

  const lines = music.lyrics
  const pad = 30
  if (lines) {
    const idx = lyricIndex(lines, pos + 250)
    const first = Math.max(0, idx - 1)
    let ly = y + 96
    for (let i = first; i < lines.length && ly < y + h - 14; i++) {
      const current = i === idx
      const size = current ? 36 : 30
      ctx.font = `800 ${size}px ${UI_FONT}`
      ctx.fillStyle = current ? '#ffffff' : i < idx ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.62)'
      for (const row of wrapText(ctx, lines[i].text || '♪', w - pad * 2, 2)) {
        if (ly > y + h - 14) break
        ctx.fillText(row, x + pad, ly)
        ly += size + 8
      }
      ly += current ? 16 : 12
    }
  } else if (music.lyricsPlain) {
    let ly = y + 96
    ctx.font = `800 29px ${UI_FONT}`
    for (const line of music.lyricsPlain) {
      if (ly > y + h - 56) break
      ctx.fillStyle = 'rgba(255,255,255,0.9)'
      ctx.fillText(ellipsize(ctx, line, w - pad * 2), x + pad, ly)
      ly += 46
    }
    ctx.fillStyle = 'rgba(255,255,255,0.6)'
    ctx.font = `600 16px ${UI_FONT}`
    ctx.fillText('These lyrics aren’t synced to the song yet.', x + pad, y + h - 22)
  }
  ctx.restore()
}


/** Maximized Spotify desktop window: library sidebar, now-playing hero, lyrics, queue, and the player bar. */
function drawSpotify(ctx: CanvasRenderingContext2D, music: MusicState, now: number, showLyrics: boolean) {
  const hits: HitRect[] = []
  const track = music.track
  const pos = progressNow(music, now)
  const live = music.source === 'spotify'
  const hasDevice = live && !!music.device
  // macOS full screen: the app owns every pixel of the monitor.
  const x = 0
  const y = 0
  const w = 1920
  const h = 1080

  ctx.save()
  ctx.fillStyle = '#000000'
  ctx.fillRect(x, y, w, h)
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'

  const top = y + 20
  const deviceBar = hasDevice ? 34 : 0
  const playerH = 112
  const bodyH = h - 20 - playerH - deviceBar - 6

  // Sidebar: recently played (live) or the demo library.
  const sbW = 360
  ctx.fillStyle = '#121212'
  roundRect(ctx, x + 10, top, sbW, bodyH, 12)
  ctx.fill()
  ctx.fillStyle = '#b3b3b3'
  ctx.font = `700 21px ${UI_FONT}`
  const hasRecent = live && music.recent.length > 0
  ctx.fillText(hasRecent ? 'Recently played' : 'Your Library', x + 36, top + 38)
  const seen = new Set<string>()
  const library = (hasRecent ? music.recent : [track, ...music.queue]).filter((t): t is MusicTrack => {
    if (!t || seen.has(t.album)) return false
    seen.add(t.album)
    return true
  })
  library.slice(0, Math.floor((bodyH - 80) / 84)).forEach((t, i) => {
    const ry = top + 74 + i * 84
    drawArt(ctx, t, x + 30, ry, 64, 6)
    ctx.fillStyle = track && t.album === track.album ? SPOTIFY_GREEN : '#ffffff'
    ctx.font = `600 19px ${UI_FONT}`
    ctx.fillText(ellipsize(ctx, t.album || t.title, sbW - 120), x + 112, ry + 20)
    ctx.fillStyle = '#a7a7a7'
    ctx.font = `500 16px ${UI_FONT}`
    ctx.fillText(ellipsize(ctx, t.artist, sbW - 120), x + 112, ry + 46)
  })

  const mx = x + sbW + 22
  const mw = w - sbW - 32
  ctx.save()
  roundRect(ctx, mx, top, mw, bodyH, 12)
  ctx.clip()
  const head = ctx.createLinearGradient(0, top, 0, top + bodyH)
  head.addColorStop(0, music.palette?.vivid ?? '#3d3d46')
  head.addColorStop(0.55, '#121212')
  ctx.fillStyle = head
  ctx.fillRect(mx, top, mw, bodyH)

  if (track) {
    const art = 340
    const ax = mx + 48
    const ay = top + 48
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.5)'
    ctx.shadowBlur = 40
    ctx.shadowOffsetY = 14
    drawArt(ctx, track, ax, ay, art, 8)
    ctx.restore()
    hits.push({ id: 'toggle', x: ax, y: ay, w: art, h: art })
    const tx = ax + art + 40
    const tw = mw - art - 130
    ctx.fillStyle = '#ffffff'
    ctx.font = `600 19px ${UI_FONT}`
    ctx.fillText(ellipsize(ctx, music.context ?? (music.isPlaying ? 'Now playing' : 'Paused'), tw), tx, ay + 50)
    ctx.fillText(fitText(ctx, track.title, tw, 800, 104, 48), tx - 3, ay + 142)
    ctx.font = `600 26px ${UI_FONT}`
    ctx.fillStyle = 'rgba(255,255,255,0.88)'
    ctx.fillText(ellipsize(ctx, [track.artist, track.album].filter(Boolean).join(' · '), tw), tx, ay + 226)
    ctx.font = `500 21px ${UI_FONT}`
    ctx.fillStyle = 'rgba(255,255,255,0.62)'
    ctx.fillText(`${fmtTime(track.durationMs)}${live && !music.isPlaying ? ' · Paused' : ''}`, tx, ay + 272)

    const cardY = ay + art + 40
    const cardH = top + bodyH - cardY - 28
    const lyricsOn = showLyrics && (!!music.lyrics || !!music.lyricsPlain)
    const lw = Math.min(900, mw * 0.55)
    const qx = lyricsOn ? mx + 44 + lw + 44 : mx + 44
    const qw = lyricsOn ? mw - lw - 132 : mw - 88
    if (lyricsOn) drawLyrics(ctx, music, pos, mx + 44, cardY, lw, cardH)

    ctx.fillStyle = '#ffffff'
    ctx.font = `700 26px ${UI_FONT}`
    ctx.fillText('Next in queue', qx, cardY + 22)
    const rows = music.queue.slice(0, Math.max(1, Math.floor((cardH - 56) / 72)))
    if (!rows.length) {
      ctx.fillStyle = '#a7a7a7'
      ctx.font = `500 19px ${UI_FONT}`
      ctx.fillText(live ? 'Queue is empty' : '', qx, cardY + 78)
    }
    rows.forEach((t, k) => {
      const ry = cardY + 56 + k * 72
      drawArt(ctx, t, qx, ry, 56, 5)
      ctx.fillStyle = '#ffffff'
      ctx.font = `600 21px ${UI_FONT}`
      ctx.fillText(ellipsize(ctx, t.title, qw - 160), qx + 74, ry + 16)
      ctx.fillStyle = '#a7a7a7'
      ctx.font = `500 17px ${UI_FONT}`
      ctx.fillText(ellipsize(ctx, t.artist, qw - 160), qx + 74, ry + 42)
      ctx.textAlign = 'right'
      ctx.fillText(fmtTime(t.durationMs), qx + qw, ry + 28)
      ctx.textAlign = 'left'
    })
  } else {
    ctx.fillStyle = '#ffffff'
    ctx.font = `800 64px ${UI_FONT}`
    ctx.fillText('Nothing playing', mx + 48, top + 100)
    ctx.fillStyle = '#b3b3b3'
    ctx.font = `500 22px ${UI_FONT}`
    ctx.fillText('Start something on any device and it shows up here.', mx + 50, top + 160)
    ctx.fillStyle = '#ffffff'
    ctx.font = `700 26px ${UI_FONT}`
    ctx.fillText('Jump back in', mx + 48, top + 250)
    music.recent.slice(0, 5).forEach((t, i) => {
      const cx = mx + 48 + i * 262
      drawArt(ctx, t, cx, top + 290, 232, 8)
      ctx.fillStyle = '#ffffff'
      ctx.font = `600 20px ${UI_FONT}`
      ctx.fillText(ellipsize(ctx, t.title, 232), cx, top + 560)
      ctx.fillStyle = '#a7a7a7'
      ctx.font = `500 17px ${UI_FONT}`
      ctx.fillText(ellipsize(ctx, t.artist, 232), cx, top + 590)
    })
  }
  ctx.restore()

  // Player bar
  const py = top + bodyH + 6
  if (track) {
    drawArt(ctx, track, x + 24, py + 16, 80, 6)
    ctx.fillStyle = '#ffffff'
    ctx.font = `600 21px ${UI_FONT}`
    const title = ellipsize(ctx, track.title, 300)
    ctx.fillText(title, x + 122, py + 42)
    ctx.fillStyle = '#a7a7a7'
    ctx.font = `500 17px ${UI_FONT}`
    ctx.fillText(ellipsize(ctx, track.artist, 320), x + 122, py + 72)
    if (live) {
      ctx.font = `600 21px ${UI_FONT}`
      const lx = Math.min(x + 122 + ctx.measureText(title).width + 30, x + 470)
      likeIcon(ctx, lx, py + 42, music.liked)
      hits.push({ id: 'like', x: lx - 20, y: py + 22, w: 40, h: 40 })
    }
  }

  const cx = x + w / 2
  const iconCol = (on: boolean) => (on ? SPOTIFY_GREEN : '#b3b3b3')
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.arc(cx, py + 36, 24, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#000000'
  if (music.isPlaying) {
    ctx.fillRect(cx - 8, py + 25, 5, 22)
    ctx.fillRect(cx + 3, py + 25, 5, 22)
  } else {
    ctx.beginPath()
    ctx.moveTo(cx - 6, py + 24)
    ctx.lineTo(cx + 11, py + 36)
    ctx.lineTo(cx - 6, py + 48)
    ctx.closePath()
    ctx.fill()
  }
  hits.push({ id: 'toggle', x: cx - 28, y: py + 8, w: 56, h: 56 })
  ctx.fillStyle = '#d0d0d0'
  for (const dir of [-1, 1]) {
    const bx = cx + dir * 70
    ctx.beginPath()
    ctx.moveTo(bx - dir * 8, py + 26)
    ctx.lineTo(bx + dir * 8, py + 36)
    ctx.lineTo(bx - dir * 8, py + 46)
    ctx.closePath()
    ctx.fill()
    ctx.fillRect(dir > 0 ? bx + 8 : bx - 11, py + 26, 3, 20)
    hits.push({ id: dir > 0 ? 'next' : 'previous', x: bx - 24, y: py + 12, w: 48, h: 48 })
  }
  for (const [icx, draw] of [
    [cx - 136, () => shuffleIcon(ctx, 0, 0, iconCol(music.shuffle))],
    [cx + 136, () => repeatIcon(ctx, 0, 0, iconCol(music.repeat !== 'off'), music.repeat === 'track')],
  ] as const) {
    ctx.save()
    ctx.translate(icx, py + 36)
    ctx.scale(1.35, 1.35)
    draw()
    ctx.restore()
  }
  hits.push({ id: 'shuffle', x: cx - 160, y: py + 12, w: 48, h: 48 })
  hits.push({ id: 'repeat', x: cx + 112, y: py + 12, w: 48, h: 48 })
  ctx.fillStyle = SPOTIFY_GREEN
  if (music.shuffle) ctx.fillRect(cx - 137, py + 54, 4, 4)
  if (music.repeat !== 'off') ctx.fillRect(cx + 135, py + 54, 4, 4)

  const barW = 760
  const bx0 = cx - barW / 2
  const frac = track ? pos / Math.max(1, track.durationMs) : 0
  ctx.fillStyle = '#4d4d4d'
  roundRect(ctx, bx0, py + 82, barW, 6, 3)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  roundRect(ctx, bx0, py + 82, Math.max(6, barW * frac), 6, 3)
  ctx.fill()
  hits.push({ id: 'seek', x: bx0, y: py + 72, w: barW, h: 26 })
  ctx.fillStyle = '#a7a7a7'
  ctx.font = `500 15px ${UI_FONT}`
  ctx.textAlign = 'right'
  ctx.fillText(fmtTime(pos), bx0 - 14, py + 86)
  ctx.textAlign = 'left'
  ctx.fillText(fmtTime(track?.durationMs ?? 0), bx0 + barW + 14, py + 86)

  const vol = (music.device?.volume ?? 72) / 100
  const vw = 170
  const vx = x + w - vw - 40
  ctx.fillStyle = '#b3b3b3'
  ctx.beginPath()
  ctx.moveTo(vx - 40, py + 34)
  ctx.lineTo(vx - 33, py + 34)
  ctx.lineTo(vx - 24, py + 25)
  ctx.lineTo(vx - 24, py + 49)
  ctx.lineTo(vx - 33, py + 40)
  ctx.lineTo(vx - 40, py + 40)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#4d4d4d'
  roundRect(ctx, vx, py + 34, vw, 6, 3)
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  roundRect(ctx, vx, py + 34, Math.max(6, vw * vol), 6, 3)
  ctx.fill()
  hits.push({ id: 'volume', x: vx, y: py + 22, w: vw, h: 30 })

  if (hasDevice && music.device) {
    ctx.fillStyle = SPOTIFY_GREEN
    ctx.fillRect(x, y + h - deviceBar, w, deviceBar)
    ctx.fillStyle = '#000000'
    ctx.font = `700 17px ${UI_FONT}`
    ctx.textAlign = 'right'
    ctx.fillText(`Playing on ${music.device.name}`, x + w - 28, y + h - deviceBar / 2)
    ctx.textAlign = 'left'
  }
  ctx.restore()
  spotifyHits = hits
}

let deskTasks: TaskItem[] = []

/** Frosted macOS widgets: big clock, live weather with the next hours, your tasks, and a month view. */
function drawDayWidgets(
  ctx: CanvasRenderingContext2D,
  W: number,
  date: Date,
  weather: WeatherSnapshot | null,
  music: MusicState,
) {
  const glass = (x: number, y: number, w: number, h: number) => {
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.35)'
    ctx.shadowBlur = 28
    ctx.shadowOffsetY = 10
    ctx.fillStyle = 'rgba(22, 26, 38, 0.58)'
    roundRect(ctx, x, y, w, h, 26)
    ctx.fill()
    ctx.restore()
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'
    ctx.lineWidth = 1.2
    roundRect(ctx, x, y, w, h, 26)
    ctx.stroke()
  }
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'

  const col = W - 820

  // Clock
  glass(col, 80, 760, 250)
  ctx.fillStyle = '#ffffff'
  ctx.font = `200 150px ${UI_FONT}`
  ctx.fillText(date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M/, ''), col + 40, 250)
  ctx.font = `600 26px ${UI_FONT}`
  ctx.fillStyle = 'rgba(255,255,255,0.75)'
  ctx.fillText(date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }), col + 44, 296)

  // Weather
  glass(col, 360, 370, 330)
  const temp = weather ? `${Math.round(weather.temperatureC)}°` : '--°'
  ctx.fillStyle = '#ffffff'
  ctx.font = `600 22px ${UI_FONT}`
  ctx.fillText(weather?.placeLabel ?? 'Weather', col + 30, 410)
  ctx.font = `300 96px ${UI_FONT}`
  ctx.fillText(temp, col + 26, 510)
  ctx.font = `600 22px ${UI_FONT}`
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.fillText(weather?.label ?? '', col + 30, 552)
  const hours = weather?.hourly.slice(0, 5) ?? []
  hours.forEach((hh, i) => {
    const hx = col + 30 + i * 66
    ctx.fillStyle = 'rgba(255,255,255,0.65)'
    ctx.font = `500 16px ${UI_FONT}`
    ctx.fillText(hh.hourLabel, hx, 604)
    ctx.fillStyle = '#ffffff'
    ctx.font = `600 20px ${UI_FONT}`
    ctx.fillText(`${Math.round(hh.temperatureC)}°`, hx, 652)
  })

  // Tasks (the list you keep in the corner of the screen)
  glass(col + 390, 360, 370, 330)
  const open = deskTasks.filter((t) => !t.done)
  const doneN = deskTasks.length - open.length
  ctx.fillStyle = '#ff453a'
  ctx.font = `700 18px ${UI_FONT}`
  ctx.fillText(date.toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase(), col + 420, 404)
  ctx.fillStyle = '#ffffff'
  ctx.font = `700 22px ${UI_FONT}`
  ctx.fillText('Today', col + 420, 436)
  if (deskTasks.length) {
    ctx.textAlign = 'right'
    ctx.fillStyle = 'rgba(255,255,255,0.55)'
    ctx.font = `600 16px ${UI_FONT}`
    ctx.fillText(`${doneN} of ${deskTasks.length} done`, col + 740, 436)
    ctx.textAlign = 'left'
  }
  const shown = [...open.slice(0, 5), ...deskTasks.filter((t) => t.done)].slice(0, 5)
  shown.forEach((t, i) => {
    const ry = 470 + i * 42
    const now = !t.done && t === open[0]
    ctx.lineWidth = 2
    ctx.strokeStyle = t.done ? '#30d158' : now ? '#ff9f43' : 'rgba(255,255,255,0.4)'
    ctx.beginPath()
    ctx.arc(col + 430, ry + 15, 10, 0, Math.PI * 2)
    if (t.done) {
      ctx.fillStyle = '#30d158'
      ctx.fill()
      ctx.strokeStyle = '#0b1a10'
      ctx.beginPath()
      ctx.moveTo(col + 425, ry + 15)
      ctx.lineTo(col + 429, ry + 19)
      ctx.lineTo(col + 436, ry + 11)
    }
    ctx.stroke()
    ctx.fillStyle = t.done ? 'rgba(255,255,255,0.4)' : '#ffffff'
    ctx.font = `${now ? 700 : 500} 19px ${UI_FONT}`
    ctx.fillText(ellipsize(ctx, t.text, now ? 250 : 296), col + 452, ry + 21)
    if (now) {
      ctx.fillStyle = '#ff9f43'
      ctx.font = `800 12px ${UI_FONT}`
      ctx.textAlign = 'right'
      ctx.fillText('NOW', col + 740, ry + 20)
      ctx.textAlign = 'left'
    }
  })
  if (!deskTasks.length) {
    ctx.fillStyle = 'rgba(255,255,255,0.55)'
    ctx.font = `500 19px ${UI_FONT}`
    ctx.fillText('Nothing planned yet.', col + 420, 492)
    ctx.fillStyle = 'rgba(255,255,255,0.35)'
    ctx.font = `500 16px ${UI_FONT}`
    ctx.fillText('Press A on the keyboard to add a task.', col + 420, 522)
  } else if (open.length > 5) {
    ctx.fillStyle = 'rgba(255,255,255,0.4)'
    ctx.font = `500 15px ${UI_FONT}`
    ctx.fillText(`+${open.length - 5} more`, col + 420, 676)
  }
  // Month calendar
  glass(col, 720, 760, 250)
  const first = new Date(date.getFullYear(), date.getMonth(), 1)
  const days = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  ctx.fillStyle = '#ff453a'
  ctx.font = `700 20px ${UI_FONT}`
  ctx.fillText(date.toLocaleDateString('en-US', { month: 'long' }).toUpperCase(), col + 30, 760)
  ctx.textAlign = 'center'
  const labels = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
  labels.forEach((l, i) => {
    ctx.fillStyle = 'rgba(255,255,255,0.5)'
    ctx.font = `600 15px ${UI_FONT}`
    ctx.fillText(l, col + 330 + i * 58, 760)
  })
  for (let d = 1; d <= days; d++) {
    const cell = first.getDay() + d - 1
    const cx = col + 330 + (cell % 7) * 58
    const cy = 794 + Math.floor(cell / 7) * 32
    if (d === date.getDate()) {
      ctx.fillStyle = '#ff453a'
      ctx.beginPath()
      ctx.arc(cx, cy - 6, 15, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = '#ffffff'
    ctx.font = `600 16px ${UI_FONT}`
    ctx.fillText(String(d), cx, cy)
  }
  ctx.textAlign = 'left'
  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.font = `600 22px ${UI_FONT}`
  ctx.fillText(`${days - date.getDate()} days left`, col + 30, 830)
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.font = `500 17px ${UI_FONT}`
  ctx.fillText(`Week ${Math.ceil((date.getDate() + first.getDay()) / 7)} of the month`, col + 30, 862)

  // Spotify "On repeat": the listener's top tracks of the last four weeks.
  if (music.topTracks.length) {
    const ox = col - 390
    glass(ox, 720, 370, 250)
    ctx.fillStyle = SPOTIFY_GREEN
    ctx.font = `700 18px ${UI_FONT}`
    ctx.fillText('ON REPEAT', ox + 28, 760)
    ctx.fillStyle = 'rgba(255,255,255,0.55)'
    ctx.font = `500 15px ${UI_FONT}`
    ctx.textAlign = 'right'
    ctx.fillText('Last 4 weeks', ox + 342, 760)
    ctx.textAlign = 'left'
    music.topTracks.slice(0, 4).forEach((t, i) => {
      const ry = 778 + i * 46
      drawArt(ctx, t, ox + 28, ry, 38, 5)
      ctx.fillStyle = '#ffffff'
      ctx.font = `600 16px ${UI_FONT}`
      ctx.fillText(ellipsize(ctx, t.title, 260), ox + 78, ry + 16)
      ctx.fillStyle = 'rgba(255,255,255,0.6)'
      ctx.font = `500 13px ${UI_FONT}`
      ctx.fillText(ellipsize(ctx, t.artist, 260), ox + 78, ry + 34)
    })
  }
}

/**
 * Ultra-crisp 1000 x 600 (200 x 200 px per button) Elgato Stream Deck MK.2 OLED display atlas.
 * Combines deep pitch-black OLED recesses, realistic clear-polycarbonate optical rim refraction,
 * subtle diagonal glass reflection sheen, and rich 3D-shaded macOS/Elgato app-badge iconography.
 */
function streamDeckTexture(anisotropy: number) {
  if (streamDeckAtlas) return streamDeckAtlas
  const S = 200
  const canvas = document.createElement('canvas')
  canvas.width = S * 5 * 2
  canvas.height = S * 3 * 2
  const ctx = canvas.getContext('2d')
  if (!ctx) return new THREE.CanvasTexture(canvas)
  ctx.scale(2, 2)

  ctx.fillStyle = '#020306'
  ctx.fillRect(0, 0, S * 5, S * 3)

  type KeySpec = {
    label: string
    badgeTop: string
    badgeBot: string
    glow: string
    draw: (g: CanvasRenderingContext2D, cx: number, cy: number) => void
  }

  const keys: KeySpec[] = [
    // Row 0: Broadcast & Studio Hardware
    {
      label: 'FOCUS',
      badgeTop: '#e0743a',
      badgeBot: '#5a2410',
      glow: '#fb923c',
      draw: (g, cx, cy) => {
        // Timer ring with a play triangle
        g.strokeStyle = 'rgba(255,255,255,0.42)'
        g.lineWidth = 4.5
        g.beginPath()
        g.arc(cx, cy, 25, 0, Math.PI * 2)
        g.stroke()
        g.strokeStyle = '#fff7ed'
        g.beginPath()
        g.arc(cx, cy, 25, -Math.PI / 2, Math.PI * 0.55)
        g.stroke()
        g.fillStyle = '#ffffff'
        g.beginPath()
        g.moveTo(cx - 7, cy - 11)
        g.lineTo(cx + 12, cy)
        g.lineTo(cx - 7, cy + 11)
        g.closePath()
        g.fill()
      },
    },    {
      label: 'VIEW',
      badgeTop: '#3b429f',
      badgeBot: '#171a42',
      glow: '#818cf8',
      draw: (g, cx, cy) => {
        // Multi-coated cinema lens barrel + sapphire glass element
        g.fillStyle = '#0c1024'
        g.beginPath()
        g.arc(cx, cy, 27, 0, Math.PI * 2)
        g.fill()
        g.strokeStyle = '#a5b4fc'
        g.lineWidth = 3.5
        g.stroke()
        const lensG = g.createRadialGradient(cx - 6, cy - 6, 2, cx, cy, 20)
        lensG.addColorStop(0, '#60a5fa')
        lensG.addColorStop(0.55, '#312e81')
        lensG.addColorStop(1, '#090d1e')
        g.fillStyle = lensG
        g.beginPath()
        g.arc(cx, cy, 19, 0, Math.PI * 2)
        g.fill()
        g.fillStyle = 'rgba(255,255,255,0.88)'
        g.beginPath()
        g.ellipse(cx - 6, cy - 7, 5.5, 3.2, -0.6, 0, Math.PI * 2)
        g.fill()
      },
    },
    {
      label: 'LYRICS',
      badgeTop: '#7c5cd6',
      badgeBot: '#2a1a5e',
      glow: '#a78bfa',
      draw: (g, cx, cy) => {
        // Lines of lyrics, the current one brightest
        const rows: Array<[number, number, number]> = [[-28, 40, 0.38], [-9, 52, 1], [10, 34, 0.38]]
        for (const [dy, w, a] of rows) {
          g.fillStyle = `rgba(255,255,255,${a})`
          roundRect(g, cx - w / 2, cy + dy - 2, w, 8, 4)
          g.fill()
        }
      },
    },    {
      label: 'VISUAL',
      badgeTop: '#db2777',
      badgeBot: '#500a2b',
      glow: '#f472b6',
      draw: (g, cx, cy) => {
        g.fillStyle = '#ffffff'
        const hs = [14, 30, 22, 38, 18]
        hs.forEach((h, i) => {
          roundRect(g, cx - 28 + i * 12, cy + 19 - h, 7, h, 3.5)
          g.fill()
        })
      },
    },    {
      label: 'LAMP',
      badgeTop: '#f59e0b',
      badgeBot: '#78350f',
      glow: '#fbbf24',
      draw: (g, cx, cy) => {
        g.fillStyle = '#fffbeb'
        g.beginPath()
        g.arc(cx, cy, 13, 0, Math.PI * 2)
        g.fill()
        g.strokeStyle = '#fffbeb'
        g.lineWidth = 4.5
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4
          g.beginPath()
          g.moveTo(cx + Math.cos(a) * 19, cy + Math.sin(a) * 19)
          g.lineTo(cx + Math.cos(a) * 26, cy + Math.sin(a) * 26)
          g.stroke()
        }
      },
    },

    // Row 1: Media & Audio Routing
    {
      label: 'PREV',
      badgeTop: '#334155',
      badgeBot: '#111827',
      glow: '#94a3b8',
      draw: (g, cx, cy) => {
        g.fillStyle = '#f8fafc'
        roundRect(g, cx - 22, cy - 17, 6, 34, 3)
        g.fill()
        g.beginPath()
        g.moveTo(cx - 12, cy)
        g.lineTo(cx + 19, cy - 18)
        g.lineTo(cx + 19, cy + 18)
        g.closePath()
        g.fill()
      },
    },
    {
      label: 'SPOTIFY',
      badgeTop: '#22c55e',
      badgeBot: '#14532d',
      glow: '#4ade80',
      draw: (g, cx, cy) => {
        g.fillStyle = '#052e16'
        g.beginPath()
        g.arc(cx, cy, 27, 0, Math.PI * 2)
        g.fill()
        g.strokeStyle = '#4ade80'
        g.lineWidth = 5.2
        for (let i = 0; i < 3; i++) {
          const y = cy - 10 + i * 10
          const span = 0.56 - i * 0.09
          g.beginPath()
          g.arc(cx, y + 26, 32, -Math.PI * 0.5 - span, -Math.PI * 0.5 + span)
          g.stroke()
        }
      },
    },
    {
      label: 'NEXT',
      badgeTop: '#334155',
      badgeBot: '#111827',
      glow: '#94a3b8',
      draw: (g, cx, cy) => {
        g.fillStyle = '#f8fafc'
        roundRect(g, cx + 16, cy - 17, 6, 34, 3)
        g.fill()
        g.beginPath()
        g.moveTo(cx + 12, cy)
        g.lineTo(cx - 19, cy - 18)
        g.lineTo(cx - 19, cy + 18)
        g.closePath()
        g.fill()
      },
    },
    {
      label: 'MIXER',
      badgeTop: '#0284c7',
      badgeBot: '#0c2d48',
      glow: '#38bdf8',
      draw: (g, cx, cy) => {
        const xs = [-18, 0, 18]
        const ys = [-9, 8, -3]
        xs.forEach((dx, idx) => {
          g.strokeStyle = 'rgba(255,255,255,0.38)'
          g.lineWidth = 4.2
          g.beginPath()
          g.moveTo(cx + dx, cy - 22)
          g.lineTo(cx + dx, cy + 22)
          g.stroke()
          g.fillStyle = '#ffffff'
          roundRect(g, cx + dx - 7, cy + ys[idx] - 5, 14, 10, 4)
          g.fill()
        })
      },
    },
    {
      label: 'IEM DAC',
      badgeTop: '#7c3aed',
      badgeBot: '#2e1065',
      glow: '#a78bfa',
      draw: (g, cx, cy) => {
        g.strokeStyle = '#f5f3ff'
        g.lineWidth = 5
        g.beginPath()
        g.arc(cx, cy - 1, 21, Math.PI, 0)
        g.stroke()
        g.fillStyle = '#f5f3ff'
        roundRect(g, cx - 26, cy - 3, 11, 21, 5)
        g.fill()
        roundRect(g, cx + 15, cy - 3, 11, 21, 5)
        g.fill()
      },
    },

    // Row 2: Dev & System Macros
    {
      label: 'DISCORD',
      badgeTop: '#5865f2',
      badgeBot: '#23297a',
      glow: '#818cf8',
      draw: (g, cx, cy) => {
        g.fillStyle = '#ffffff'
        roundRect(g, cx - 26, cy - 19, 52, 36, 15)
        g.fill()
        g.fillStyle = '#313896'
        g.beginPath()
        g.arc(cx - 10, cy - 1, 5.2, 0, Math.PI * 2)
        g.arc(cx + 10, cy - 1, 5.2, 0, Math.PI * 2)
        g.fill()
      },
    },
    {
      label: 'SHELL',
      badgeTop: '#1e293b',
      badgeBot: '#090d16',
      glow: '#34d399',
      draw: (g, cx, cy) => {
        g.strokeStyle = '#34d399'
        g.lineWidth = 5.5
        g.beginPath()
        g.moveTo(cx - 22, cy - 15)
        g.lineTo(cx - 5, cy)
        g.lineTo(cx - 22, cy + 15)
        g.moveTo(cx + 3, cy + 15)
        g.lineTo(cx + 23, cy + 15)
        g.stroke()
      },
    },
    {
      label: 'BUILD',
      badgeTop: '#ea580c',
      badgeBot: '#5c1d06',
      glow: '#fb923c',
      draw: (g, cx, cy) => {
        g.strokeStyle = '#fff7ed'
        g.lineWidth = 4.8
        g.beginPath()
        g.moveTo(cx - 14, cy - 18)
        g.lineTo(cx - 14, cy + 18)
        g.moveTo(cx - 14, cy + 3)
        g.bezierCurveTo(cx + 14, cy + 3, cx + 14, cy - 12, cx + 14, cy - 18)
        g.stroke()
        g.fillStyle = '#fff7ed'
        for (const [dx, dy] of [[-14, -18], [-14, 18], [14, -18]] as const) {
          g.beginPath()
          g.arc(cx + dx, cy + dy, 6, 0, Math.PI * 2)
          g.fill()
        }
      },
    },
    {
      label: 'CPU 24%',
      badgeTop: '#0f766e',
      badgeBot: '#082628',
      glow: '#38bdf8',
      draw: (g, cx, cy) => {
        g.strokeStyle = 'rgba(255,255,255,0.22)'
        g.lineWidth = 6.5
        g.beginPath()
        g.arc(cx, cy + 2, 23, Math.PI * 0.8, Math.PI * 2.2)
        g.stroke()
        g.strokeStyle = '#38bdf8'
        g.beginPath()
        g.arc(cx, cy + 2, 23, Math.PI * 0.8, Math.PI * 1.52)
        g.stroke()
        g.fillStyle = '#ffffff'
        g.font = '800 19px ui-sans-serif, system-ui, sans-serif'
        g.textAlign = 'center'
        g.fillText('24', cx, cy + 8)
      },
    },
    {
      label: 'SNAP',
      badgeTop: '#475569',
      badgeBot: '#18202c',
      glow: '#e2e8f0',
      draw: (g, cx, cy) => {
        g.strokeStyle = '#ffffff'
        g.lineWidth = 5
        const b = 22
        const s = 10
        for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
          g.beginPath()
          g.moveTo(cx + sx * b, cy + sy * (b - s))
          g.lineTo(cx + sx * b, cy + sy * b)
          g.lineTo(cx + sx * (b - s), cy + sy * b)
          g.stroke()
        }
        g.fillStyle = '#38bdf8'
        g.beginPath()
        g.arc(cx, cy, 7, 0, Math.PI * 2)
        g.fill()
      },
    },
  ]

  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  keys.forEach((key, idx) => {
    const col = idx % 5
    const row = Math.floor(idx / 5)
    const x0 = col * S
    const y0 = row * S

    // 1. Deep OLED recessed pitch-black well with subtle ambient colored aura behind the app squircle
    ctx.fillStyle = '#04060a'
    roundRect(ctx, x0 + 6, y0 + 6, S - 12, S - 12, 28)
    ctx.fill()

    const aura = ctx.createRadialGradient(x0 + S * 0.5, y0 + S * 0.42, 8, x0 + S * 0.5, y0 + S * 0.44, 86)
    aura.addColorStop(0, `${key.glow}44`)
    aura.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = aura
    ctx.fillRect(x0 + 6, y0 + 6, S - 12, S - 12)

    // 2. Centered tactile 3D-shaded macOS / Elgato Marketplace squircle app badge (106 x 106 px)
    const bx = x0 + 47
    const by = y0 + 24
    const bs = 106
    const badgeGrad = ctx.createLinearGradient(bx, by, bx, by + bs)
    badgeGrad.addColorStop(0, key.badgeTop)
    badgeGrad.addColorStop(1, key.badgeBot)
    ctx.fillStyle = badgeGrad
    roundRect(ctx, bx, by, bs, bs, 26)
    ctx.fill()

    // Crisp top-inner specular rim on the squircle app icon
    ctx.strokeStyle = 'rgba(255,255,255,0.28)'
    ctx.lineWidth = 2.2
    roundRect(ctx, bx + 1, by + 1, bs - 2, bs - 2, 25)
    ctx.stroke()

    // Draw high-contrast vector glyph inside the squircle badge
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,0.45)'
    ctx.shadowBlur = 8
    ctx.shadowOffsetY = 3
    key.draw(ctx, x0 + S * 0.5, by + bs * 0.5)
    ctx.restore()

    // 3. Clean crisp OLED micro-label below the app squircle
    ctx.fillStyle = 'rgba(241,245,249,0.95)'
    ctx.font = '700 18px ui-sans-serif, system-ui, -apple-system, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(key.label, x0 + S * 0.5, y0 + S - 24)

    // 4. Physical clear-polycarbonate optical keycap bevel refraction & glass dome catchlight!
    // Outer acrylic bevel edge glow (simulates internal reflection inside the 3 mm clear keycap walls)
    const rimGrad = ctx.createLinearGradient(x0, y0 + 8, x0 + S, y0 + S - 8)
    rimGrad.addColorStop(0, 'rgba(255,255,255,0.52)')
    rimGrad.addColorStop(0.35, 'rgba(186,230,253,0.14)')
    rimGrad.addColorStop(0.75, 'rgba(15,23,42,0.35)')
    rimGrad.addColorStop(1, 'rgba(255,255,255,0.22)')
    ctx.strokeStyle = rimGrad
    ctx.lineWidth = 4.5
    roundRect(ctx, x0 + 10, y0 + 10, S - 20, S - 20, 26)
    ctx.stroke()

    // Soft upper-left curved acrylic dome reflection arc
    ctx.save()
    roundRect(ctx, x0 + 12, y0 + 12, S - 24, S - 24, 24)
    ctx.clip()
    const sheen = ctx.createLinearGradient(x0 + 12, y0 + 10, x0 + 95, y0 + 92)
    sheen.addColorStop(0, 'rgba(255,255,255,0.22)')
    sheen.addColorStop(0.55, 'rgba(255,255,255,0.04)')
    sheen.addColorStop(0.56, 'rgba(255,255,255,0)')
    ctx.fillStyle = sheen
    ctx.fillRect(x0 + 12, y0 + 12, S - 24, 95)
    ctx.restore()
  })

  streamDeckAtlas = new THREE.CanvasTexture(canvas)
  streamDeckAtlas.flipY = false
  streamDeckAtlas.colorSpace = THREE.SRGBColorSpace
  streamDeckAtlas.anisotropy = anisotropy
  streamDeckAtlas.minFilter = THREE.LinearMipmapLinearFilter
  streamDeckAtlas.magFilter = THREE.LinearFilter
  return streamDeckAtlas
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function mix(a: string, b: string, t: number) {
  return new THREE.Color(a).lerp(new THREE.Color(b), Math.max(0, Math.min(1, t)))
}
