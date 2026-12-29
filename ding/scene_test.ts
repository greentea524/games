// Where Ding! puts things, on screens of every shape.
//
//   npx tsx ding/scene_test.ts
//
// The hearts and the boss's strap are drawn on the canvas and the way back,
// mute and pause are in the page over it, so nothing but arithmetic keeps one
// from being under the other. The page's own sizes are checked against these
// by qa/touch/ding.mjs.
import { FLOOR, HOW, HOW_SIZES, NAMES, OVER, STORY, WAYS, WAY_SIZE, about, needs, openedLine, planOver, planTitle, wayAt, type Way } from './cards'
import { canLetter, measure } from './lettering'
import { calledOn } from './lift'
import { createFight } from './rules'
import { layoutView, type Box } from './scene'
import { type DingSave } from './save'
import { LEVELS, STAGES } from './stages'
import { player } from '../qa/ding-player.mjs'

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}
const meet = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const back: Box = { x: 12, y: 12, w: 98, h: 35 }
const buttonsAt = (w: number): Box => ({ x: w - 100, y: 8, w: 92, h: 44 })
/** Easy and Hard, which are narrower on the narrowest phones. */
const levelAt = (w: number): Box => {
  const wide = w < 360 ? 96 : 116
  return { x: w - 108 - wide, y: 8, w: wide, h: 44 }
}
const bad: string[] = []
const titles: string[] = []
const ends: string[] = []
let thumb = Infinity
let tried = 0
let small = Infinity
let smallest = Infinity
/** Where the Story button and the sign to the other floor went, and the windows with no room for one. */
const stories = { top: 0, under: 0 }
const storyless: [number, number][] = []
const floors = { beside: 0, top: 0, under: 0 }
const floorless: [number, number][] = []
let narrow = Infinity
/** 'RING TO GO IN', with its edge. */
const GO_IN = measure('RING TO GO IN', 28, 2.9) + 12
for (let w = 320; w <= 2600; w += 20) {
  for (let h = 320; h <= 1600; h += 20) {
    const buttons = buttonsAt(w)
    const level = levelAt(w)
    const v = layoutView(w, h, 2, back, buttons, level)
    const { hearts, strap } = v.hud
    const at = (x: number, y: number) => ({ x: (x + v.half) * v.s, y: y * v.s })
    // The trunk at rest with a case held up in each hand, as far as any boss
    // goes from its own place.
    const a = at(-262, v.bossY - 520)
    const b = at(262, v.bossY)
    const trunk: Box = { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }
    const screen = (o: Box) => o.x >= 0 && o.y >= 0 && o.x + o.w <= w && o.y + o.h <= h
    const wrong = [
      [hearts, back], [strap, back], [hearts, strap],
      [hearts, buttons], [strap, buttons],
      [level, back], [level, buttons],
    ].some(([p, q]) => meet(p, q))
    tried++
    small = Math.min(small, strap.w)
    const beside = strap.y > hearts.y + hearts.h
    if (wrong || !screen(hearts) || !screen(strap) || strap.w < 100) bad.push(`${w}x${h}`)
    // Beside the trunk it must be beside it. In a row over it, the cases it
    // lifts may come up behind.
    else if (beside && (meet(strap, trunk) || meet(hearts, trunk))) bad.push(`${w}x${h} over the trunk`)
    // A bell on an outer spot is on the screen, and so is what lands on it.
    else if (v.spots[0] - 130 < -v.half || v.bellY + 40 > v.bottom) bad.push(`${w}x${h} spots`)

    // The title: each part under the last, and clear of the page's buttons and
    // of the bell, whichever stage it is on.
    const { logo, how, cards, line, prompt, spots, prompts, story, floor } = planTitle(v)
    const px = (o: Box): Box => ({ ...at(o.x, o.y), w: o.w * v.s, h: o.h * v.s })
    const wide = measure('DING!', logo.size, 4.4) / 2 + logo.size * 0.24
    // A window that is neither as wide as a phone on its side nor as tall as one
    // upright has the parts clear of each other, and that is all.
    if (w >= 480 || h >= 460) smallest = Math.min(smallest, logo.size * v.s)
    const parts: [string, Box][] = [
      ['the name', px({ x: logo.x - wide, y: logo.y - logo.size * 0.24, w: wide * 2, h: logo.size * 1.68 })],
      ['how to play', px(how)],
      ...cards.map((c, i): [string, Box] => [`card ${i + 1}`, px(c)]),
      ['the line', px({ x: -430, y: line, w: 860, h: 27 })],
      ...spots.map((x, i): [string, Box] => [`the bell on ${i + 1}`, px({ x: x - 120, y: v.bellY - 216, w: 240, h: 228 })]),
      ...(story ? [['the Story button', px(story)] as [string, Box]] : []),
      ...(floor ? [['the sign to the other floor', px(floor)] as [string, Box]] : []),
      ...prompts.map((x, i): [string, Box] => [`the prompt on ${i + 1}`, px({ x: x - GO_IN / 2, y: prompt - 2, w: GO_IN, h: 34 })]),
    ]
    if (!story) storyless.push([w, h])
    else {
      stories[story.y < how.y ? 'top' : 'under']++
      const b = px(story)
      if (Math.abs(b.w - STORY.w) > 0.01 || Math.abs(b.h - STORY.h) > 0.01) titles.push(`${w}x${h} the Story button is ${b.w} by ${b.h}`)
    }
    narrow = Math.min(narrow, cards[0].w)
    if (!floor) floorless.push([w, h])
    else {
      floors[floor.x > cards[3].x + cards[3].w ? 'beside' : floor.y < how.y ? 'top' : 'under']++
      const b = px(floor)
      if (Math.abs(b.w - FLOOR.w) > 0.01 || Math.abs(b.h - FLOOR.h) > 0.01) titles.push(`${w}x${h} the sign is ${b.w} by ${b.h}`)
    }
    // There is one bell, so what it is on spot 1 is never on the screen with spot 2's.
    const never = (a: string, b: string) => / on \d$/.test(a) && / on \d$/.test(b) && a.at(-1) !== b.at(-1)
    const page: [string, Box][] = [['the way back', back], ['the levels', level], ['the buttons', buttons]]
    for (const [i, [a, p]] of parts.entries()) {
      const over = 4 * v.s
      if (p.x < -over || p.x + p.w > w + over || p.y < 0 || p.y + p.h > h) titles.push(`${w}x${h} ${a} is off the screen`)
      for (const [b, q] of [...parts.slice(i + 1), ...page]) if (meet(p, q) && !never(a, b)) titles.push(`${w}x${h} ${a} is on ${b}`)
    }

    // The end card: every way on is on the screen, clear of the rest, large
    // enough for a thumb, and where a tap on it is taken to be.
    for (const ways of [['retry', 'stages'], ['retry', 'next', 'stages']] satisfies Way[][]) {
      const { card, hole, signs } = planOver(v, ways)
      const round: Box = { x: hole.x - hole.r, y: hole.y - hole.r, w: hole.r * 2, h: hole.r * 2 }
      // The lit one has an edge round it.
      const lit = signs.map((b): Box => ({ x: b.x - 11, y: b.y - 11, w: b.w + 22, h: b.h + 22 }))
      for (const [i, b] of signs.entries()) {
        const at = `${w}x${h} ${ways[i]} of ${ways.length}`
        thumb = Math.min(thumb, b.w * v.s, b.h * v.s)
        if (!screen(px(lit[i]))) ends.push(`${at} is off the screen`)
        if (meet(lit[i], card) || meet(b, round)) ends.push(`${at} is on the card or the bell`)
        for (const [k, other] of signs.entries()) if (k !== i && meet(lit[i], other)) ends.push(`${at} is on ${ways[k]}`)
        for (const [name, q] of page) if (name !== 'the levels' && meet(px(lit[i]), q)) ends.push(`${at} is on ${name}`)
        if (wayAt(v, { ways, i: 0 }, b.x + b.w / 2, b.y + b.h / 2) !== ways[i]) ends.push(`${at} is not what a tap on it takes`)
        if (wayAt(v, { ways, i }, hole.x, hole.y) !== ways[i]) ends.push(`${at} is lit, and the bell does not take it`)
      }
      if (wayAt(v, { ways, i: 0 }, 0, card.y + 40) !== null) ends.push(`${w}x${h} the card is taken for a sign`)
    }
  }
}
check('the title has room for all its parts on every one of them', titles.length === 0, titles.slice(0, 6).join(', '))
// Both are in the options as well, so a window without one is not without a
// story, or a way down. The sign is the one to stay where only one has room,
// which is a small window nearly as tall as it is wide.
const upright = (w: number, h: number) => h >= Math.max(540, w * 1.45)
const phoneless = storyless.filter(([w, h]) => w >= 640 || (w >= 560 && h <= w * 0.6) || upright(w, h))
check('the Story button is on the title on every one that is the shape of a phone, or larger', phoneless.length === 0 && storyless.length < tried * 0.04, phoneless.slice(0, 6).map(([w, h]) => `${w}x${h}`).join(', ') || `${storyless.length} of ${tried} are too small for it`)
check('and each of the two places for it is used', Object.values(stories).every((n) => n > 0), JSON.stringify(stories))
const stuck = floorless.filter(([w, h]) => w >= 560 || upright(w, h))
check('and so is the sign to the other floor', stuck.length === 0 && floorless.length < tried * 0.03, stuck.slice(0, 6).map(([w, h]) => `${w}x${h}`).join(', ') || `${floorless.length} of ${tried} are too small for it`)
check('and each of the three places for that is used', Object.values(floors).every((n) => n > 0), JSON.stringify(floors))
check('and its name is large enough to be one, on any phone', smallest >= 20, `${smallest.toFixed(0)} px or more`)
check('the ways on from a fight are clear of all else on every one of them, and a tap finds each', ends.length === 0, ends.slice(0, 6).join(', '))
check('and large enough for a thumb', thumb >= 44, `${thumb.toFixed(1)} px or more`)
check('the hearts and the strap are clear of the page and of the trunk', bad.length === 0, bad.slice(0, 6).join(', ') || `${tried} screens, the strap ${small.toFixed(0)} px or more`)

// Two rows on a phone, one on a tablet, and beside the trunk on a wide screen.
const kind = (w: number, h: number) => {
  const { hearts, strap } = layoutView(w, h, 2, back, buttonsAt(w), levelAt(w)).hud
  return strap.y > hearts.y + hearts.h ? 'beside' : hearts.x > back.x ? 'row' : 'under'
}
check('each of the three ways to lay them out is used', [kind(390, 844), kind(820, 1100), kind(1280, 720)].join() === 'under,row,beside', [kind(390, 844), kind(820, 1100), kind(1280, 720)].join())

// Standalone/portal builds omit `.stage3d-back` and pass a zero-width inset box.
{
  const noBack: Box = { x: 12, y: 8, w: 0, h: 44 }
  const badStandalone: string[] = []
  for (let w = 320; w <= 2600; w += 40) {
    for (let h = 320; h <= 1600; h += 40) {
      const buttons = buttonsAt(w)
      const level = levelAt(w)
      const v = layoutView(w, h, 2, noBack, buttons, level)
      const { hearts, strap } = v.hud
      const screen = (o: Box) => o.x >= 0 && o.y >= 0 && o.x + o.w <= w && o.y + o.h <= h
      const wrong = [
        [hearts, strap],
        [hearts, buttons],
        [strap, buttons],
      ].some(([p, q]) => meet(p, q))
      if (wrong || !screen(hearts) || !screen(strap) || strap.w < 100) badStandalone.push(`${w}x${h}`)
      const { story, floor } = planTitle(v)
      const at = (x: number, y: number) => ({ x: (x + v.half) * v.s, y: y * v.s })
      const px = (o: Box): Box => ({ ...at(o.x, o.y), w: o.w * v.s, h: o.h * v.s })
      for (const b of [story, floor]) {
        if (!b) continue
        const p = px(b)
        if (!screen(p) || meet(p, buttons) || meet(p, level)) badStandalone.push(`${w}x${h} title button`)
      }
    }
  }
  check('without a back link (standalone build), HUD and title buttons stay clear on every screen', badStandalone.length === 0, badStandalone.slice(0, 6).join(', '))
}

const fits = (words: string, size: number, room: number) =>
  check(`"${words}" fits, and has all its letters`, canLetter(words) && measure(words, size) <= room, `${measure(words, size).toFixed(0)} of ${room}`)
for (const lines of [HOW.small, HOW.big]) lines.forEach((words, i) => fits(words, HOW_SIZES[i], 246))
// On the narrowest card there is, inside the red line round it.
for (const name of Object.values(NAMES)) fits(name, 22, narrow - 30)
for (const words of Object.values(WAYS).flat()) fits(words, WAY_SIZE, 172)
for (const words of [OVER.how, ...STAGES.map((s) => openedLine(s.id))]) fits(words, 23, OVER.w - 60)

// Everything the line under the cards can come to.
const save = (of: Partial<DingSave['trunk']>) => Object.fromEntries(STAGES.map(({ id }) => [id, { round: 0, won: 0, best: { easy: null, hard: null }, ...of }])) as DingSave
const lines = STAGES.flatMap((_, i) => [
  ...(i ? [needs(i)] : []),
  ...LEVELS.flatMap((level) => [
    ...[{}, { round: 2 }, { won: 1 }].map((of) => about(save(of), i, level)),
    ...LEVELS.map((won) => about(save({ won: 1, best: { easy: null, hard: null, [won]: { stars: 3, time: 118 } } }), i, level)),
  ]),
])
for (const words of new Set(lines)) fits(words, 23, 830)
check("a best on the other level is said to be on it, and one's own is not", ['ON EASY: 3', 'ON HARD: 3', 'BEST: 3'].every((part) => lines.some((words) => words.includes(part))))

// The lift and the fire bell say what they will throw and where, by a lamp. The scripted players
// know a call from the rules, so none of them would miss one that was not lit.
for (const stage of ['lift', 'firebell'] as const) {
  let calls = 0
  let least = Infinity
  let twice = 0
  for (let seed = 1; seed <= 60; seed++) {
    const fight = createFight({ seed, stage, level: 'hard' })
    const { act } = player()
    const lit = new Map<number, number>()
    const thrown = new Set<number>()
    for (let i = 0; i < 60 * 150 && fight.state !== 'won' && fight.state !== 'lost'; i++) {
      act(fight)
      fight.step(1 / 60)
      fight.events.length = 0
      for (let lane = 0; lane < 3; lane++) {
        const on = calledOn({ fight }, lane)
        if (on.length > 1) twice++
        for (const t of on) if (!t.told) lit.set(t.id, (lit.get(t.id) ?? 0) + 1 / 60)
      }
      for (const t of fight.things) {
        if (t.called === undefined || !t.told || thrown.has(t.id)) continue
        thrown.add(t.id)
        calls++
        least = Math.min(least, lit.get(t.id) ?? 0)
      }
    }
  }
  check(`the ${stage}: every call is lit before what it calls is thrown`, least > 0.35 && calls > 1000, `${calls} calls, each for ${least.toFixed(2)} s or more`)
  check('two on one spot at once among them', twice > 0, `${twice} frames`)
}

console.log(ok ? '\nall passed' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
