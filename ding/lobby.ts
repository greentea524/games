// Stage one's room: the hotel lobby. It is behind the title too.
import { inlay, type Easel, type Points } from './paint'

export function lobby(e: Easel): void {
  const { c, r, wash, box, ring, hz } = e
  const { bossY, bellY, half, bottom } = e.view

  // ---- wall ----
  const wall = c.createRadialGradient(0, hz - 250, 60, 0, hz - 200, 950)
  wall.addColorStop(0, '#d8c48c')
  wall.addColorStop(0.42, '#929277')
  wall.addColorStop(1, '#3c4d52')
  c.fillStyle = wall
  c.fillRect(-half, 0, half * 2, bottom)
  c.globalAlpha = 0.1
  c.fillStyle = '#2f3f42'
  for (let y = hz - 170, row = 0; y > -40; y -= 62, row++) {
    for (let x = -half - 40 + (row % 2) * 38; x < half + 40; x += 76) {
      c.beginPath()
      c.ellipse(x, y, 8, 17, 0, 0, 7)
      c.ellipse(x - 12, y + 9, 5, 11, 0.7, 0, 7)
      c.ellipse(x + 12, y + 9, 5, 11, -0.7, 0, 7)
      c.fill()
    }
  }
  c.globalAlpha = 1
  box(-half - 10, hz - 128, half * 2 + 20, 130, '#6d6350', 0.75)
  box(-half - 10, hz - 140, half * 2 + 20, 16, '#a08e68', 0.8, 2)
  for (let x = -half - 20; x < half + 20; x += 118) box(x + 12, hz - 108, 92, 82, '#5a5344', 0.45, 3)

  // The way in: a tall revolving door with the street bright behind it.
  wash([[-196, hz], [-196, hz - 330], ...ring(0, hz - 330, 196, 150, Math.PI, Math.PI * 2, 20), [196, hz - 330], [196, hz]], '#8a7a59', 0.9)
  wash([[-166, hz], [-166, hz - 328], ...ring(0, hz - 328, 166, 122, Math.PI, Math.PI * 2, 20), [166, hz - 328], [166, hz]], '#e0cf9f', 0.92)
  box(-166, hz - 336, 332, 14, '#8a7a59', 0.8, 2)
  for (const x of [-84, 0, 84]) box(x - 5, hz - 326, 10, 326, '#94845f', 0.7, 2)
  for (const x of [-150, -66, 18, 100]) wash([[x, hz - 60], [x + 34, hz - 250], [x + 46, hz - 250], [x + 14, hz - 60]], '#f4e9c6', 0.35)

  // Reception on the left: pigeonholes, keys and a desk.
  box(-760, hz - 436, 366, 262, '#5d5140', 0.85)
  for (let i = 0; i < 7; i++) {
    for (let j = 0; j < 5; j++) {
      box(-750 + i * 50, hz - 426 + j * 49, 41, 40, '#3e3a31', 0.6, 2)
      if (r() < 0.55) box(-734 + i * 50, hz - 408 + j * 49, 7, 16, '#c9a75a', 0.8, 1)
    }
  }
  box(-790, hz - 146, 420, 170, '#7a5a41', 0.9)
  box(-804, hz - 162, 448, 24, '#a98a5e', 0.9, 2)
  for (let i = 0; i < 4; i++) box(-776 + i * 100, hz - 122, 84, 128, '#6a4c38', 0.55, 3)

  // The lift on the right, with its dial. It is next.
  box(388, hz - 372, 330, 374, '#6f6850', 0.85)
  box(412, hz - 344, 282, 346, '#3f4a49', 0.85)
  c.globalAlpha = 0.6
  c.strokeStyle = '#b79d62'
  c.lineWidth = 5
  for (let x = 412; x <= 694; x += 35.2) {
    c.beginPath()
    c.moveTo(x, hz)
    c.lineTo(x, hz - 344)
    c.stroke()
  }
  c.lineWidth = 3
  for (let y = hz; y > hz - 344; y -= 57) {
    c.beginPath()
    for (let x = 412, i = 0; x <= 694; x += 35.2, i++) c[i ? 'lineTo' : 'moveTo'](x, y - (i % 2) * 57)
    c.stroke()
  }
  c.globalAlpha = 1
  wash([[463, hz - 388], ...ring(553, hz - 388, 90, 72, Math.PI, Math.PI * 2, 18), [643, hz - 388]], '#b9a16a', 0.9)
  wash([[549, hz - 390], [504, hz - 436], [557, hz - 394]], '#4a2b26', 0.9, 1)

  // Marble columns.
  for (const x of [-318, 318]) {
    box(x - 37, -20, 74, hz + 6, '#a39c82', 0.92)
    box(x + 8, -20, 27, hz + 6, '#6f7263', 0.45)
    box(x - 27, -20, 9, hz, '#d8cda6', 0.4, 2)
    for (let i = 0; i < 7; i++) {
      const y = r() * hz
      wash([[x - 30, y], [x + 6, y + 40], [x + 30, y + 34], [x + 4, y + 52]], '#5d6660', 0.16)
    }
    box(x - 52, hz - 44, 104, 50, '#867c60', 0.92)
  }

  // A chandelier, for a screen tall enough to have a ceiling.
  if (hz > 640) {
    const y = hz - 610
    box(-3, -10, 6, y - 40, '#8a7a59', 0.9, 1)
    wash(ring(0, y, 128, 26), '#a88d52', 0.8)
    for (let i = -4; i <= 4; i++) {
      const x = i * 29
      const drop = 24 + (4 - Math.abs(i)) * 11
      wash([[x - 8, y + 12], [x + 8, y + 12], [x, y + 20 + drop]], '#efe3b8', 0.6, 2)
      const g = c.createRadialGradient(x, y - 24, 2, x, y - 24, 42)
      g.addColorStop(0, 'rgba(255,240,190,.75)')
      g.addColorStop(1, 'rgba(255,240,190,0)')
      c.fillStyle = g
      c.fillRect(x - 42, y - 66, 84, 84)
    }
  }

  // ---- floor ----
  const floor = c.createLinearGradient(0, hz, 0, bottom)
  floor.addColorStop(0, '#a5966f')
  floor.addColorStop(0.5, '#8d8a72')
  floor.addColorStop(1, '#4b5554')
  c.fillStyle = floor
  c.fillRect(-half, hz, half * 2, bottom - hz)
  const vy = hz - 270
  const xAt = (k: number, y: number) => (k * 138 * (y - vy)) / (bellY - vy)
  for (let i = 0; i < 16; i++) {
    const y0 = vy + 270 * Math.pow(1.13, i)
    const y1 = vy + 270 * Math.pow(1.13, i + 1)
    if (y0 > bottom) break
    for (let k = -14; k < 14; k++) {
      if ((i + k) % 2) continue
      const pts: Points = [[xAt(k, y0), y0], [xAt(k + 1, y0), y0], [xAt(k + 1, y1), y1], [xAt(k, y1), y1]]
      if (Math.min(...pts.map((p) => Math.abs(p[0]))) > half + 60) continue
      wash(pts, '#5a5f55', 0.5, 2)
    }
  }
  const pool = c.createRadialGradient(0, 0, 20, 0, 0, 430)
  pool.addColorStop(0, 'rgba(244,226,170,.5)')
  pool.addColorStop(1, 'rgba(244,226,170,0)')
  c.save()
  c.translate(0, bossY + 20)
  c.scale(1, 0.36)
  c.fillStyle = pool
  c.fillRect(-430, -430, 860, 860)
  c.restore()

  inlay(e)

  // Palms, then the curtain, for a screen wide enough to see them.
  for (const side of [-1, 1]) {
    const x = side * 500
    const y = hz + 118
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 2 + (i - 4) * 0.36
      const len = 190 + r() * 60
      const ex = x + Math.cos(a) * len
      const ey = y - 110 + Math.sin(a) * len + Math.abs(i - 4) * 26
      const nx = -Math.sin(a) * 17
      const ny = Math.cos(a) * 17
      const mx = (x + ex) / 2
      const my = (y - 110 + ey) / 2 - 26
      wash([[x, y - 110], [mx + nx, my + ny], [ex, ey], [mx - nx, my - ny]], i % 2 ? '#3c5648' : '#4c6852', 0.8, 5)
    }
    wash([[x - 56, y - 112], [x + 56, y - 112], [x + 40, y], [x - 40, y]], '#7b4636', 0.92)
    box(x - 62, y - 126, 124, 22, '#94573f', 0.92, 2)
  }
  if (half > 660) {
    for (const side of [-1, 1]) {
      const edge = 660
      for (let x = half + 20, i = 0; x > edge; x -= 46, i++) {
        const x0 = side * x
        const x1 = side * Math.max(edge, x - 52)
        const sway = side * 16 * Math.sin(i * 1.7)
        wash([[x0, -10], [x1, -10], [x1 + sway, bottom * 0.5], [x1, bottom + 10], [x0, bottom + 10]], i % 2 ? '#5b2528' : '#73302f', 0.94, 4)
      }
    }
  }
}
