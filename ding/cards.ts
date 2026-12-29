// The title, where a stage is chosen, and the card at the end of a fight.
//
// The title has the stages of one floor of the hotel at a time, and a spot for
// each. The bell stands on the one that is chosen and hops from one to another
// as it does in a fight, so choosing is the controls being learnt.
import * as art from './art'
import { ACTS } from './bosses'
import { BLUE, BRASS, CREAM, INK, RED, cel, line, type Ctx } from './ink'
import { letter } from './lettering'
import type { Show } from './picture'
import { endPose } from './poses'
import { HEARTS, HOP } from './rules'
import { clockTime, isOpen, type Best, type DingSave } from './save'
import { TAU, clamp, ease, held, mix, type Box, type View } from './scene'
import { A_FLOOR, LEVELS, STAGES, floorOf, type Level, type StageId } from './stages'

/** Card that has nothing on it: a star not won, a bar not filled. */
const BLANK = '#d8c39a'

export interface Pick {
  save: DingSave
  /** The stage the bell is on, where it hopped from, and when. */
  i: number
  from: number
  at: number
  /** The last locked one it was sent to, and when. */
  refused: { i: number; at: number } | null
  /** The last time it took the stairs: 1 for down and -1 for up. */
  turned: { way: number; at: number }
}
/** What the end card says of the fight that has just ended, and of the best. */
export interface LastFight {
  best: Best | null
  isBest: boolean
  opened: StageId | null
}

/**
 * How to play, as the title says it. Both ways are named on every screen, a
 * phone's too, as the other games' hints do (#140).
 */
export const HOW = {
  small: ['SMALL? RING!', 'TAP THE BELL', 'OR PRESS SPACE'],
  big: ['BIG? HOP!', 'TAP A SPOT', 'OR ARROW KEYS'],
} as const
export const HOW_SIZES = [28, 21, 21] as const
export const NAMES: Record<StageId, string> = { trunk: 'LOBBY', lift: 'LIFT HALL', chandelier: 'BALLROOM', bill: 'CHECKOUT', laundry: 'LAUNDRY', switchboard: 'PHONES', boiler: 'BOILERS', firebell: 'FIRE DOOR' }

const stars = (n: number) => `${n} STAR${n === 1 ? '' : 'S'}`
const bestLine = (best: Best, on = '') => `YOUR BEST${on}: ${stars(best.stars)} IN ${clockTime(best.time)}`

/** What has to be done before a locked stage opens. */
export function needs(i: number): string {
  const before = STAGES[i - 1]
  return `REACH ROUND ${before.phases.length} IN ${before.place.toUpperCase()} FIRST`
}
/** What there is to say of the stage the bell is on, on the level chosen. */
export function about(save: DingSave, i: number, level: Level): string {
  const { id, phases } = STAGES[i]
  const { best, won, round } = save[id]
  const mine = best[level]
  if (mine) return bestLine(mine)
  // Its stars are not on the card, and it should not look as if they had gone.
  for (const other of LEVELS) {
    const theirs = best[other]
    if (theirs) return bestLine(theirs, ` ON ${other.toUpperCase()}`)
  }
  if (won) return 'BEATEN, WITH NO TIME SET YET'
  if (round) return `YOU REACHED ROUND ${round} OF ${phases.length}`
  return `MEET ${ACTS[id].name.toUpperCase()}`
}

/** Where the spot is for each stage of a floor. */
export function titleSpots({ half }: View): number[] {
  const last = A_FLOOR - 1
  const step = Math.min(250, ((half - 138) * 2) / last)
  return Array.from({ length: A_FLOOR }, (_, i) => (i - last / 2) * step)
}

/** How long the stairs take. */
const STAIRS = 0.45
/** The floor the title is on, and while the bell is on the stairs how far each has still to go. */
export function stairs({ view, pick, clock, calm }: Show): { floor: number; dx: number; was: { floor: number; dx: number } | null } {
  const floor = floorOf(pick.i)
  const u = calm ? 1 : clamp((clock - pick.turned.at) / STAIRS)
  if (u >= 1) return { floor, dx: 0, was: null }
  const wide = view.half * 2 * pick.turned.way
  const dx = (1 - ease(u)) * wide
  return { floor, dx, was: { floor: floor - pick.turned.way, dx: dx - wide } }
}

export interface TitlePlan {
  logo: { x: number; y: number; size: number }
  how: Box
  cards: Box[]
  /** The tops of the two lines under the cards and under the bell. */
  line: number
  prompt: number
  /** Where the bell stands for each stage, and the middle of the prompt under it. */
  spots: number[]
  prompts: number[]
  /** The page's own Story button, or null on a small window with no room for it: the options have one too. */
  story: Box | null
  /** And its sign to the other floor. Without room for it, that is in the options too. */
  floor: Box | null
}
/** The Story button, in the page's pixels. `style.css` has the same. */
export const STORY = { w: 76, h: 44 } as const
/** And the sign to the other floor. */
export const FLOOR = { w: 92, h: 44 } as const
/**
 * Where those two go, and the gap that is left for the name. The sign is at the
 * end of the row of cards on a wide screen, under the bell on an upright one,
 * and next to the way back on what is neither. The story is next to the way
 * back if the name can still be read between them, and under the bell if not.
 */
function planButtons({ s, half, bottom, aisle, under }: View, prompt: number, row: { right: number; middle: number }): { story: Box | null; floor: Box | null; gap: readonly [number, number] } {
  const px = 1 / s
  const h = STORY.h * px
  const [told, sign] = [STORY.w * px, FLOOR.w * px]
  const top = under - 6 - h
  const foot = prompt + 34
  const spare = bottom - foot
  const low = spare >= h + 4 * px ? foot + (spare - h) / 2 : null
  // The name is still to be read, whatever goes in beside it.
  const name = 100 * px
  let left = aisle[0]
  let floor: Box | null = null
  const end = row.right + 16
  if (half - end >= sign + 4 * px) floor = { x: end + Math.min(24, (half - end - sign) / 2), y: row.middle - h / 2, w: sign, h }
  else if (low !== null) floor = { x: -sign / 2, y: low, w: sign, h }
  else if (aisle[1] - left - sign - 8 * px >= name) {
    floor = { x: left, y: top, w: sign, h }
    left += sign + 8 * px
  }
  if (aisle[1] - left - told - 8 * px >= name) return { story: { x: left, y: top, w: told, h }, floor, gap: [left + told + 8 * px, aisle[1]] }
  if (low === null) return { story: null, floor, gap: [left, aisle[1]] }
  // Side by side, if the sign is down there as well.
  const both = floor?.y === low
  if (both && floor) floor.x = -(told + sign + 8 * px) / 2 + told + 8 * px
  return { story: { x: both ? -(told + sign + 8 * px) / 2 : -told / 2, y: low, w: told, h }, floor, gap: [left, aisle[1]] }
}
/** The name's reach, in its own sizes: to each side, up from its top, and down. */
const NAME = { side: 2.2, up: 0.26, down: 1.48 }

/** Where the title's parts go. A taller screen gives each of them more room. */
export function planTitle(view: View): TitlePlan {
  const { bellY, half, under } = view
  const spots = titleSpots(view)
  const prompt = bellY + 48
  const free = bellY - 880
  const how: Box = { x: -392, y: 202 + free * 0.48, w: 784, h: 132 }
  const top = how.y + how.h + 24 + free * 0.1
  const wide = Math.min(236, spots[1] - spots[0] - 13)
  const { story, floor, gap } = planButtons(view, prompt, { right: spots[A_FLOOR - 1] + wide / 2, middle: top + 126 })
  // The name goes between the page's buttons or under them, wherever it can be
  // the larger: between on a wide screen, and under on a phone. It is in the
  // middle if it fits there, and only as far to one side as it has to be.
  const foot = how.y - 5 - free * 0.04
  const name = (from: number, [left, right]: readonly [number, number]) => {
    const size = Math.max(0, Math.min(178, (foot - from) / (NAME.up + NAME.down), (right - left) / 2 / NAME.side))
    const spare = foot - from - size * (NAME.up + NAME.down)
    const reach = size * NAME.side
    return { size, x: Math.min(Math.max(0, left + reach), right - reach), y: from + spare / 2 + size * NAME.up }
  }
  const between = name(8, gap)
  const below = name(under, [-424, 424])
  return {
    logo: below.size > between.size ? below : between,
    how,
    cards: spots.map((x) => ({ x: x - wide / 2, y: top, w: wide, h: 252 })),
    line: top + 252 + 15 + free * 0.03,
    prompt,
    spots,
    prompts: spots.map((x) => clamp(x, 148 - half, half - 148)),
    story,
    floor,
  }
}

/** Where the bell is on the title, part way through a hop or not. */
export function titleBell(show: Show): { x: number; y: number; going: number } {
  const { view, pick, clock } = show
  const spots = titleSpots(view)
  const { bellY } = view
  const u = clamp((clock - pick.at) / HOP)
  return { x: stairs(show).dx + mix(spots[pick.from % A_FLOOR], spots[pick.i % A_FLOOR], ease(u)), y: bellY - Math.sin(u * Math.PI) * 58, going: u < 1 ? Math.sign(pick.i - pick.from) : 0 }
}

const dark = new Map<StageId, HTMLCanvasElement>()
export const PORTRAIT = { w: 440, h: 560, foot: 530 }
/** A boss not met yet is only its outline. */
export function outline(id: StageId): HTMLCanvasElement {
  let made = dark.get(id)
  if (made) return made
  made = document.createElement('canvas')
  made.width = PORTRAIT.w
  made.height = PORTRAIT.h
  const c = made.getContext('2d')
  if (c) {
    c.translate(PORTRAIT.w / 2, PORTRAIT.foot)
    ACTS[id].portrait(c)
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.globalCompositeOperation = 'source-atop'
    c.fillStyle = '#5b4d43'
    c.fillRect(0, 0, PORTRAIT.w, PORTRAIT.h)
  }
  dark.set(id, made)
  return made
}

function stageCard(c: Ctx, show: Show, i: number, { x, y, w, h }: Box): void {
  const { pick, clock, calm, level } = show
  const { id } = STAGES[i]
  const open = isOpen(pick.save, id)
  const on = i === pick.i
  const t = calm ? 0 : held(clock)
  c.save()
  c.translate(x + w / 2, y + h / 2)
  if (on) c.rotate(Math.sin(t * 3) * 0.012)
  c.scale(on ? 1 : 0.94, on ? 1 : 0.94)
  c.translate(-w / 2, -h / 2)
  art.tag(c, 0, 0, w, h)
  if (on) {
    const edge = new Path2D()
    edge.roundRect(-7, -7, w + 14, h + 14, 31)
    line(c, edge, 13)
    line(c, edge, 6, BRASS)
  }
  c.save()
  c.translate(w / 2, 172)
  c.scale(0.36, 0.36)
  if (open) ACTS[id].portrait(c)
  else c.drawImage(outline(id), -PORTRAIT.w / 2, -PORTRAIT.foot)
  c.restore()
  cel(c, new Path2D('M36 12 a24 24 0 1 0 0.1 0 Z'), RED, RED, { by: [0, 0], width: 4.5 })
  letter(c, String(i + 1), 36, 24, 24, { weight: 2.4, fill: CREAM })
  letter(c, NAMES[id], w / 2, 184, 22, { weight: 2.1 })
  if (open) {
    const got = pick.save[id].best[level]?.stars ?? 0
    for (let k = 0; k < HEARTS; k++) art.star(c, w / 2 + (k - 1) * 34, 226, 15, 5, -Math.PI / 2, k < got ? BRASS : BLANK, 0.5)
  } else {
    const since = pick.refused?.i === i ? held(clock - pick.refused.at) : 9
    const shake = calm || since > 0.5 ? 0 : Math.sin(since * 50) * 0.3 * (1 - since * 2)
    art.padlock(c, w / 2, 116, 1.5, shake)
  }
  c.restore()
  if (on || !open) return
  c.fillStyle = 'rgba(29,27,26,.2)'
  c.beginPath()
  c.roundRect(x + w * 0.03, y + h * 0.03, w * 0.94, h * 0.94, 24)
  c.fill()
}

/** How long a refusal is left up. */
const REFUSED = 2.8

export function drawTitle(c: Ctx, show: Show): void {
  const { view, clock, calm, pick } = show
  const { bellY } = view
  const { logo, how, cards, line: lineY, prompt, prompts } = planTitle(view)
  const t = calm ? 0 : held(clock)
  letter(c, 'DING!', logo.x, logo.y, logo.size, {
    weight: 3.5, edge: 0.75, spacing: 4.4, fill: CREAM, drop: RED, dropBy: 1.1,
    each: (i) => ({ turn: [-0.09, 0.05, -0.04, 0.05, 0.11][i], y: ([16, -6, 4, -4, 10][i] * logo.size) / 178 + Math.sin(t * 4 + i * 1.1) * 6 }),
  })

  art.tag(c, how.x, how.y, how.w, how.h)
  line(c, `M0 ${how.y + 28} V${how.y + how.h - 28}`, 2.5, RED)
  for (const [i, words] of [HOW.small, HOW.big].entries()) {
    const x = how.x + (i * how.w) / 2
    c.save()
    c.translate(x + 74, how.y + how.h / 2 + (i ? 8 : 2))
    c.scale(i ? 0.42 : 0.98, i ? 0.42 : 0.98)
    if (i) ACTS.trunk.big(c, 0, Math.sin(t * 5) * 0.05)
    else ACTS.trunk.small(c, 0, Math.sin(t * 9) * 0.16)
    c.restore()
    words.forEach((text, k) => letter(c, text, x + 246, how.y + [23, 61, 87][k], HOW_SIZES[k], { weight: k ? 1.8 : 2.2, fill: k ? INK : i ? RED : BLUE }))
  }

  const { floor, dx, was } = stairs(show)
  for (const row of was ? [was, { floor, dx }] : [{ floor, dx }]) {
    c.save()
    c.translate(row.dx, 0)
    // The one that is chosen last, for its edge to be over the others.
    const all = cards.map((card, k) => ({ card, i: row.floor * A_FLOOR + k }))
    for (const { card, i } of all.sort((a, b) => Number(a.i === pick.i) - Number(b.i === pick.i))) stageCard(c, show, i, card)
    c.restore()
  }
  const no = pick.refused && clock - pick.refused.at < REFUSED ? pick.refused.i : -1
  letter(c, no < 0 ? about(pick.save, pick.i, show.level) : needs(no), 0, lineY, 23, { weight: 2.2, edge: 0.95, spacing: 2.9, fill: no < 0 ? BRASS : CREAM })

  const at = titleBell(show)
  art.shadow(c, at.x, bellY + 4, 98 * (1 - (bellY - at.y) / 200))
  const b = calm ? 0 : Math.cos(t * 6)
  const pose: art.BellPose = {
    sy: 1 + b * 0.04, sx: 1 - b * 0.035, look: [Math.sin(t * 0.9), -0.3], lips: 'smile',
    left: [-92, -14 + b * 5, 2.2, 'fist', 26], right: [92, -14 + b * 5, 0.9, 'fist', -26], footL: [-28, 0, b > 0.4 ? 0.28 : 0],
  }
  // It waves with its inside hand. On the last spot the other one was off a phone.
  if (at.x > 0) pose.left = [-106, -96 + b * 10, -2.14 - b * 0.25, 'open', 30]
  else pose.right = [106, -96 + b * 10, -1 + b * 0.25, 'open', -30]
  if (at.going) Object.assign(pose, { sy: 1.12, sx: 0.9, lean: at.going * 0.22, left: [-104, -84, -2.6, 'open', 22], right: [104, -84, -0.5, 'open', -22], footL: [-28 - at.going * 24, -6, at.going * 0.5], footR: [28 - at.going * 24, -6, at.going * 0.5] })
  art.standing(c, at.x, at.y, 1.12, pose, calm)
  letter(c, 'RING TO GO IN', dx + prompts[pick.i % A_FLOOR], prompt, 28, { weight: 2.3, edge: 0.95, spacing: 2.9, fill: CREAM })
}

/** The end card's lines, from its top: what it says is the same for every boss. */
/** Where a player can go from the end card, and what the sign to it says. */
export type Way = 'retry' | 'next' | 'stages'
export const WAYS: Record<Way, readonly string[]> = { retry: ['RETRY'], next: ['NEXT', 'STAGE'], stages: ['ALL', 'STAGES'] }
export const WAY_SIZE = 32
/** The ways on from a fight that is over, and the one a ring of the bell takes. */
export interface After {
  ways: readonly Way[]
  i: number
}
export const OVER = { w: 700, h: 540, how: 'TAP A SIGN, OR ARROW KEYS AND SPACE' } as const
/** Seconds the end card is up before a press counts: it comes up under a player who may still be ringing. */
export const OVER_READY = 0.7

export interface OverPlan {
  card: Box
  /** The hole the bell is seen through. */
  hole: { x: number; y: number; r: number }
  signs: Box[]
}
/** The way back is on the bell's left, and the one or two ways on are on its right. */
export function planOver({ bellY }: View, ways: readonly Way[]): OverPlan {
  const hole = { x: 0, y: bellY - 84, r: 187 }
  // On the shortest screen there is, this is just a thumb's 44 pixels.
  const [w, h, gap] = [204, 136, 14]
  const on = ways.length - 1
  const top = hole.y - (on * h + (on - 1) * gap) / 2
  return {
    card: { x: -OVER.w / 2, y: Math.max(40, (bellY - 270 - OVER.h) / 2), w: OVER.w, h: OVER.h },
    hole,
    signs: ways.map((_, i) => (i ? { x: 210, y: top + (i - 1) * (h + gap), w, h } : { x: -210 - w, y: hole.y - h / 2, w, h })),
  }
}
/** The way on that a tap is on, if it is on one. The bell stands for the one that is lit. */
export function wayAt(view: View, { ways, i }: After, x: number, y: number): Way | null {
  const { hole, signs } = planOver(view, ways)
  const hit = signs.findIndex((s) => x > s.x - 7 && x < s.x + s.w + 7 && y > s.y - 7 && y < s.y + s.h + 7)
  if (hit >= 0) return ways[hit]
  return Math.hypot(x - hole.x, y - hole.y) < hole.r ? ways[i] : null
}

function waySign(c: Ctx, { after, clock, calm }: Show, i: number, { x, y, w, h }: Box, size: number): void {
  const on = i === after.i
  const words = WAYS[after.ways[i]]
  c.save()
  c.translate(x + w / 2, y + h / 2)
  if (on && !calm) c.rotate(Math.sin(held(clock) * 3) * 0.02)
  c.scale(size * (on ? 1 : 0.94), size * (on ? 1 : 0.94))
  c.translate(-w / 2, -h / 2)
  art.tag(c, 0, 0, w, h)
  if (on) {
    const edge = new Path2D()
    edge.roundRect(-5, -5, w + 10, h + 10, 30)
    line(c, edge, 12)
    line(c, edge, 6, BRASS)
  }
  const step = WAY_SIZE + 11
  words.forEach((text, k) => letter(c, text, w / 2, h / 2 - WAY_SIZE / 2 + (k - (words.length - 1) / 2) * step, WAY_SIZE, { weight: 2.3, fill: on ? RED : INK }))
  c.restore()
}

export const openedLine = (id: StageId) => `${STAGES.find((s) => s.id === id)?.place.toUpperCase()} IS OPEN!`

export function drawOver(c: Ctx, show: Show): void {
  const { view, fight, act, clock, modeAt, calm, record, after } = show
  const { bellY } = view
  const { card, hole, signs } = planOver(view, after.ways)
  const { phases } = fight.stage
  const won = fight.state === 'won'
  const age = clock - modeAt
  // The iris opens again a little way, on the bell alone.
  const spot = (hole.r - 9) * ease(clamp(age * 3))
  c.fillStyle = INK
  c.beginPath()
  c.rect(-view.half - 50, -50, view.half * 2 + 100, view.bottom + 100)
  c.arc(hole.x, hole.y, spot, 0, TAU, true)
  c.fill()
  c.strokeStyle = RED
  c.lineWidth = 7
  c.beginPath()
  c.arc(hole.x, hole.y, spot + 9, 0, TAU)
  c.stroke()
  c.save()
  c.translate(0, card.y + (calm ? 0 : Math.max(0, 1 - age * 5) * -700))
  c.rotate(-0.012)
  art.tag(c, -OVER.w / 2, 0, OVER.w, OVER.h)
  const [one, two] = won ? act.beaten : ['OUT OF', 'ORDER']
  letter(c, one, 0, 52, 70, { weight: 2.8, spacing: 3.4, fill: won ? RED : INK })
  letter(c, two, 0, 148, 70, { weight: 2.8, spacing: 3.4, fill: won ? RED : INK })
  if (won) {
    for (let i = 0; i < HEARTS; i++) {
      const on = i < fight.hearts && age > 0.35 + i * 0.22
      art.star(c, (i - 1) * 138, 300 + (i === 1 ? -8 : 0), on ? 56 : 42, 5, -Math.PI / 2, on ? BRASS : BLANK, 0.5)
    }
    const { best, isBest } = record
    letter(c, `TIME ${clockTime(fight.since)} ON ${fight.stage.level.toUpperCase()}`, 0, 370, 27, { weight: 2 })
    if (isBest) letter(c, 'YOUR BEST YET!', 0, 409, 21, { weight: 2, fill: RED })
    else if (best) letter(c, bestLine(best), 0, 409, 21, { weight: 1.8 })
  } else {
    letter(c, `ROUND ${fight.phase + 1} OF ${phases.length}`, 0, 272, 32, { weight: 2 })
    const wide = 480
    const total = phases.reduce((a, p) => a + p.hits, 0)
    const done = phases.slice(0, fight.phase + 1).reduce((a, p) => a + p.hits, 0) - fight.hits
    c.fillStyle = BLANK
    c.fillRect(-wide / 2, 328, wide, 34)
    c.fillStyle = BLUE
    c.fillRect(-wide / 2, 328, (wide * done) / total, 34)
    c.strokeStyle = INK
    c.lineWidth = 6
    c.strokeRect(-wide / 2, 328, wide, 34)
    letter(c, `${fight.rings} THING${fight.rings === 1 ? '' : 'S'} RUNG BACK`, 0, 398, 24, { weight: 1.8 })
  }
  if (record.opened) letter(c, openedLine(record.opened), 0, 442, 23, { weight: 2.1, fill: BLUE })
  else if (won) letter(c, `${fight.perfects} OF ${fight.rings} RIGHT ON THE BEAT`, 0, 442, 21, { weight: 1.8 })
  letter(c, OVER.how, 0, 491, 21, { weight: 1.9 })
  c.restore()
  // They come up as a press begins to count.
  const size = calm ? Number(age >= OVER_READY) : ease(clamp((age - OVER_READY + 0.2) / 0.2))
  if (size > 0) signs.forEach((box, i) => waySign(c, show, i, box, size))
  if (age < 0.12) return
  art.shadow(c, 0, bellY + 4, 98)
  art.standing(c, 0, bellY, 0.94, endPose({ look: [after.i ? 0.7 : -0.7, -0.2] }, won, held(age + 1.3), calm), calm)
}
