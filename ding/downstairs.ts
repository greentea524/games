// The four rooms under the hotel, where the guests are not shown. They are
// plainer than the ones upstairs: whitewash, brick and pipe, and one lamp on a
// wire where there would have been a chandelier.
import { inlay, type Easel, type Points } from './paint'

/** The back wall, with what light there is behind the boss. */
function wall({ c, hz, view: { half, bottom } }: Easel, light: string, middle: string, dark: string): void {
  const g = c.createRadialGradient(0, hz - 260, 60, 0, hz - 220, 960)
  g.addColorStop(0, light)
  g.addColorStop(0.45, middle)
  g.addColorStop(1, dark)
  c.fillStyle = g
  c.fillRect(-half, 0, half * 2, bottom)
}

/** The floor's own light, and how far apart two lines on it are, that far away. */
function ground({ c, hz, view: { half, bottom, bellY } }: Easel, far: string, middle: string, near: string) {
  const g = c.createLinearGradient(0, hz, 0, bottom)
  g.addColorStop(0, far)
  g.addColorStop(0.5, middle)
  g.addColorStop(1, near)
  c.fillStyle = g
  c.fillRect(-half, hz, half * 2, bottom - hz)
  const vy = hz - 270
  return { at: (k: number, y: number) => (k * (y - vy)) / (bellY - vy), row: (i: number) => vy + 270 * Math.pow(1.105, i) }
}

/** Tiles on the floor, square to the wall. `odd` picks the ones that are darker. */
function tiles(e: Easel, on: ReturnType<typeof ground>, wide: number, color: string, alpha: number, odd: (k: number, i: number) => boolean): void {
  const { view: { half, bottom }, wash } = e
  const n = Math.ceil(1700 / wide)
  for (let i = 0; i < 18; i++) {
    const [y0, y1] = [on.row(i), on.row(i + 1)]
    if (y0 > bottom) break
    for (let k = -n; k <= n; k++) {
      if (!odd(k + 40, i) || Math.abs(on.at(k * wide, y0)) > half + 130) continue
      wash([[on.at(k * wide, y0), y0], [on.at((k + 1) * wide, y0), y0], [on.at((k + 1) * wide, y1), y1], [on.at(k * wide, y1), y1]], color, alpha, 2)
    }
  }
}

/** Bricks, or tiles, in rows. Only some of them are touched in, as a painter would. */
function courses({ r, box, hz, view: { half } }: Easel, w: number, h: number, colors: readonly string[], share: number, alpha: number, from = -30): void {
  for (let y = hz - h, row = 0; y > from; y -= h, row++) {
    for (let x = -Math.ceil(half / w) * w - (row % 2) * (w / 2); x < half; x += w) {
      if (r() < share) box(x + 2, y + 2, w - 4, h - 4, colors[Math.floor(r() * colors.length)], alpha, 2)
    }
  }
}

/** A run of pipe along the wall, with its collars. */
function pipe({ box, view: { half } }: Easel, y: number, thick: number, color: string, shade: string, collar: string, every: number): void {
  box(-half - 10, y, half * 2 + 20, thick, color, 0.92, 2)
  box(-half - 10, y + thick * 0.6, half * 2 + 20, thick * 0.4, shade, 0.6, 1)
  for (let x = -Math.ceil(half / every) * every + every / 2; x < half; x += every) box(x - 13, y - 6, 26, thick + 12, collar, 0.92, 2)
}

/** A bulb in a tin shade, on its wire. */
function bulb({ wash, box, ring, glow }: Easel, x: number, y: number, shade: string, light: string): void {
  box(x - 2, -20, 4, y - 10, '#2f2a28', 0.8, 1)
  glow(x, y + 34, 260, 220, `rgba(${light},.6)`, `rgba(${light},0)`)
  wash([[x - 62, y + 18], [x - 22, y - 18], [x + 22, y - 18], [x + 62, y + 18]], shade, 0.94, 2)
  wash(ring(x, y + 20, 17, 13, 0, Math.PI, 12), '#fff3c4', 0.95, 1)
}

/** Whitewash and tile, with the street going by in a window up at the ceiling. */
export function laundry(e: Easel): void {
  const { c, r, wash, box, ring, glow, hz } = e
  const { bossY, half } = e.view
  wall(e, '#ece4d6', '#b3a8b4', '#5d5470')
  // White tiles to the height of a hand, and a lilac band to finish them.
  c.save()
  c.beginPath()
  c.rect(-half - 10, hz - 330, half * 2 + 20, 340)
  c.clip()
  box(-half - 10, hz - 330, half * 2 + 20, 340, '#e2ddd6', 0.5)
  courses(e, 62, 41, ['#cfc8cc', '#f1ece0', '#bdb3c2'], 0.62, 0.42, hz - 340)
  c.restore()
  box(-half - 10, hz - 346, half * 2 + 20, 20, '#7d6c93', 0.85, 2)

  // Two windows at the pavement, and whoever is passing.
  const up = hz - 600
  for (const side of [-1, 1]) {
    const x = side * 330
    if (up < 60) break
    box(x - 118, up - 14, 236, 112, '#6d6078', 0.92)
    box(x - 104, up, 208, 84, '#f3e9c8', 0.95, 2)
    glow(x, up + 46, 210, 170, 'rgba(255,246,212,.65)', 'rgba(255,246,212,0)')
    for (const k of [-26, 20]) {
      const foot = x + k * side + side * 18
      wash([[foot - 9, up], [foot + 9, up], [foot + 8, up + 58], [foot - 7, up + 58]], '#5c5566', 0.8, 2)
      wash([[foot - 9, up + 56], [foot + 9, up + 56], [foot + 24, up + 76], [foot - 9, up + 76]], '#3c3645', 0.88, 2)
    }
    for (const k of [-52, 0, 52]) box(x + k - 3, up, 6, 84, '#6d6078', 0.9, 1)
  }

  // Shelves of clean sheets, folded by somebody who cared.
  for (const side of [-1, 1]) {
    const x = side * 545
    box(x - 172, hz - 432, 344, 436, '#8a7a86', 0.93)
    for (let j = 0; j < 4; j++) {
      const y = hz - 420 + j * 104
      box(x - 158, y, 316, 90, '#4f455d', 0.86, 2)
      for (let i = 0; i < 3; i++) {
        const n = 2 + Math.floor(r() * 3)
        for (let k = 0; k < n; k++) box(x - 146 + i * 101, y + 88 - (k + 1) * 19, 88, 17, ['#eee6d2', '#d9ccd6', '#b9c9cc', '#e4c9bd'][Math.floor(r() * 4)], 0.92, 2)
      }
      box(x - 172, y + 88, 344, 13, '#a5949c', 0.9, 2)
    }
  }
  // A copper either side, on the boil.
  for (const side of [-1, 1]) {
    const x = side * 296
    glow(x, hz - 200, 110, 130, 'rgba(255,255,248,.7)', 'rgba(255,255,248,0)')
    wash([[x - 64, hz - 118], ...ring(x, hz - 62, 74, 62, Math.PI, 0, 16), [x + 64, hz - 118]], '#b9744c', 0.94, 2)
    wash([[x - 66, hz - 118], ...ring(x, hz - 66, 80, 68, Math.PI, 0, 16), [x + 66, hz - 118]], '#b9744c', 0.9, 2)
    wash(ring(x, hz - 88, 81, 9, Math.PI, 0, 14), '#e0a779', 0.7, 1)
    wash(ring(x, hz - 118, 68, 15), '#e7ddd0', 0.95, 2)
    wash([[x + 20, hz - 108], [x + 60, hz - 108], [x + 70, hz - 40], [x + 34, hz - 4]], '#7a4632', 0.42, 2)
    for (const k of [-44, 32]) box(x + k, hz - 4, 12, 26, '#4f455d', 0.9, 1)
  }
  if (hz > 700) {
    pipe(e, 24, 26, '#9d8fa4', '#5d5470', '#c9b88f', 260)
    bulb(e, 0, 120, '#5e8d86', '255,247,210')
  }

  const on = ground(e, '#cdc3bd', '#9d92a2', '#4b4460')
  tiles(e, on, 104, '#6f6484', 0.5, (k, i) => (k + i) % 2 === 0)
  // Wet, where it always is.
  for (const [x, y, q] of [[-250, bossY + 60, 1], [270, bossY + 96, 1.3]] as const) wash(ring(x, y, 92 * q, 19 * q), '#e6e4e0', 0.42, 3)
  glow(0, bossY + 26, 440, 160, 'rgba(255,250,232,.5)', 'rgba(255,250,232,0)')
  inlay(e)
}

/** Mustard paper gone brown at the edges, and a clock for everywhere but here. */
export function phoneRoom(e: Easel): void {
  const { c, r, wash, box, ring, glow, hz } = e
  const { bossY, half } = e.view
  wall(e, '#f0e0ae', '#b3a06a', '#4b4a3c')
  // Paper with a sprig on it, every so often.
  c.globalAlpha = 0.16
  c.strokeStyle = '#5b5a34'
  c.lineWidth = 4
  for (let y = hz - 190, row = 0; y > -30; y -= 62, row++) {
    for (let x = -Math.ceil(half / 76) * 76 + (row % 2) * 38; x < half; x += 76) {
      c.beginPath()
      c.moveTo(x, y + 14)
      c.quadraticCurveTo(x + 2, y, x - 9, y - 9)
      c.moveTo(x, y + 6)
      c.quadraticCurveTo(x + 6, y - 2, x + 13, y - 5)
      c.stroke()
    }
  }
  c.globalAlpha = 1
  // Green to the rail, as every office of the time was.
  box(-half - 10, hz - 156, half * 2 + 20, 160, '#5f6f52', 0.88)
  box(-half - 10, hz - 170, half * 2 + 20, 17, '#8a6238', 0.9, 2)
  for (let x = -Math.ceil(half / 118) * 118; x < half; x += 118) box(x + 12, hz - 138, 94, 116, '#4a5a44', 0.5, 3)

  // The wires, all of which come here.
  const top = Math.max(150, hz - 640)
  for (let i = 0; i < 7; i++) {
    const x = (i - 3) * 27
    c.globalAlpha = 0.75
    c.strokeStyle = i % 3 ? '#4a4033' : '#93432f'
    c.lineWidth = 6
    c.beginPath()
    c.moveTo(x, hz)
    c.lineTo(x, top + 40)
    c.quadraticCurveTo(x, top, x + (i - 3) * 60, top - 16)
    c.lineTo((i - 3 || 1) * 460, top - 20 - Math.abs(i - 3) * 10)
    c.stroke()
    c.globalAlpha = 1
  }
  for (const y of [hz - 420, hz - 250]) box(-100, y, 200, 15, '#8a6238', 0.88, 2)

  // Clocks, and none of them agree.
  const cy = hz - 392
  for (const [i, x] of [-522, -300, 300, 522].entries()) {
    if (cy < 60) break
    glow(x, cy, 130, 120, 'rgba(255,246,206,.4)', 'rgba(255,246,206,0)')
    wash(ring(x, cy, 63, 61), '#6b4527', 0.94, 2)
    wash(ring(x, cy, 50, 48), '#f3e9cd', 0.95, 2)
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2
      wash(ring(x + Math.cos(a) * 40, cy + Math.sin(a) * 38, 2.6, 2.6, 0, Math.PI * 2, 6), '#3a2c22', 0.8, 0.5)
    }
    for (const [a, long, wide] of [[i * 1.7 + 0.6, 24, 4], [i * 2.9 + 2, 35, 2.6]]) {
      const [dx, dy] = [Math.cos(a), Math.sin(a)]
      wash([[x - dy * wide, cy + dx * wide], [x + dx * long, cy + dy * long], [x + dy * wide, cy - dx * wide]], '#2b2220', 0.92, 0.6)
    }
    box(x - 42, cy + 76, 84, 21, '#c9a45c', 0.9, 2)
    for (let k = 0; k < 4; k++) box(x - 32 + k * 17, cy + 82, 11, 8, '#5b4024', 0.7, 1)
  }

  // Two desks with nobody at them, and what they left.
  for (const side of [-1, 1]) {
    const x = side * 500
    box(x - 190, hz - 124, 380, 26, '#a9743f', 0.94, 2)
    for (const k of [-176, 78]) {
      box(x + k, hz - 100, 98, 124, '#7c4d28', 0.93, 2)
      for (let j = 0; j < 3; j++) {
        box(x + k + 9, hz - 90 + j * 37, 80, 29, '#5e381d', 0.7, 2)
        wash(ring(x + k + 49, hz - 75 + j * 37, 6, 5, 0, Math.PI * 2, 8), '#c9a45c', 0.9, 1)
      }
    }
    const lamp = x - side * 118
    glow(lamp, hz - 150, 150, 100, 'rgba(255,240,180,.75)', 'rgba(255,240,180,0)')
    box(lamp - 4, hz - 196, 8, 72, '#c9a45c', 0.92, 1)
    wash([[lamp - 52, hz - 180], [lamp - 36, hz - 212], [lamp + 36, hz - 212], [lamp + 52, hz - 180]], '#3f7a5c', 0.95, 2)
    for (let k = 0; k < 6; k++) {
      const px = x + side * 40 + (r() - 0.5) * 150
      wash([[px - 24, hz - 126], [px - 18 + r() * 8, hz - 140 - r() * 26], [px + 24, hz - 144 - r() * 16], [px + 26, hz - 126]], '#efe5c9', 0.85, 2)
    }
  }
  if (hz > 700) {
    box(-half - 10, -20, half * 2 + 20, 56, '#5c5a40', 0.92)
    box(-half - 10, 34, half * 2 + 20, 13, '#8a6238', 0.85, 2)
    for (const x of [-300, 300]) bulb(e, x, 130, '#3f6b57', '255,240,180')
  }

  // Boards, running away from you.
  const on = ground(e, '#c79a62', '#94693f', '#3e2c22')
  const { bottom } = e.view
  for (let k = -15; k <= 15; k++) {
    const x = k * 96
    if (Math.abs(on.at(x, hz)) > half + 60) continue
    wash([[on.at(x, hz), hz], [on.at(x + 5, hz), hz], [on.at(x + 5, bottom), bottom], [on.at(x, bottom), bottom]], '#54361f', 0.55, 1)
    for (let i = 0; i < 2; i++) {
      const y = hz + 30 + r() * (bottom - hz - 60)
      wash([[on.at(x, y), y], [on.at(x + 96, y), y], [on.at(x + 96, y + 5), y + 5], [on.at(x, y + 5), y + 5]], '#54361f', 0.5, 1)
    }
    if (k % 3 === 0) wash([[on.at(x, hz), hz], [on.at(x + 96, hz), hz], [on.at(x + 96, bottom), bottom], [on.at(x, bottom), bottom]], '#6f4a2a', 0.26, 2)
  }
  glow(0, bossY + 26, 440, 160, 'rgba(255,240,190,.45)', 'rgba(255,240,190,0)')
  inlay(e)
}

/** Brick, and pipes to everywhere. Hot: it is all ochre but for the coal. */
export function boilerRoom(e: Easel): void {
  const { r, wash, box, ring, glow, hz } = e
  const { bossY, bellY } = e.view
  wall(e, '#f3d7a2', '#bd7d4e', '#4a2a26')
  courses(e, 86, 40, ['#a8603c', '#d19a68', '#8d4a31', '#c98556'], 0.58, 0.4)
  // An arch to stand in, whitewashed once.
  const tall = Math.max(420, hz * 0.76)
  const arch = (by: number): Points => [[-236 - by, hz], [-236 - by, hz - tall + 210], ...ring(0, hz - tall + 210, 236 + by, 210 + by, Math.PI, Math.PI * 2, 28), [236 + by, hz - tall + 210], [236 + by, hz]]
  wash(arch(30), '#7b4430', 0.88, 3)
  wash(arch(0), '#f0dcb0', 0.92, 3)
  for (let i = 0; i < 15; i++) {
    const a = Math.PI + ((i + 0.5) / 15) * Math.PI
    const [x, y] = [Math.cos(a) * 252, hz - tall + 210 + Math.sin(a) * 226]
    wash(ring(x, y, 19, 15, a, a + Math.PI * 2, 4), '#c0764c', 0.7, 2)
  }
  glow(0, hz - 220, 300, 320, 'rgba(255,238,190,.7)', 'rgba(255,238,190,0)')

  // Tanks, with a gauge on each that nobody has read.
  for (const side of [-1, 1]) {
    const x = side * 520
    wash([[x - 116, hz + 6], [x - 116, hz - 330], ...ring(x, hz - 330, 116, 66, Math.PI, Math.PI * 2, 18), [x + 116, hz - 330], [x + 116, hz + 6]], '#5c7069', 0.94, 3)
    box(x + 46, hz - 330, 62, 334, '#35433f', 0.4, 2)
    box(x - 92, hz - 330, 13, 310, '#93a89a', 0.55, 2)
    for (const y of [hz - 300, hz - 176, hz - 52]) {
      box(x - 122, y, 244, 17, '#8a6a3f', 0.9, 2)
      for (let k = 0; k < 9; k++) wash(ring(x - 106 + k * 26, y + 8, 3.6, 3.6, 0, Math.PI * 2, 6), '#e0bd78', 0.9, 0.6)
    }
    wash(ring(x, hz - 236, 36, 36), '#b98d46', 0.95, 2)
    wash(ring(x, hz - 236, 26, 26), '#f3e6c4', 0.95, 1)
    wash([[x - 3, hz - 236], [x + side * 17, hz - 252], [x + 3, hz - 233]], '#a3392e', 0.95, 0.6)
  }
  // The coal, and what it is moved with.
  for (const side of [-1, 1]) {
    const x = side * 322
    const pts: [number, number][] = [[x - 120, hz + 16]]
    for (let i = 0; i <= 10; i++) pts.push([x - 104 + i * 21, hz - 26 - Math.sin((i / 10) * Math.PI) * 74 - r() * 18])
    wash([...pts, [x + 120, hz + 16]], '#3c3338', 0.94, 3)
    for (let i = 0; i < 12; i++) {
      const [px, py] = [x + (r() - 0.5) * 160, hz - 10 - r() * 52]
      wash([[px - 13, py], [px - 3, py - 11], [px + 12, py - 6], [px + 8, py + 6]], r() < 0.5 ? '#5d5257' : '#241f24', 0.7, 2)
    }
    wash([[x + side * 34 - 5, hz - 58], [x + side * 72 - 5, hz - 232], [x + side * 72 + 5, hz - 230], [x + side * 34 + 6, hz - 56]], '#b98656', 0.94, 1)
  }
  if (hz > 700) {
    pipe(e, 18, 44, '#8c9a8d', '#4c5a55', '#b98d46', 300)
    pipe(e, 78, 24, '#b5633f', '#6d3526', '#b98d46', 190)
  } else pipe(e, 20, 26, '#8c9a8d', '#4c5a55', '#b98d46', 300)

  // Flags, and an iron grating at each of the spots.
  const on = ground(e, '#b98a62', '#8c6350', '#33211f')
  tiles(e, on, 146, '#5c3a30', 0.42, (k, i) => (k * 7 + i * 5) % 3 === 0)
  glow(0, bossY + 26, 440, 160, 'rgba(255,214,140,.55)', 'rgba(255,214,140,0)')
  inlay(e)
  for (const x of e.view.spots) for (let k = -2; k <= 2; k++) wash([[x + k * 24 - 4, bellY - 16], [x + k * 24 + 4, bellY - 16], [x + k * 27 + 5, bellY + 16], [x + k * 27 - 5, bellY + 16]], '#33302c', 0.75, 1)
}

/** Cold, green and nearly outside: a stair, an iron door, and rules on the wall. */
export function fireDoor(e: Easel): void {
  const { c, r, wash, box, ring, glow, hz } = e
  const { bossY, half, bottom } = e.view
  wall(e, '#dfe8d4', '#8fa9a0', '#2c3f4c')
  courses(e, 94, 45, ['#7d9992', '#b9ccbb', '#6b8789'], 0.42, 0.34)
  box(-half - 10, hz - 176, half * 2 + 20, 180, '#4f7069', 0.8)
  box(-half - 10, hz - 190, half * 2 + 20, 15, '#c9b46d', 0.8, 2)

  // The door itself, behind the boss, and the morning round the edges of it.
  const tall = Math.max(430, hz * 0.78)
  box(-222, hz - tall - 26, 444, tall + 30, '#3d565b', 0.94)
  box(-190, hz - tall, 380, tall + 2, '#fdf3cf', 0.95, 2)
  box(-178, hz - tall + 12, 356, tall - 10, '#c3d0bd', 0.94, 2)
  for (const x of [-158, 8]) for (let i = 0; i < 3; i++) box(x, hz - tall + 40 + i * ((tall - 60) / 3), 150, (tall - 60) / 3 - 26, '#a7baac', 0.7, 3)
  for (const x of [-168, 168]) for (let y = hz - tall + 28; y < hz; y += 52) wash(ring(x, y, 5, 5, 0, Math.PI * 2, 8), '#6f8580', 0.85, 1)
  glow(0, hz - 260, 320, 330, 'rgba(255,250,224,.62)', 'rgba(255,250,224,0)')
  // The way out, for anybody who can get past.
  if (hz - tall > 96) {
    box(-86, hz - tall - 92, 172, 58, '#2f6b52', 0.95, 2)
    glow(0, hz - tall - 62, 170, 90, 'rgba(210,255,214,.45)', 'rgba(210,255,214,0)')
    c.globalAlpha = 0.95
    c.strokeStyle = '#f1efd2'
    c.lineWidth = 7
    c.beginPath()
    const y = hz - tall - 78
    // E, X, I and T.
    for (const [x0, y0, x1, y1] of [[-58, 0, -58, 30], [-58, 0, -36, 0], [-58, 15, -40, 15], [-58, 30, -36, 30], [-18, 0, 6, 30], [6, 0, -18, 30], [24, 0, 24, 30], [40, 0, 64, 0], [52, 0, 52, 30]]) {
      c.moveTo(x0, y + y0)
      c.lineTo(x1, y + y1)
    }
    c.stroke()
    c.globalAlpha = 1
  }

  for (const side of [-1, 1]) {
    // Stairs, that go up to where the carpet starts.
    const x0 = side * 640
    for (let i = 0; i < 7; i++) {
      const w = 330 - i * 40
      box(side > 0 ? x0 + 120 - w : x0 - 120, hz - (i + 1) * 46, w, 48, i % 2 ? '#7f958f' : '#94a99e', 0.93, 2)
      box(side > 0 ? x0 + 120 - w - 5 : x0 - 120, hz - (i + 1) * 46 - 3, w + 5, 9, '#d9dcc2', 0.8, 1)
    }
    c.globalAlpha = 0.9
    c.strokeStyle = '#39505a'
    c.lineWidth = 10
    c.beginPath()
    c.moveTo(x0 - side * 212, hz)
    c.lineTo(x0 - side * 212, hz - 130)
    c.lineTo(x0 + side * 70, hz - 452)
    c.stroke()
    c.lineWidth = 6
    c.beginPath()
    for (let i = 1; i < 6; i++) {
      c.moveTo(x0 - side * (212 - i * 40), hz - 40 - i * 46)
      c.lineTo(x0 - side * (212 - i * 40), hz - 130 - i * 46)
    }
    c.stroke()
    c.globalAlpha = 1
    // What to do in case of one, in a frame.
    const x = side * 318
    const y = hz - 420
    if (y > 40) {
      box(x - 62, y - 10, 124, 166, '#6d4f34', 0.93, 2)
      box(x - 52, y, 104, 146, '#f3ead0', 0.95, 2)
      box(x - 38, y + 14, 76, 17, '#b8473c', 0.88, 1)
      for (let i = 0; i < 7; i++) box(x - 38, y + 46 + i * 13, 46 + r() * 30, 5, '#5a6a6a', 0.6, 1)
    }
    // Buckets on hooks, filled with sand and cigar ends.
    for (const k of [-42, 42]) {
      const bx = x + k
      c.globalAlpha = 0.85
      c.strokeStyle = '#4c5a58'
      c.lineWidth = 4
      c.beginPath()
      c.arc(bx, hz - 128, 27, Math.PI, 0)
      c.stroke()
      c.globalAlpha = 1
      wash([[bx - 30, hz - 130], [bx + 30, hz - 130], [bx + 21, hz - 72], [bx - 21, hz - 72]], '#a8463f', 0.92, 2)
      wash(ring(bx, hz - 130, 30, 8), '#dcc08a', 0.94, 1)
    }
  }
  if (hz > 700) {
    pipe(e, 20, 26, '#a8463f', '#5f2a30', '#c9b46d', 240)
    for (const x of [-300, 300]) bulb(e, x, 128, '#4a6b66', '244,250,214')
  }

  const on = ground(e, '#c2c8b0', '#83978f', '#27363f')
  tiles(e, on, 128, '#4d6664', 0.44, (k, i) => (k + i) % 2 === 0)
  // A stripe to keep clear of, all the way from the door.
  for (const k of [-1, 1]) {
    wash([[on.at(k * 470, hz), hz], [on.at(k * 494, hz), hz], [on.at(k * 494, bottom), bottom], [on.at(k * 470, bottom), bottom]], '#d5b451', 0.78, 2)
  }
  glow(0, bossY + 26, 440, 160, 'rgba(255,252,226,.5)', 'rgba(255,252,226,0)')
  inlay(e)
}
