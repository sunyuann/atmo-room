import * as THREE from 'three'

type Kind = 'wood' | 'floor' | 'plaster' | 'cloth' | 'boucle' | 'knit' | 'rug' | 'leaf'

/** Real-world size of one texture tile, matching the metric UVs written by build_room.py. */
const TILE_METERS: Record<Kind, number> = {
  wood: 0.7,
  floor: 1.2,
  plaster: 2.4,
  cloth: 0.3,
  boucle: 0.14,
  knit: 0.16,
  rug: 1,
  leaf: 0.3,
}

/** 'real' shades every surface physically; 'painted' is the earlier flat-toned illustration look. */
export const LOOK: 'real' | 'painted' = 'real'

/** Physical response per surface: calibrated roughness and environment reflection (no derivative bump noise). */
const FINISH: Record<Kind, { rough: number; env: number }> = {
  wood: { rough: 0.45, env: 0.72 },
  floor: { rough: 0.38, env: 0.78 },
  plaster: { rough: 0.92, env: 0.55 },
  cloth: { rough: 0.88, env: 0.5 },
  boucle: { rough: 0.95, env: 0.45 },
  knit: { rough: 0.94, env: 0.45 },
  rug: { rough: 0.96, env: 0.45 },
  leaf: { rough: 0.36, env: 0.85 },
}

const cache = new Map<string, THREE.CanvasTexture>()

/** Procedural grain and weave on every soft or natural surface, at real-world scale. */
export function dressSurface(mesh: THREE.Mesh, anisotropy: number) {
  const mat = mesh.material
  if (!mat || Array.isArray(mat) || !('color' in mat)) return
  const std = mat as THREE.MeshStandardMaterial
  const kind = kindFor(`${mesh.name} ${std.name}`)
  if (!kind) return

  const map = textureFor(kind, std.color, anisotropy)
  if (kind === 'rug') {
    layFlat(mesh)
  }

  const soft = kind === 'cloth' || kind === 'knit' || kind === 'leaf'
  if (LOOK === 'real') {
    const f = FINISH[kind]
    mesh.material = new THREE.MeshStandardMaterial({
      name: std.name,
      color: '#ffffff',
      map,
      roughness: f.rough,
      metalness: 0,
      envMapIntensity: f.env,
      side: soft ? std.side : THREE.FrontSide,
    })
    return
  }
  mesh.material = new THREE.MeshToonMaterial({
    name: std.name,
    color: '#ffffff',
    map,
    gradientMap: paintedRamp(),
    side: soft ? std.side : THREE.FrontSide,
  })
}

/** A few flat tones, the way a painting shades a wall instead of a plastic surface. */
export function paintedRamp() {
  if (ramp) return ramp
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 1
  const ctx = canvas.getContext('2d')
  if (!ctx) return new THREE.Texture()
  const fade = ctx.createLinearGradient(0, 0, 64, 0)
  fade.addColorStop(0, '#8f867c')
  fade.addColorStop(0.45, '#c9bdb0')
  fade.addColorStop(1, '#fff9f3')
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, 64, 1)
  ramp = new THREE.CanvasTexture(canvas)
  ramp.magFilter = THREE.LinearFilter
  ramp.minFilter = THREE.LinearFilter
  ramp.generateMipmaps = false
  ramp.colorSpace = THREE.SRGBColorSpace
  return ramp
}

let ramp: THREE.Texture | null = null

export function paintMaterial(mat: THREE.Material) {
  if (mat instanceof THREE.MeshPhysicalMaterial) {
    return mat
  }
  if (mat instanceof THREE.MeshToonMaterial) {
    mat.gradientMap = paintedRamp()
    return mat
  }
  if (!('color' in mat)) return mat
  const lit = mat as THREE.MeshStandardMaterial
  if (lit.transparent && lit.opacity < 0.9) return mat
  // Anodized metal needs real reflections. The painted ramp flattens it to a gray.
  if (/phoneglass|streamdeckscreen/i.test(lit.name ?? '')) {
    lit.metalness = 0
    lit.roughness = 0.28
    return lit
  }
  if (/lidmark/i.test(lit.name ?? '')) {
    lit.side = THREE.DoubleSide
    lit.metalness = 0
    lit.roughness = 0.55
    return lit
  }
  if (/laptoplid/i.test(lit.name ?? '')) {
    lit.metalness = 0.18
    lit.roughness = 0.58
    lit.envMapIntensity = 0.14
    return lit
  }
  if ((lit.metalness ?? 0) > 0.4 || /aluminum|chrome/i.test(lit.name ?? '')) {
    lit.envMapIntensity = LOOK === 'real' ? 0.8 : 0.45
    return lit
  }
  if (LOOK === 'real') {
    lit.envMapIntensity = 0.8
    return lit
  }
  return new THREE.MeshToonMaterial({
    name: lit.name,
    color: lit.color.clone(),
    map: lit.map ?? null,
    gradientMap: paintedRamp(),
    emissive: lit.emissive?.clone() ?? new THREE.Color(0x000000),
    emissiveIntensity: lit.emissiveIntensity ?? 0,
    emissiveMap: lit.emissiveMap ?? null,
  })
}

function kindFor(name: string): Kind | null {
  const n = name.toLowerCase()
  if (/sky|window|glass|lamp|bulb|screen|metal|glow|led|keycap|bezel|art|wiring|cable|sleeve|streamdeck|deckkey|kz|iem/.test(n)) return null
  if (/rug/.test(n)) return 'rug'
  if (/whitetop/.test(n)) return 'plaster'
  if (/deskmat|mousepad/.test(n)) return 'cloth'
  if (/floor/.test(n)) return 'floor'
  if (/plaster|wall|stone|ceiling/.test(n)) return 'plaster'
  if (/leaf|plant/.test(n)) return 'leaf'
  if (/throw/.test(n)) return 'knit'
  if (/upholster|boucle/.test(n)) return 'boucle'
  if (/pot|ceramic|mug|cat/.test(n)) return 'cloth'
  if (/walnut|oak|wood|desk|chair|seat|shelf|frame|sill|pedestal|drawer|book/.test(n)) return 'wood'
  if (/linen|sheet|duvet|pillow|curtain|cushion|cloth|hoodie|felt|slipper/.test(n)) return 'cloth'
  return null
}

function textureFor(kind: Kind, color: THREE.Color, anisotropy: number) {
  const key = `${kind}:${color.getHexString()}`
  const hit = cache.get(key)
  if (hit) return hit
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 1024
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    const blank = new THREE.CanvasTexture(canvas)
    cache.set(key, blank)
    return blank
  }
  ctx.setTransform(2, 0, 0, 2, 0, 0)
  const rand = seeded(key)
  if (kind === 'wood') paintWood(ctx, color, rand)
  else if (kind === 'floor') paintFloor(ctx, color, rand)
  else if (kind === 'plaster') paintPlaster(ctx, color, rand)
  else if (kind === 'rug') paintRug(ctx, color, rand)
  else if (kind === 'knit') paintKnit(ctx, color)
  else if (kind === 'boucle') paintBoucle(ctx, color, rand)
  else if (kind === 'leaf') paintLeaf(ctx, color, rand)
  else paintLinen(ctx, color, rand)
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  if (kind === 'rug') tex.repeat.set(1, 1)
  else tex.repeat.setScalar(1 / TILE_METERS[kind])
  tex.colorSpace = THREE.SRGBColorSpace
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.anisotropy = anisotropy
  cache.set(key, tex)
  return tex
}

const T = 512

/** Draw something on all nine neighbouring tiles so it wraps seamlessly. */
function tiled(draw: (dx: number, dy: number) => void) {
  for (const dx of [-T, 0, T]) for (const dy of [-T, 0, T]) draw(dx, dy)
}

function seeded(key: string) {
  let h = 2166136261
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619)
  let s = h >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Flat-sawn grain: long wavering lines, darker figure bands, and fine pores, wrapping in both axes. */
function grain(ctx: CanvasRenderingContext2D, color: THREE.Color, rand: () => number, y0: number, h: number, lines: number) {
  const dark = color.clone().offsetHSL(0.005, 0.06, -0.16)
  const light = color.clone().offsetHSL(-0.005, -0.02, 0.07)
  for (let i = 0; i < 5; i++) {
    const y = y0 + rand() * h
    const k = 1 + Math.floor(rand() * 2)
    const amp = 2 + rand() * 6
    const phase = rand() * Math.PI * 2
    ctx.strokeStyle = rgba(dark, 0.07 + rand() * 0.06)
    ctx.lineWidth = 6 + rand() * 16
    stroke(ctx, (x) => y + amp * Math.sin((x / T) * Math.PI * 2 * k + phase))
  }
  for (let i = 0; i < lines; i++) {
    const y = y0 + rand() * h
    const k = 1 + Math.floor(rand() * 3)
    const amp = 1 + rand() * 4.5
    const phase = rand() * Math.PI * 2
    const k2 = 3 + Math.floor(rand() * 4)
    const isDark = rand() < 0.72
    ctx.strokeStyle = rgba(isDark ? dark : light, isDark ? 0.1 + rand() * 0.16 : 0.06 + rand() * 0.09)
    ctx.lineWidth = 0.8 + rand() * (isDark ? 1.5 : 1.1)
    stroke(ctx, (x) => y + amp * Math.sin((x / T) * Math.PI * 2 * k + phase) + 0.8 * Math.sin((x / T) * Math.PI * 2 * k2 + phase * 2))
  }
  for (let i = 0; i < 320; i++) {
    const x = rand() * T
    const y = y0 + rand() * h
    ctx.fillStyle = rgba(dark, 0.05 + rand() * 0.07)
    ctx.fillRect(x, y, 3 + rand() * 7, 0.9)
  }
}

function stroke(ctx: CanvasRenderingContext2D, yAt: (x: number) => number) {
  for (const dy of [-T, 0, T]) {
    ctx.beginPath()
    for (let x = 0; x <= T; x += 8) {
      const y = yAt(x) + dy
      if (x === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
}

function paintWood(ctx: CanvasRenderingContext2D, color: THREE.Color, rand: () => number) {
  ctx.fillStyle = hex(color)
  ctx.fillRect(0, 0, T, T)
  grain(ctx, color, rand, 0, T, 120)
}

/** Wide oak planks with staggered butt joints, eased edges, and per-board tone. */
function paintFloor(ctx: CanvasRenderingContext2D, color: THREE.Color, rand: () => number) {
  const rows = 6
  const h = T / rows
  for (let r = 0; r < rows; r++) {
    const y = r * h
    const joints = [rand() * T, rand() * T]
    let start = 0
    const cuts = [...joints.sort((a, b) => a - b), T]
    for (const cut of cuts) {
      const tone = color.clone().offsetHSL((rand() - 0.5) * 0.012, (rand() - 0.5) * 0.05, (rand() - 0.5) * 0.07)
      ctx.save()
      ctx.beginPath()
      ctx.rect(start, y, cut - start, h)
      ctx.clip()
      ctx.fillStyle = hex(tone)
      ctx.fillRect(start, y, cut - start, h)
      grain(ctx, tone, rand, y - 6, h + 12, 26)
      ctx.restore()
      if (cut < T) {
        ctx.fillStyle = rgba(color.clone().multiplyScalar(0.55), 0.7)
        ctx.fillRect(cut - 0.8, y, 1.6, h)
      }
      start = cut
    }
    ctx.fillStyle = rgba(color.clone().multiplyScalar(0.5), 0.75)
    ctx.fillRect(0, y + h - 1.4, T, 1.4)
    ctx.fillStyle = rgba(color.clone().offsetHSL(0, 0, 0.12), 0.35)
    ctx.fillRect(0, y, T, 1)
  }
}

/** Limewash: layered soft clouds of slightly lighter and darker lime, with faint brush sweeps. */
function paintPlaster(ctx: CanvasRenderingContext2D, color: THREE.Color, rand: () => number) {
  ctx.fillStyle = hex(color)
  ctx.fillRect(0, 0, T, T)
  for (let i = 0; i < 70; i++) {
    const x = rand() * T
    const y = rand() * T
    const r = 30 + rand() * 150
    const ry = r * (0.6 + rand() * 0.5)
    const lift = (rand() - 0.5) * 0.07
    const tone = color.clone().offsetHSL((rand() - 0.5) * 0.01, 0.01, lift)
    const a = 0.18 + rand() * 0.3
    tiled((dx, dy) => wash(ctx, x + dx, y + dy, r, ry, tone, a))
  }
  for (let i = 0; i < 160; i++) {
    const x = rand() * T
    const y = rand() * T
    const len = 20 + rand() * 60
    const ang = rand() * Math.PI
    const sweep = 0.5 + rand() * 0.6
    const tone = color.clone().offsetHSL(0, 0, (rand() - 0.5) * 0.08)
    ctx.strokeStyle = rgba(tone, 0.05 + rand() * 0.06)
    ctx.lineWidth = 3 + rand() * 8
    tiled((dx, dy) => {
      ctx.beginPath()
      ctx.arc(x + dx, y + dy, len, ang, ang + sweep)
      ctx.stroke()
    })
  }
}

/** Stonewashed linen: a fine plain weave with slubs, the irregular thick threads real linen has. */
function paintLinen(ctx: CanvasRenderingContext2D, color: THREE.Color, rand: () => number) {
  ctx.fillStyle = hex(color)
  ctx.fillRect(0, 0, T, T)
  const dark = color.clone().offsetHSL(0, 0.02, -0.1)
  const light = color.clone().offsetHSL(0, -0.02, 0.08)
  for (let y = 0; y < T; y += 2) {
    ctx.fillStyle = rgba(y % 4 === 0 ? dark : light, 0.045 + rand() * 0.04)
    ctx.fillRect(0, y, T, 1)
  }
  for (let x = 0; x < T; x += 2) {
    ctx.fillStyle = rgba(x % 4 === 0 ? dark : light, 0.035 + rand() * 0.03)
    ctx.fillRect(x, 0, 1, T)
  }
  for (let i = 0; i < 320; i++) {
    const x = rand() * T
    const y = Math.floor(rand() * (T / 2)) * 2
    const len = 8 + rand() * 46
    const vertical = rand() < 0.4
    ctx.fillStyle = rgba(rand() < 0.5 ? dark : light, 0.07 + rand() * 0.1)
    tiled((dx, dy) => (vertical ? ctx.fillRect(y + dx, x + dy, 1.4, len) : ctx.fillRect(x + dx, y + dy, len, 1.4)))
  }
  for (let i = 0; i < 26; i++) {
    const x = rand() * T
    const y = rand() * T
    const tone = color.clone().offsetHSL(0, 0, (rand() - 0.5) * 0.06)
    const rx = 40 + rand() * 80
    const ry = 30 + rand() * 60
    tiled((dx, dy) => wash(ctx, x + dx, y + dy, rx, ry, tone, 0.25))
  }
}

/** Chunky stockinette knit: columns of V stitches, each loop shaded like a fat strand of wool. */
function paintKnit(ctx: CanvasRenderingContext2D, color: THREE.Color) {
  const deep = color.clone().offsetHSL(0, 0.02, -0.14)
  ctx.fillStyle = hex(deep)
  ctx.fillRect(0, 0, T, T)
  const cols = 16
  const rows = 12
  const w = T / cols
  const h = T / rows
  const lit = color.clone().offsetHSL(0, -0.02, 0.08)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = c * w + w / 2
      const cy = r * h + h / 2
      for (const side of [-1, 1]) {
        ctx.save()
        ctx.translate(cx + side * w * 0.22, cy)
        ctx.rotate(side * -0.55)
        const g = ctx.createRadialGradient(-side * 2, -3, 1, 0, 0, w * 0.42)
        g.addColorStop(0, hex(lit))
        g.addColorStop(0.6, hex(color))
        g.addColorStop(1, hex(deep))
        ctx.fillStyle = g
        ctx.beginPath()
        ctx.ellipse(0, 0, w * 0.26, h * 0.58, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }
    }
  }
}

/** Boucle: dense nubby loops of yarn catching light in tiny curls. */
function paintBoucle(ctx: CanvasRenderingContext2D, color: THREE.Color, rand: () => number) {
  ctx.fillStyle = hex(color.clone().offsetHSL(0, 0, -0.04))
  ctx.fillRect(0, 0, T, T)
  const dark = color.clone().offsetHSL(0, 0.03, -0.13)
  const light = color.clone().offsetHSL(0, -0.03, 0.1)
  for (let i = 0; i < 5200; i++) {
    const x = rand() * T
    const y = rand() * T
    const r = 1.6 + rand() * 3.4
    const up = rand() < 0.55
    ctx.strokeStyle = rgba(up ? light : dark, 0.3 + rand() * 0.35)
    ctx.lineWidth = 0.8 + rand() * 1.1
    const a0 = rand() * Math.PI * 2
    tiled((dx, dy) => {
      if (x + dx < -8 || x + dx > T + 8 || y + dy < -8 || y + dy > T + 8) return
      ctx.beginPath()
      ctx.arc(x + dx, y + dy, r, a0, a0 + 3.6)
      ctx.stroke()
    })
  }
}

function paintLeaf(ctx: CanvasRenderingContext2D, color: THREE.Color, rand: () => number) {
  ctx.fillStyle = hex(color)
  ctx.fillRect(0, 0, T, T)
  for (let i = 0; i < 30; i++) {
    const x = rand() * T
    const y = rand() * T
    const tone = color.clone().offsetHSL(0.01, 0.04, (rand() - 0.5) * 0.12)
    const rx = 40 + rand() * 90
    const ry = 30 + rand() * 60
    tiled((dx, dy) => wash(ctx, x + dx, y + dy, rx, ry, tone, 0.4))
  }
}

/** Hand-tufted wool: an ivory field, a quiet tonal border, and loose organic shapes cut into the pile. */
function paintRug(ctx: CanvasRenderingContext2D, color: THREE.Color, rand: () => number) {
  ctx.fillStyle = hex(color)
  ctx.fillRect(0, 0, T, T)
  const deep = color.clone().offsetHSL(0.01, 0.06, -0.12)
  const pale = color.clone().offsetHSL(0, -0.02, 0.06)
  ctx.strokeStyle = rgba(deep, 0.55)
  ctx.lineWidth = 6
  roundedRect(ctx, 26, 26, T - 52, T - 52, 18)
  ctx.stroke()
  ctx.strokeStyle = rgba(deep, 0.3)
  ctx.lineWidth = 2
  roundedRect(ctx, 40, 40, T - 80, T - 80, 12)
  ctx.stroke()
  ctx.lineCap = 'round'
  for (let i = 0; i < 7; i++) {
    ctx.strokeStyle = rgba(i % 2 ? deep : pale, i % 2 ? 0.28 : 0.6)
    ctx.lineWidth = 10 + rand() * 16
    ctx.beginPath()
    const y = 110 + i * 48
    ctx.moveTo(70, y)
    ctx.bezierCurveTo(170, y - 60 + rand() * 40, 320, y + 50 - rand() * 40, 442, y - 10)
    ctx.stroke()
  }
  for (let i = 0; i < 3200; i++) {
    const x = rand() * T
    const y = rand() * T
    ctx.fillStyle = rgba(rand() < 0.5 ? deep : pale, 0.03 + rand() * 0.045)
    ctx.fillRect(x, y, 1.8, 1.8 + rand() * 2)
  }
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function wash(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: THREE.Color, alpha: number) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry))
  g.addColorStop(0, rgba(color, alpha))
  g.addColorStop(1, rgba(color, 0))
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
  ctx.fill()
}

/** Put the rug painting on the top face, so a bevel doesn't hide it. */
function layFlat(mesh: THREE.Mesh) {
  const geo = mesh.geometry.clone()
  mesh.geometry = geo
  const pos = geo.getAttribute('position')
  const normal = geo.getAttribute('normal')
  let uv = geo.getAttribute('uv') as THREE.BufferAttribute | undefined
  if (!uv) {
    uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2)
    geo.setAttribute('uv', uv)
  }
  const box = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute)
  const size = box.getSize(new THREE.Vector3())
  const sx = Math.max(size.x, 0.001)
  const sz = Math.max(size.z, 0.001)
  for (let i = 0; i < pos.count; i++) {
    if (normal.getY(i) > 0.4) {
      uv.setXY(i, (pos.getX(i) - box.min.x) / sx, (pos.getZ(i) - box.min.z) / sz)
    }
  }
  uv.needsUpdate = true
}

function hex(color: THREE.Color) {
  return `#${color.getHexString()}`
}

function rgba(color: THREE.Color, a: number) {
  return `rgba(${(color.r * 255) | 0},${(color.g * 255) | 0},${(color.b * 255) | 0},${a})`
}
