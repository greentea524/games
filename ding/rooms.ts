// The other rooms, and which room is whose.
import { checkout } from './desk'
import { boilerRoom, fireDoor, laundry, phoneRoom } from './downstairs'
import { lobby } from './lobby'
import { dry, easel, inlay, type Easel, type Points } from './paint'
import type { View } from './scene'
import type { StageId } from './stages'

/** Dusty rose walls, with the light of the shaft behind the lift that is out. */
function liftHall(e: Easel): void {
  const { c, r, wash, box, ring, glow, hz } = e
  const { bossY, bellY, half, bottom } = e.view
  const wall = c.createRadialGradient(0, hz - 260, 60, 0, hz - 220, 960)
  wall.addColorStop(0, '#d9b58d')
  wall.addColorStop(0.42, '#a27a67')
  wall.addColorStop(1, '#48363c')
  c.fillStyle = wall
  c.fillRect(-half, 0, half * 2, bottom)
  // Paper in fans, as the decade liked it.
  c.globalAlpha = 0.13
  c.strokeStyle = '#3b2a2f'
  c.lineWidth = 3
  for (let y = hz - 130, row = 0; y > -60; y -= 44, row++) {
    for (let x = -half - 60 + (row % 2) * 44; x < half + 60; x += 88) {
      for (const q of [42, 28, 14]) {
        c.beginPath()
        c.arc(x, y, q, Math.PI, Math.PI * 2)
        c.stroke()
      }
    }
  }
  c.globalAlpha = 1
  box(-half - 10, hz - 122, half * 2 + 20, 124, '#5d4140', 0.8)
  box(-half - 10, hz - 134, half * 2 + 20, 15, '#b08d5e', 0.85, 2)
  for (let x = -half - 20; x < half + 20; x += 104) box(x + 10, hz - 104, 82, 80, '#4c3438', 0.5, 3)

  // The doorway it stepped out of, stepped in at the top, and the shaft beyond.
  const tall = Math.max(430, hz * 0.86)
  const steps = (by: number): Points => {
    const left: [number, number][] = [[-214 - by, hz], [-214 - by, hz - tall + 120 - by], [-170 - by, hz - tall + 120 - by], [-170 - by, hz - tall + 60 - by], [-112 - by, hz - tall + 60 - by], [-112 - by, hz - tall - by]]
    return [...left, ...left.map(([x, y]): [number, number] => [-x, y]).reverse()]
  }
  wash(steps(34), '#6b4f43', 0.9)
  wash(steps(22), '#c3a062', 0.88, 2)
  wash(steps(0), '#efdca9', 0.95, 2)
  c.save()
  c.beginPath()
  steps(0).forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](x, y))
  c.clip()
  for (let y = hz - 40; y > hz - tall - 40; y -= 118) {
    box(-230, y, 460, 12, '#b9a071', 0.55, 2)
    c.globalAlpha = 0.3
    c.strokeStyle = '#a58d63'
    c.lineWidth = 7
    c.beginPath()
    c.moveTo(-206, y)
    c.lineTo(206, y - 106)
    c.moveTo(206, y)
    c.lineTo(-206, y - 106)
    c.stroke()
    c.globalAlpha = 1
  }
  for (const x of [-196, 184]) box(x, hz - tall - 10, 13, tall + 12, '#a08a5f', 0.8, 2)
  c.restore()
  glow(0, hz - 230, 330, 300, 'rgba(255,240,196,.75)', 'rgba(255,240,196,0)')

  // A lift on either side that is minding its own business.
  for (const side of [-1, 1]) {
    const x = side * 520
    box(x - 158, hz - 416, 316, 418, '#7a5f4c', 0.9)
    box(x - 128, hz - 372, 256, 374, '#4c5a55', 0.92)
    box(x - 3, hz - 372, 6, 372, '#2f3a38', 0.8, 1)
    for (const k of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const y = hz - 340 + i * 88
        wash([[x + k * 12, y + 74], [x + k * 64, y], [x + k * 116, y + 74], [x + k * 64, y + 34]], '#a58e5c', 0.42, 2)
      }
    }
    wash([[x - 74, hz - 426], ...ring(x, hz - 426, 74, 60, Math.PI, Math.PI * 2, 18), [x + 74, hz - 426]], '#c9ad6c', 0.92)
    wash([[x - 4, hz - 428], [x - side * 40, hz - 466], [x + 4, hz - 430]], '#4a2b26', 0.9, 1)
  }
  // Pilasters with a lamp on each.
  for (const x of [-306, 306]) {
    box(x - 34, -20, 68, hz + 6, '#b79a79', 0.9)
    for (const k of [-18, 0, 18]) box(x + k - 3, -20, 6, hz - 30, '#7a5e50', 0.5, 1)
    box(x + 12, -20, 22, hz + 6, '#6d4f49', 0.4)
    box(x - 48, hz - 42, 96, 48, '#8a6d58', 0.92)
    const y = hz - 336
    glow(x, y - 20, 150, 170, 'rgba(255,232,178,.75)', 'rgba(255,232,178,0)')
    wash([[x - 24, y + 26], [x - 34, y - 44], [x, y - 58], [x + 34, y - 44], [x + 24, y + 26], [x, y + 46]], '#f3e3b4', 0.92, 2)
    for (const k of [-15, 0, 15]) box(x + k - 2, y - 46, 4, 80, '#b08d5e', 0.7, 1)
  }
  if (hz > 700) {
    // A ceiling for a tall screen: a cove, and one more lamp.
    box(-half - 10, -20, half * 2 + 20, 60, '#59413f', 0.9)
    box(-half - 10, 38, half * 2 + 20, 15, '#b08d5e', 0.8, 2)
  }

  // Tiles, and a runner coming out of the door.
  const floor = c.createLinearGradient(0, hz, 0, bottom)
  floor.addColorStop(0, '#b39a79')
  floor.addColorStop(0.5, '#8f7f70')
  floor.addColorStop(1, '#4a4348')
  c.fillStyle = floor
  c.fillRect(-half, hz, half * 2, bottom - hz)
  const vy = hz - 270
  const at = (k: number, y: number) => (k * (y - vy)) / (bellY - vy)
  for (let i = 0; i < 18; i++) {
    const y0 = vy + 270 * Math.pow(1.105, i)
    const y1 = vy + 270 * Math.pow(1.105, i + 1)
    if (y0 > bottom) break
    const ym = (y0 + y1) / 2
    for (let k = -16; k <= 16; k++) {
      const x = k * 128 + (i % 2) * 64
      if (Math.abs(at(x, y0)) > half + 90) continue
      wash([[at(x, y0), y0], [at(x + 42, ym), ym], [at(x, y1), y1], [at(x - 42, ym), ym]], '#4f4a50', 0.5, 2)
    }
  }
  const strip = (from: number, to: number, color: string, alpha: number) =>
    wash([[at(from, hz), hz], [at(to, hz), hz], [at(to, bottom + 20), bottom + 20], [at(from, bottom + 20), bottom + 20]], color, alpha, 3)
  strip(-440, 440, '#6e3138', 0.9)
  for (const k of [-1, 1]) {
    strip(k * 418, k * 398, '#c9a566', 0.85)
    strip(k * 384, k * 376, '#c9a566', 0.7)
  }
  for (let i = 0; i < 9; i++) {
    const y = hz + 26 + i * i * 9 + i * 34
    if (y > bottom) break
    const q = (y - vy) / (bellY - vy)
    for (const k of [-1, 0, 1]) wash([[at(k * 220 - 34, y), y], [at(k * 220, y), y - 12 * q], [at(k * 220 + 34, y), y], [at(k * 220, y), y + 12 * q]], '#8d4a49', 0.7, 2)
  }
  glow(0, bossY + 20, 430, 155, 'rgba(250,228,176,.55)', 'rgba(250,228,176,0)')
  inlay(e)

  // An ash stand and a bench, for whoever is still waiting.
  if (half > 620) {
    for (const side of [-1, 1]) {
      const x = side * 700
      box(x - 92, hz + 24, 184, 30, '#7e3f3f', 0.92)
      box(x - 92, hz + 50, 184, 14, '#5d2e33', 0.9, 2)
      for (const k of [-78, 62]) box(x + k, hz + 62, 16, 52, '#b08d5e', 0.9, 2)
      for (let i = 0; i < 6; i++) box(x - 80 + i * 28, hz + 28, 4, 20, '#a05a52', r() * 0.3 + 0.3, 1)
    }
  }
}

/** Midnight, and a moon in every window. */
function ballroom(e: Easel): void {
  const { c, r, wash, box, ring, glow, hz } = e
  const { bossY, bellY, half, bottom } = e.view
  const wall = c.createRadialGradient(0, hz - 260, 60, 0, hz - 220, 960)
  wall.addColorStop(0, '#8f9ab0')
  wall.addColorStop(0.4, '#5f6885')
  wall.addColorStop(1, '#2a2c42')
  c.fillStyle = wall
  c.fillRect(-half, 0, half * 2, bottom)
  box(-half - 10, hz - 92, half * 2 + 20, 94, '#454a66', 0.85)
  box(-half - 10, hz - 104, half * 2 + 20, 15, '#b9a878', 0.8, 2)

  // Tall windows, the middle one widest, with the town asleep behind them.
  const window = (x: number, wide: number, tall: number) => {
    const spring = hz - 60 - tall
    const arch = (by: number): Points => [[x - wide - by, hz - 60 + by], [x - wide - by, spring], ...ring(x, spring, wide + by, (wide + by) * 0.86, Math.PI, Math.PI * 2, 24), [x + wide + by, spring], [x + wide + by, hz - 60 + by]]
    wash(arch(26), '#3b3f5a', 0.9)
    wash(arch(15), '#c2b184', 0.85, 2)
    wash(arch(0), '#cfdce0', 0.95, 2)
    c.save()
    c.beginPath()
    arch(0).forEach(([px, py], i) => c[i ? 'lineTo' : 'moveTo'](px, py))
    c.clip()
    glow(x, spring - 10, wide * 1.9, wide * 1.9, 'rgba(255,250,226,.95)', 'rgba(255,250,226,0)')
    for (let i = 0; i < 7; i++) {
      const w = 26 + r() * 44
      const tx = x - wide + (i / 6) * wide * 2 - w / 2
      const up = 50 + r() * 90
      box(tx, hz - 60 - up, w, up, '#8495a8', 0.55, 3)
      if (r() < 0.6) box(tx + w * 0.4, hz - 40 - up, 8, 11, '#f0dda0', 0.9, 1)
    }
    c.restore()
    for (const k of [-1, 0, 1]) box(x + k * wide * 0.5 - 4, spring - wide * (k ? 0.68 : 0.84), 8, tall + wide * (k ? 0.68 : 0.84), '#a89b78', 0.75, 2)
    for (let y = hz - 60 - 128; y > spring - 10; y -= 128) box(x - wide, y, wide * 2, 7, '#a89b78', 0.7, 2)
  }
  const tall = Math.max(300, hz * 0.58)
  for (const side of [-1, 1]) for (const x of [468, 800]) window(side * x, 104, tall - 40)
  window(0, 186, tall)

  // Drapes gathered at either side of the middle one.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const x = side * (206 + i * 30)
      const waist = side * (238 + i * 13)
      wash([[x - side * 18, -20], [x + side * 26, -20], [waist + side * 14, hz - 210], [x + side * 22, hz - 8], [x - side * 24, hz - 8], [waist - side * 9, hz - 210]], i % 2 ? '#7d3e52' : '#945061', 0.92, 4)
    }
    wash(ring(side * 258, hz - 208, 40, 11), '#d2b36a', 0.92, 2)
    wash([[side * 292, hz - 206], [side * 304, hz - 140], [side * 284, hz - 140]], '#d2b36a', 0.9, 2)
  }
  for (let i = -3; i <= 3; i++) wash([[i * 92 - 50, -20], [i * 92 + 50, -20], [i * 92 + 34, 40], [i * 92, 62], [i * 92 - 34, 40]], i % 2 ? '#7d3e52' : '#945061', 0.9, 4)

  // Parquet, laid in herringbone and polished for the evening.
  const floor = c.createLinearGradient(0, hz, 0, bottom)
  floor.addColorStop(0, '#a58a68')
  floor.addColorStop(0.5, '#806a5a')
  floor.addColorStop(1, '#3a3442')
  c.fillStyle = floor
  c.fillRect(-half, hz, half * 2, bottom - hz)
  const vy = hz - 270
  const at = (k: number, y: number) => (k * (y - vy)) / (bellY - vy)
  for (let i = 0; i < 20; i++) {
    const y0 = vy + 270 * Math.pow(1.092, i)
    const y1 = vy + 270 * Math.pow(1.092, i + 1)
    if (y0 > bottom) break
    for (let k = -18; k <= 18; k++) {
      const x = k * 96
      if (Math.abs(at(x, y0)) > half + 90) continue
      const lean = (k + 40) % 2 ? 48 : -48
      wash([[at(x + lean, y0), y0], [at(x + lean + 48, y0), y0], [at(x - lean + 48, y1), y1], [at(x - lean, y1), y1]], (i + k + 40) % 3 ? '#5f4b45' : '#9a7a58', 0.42, 2)
    }
  }
  // The windows again, lying on the floor.
  for (const [x, wide] of [[0, 210], [-468, 120], [468, 120]] as const) {
    const pts: Points = [[x - wide * 0.8, hz + 8], [x + wide * 0.8, hz + 8], [x * 1.25 + wide * 1.35, bossY + 190], [x * 1.25 - wide * 1.35, bossY + 190]]
    wash(pts, '#d5e0e4', 0.26, 6)
  }
  glow(0, bossY + 30, 430, 160, 'rgba(250,240,206,.5)', 'rgba(250,240,206,0)')
  inlay(e)

  // Little gilt chairs along the wall, for a screen wide enough.
  if (half > 560) {
    for (const side of [-1, 1]) {
      for (const x0 of [610, 730]) {
        const x = side * x0
        wash(ring(x, hz - 74, 32, 40), '#c9ab68', 0.88, 2)
        wash(ring(x, hz - 74, 20, 27), '#7d3e52', 0.85, 2)
        box(x - 36, hz - 26, 72, 16, '#945061', 0.92, 2)
        for (const k of [-33, 25]) box(x + k, hz - 12, 8, 62, '#c9ab68', 0.9, 1)
      }
    }
  }
}

const ROOMS: Record<StageId, (e: Easel) => void> = {
  trunk: lobby,
  lift: liftHall,
  chandelier: ballroom,
  bill: checkout,
  laundry,
  switchboard: phoneRoom,
  boiler: boilerRoom,
  firebell: fireDoor,
}

export function paintRoom(view: View, id: StageId): HTMLCanvasElement {
  const e = easel(view)
  ROOMS[id](e)
  return dry(e)
}
