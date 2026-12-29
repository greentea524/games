// Draws the game: the room, the fight, and the cards of `cards.ts` over it.
//
// Everything is drawn afresh each frame but the rooms, which are painted once
// for each size of screen. Nothing here changes the game: `game.ts` decides
// what there is to see.
import * as art from './art'
import { drawOver, drawTitle, stairs, titleBell, titleSpots, type After, type LastFight, type Pick } from './cards'
import { BLUE, BRASS, CREAM, INK, RED, newDrawing, wob } from './ink'
import { letter, lettered } from './lettering'
import { bellPose } from './poses'
import { paintRoom } from './rooms'
import { HEARTS, roundOf, type Thing } from './rules'
import { MEETS, TAU, bellAt, clamp, ease, held, mix, thingAt, type Scene, type View } from './scene'
import { A_FLOOR, STAGES, type Level, type StageId } from './stages'

export type What =
  | { kind: 'puff'; size: number }
  | { kind: 'star'; size: number; color: string; behind?: boolean }
  | { kind: 'waves' }
  | { kind: 'word'; text: string; size: number; fill: string }
  | { kind: 'cloth'; vx: number; vy: number; look: number }
export type Effect = What & { x: number; y: number; at: number; long: number; wait: number; key: number }

/** The size a boss is drawn at, standing in its own place. */
const BOSS = 0.95

/** All there is to see. */
export interface Show extends Scene {
  mode: 'title' | 'play' | 'over'
  /** The level chosen, which the next fight will be on. */
  level: Level
  /** Seconds the page has been playing, and when the mode last changed. */
  clock: number
  modeAt: number
  paused: boolean
  /** How far the picture is being shaken. */
  jolt: number
  iris: { from: number; to: number; at: number; long: number }
  fx: Effect[]
  /** How many of each the player has done, until they need no telling. */
  coach: { rung: number; hopped: number; called: number; again: number; grown: number; crossed: number }
  /** Which stage the title is on, and what the last fight came to. */
  pick: Pick
  record: LastFight
  after: After
}

export function createPicture(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('this browser gives no 2D canvas')
  const c = context
  const rooms = new Map<StageId | number, HTMLCanvasElement>()

  function resize(view: View) {
    canvas.width = Math.round(view.w * view.dpr)
    canvas.height = Math.round(view.h * view.dpr)
    rooms.clear()
  }
  function room(view: View, id: StageId | number): HTMLCanvasElement {
    // The title is in the first room of its floor, by the floor's number, with
    // a spot in the ground for every stage that is on it.
    const painted = rooms.get(id) ?? (typeof id === 'number' ? paintRoom({ ...view, spots: titleSpots(view) }, STAGES[id * A_FLOOR].id) : paintRoom(view, id))
    rooms.set(id, painted)
    return painted
  }

  /** What is about to land where: a closing ring to ring on, a shadow to leave. */
  function mark({ view, fight, calm }: Show, t: Thing) {
    if (t.state !== 'coming' || t.lane < 0 || fight.time < t.warn) return
    const x = view.spots[t.lane]
    const y = view.bellY
    const k = clamp((fight.time - t.warn) / (t.land - t.warn))
    const oval = (r: number) => {
      c.beginPath()
      c.ellipse(x, y, r, r * 0.285, 0, 0, TAU)
    }
    if (t.kind === 'small') {
      const r = mix(236, 112, clamp((k - 0.2) / 0.8))
      c.globalAlpha = clamp(k * 5)
      oval(r)
      c.strokeStyle = INK
      c.lineWidth = 15
      c.stroke()
      c.strokeStyle = k > 0.94 ? '#fffaea' : BRASS
      c.lineWidth = 7
      c.stroke()
      c.globalAlpha = 1
      return
    }
    const beat = 0.5 + 0.5 * Math.cos(TAU * fight.beat)
    art.shadow(c, x, y, mix(60, 138, k), 0.3 + k * 0.45)
    oval(134 + beat * 10)
    c.setLineDash([26, 17])
    c.lineDashOffset = calm ? 0 : -held(fight.time) * 60
    c.strokeStyle = INK
    c.lineWidth = 16
    c.stroke()
    c.strokeStyle = RED
    c.lineWidth = 8
    c.stroke()
    c.setLineDash([])
  }

  function thing(show: Show, t: Thing) {
    if (t.kind === 'slam' || t.kind === 'sweep' || t.kind === 'steam' || t.lane < 0) return
    const { view, fight, boss, act } = show
    const time = fight.time
    if (!t.told) {
      // A big one is lifted overhead first, so what is coming can be seen.
      const spb = 60 / roundOf(fight).bpm
      const due = t.thrown - time
      if (!act.lifts || t.kind !== 'big' || due > spb * 1.35) return
      const k = clamp((spb * 1.35 - due) / 0.16)
      const o = act.origin(show, t)
      const dip = due < spb * 0.3 ? 26 : 0
      c.save()
      c.translate(o.x, o.y + (1 - k) * 120 + dip)
      c.scale(0.72 * k, 0.72 * k)
      act.big(c, t.look, wob(t.id, 0.03))
      c.restore()
      return
    }
    const p = thingAt(show, t)
    if (t.kind === 'big') {
      if (show.puffed.has(t.id)) return
      const a = time - t.land
      c.save()
      c.translate(p.x, a > 0 ? view.bellY : p.y)
      c.scale(p.size, p.size)
      if (a > 0) {
        const k = 0.45 * Math.exp(-held(a) * 9) * Math.cos(held(a) * 18)
        c.scale(1 + k * 0.5, 1 - k)
        c.translate(0, -74)
      }
      const draw = (t.was && act.grown) || act.big
      draw(c, t.look, a > 0 ? 0 : p.spin)
      c.restore()
      return
    }
    if (t.state === 'rung') {
      // Speed lines, back along the way it came.
      c.save()
      c.translate(p.x, p.y)
      c.rotate(Math.atan2(boss.y - act.face - (view.bellY - MEETS), boss.x - view.spots[t.lane]))
      for (const [y, n] of [[-24, 90], [0, 130], [24, 90]] as const) {
        for (const [w, color] of [[13, INK], [6, CREAM]] as const) {
          c.strokeStyle = color
          c.lineWidth = w
          c.lineCap = 'round'
          c.beginPath()
          c.moveTo(-46, y)
          c.lineTo(-46 - n * clamp(p.u * 4), y)
          c.stroke()
        }
      }
      c.restore()
    }
    c.save()
    c.translate(p.x, p.y)
    c.scale(p.size * 1.12, p.size * 1.12)
    act.small(c, t.look, p.spin)
    c.restore()
  }

  function effect({ view, clock, calm, act, paused }: Show, e: Effect) {
    const real = clock - e.at - e.wait
    // A pause has words of its own, in the same place.
    if (real < 0 || (paused && e.kind === 'word')) return
    const age = held(real, 18)
    const u = clamp(age / e.long)
    if (e.kind === 'puff') art.puff(c, e.x, e.y, e.size, u, e.key)
    else if (e.kind === 'star') art.star(c, e.x, e.y, e.size * (u < 0.3 ? 0.75 : 1.05 - u * 0.4), 10, e.key + u, e.color)
    else if (e.kind === 'waves') art.waves(c, e.x, e.y, u)
    else if (e.kind === 'word') {
      const pop = age < 0.06 ? 0.6 : age < 0.14 ? 1.18 : 1
      const { size } = e
      c.save()
      c.globalAlpha = clamp((1 - u) * 5)
      c.translate(clamp(e.x, -view.half + 190, view.half - 190), Math.max(70, e.y - (calm ? 0 : u * 16)))
      c.scale(pop, pop)
      letter(c, e.text, 0, 0, size, {
        weight: 2.6, edge: 1, spacing: 3.3, fill: e.fill, drop: RED,
        each: (i) => ({ turn: (i % 2 ? 1 : -1) * 0.05, y: (i % 2) * size * 0.07 }),
      })
      c.restore()
    } else {
      c.save()
      c.translate(e.x + e.vx * age, e.y + e.vy * age + 900 * age * age)
      c.rotate(age * (e.vx > 0 ? 2 : -2) + e.key)
      act.litter(c, e.look)
      c.restore()
    }
  }

  function drawHud({ view, fight }: Show) {
    const { u, hearts, strap } = view.hud
    const { phases } = fight.stage
    for (let i = 0; i < HEARTS; i++) {
      art.heart(c, hearts.x + (15 + i * 33) * u, hearts.y + hearts.h / 2 + 1.5 * u, 13 * u, i < fight.hearts)
    }
    // What is left of the boss, with a buckle between each of its tempers.
    const part = strap.w / phases.length
    const y = strap.y + 4 * u
    const tall = strap.h - 8 * u
    c.lineJoin = 'round'
    phases.forEach((p, i) => {
      const left = i < fight.phase ? 0 : i > fight.phase ? 1 : fight.hits / p.hits
      // The last temper is the first segment, so the bar empties from the right.
      const x = strap.x + (phases.length - 1 - i) * part
      c.fillStyle = 'rgba(29,27,26,.55)'
      c.fillRect(x, y, part, tall)
      c.fillStyle = [BLUE, '#7a4a80', RED][i]
      c.fillRect(x, y, part * left, tall)
      c.fillStyle = 'rgba(255,250,234,.35)'
      c.fillRect(x, y + 3 * u, part * left, 3 * u)
      c.strokeStyle = INK
      c.lineWidth = 3.2 * u
      c.strokeRect(x, y, part, tall)
    })
    for (let i = 1; i < phases.length; i++) {
      c.fillStyle = BRASS
      c.beginPath()
      c.roundRect(strap.x + i * part - 5 * u, strap.y, 10 * u, strap.h, 3 * u)
      c.fill()
      c.stroke()
    }
  }

  function drawFight(show: Show) {
    const { fight: f, view, boss, act, fx, coach, calm } = show
    const { spots, bellY } = view
    const marks = f.things.filter((t) => t.state === 'coming').sort((x, y) => y.land - x.land)
    if (f.state === 'fight') {
      act.glow?.(c, show)
      for (const t of marks) mark(show, t)
    }
    act.rope?.(c, show)

    const gone = f.state === 'intro' && f.beat < 0.2
    if (!gone) art.shadow(c, boss.x, boss.ground + 4, 170 * clamp(1 - boss.air / 1100, 0.3))
    const at = bellAt(show)
    art.shadow(c, at.x, bellY + 4, 98 * (1 - (bellY - at.y) / 200))
    for (const t of f.things) {
      if (!t.told || t.state !== 'coming' || t.kind !== 'small' || f.time < (t.drop ?? 0)) continue
      const p = thingAt(show, t)
      art.shadow(c, p.x, mix(boss.ground, bellY, p.u), 34 * p.size, 0.28)
    }
    if (f.state === 'fight') act.signs?.(c, show)
    const near = clamp((boss.ground - view.bossY) / (bellY - view.bossY))
    const size = mix(BOSS, 1, near)
    c.save()
    c.translate(boss.x, boss.y)
    c.scale(size, size)
    act.draw(c, show)
    c.restore()
    for (const t of f.things) if (t.kind === 'big' && !t.told) thing(show, t)

    for (const t of f.things) if (t.told && t.state === 'rung') thing(show, t)
    const safe = f.time - f.hurtAt
    const blink = safe > 0.6 && safe < f.stage.safe && f.state === 'fight' && Math.floor(f.time * 12) % 2
    const behind = (e: Effect) => e.kind === 'star' && !!e.behind
    for (const e of fx) if (behind(e)) effect(show, e)
    if (blink) c.globalAlpha = 0.45
    art.standing(c, at.x, at.y, 1.12, bellPose(show), calm)
    c.globalAlpha = 1
    for (const t of f.things) if (t.told && t.state !== 'rung') thing(show, t)
    for (const e of fx) if (!behind(e)) effect(show, e)

    // Until each has been done twice, say which it is.
    if (f.state === 'fight') {
      const told = marks.filter((x) => x.told)
      const again = coach.again <= 3 ? told.filter((x) => x.was && x.kind === 'small').at(-1) : undefined
      const t = again ?? told.filter((x) => x.lane === f.goal).at(-1)
      const say = !t ? '' : t === again ? 'AGAIN!'
        : t.was ? (t.kind === 'big' && coach.grown < 2 ? 'HOP!' : '')
        : f.phase ? ''
        : t.kind === 'small' ? (coach.rung < 2 && t.land - f.time < 0.3 ? 'RING!' : '') : coach.hopped < 2 ? 'HOP!' : ''
      const x = clamp(spots[again?.lane ?? f.goal], -view.half + 110, view.half - 110)
      // A call has to be told apart from a throw, the first few times.
      // Told the first few times: as it is called, or while a plug may yet move.
      const heard = f.phase === 0 && f.things.some((x) => !x.told && ((x.said && coach.called <= 4) || (x.plugged && x.to !== undefined && coach.crossed <= 3)))
      if (heard && !say) letter(c, act.heed ?? 'REMEMBER THE ORDER!', 0, bellY + 46, 32, { weight: 2.3, edge: 1, spacing: 3, fill: CREAM })
      if (say) letter(c, say, x, bellY + 46, 40, { weight: 2.5, edge: 1, spacing: 3.2, fill: say === 'HOP!' ? CREAM : BRASS })
    }
  }

  function drawIris(show: Show) {
    const { iris, clock, view, mode } = show
    const k = mix(iris.from, iris.to, ease(clamp((clock - iris.at) / iris.long)))
    if (k >= 1) return
    const at = mode === 'title' ? titleBell(show) : bellAt(show)
    const far = Math.hypot(view.half * 2, view.bottom)
    c.fillStyle = INK
    c.beginPath()
    c.rect(-view.half - 50, -50, view.half * 2 + 100, view.bottom + 100)
    if (k > 0) c.arc(at.x, at.y - 90, far * k * k, 0, TAU, true)
    c.fill()
  }

  function draw(show: Show) {
    const { view, clock, jolt, mode, calm } = show
    const { w, h, dpr, s, half } = view
    lettered.length = 0
    // Fewer drawings a second once it is won, or every line in the room flickers.
    newDrawing(Math.floor(clock * (mode === 'play' && show.fight.state === 'won' ? 2 : 9)), calm)
    c.setTransform(1, 0, 0, 1, 0, 0)
    // Down with a knock, and back up once. It was a rattle, and that sent every
    // edge in the room to and fro over the same spots.
    const jx = 0
    const jy = jolt * 0.5
    const world = () => c.setTransform(dpr * s, 0, 0, dpr * s, dpr * s * (half + jx), dpr * s * jy)
    // A little larger than the screen, so a jolt never shows an edge.
    const m = 14
    const { floor, dx, was } = stairs(show)
    const backdrops: { id: StageId | number; dx: number }[] = mode === 'title' ? [...(was ? [{ id: was.floor, dx: was.dx }] : []), { id: floor, dx }] : [{ id: show.fight.stage.id, dx: 0 }]
    for (const { id, dx: x } of backdrops) c.drawImage(room(view, id), ((x + jx) * s - m) * dpr, (jy * s - m) * dpr, (w + m * 2) * dpr, (h + m * 2) * dpr)
    world()
    if (mode === 'title') drawTitle(c, show)
    else if (mode === 'play') drawFight(show)
    else drawOver(c, show)
    if (mode === 'play') {
      c.setTransform(dpr, 0, 0, dpr, 0, 0)
      drawHud(show)
      world()
    }
    if (mode !== 'over') drawIris(show)
    if (show.paused) {
      c.setTransform(dpr, 0, 0, dpr, 0, 0)
      c.fillStyle = 'rgba(29,27,26,.62)'
      c.fillRect(0, 0, w, h)
      c.setTransform(dpr * s, 0, 0, dpr * s, (dpr * w) / 2, (dpr * h) / 2)
      letter(c, 'PAUSED', 0, -90, 96, { weight: 3, edge: 0.9, spacing: 3.8, fill: CREAM, drop: RED })
      letter(c, 'RING TO GO ON', 0, 60, 30, { weight: 2.2, fill: CREAM })
    }
  }

  return { resize, draw }
}
