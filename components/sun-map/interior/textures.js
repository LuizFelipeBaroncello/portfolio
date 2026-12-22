import * as THREE from 'three'

/**
 * Procedural textures for the isometric room. Everything is painted on canvases
 * at runtime (seeded, so it always looks the same) and cached for the session:
 * no image assets to download.
 */

const cache = new Map()

function cached(key, create) {
  if (!cache.has(key)) cache.set(key, create())
  return cache.get(key)
}

/** Small seeded PRNG (mulberry32). */
export function createRandom(seed) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function createCanvas(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return [canvas, canvas.getContext('2d')]
}

function toTexture(canvas, { color = false, repeat = false } = {}) {
  const texture = new THREE.CanvasTexture(canvas)
  if (color) texture.colorSpace = THREE.SRGBColorSpace
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 8
  return texture
}

/** Adds fine per-pixel grain so flat areas do not look like plastic. */
function addGrain(ctx, width, height, amount, random) {
  const image = ctx.getImageData(0, 0, width, height)
  const { data } = image
  for (let i = 0; i < data.length; i += 4) {
    const n = (random() - 0.5) * amount
    data[i] += n
    data[i + 1] += n
    data[i + 2] += n
  }
  ctx.putImageData(image, 0, 0)
}

// Meters covered by one repetition of each texture
export const BRICK_TILE = { width: 2, height: 1.2 }
export const WOOD_TILE = 3.2

export function getBrickTextures() {
  return cached('brick', () => {
    const size = 1024
    const cols = 8
    const rows = 16
    const bw = size / cols
    const bh = size / rows
    const random = createRandom(7)
    const [colorCanvas, color] = createCanvas(size, size)
    const [bumpCanvas, bump] = createCanvas(size, size)

    color.fillStyle = '#d9cbb6'
    color.fillRect(0, 0, size, size)
    bump.fillStyle = '#404040'
    bump.fillRect(0, 0, size, size)

    const tones = ['#d8bfa4', '#cfae93', '#dcc7ae', '#c99f84', '#d4b699', '#c4a78c', '#e0cdb6']
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const tone = tones[Math.floor(random() * tones.length)]
        const height = 170 + Math.floor(random() * 60)
        const x = col * bw + (row % 2 ? bw / 2 : 0) + 3 + random() * 2
        const y = row * bh + 4 + random() * 2
        const w = bw - 8 - random() * 3
        const h = bh - 9 - random() * 2
        const blotches = Array.from({ length: 7 }, () => [
          random() * w, random() * h, 5 + random() * 22, random(), random() * 0.22
        ])
        // Odd rows are shifted by half a brick, so the last one wraps around
        for (const ox of x + w > size ? [x, x - size] : [x]) {
          color.save()
          color.beginPath()
          color.roundRect(ox, y, w, h, 5)
          color.fillStyle = tone
          color.fill()
          color.clip()
          for (const [px, py, r, kind, alpha] of blotches) {
            color.globalAlpha = alpha
            color.fillStyle = kind > 0.5 ? '#f3e6d3' : '#96593f'
            color.beginPath()
            color.ellipse(ox + px, y + py, r * 1.6, r * 0.7, 0, 0, Math.PI * 2)
            color.fill()
          }
          color.restore()
          bump.fillStyle = `rgb(${height},${height},${height})`
          bump.beginPath()
          bump.roundRect(ox, y, w, h, 6)
          bump.fill()
        }
      }
    }
    addGrain(color, size, size, 18, random)
    addGrain(bump, size, size, 40, random)
    return {
      map: toTexture(colorCanvas, { color: true, repeat: true }),
      bumpMap: toTexture(bumpCanvas, { repeat: true })
    }
  })
}

export function getWoodTextures() {
  return cached('wood', () => {
    const size = 2048
    const planks = 16
    const ph = size / planks
    const random = createRandom(21)
    const [colorCanvas, color] = createCanvas(size, size)
    const [bumpCanvas, bump] = createCanvas(size, size)
    bump.fillStyle = '#b0b0b0'
    bump.fillRect(0, 0, size, size)

    const tones = ['#a9744f', '#b57f58', '#9c6844', '#bd8a62', '#a46e4a', '#b07a55']
    for (let p = 0; p < planks; p++) {
      const y = p * ph
      const cut = random() * size
      const lengths = [0.42 + random() * 0.16]
      lengths.push(1 - lengths[0])
      let start = cut
      for (const fraction of lengths) {
        const w = fraction * size
        const tone = tones[Math.floor(random() * tones.length)]
        const grain = Array.from({ length: 46 }, () => ({
          y: random() * ph,
          amp: 1 + random() * 5,
          freq: 0.002 + random() * 0.005,
          phase: random() * 6,
          alpha: 0.04 + random() * 0.15,
          width: 0.6 + random() * 2.4,
          dark: random() > 0.25
        }))
        for (const x of start + w > size ? [start, start - size] : [start]) {
          color.save()
          color.beginPath()
          color.rect(x, y, w, ph)
          color.clip()
          color.fillStyle = tone
          color.fillRect(x, y, w, ph)
          for (const g of grain) {
            color.globalAlpha = g.alpha
            color.strokeStyle = g.dark ? '#5a3219' : '#e2b88f'
            color.lineWidth = g.width
            color.beginPath()
            for (let i = 0; i <= w + 16; i += 16) {
              const gy = y + g.y + Math.sin(i * g.freq + g.phase) * g.amp
              if (i === 0) color.moveTo(x, gy)
              else color.lineTo(x + i, gy)
            }
            color.stroke()
          }
          color.restore()
          // Seams between boards
          color.fillStyle = 'rgba(45,24,12,0.6)'
          color.fillRect(x, y, w, 2.5)
          color.fillRect(x, y, 2.5, ph)
          bump.fillStyle = '#202020'
          bump.fillRect(x, y, w, 3)
          bump.fillRect(x, y, 3, ph)
        }
        start = (start + w) % size
      }
    }
    addGrain(color, size, size, 10, random)
    return {
      map: toTexture(colorCanvas, { color: true, repeat: true }),
      bumpMap: toTexture(bumpCanvas, { repeat: true })
    }
  })
}

export function getRugTexture() {
  return cached('rug', () => {
    const w = 1024
    const h = 900
    const random = createRandom(5)
    const [canvas, ctx] = createCanvas(w, h)
    const dark = '#2b2a33'
    const red = '#a8402f'
    const ochre = '#cf8a45'
    const blue = '#4d6076'

    ctx.fillStyle = '#e9e1d3'
    ctx.fillRect(0, 0, w, h)

    // Stepped diamond, the base motif of kilim-style rugs
    const diamond = (cx, cy, r, colors) => {
      colors.forEach((c, i) => {
        const radius = r * (1 - i / colors.length)
        const steps = 7
        const s = radius / steps
        ctx.fillStyle = c
        for (let k = -steps; k <= steps; k++) {
          const half = (steps - Math.abs(k) + 0.5) * s
          ctx.fillRect(cx - half, cy + k * s - s / 2, half * 2, s + 0.5)
        }
      })
    }

    const border = (inset, thickness, c) => {
      ctx.strokeStyle = c
      ctx.lineWidth = thickness
      ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2)
    }
    border(38, 60, dark)
    border(80, 8, ochre)
    border(96, 5, dark)
    const motifs = [['#e9e1d3', red], [ochre, dark], ['#e9e1d3', blue]]
    for (let i = 0; i < 19; i++) {
      const x = 38 + (i * (w - 76)) / 18
      diamond(x, 38, 21, motifs[i % 3])
      diamond(x, h - 38, 21, motifs[i % 3])
    }
    for (let i = 1; i < 16; i++) {
      const y = 38 + (i * (h - 76)) / 16
      diamond(38, y, 21, motifs[i % 3])
      diamond(w - 38, y, 21, motifs[i % 3])
    }
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 4; col++) {
        const x = 200 + col * 208
        const y = 210 + row * 240
        const flip = (row + col) % 2
        diamond(x, y, 96, flip ? [dark, red, ochre, dark, '#e9e1d3'] : [blue, '#e9e1d3', dark, ochre, red])
        if (col < 3 && row < 2) diamond(x + 104, y + 120, 30, [flip ? red : dark, '#e9e1d3', ochre])
      }
    }

    // Worn wool
    for (let i = 0; i < 260; i++) {
      ctx.globalAlpha = random() * 0.12
      ctx.fillStyle = '#efe8dc'
      ctx.beginPath()
      ctx.ellipse(random() * w, random() * h, 10 + random() * 60, 4 + random() * 16, 0, 0, 7)
      ctx.fill()
    }
    ctx.globalAlpha = 1
    addGrain(ctx, w, h, 38, random)
    return toTexture(canvas, { color: true })
  })
}

export function getPaintingTexture() {
  return cached('painting', () => {
    const w = 768
    const h = 480
    const random = createRandom(12)
    const [canvas, ctx] = createCanvas(w, h)
    ctx.fillStyle = '#e8dccb'
    ctx.fillRect(0, 0, w, h)
    const shapes = [
      ['#2f5d62', 430, 170, 170], ['#dfa126', 330, 90, 120], ['#1d2f3a', 600, 330, 150],
      ['#f4f0e8', 190, 230, 130], ['#d98a5f', 410, 370, 90], ['#b9b77a', 90, 130, 90],
      ['#17181c', 300, 330, 60], ['#4f8a83', 640, 130, 100], ['#eabfa0', 130, 400, 80]
    ]
    for (const [c, x, y, r] of shapes) {
      for (let i = 0; i < 26; i++) {
        ctx.save()
        ctx.translate(x + (random() - 0.5) * r, y + (random() - 0.5) * r)
        ctx.rotate((random() - 0.5) * 0.7)
        ctx.globalAlpha = 0.35 + random() * 0.5
        ctx.fillStyle = c
        ctx.fillRect(-r * 0.5, -r * 0.14, r * (0.5 + random() * 0.6), r * (0.15 + random() * 0.25))
        ctx.restore()
      }
    }
    addGrain(ctx, w, h, 22, random)
    return toTexture(canvas, { color: true })
  })
}

/** Ambient occlusion for a wall: darker towards the floor and the corners. */
export function getWallAoTexture() {
  return cached('wall-ao', () => {
    const size = 256
    const [canvas, ctx] = createCanvas(size, size)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, size, size)
    const shade = (x0, y0, x1, y1, alpha) => {
      const g = ctx.createLinearGradient(x0, y0, x1, y1)
      g.addColorStop(0, `rgba(0,0,0,${alpha})`)
      g.addColorStop(0.4, `rgba(0,0,0,${alpha * 0.3})`)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, size, size)
    }
    shade(0, size, 0, size * 0.7, 0.45)
    shade(0, 0, size * 0.16, 0, 0.35)
    shade(size, 0, size * 0.84, 0, 0.35)
    const texture = toTexture(canvas)
    texture.channel = 1
    return texture
  })
}

/**
 * Ambient occlusion for the floor: room edges plus a soft contact shadow under
 * each footprint ({ x, z, w, d } in meters, relative to the room center).
 */
export function createFloorAoTexture(roomSize, footprints) {
  const size = 512
  const scale = size / roomSize
  const [canvas, ctx] = createCanvas(size, size)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, size, size)

  // Shapes are drawn off-canvas; only their blurred shadow lands on it
  const blurred = (blur, alpha, draw) => {
    ctx.save()
    ctx.shadowColor = `rgba(0,0,0,${alpha})`
    ctx.shadowBlur = blur * scale
    ctx.shadowOffsetX = size * 4
    ctx.translate(-size * 4, 0)
    ctx.fillStyle = '#000'
    draw()
    ctx.restore()
  }
  blurred(0.8, 0.4, () => {
    const e = size * 0.2
    ctx.fillRect(-e, -e, size + 2 * e, e)
    ctx.fillRect(-e, size, size + 2 * e, e)
    ctx.fillRect(-e, -e, e, size + 2 * e)
    ctx.fillRect(size, -e, e, size + 2 * e)
  })
  for (const f of footprints) {
    blurred(0.4, 0.75, () => {
      ctx.fillRect(
        (f.x - f.w / 2 + roomSize / 2) * scale,
        (f.z - f.d / 2 + roomSize / 2) * scale,
        f.w * scale,
        f.d * scale
      )
    })
  }
  const texture = toTexture(canvas)
  texture.channel = 1
  return texture
}

/** Soft blob used to ground the whole diorama on the backdrop. */
export function getGroundShadowTexture() {
  return cached('ground', () => {
    const size = 256
    const [canvas, ctx] = createCanvas(size, size)
    ctx.shadowColor = 'rgba(0,0,0,1)'
    ctx.shadowBlur = size * 0.2
    ctx.shadowOffsetX = size * 4
    ctx.fillRect(-size * 4 + size * 0.25, size * 0.25, size * 0.5, size * 0.5)
    return toTexture(canvas)
  })
}
