// Stage four's room: the checkout, which is the front desk, where a desk bell
// belongs and where the bill is made up. Bottle green and mahogany, and dark behind the boss: it is a
// sheet of paper, so it is the one that has to be read against shade.
import { inlay, type Easel } from './paint'

export function checkout(e: Easel): void {
  const { c, r, wash, box, ring, glow, hz } = e
  const { bossY, bellY, half, bottom } = e.view

  // ---- wall ----
  const wall = c.createRadialGradient(0, hz - 260, 60, 0, hz - 220, 960)
  wall.addColorStop(0, '#7d8f68')
  wall.addColorStop(0.45, '#456350')
  wall.addColorStop(1, '#1d302d')
  c.fillStyle = wall
  c.fillRect(-half, 0, half * 2, bottom)
  // A narrow stripe, for the look of the thing.
  c.globalAlpha = 0.14
  c.fillStyle = '#e8dba4'
  for (let x = -Math.ceil(half / 46) * 46; x < half + 46; x += 46) c.fillRect(x, 0, 5, hz)
  c.globalAlpha = 1

  // ---- keys and letters, a hole for every room ----
  const tall = Math.max(420, hz * 0.79)
  const top = hz - tall
  box(-318, top - 14, 636, tall + 16, '#4b2a20', 0.94)
  box(-336, top - 34, 672, 26, '#a27a44', 0.92, 2)
  const across = 9
  const w = 604 / across
  const down = Math.floor((tall - 158) / 56)
  for (let i = 0; i < across; i++) {
    for (let j = 0; j < down; j++) {
      const x = -302 + i * w
      const y = top + 6 + j * 56
      box(x + 4, y, w - 8, 47, '#231713', 0.86, 2)
      const what = r()
      if (what < 0.42) {
        // A key on its hook, with its tag.
        box(x + w / 2 - 3, y + 7, 6, 19, '#c79f4e', 0.85, 1)
        wash(ring(x + w / 2, y + 32, 9, 9, 0, Math.PI * 2, 12), '#c79f4e', 0.8, 1)
      } else if (what < 0.68) {
        const lean = (r() - 0.5) * 12
        wash([[x + 13, y + 45], [x + 17 + lean, y + 12], [x + w - 17 + lean, y + 15], [x + w - 13, y + 45]], '#cdbf98', 0.72, 2)
        if (r() < 0.4) box(x + w - 28 + lean, y + 18, 7, 8, '#a8463f', 0.8, 1)
      }
    }
  }
  // The cupboards under them.
  box(-318, hz - 142, 636, 144, '#5d3425', 0.94)
  box(-330, hz - 154, 660, 18, '#a27a44', 0.9, 2)
  for (let i = 0; i < 4; i++) {
    const x = -304 + i * 153
    box(x, hz - 124, 141, 112, '#472619', 0.7, 3)
    wash(ring(x + (i % 2 ? 18 : 123), hz - 70, 7, 7, 0, Math.PI * 2, 10), '#c79f4e', 0.9, 1)
  }

  if (hz > 700) {
    box(-half - 10, -20, half * 2 + 20, 58, '#4b2a20', 0.94)
    box(-half - 10, 36, half * 2 + 20, 14, '#a27a44', 0.86, 2)
  }

  // ---- a clock over it, at checking-out time ----
  if (top > 150) {
    const y = top - 92
    glow(0, y, 190, 150, 'rgba(255,240,190,.4)', 'rgba(255,240,190,0)')
    wash(ring(0, y, 66, 64), '#7a4a2c', 0.94, 2)
    wash(ring(0, y, 52, 50), '#efe2ba', 0.95, 2)
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      wash([[Math.cos(a) * 40 - 2, y + Math.sin(a) * 39 - 2], [Math.cos(a) * 46 + 2, y + Math.sin(a) * 45 - 2], [Math.cos(a) * 46, y + Math.sin(a) * 45 + 2]], '#3a2a22', 0.8, 1)
    }
    wash([[-3, y + 6], [-2, y - 38], [3, y - 38], [4, y + 6]], '#2b2220', 0.92, 1)
    wash([[-6, y + 4], [-22, y - 16], [-18, y - 20], [4, y - 2]], '#2b2220', 0.92, 1)
  }

  // ---- a clerk's window either side, shut ----
  for (const side of [-1, 1]) {
    const x = side * 530
    box(x - 164, hz - 470, 328, 306, '#5d3425', 0.93)
    box(x - 178, hz - 488, 356, 24, '#a27a44', 0.9, 2)
    box(x - 134, hz - 440, 268, 252, '#8fa07a', 0.9, 2)
    glow(x, hz - 330, 150, 150, 'rgba(255,238,180,.6)', 'rgba(255,238,180,0)')
    for (let i = 0; i <= 8; i++) box(x - 134 + i * 32.5, hz - 440, 7, 252, '#b48d4b', 0.88, 1)
    for (const y of [hz - 378, hz - 262]) box(x - 134, y, 268, 8, '#b48d4b', 0.88, 1)
    wash([[x - 46, hz - 188], ...ring(x, hz - 192, 46, 46, Math.PI, Math.PI * 2, 14), [x + 46, hz - 188]], '#3a251c', 0.9, 2)

    // The counter in front of it, and a lamp with a green shade.
    box(x - 214, hz - 170, 428, 200, '#6b3c29', 0.95)
    box(x - 230, hz - 188, 460, 26, '#a27a44', 0.93, 2)
    for (let i = 0; i < 4; i++) box(x - 198 + i * 101, hz - 146, 88, 150, '#4e2b1e', 0.6, 3)
    box(x - 214, hz + 12, 428, 20, '#2d1b16', 0.8, 2)
    const at = x - side * 146
    glow(at, hz - 210, 170, 120, 'rgba(255,238,170,.7)', 'rgba(255,238,170,0)')
    box(at - 4, hz - 258, 8, 72, '#c79f4e', 0.92, 1)
    wash(ring(at, hz - 190, 26, 7), '#c79f4e', 0.92, 1)
    wash([[at - 58, hz - 246], [at - 44, hz - 280], [at + 44, hz - 280], [at + 58, hz - 246]], '#2f7d57', 0.95, 2)
    box(at - 56, hz - 249, 112, 6, '#f3e6b2', 0.9, 1)
    // On one the ledger, and on the other a till with its drawer out.
    const on = x + side * 66
    if (side < 0) {
      wash([[on - 74, hz - 188], [on - 66, hz - 212], [on, hz - 204], [on + 66, hz - 212], [on + 74, hz - 188]], '#e2d5ae', 0.94, 2)
      for (let i = 0; i < 4; i++) for (const k of [-1, 1]) box(on + (k < 0 ? -56 : 10), hz - 206 + i * 4, 46, 1.6, '#6a7f92', 0.5, 0.5)
    } else {
      wash([[on - 64, hz - 188], [on - 56, hz - 254], [on - 34, hz - 290], [on + 34, hz - 290], [on + 56, hz - 254], [on + 64, hz - 188]], '#9b7a3e', 0.95, 2)
      box(on - 30, hz - 284, 60, 22, '#efe2ba', 0.92, 1)
      for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) wash(ring(on - 40 + i * 20, hz - 244 + j * 16, 6, 5, 0, Math.PI * 2, 8), '#efe2ba', 0.9, 1)
      box(on - 78, hz - 206, 156, 18, '#6f5328', 0.95, 2)
    }
  }

  // ---- floor: marble, a square of each ----
  const floor = c.createLinearGradient(0, hz, 0, bottom)
  floor.addColorStop(0, '#a9a88b')
  floor.addColorStop(0.5, '#84907c')
  floor.addColorStop(1, '#3a4a45')
  c.fillStyle = floor
  c.fillRect(-half, hz, half * 2, bottom - hz)
  const vy = hz - 270
  const at = (k: number, y: number) => (k * (y - vy)) / (bellY - vy)
  for (let i = 0; i < 18; i++) {
    const y0 = vy + 270 * Math.pow(1.105, i)
    const y1 = vy + 270 * Math.pow(1.105, i + 1)
    if (y0 > bottom) break
    for (let k = -14; k <= 14; k++) {
      if ((k + i + 40) % 2) continue
      const x = k * 118
      if (Math.abs(at(x, y0)) > half + 130) continue
      wash([[at(x, y0), y0], [at(x + 118, y0), y0], [at(x + 118, y1), y1], [at(x, y1), y1]], '#2f4a41', 0.6, 2)
    }
  }
  glow(0, bossY + 26, 440, 160, 'rgba(250,240,190,.42)', 'rgba(250,240,190,0)')
  inlay(e)
}
