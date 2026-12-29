// The game: a title with the stages on it, a fight, an end card, and the clock
// they all run on.
//
// It knows nothing of the page. `main.ts` hands it a canvas, the band and the
// screen's size, and tells it what the player pressed. The fight itself is
// `rules.ts`; what is here is what each thing in it looks and sounds like.
import type { Band } from './band'
import { ACTS } from './bosses'
import { OVER_READY, WAYS, about, needs, planOver, planTitle, titleSpots, wayAt, type Way } from './cards'
import { BRASS, CREAM, RED } from './ink'
import { lettered } from './lettering'
import { beatsIn } from './poses'
import { createPicture, type Show, type What } from './picture'
import { HEARTS, createFight, roundOf, type Fight, type FightEvent } from './rules'
import { furthest, isOpen, loadDingSave, recordFight } from './save'
import { bellAt, newBoss, thingAt, type View } from './scene'
import { A_FLOOR, STAGES, floorOf, type Level, type StageId } from './stages'

const indexOf = (id: StageId) => STAGES.findIndex((stage) => stage.id === id)
const capital = (words: string) => words[0].toUpperCase() + words.slice(1)
const wayName = (way: Way) => capital(WAYS[way].join(' ').toLowerCase())

export interface GameOptions {
  canvas: HTMLCanvasElement
  band: Band
  view: View
  /** The level it opens on. */
  level: Level
  /** Told as the title, a fight or the end card comes up. */
  onMode(): void
  /** The player has turned the shaking off. */
  steady(): boolean
  /** Asked every frame, because the preference can change while playing. */
  calm(): boolean
  /** For a player who cannot see the picture. */
  say(words: string): void
}
export type Game = ReturnType<typeof createGame>

export function createGame({ canvas, band, view, level, onMode, steady, calm, say }: GameOptions) {
  const picture = createPicture(canvas)
  let seed = (Date.now() % 1e6) + 1
  /** The stage it last stood on, on each floor. */
  const stood: (number | undefined)[] = []
  /** When the curtain comes down on a fight that is over. */
  let curtain = 0
  const save = loadDingSave()
  const show: Show = {
    view,
    fight: createFight({ seed, level }),
    act: ACTS.trunk,
    boss: newBoss(view),
    from: new Map(),
    puffed: new Set(),
    calm: calm(),
    mode: 'title',
    level,
    clock: 0,
    modeAt: 0,
    paused: false,
    jolt: 0,
    iris: { from: 0, to: 1, at: 0, long: 0.8 },
    fx: [],
    coach: { rung: 0, hopped: 0, called: 0, again: 0, grown: 0, crossed: 0 },
    pick: { save, i: indexOf(furthest(save)), from: 0, at: -9, refused: null, turned: { way: 1, at: -9 } },
    record: { best: null, isBest: false, opened: null },
    after: { ways: ['retry', 'stages'], i: 0 },
  }

  function start(withSeed = ++seed, stage: StageId = show.fight.stage.id) {
    show.fight = createFight({ seed: withSeed, stage, level: show.level })
    show.act = ACTS[stage]
    show.boss = newBoss(show.view)
    show.from.clear()
    show.puffed.clear()
    show.fx = []
    show.jolt = 0
    show.paused = false
    show.mode = 'play'
    show.modeAt = show.clock
    show.iris = { from: 0, to: 1, at: show.clock, long: 0.6 }
    curtain = 0
    show.record.opened = null
    band.restart(stage)
    onMode()
    const { place } = show.fight.stage
    say(`${show.act.shout} This is ${place}, and you are up against ${show.act.name}.`)
  }

  function add(x: number, y: number, long: number, what: What, wait = 0) {
    show.fx.push({ x, y, at: show.clock, long, wait, key: show.fx.length * 1.7 + show.clock, ...what })
  }
  function shake(by: number) {
    if (!show.calm && !steady()) show.jolt = Math.max(show.jolt, by)
  }

  function happen(e: FightEvent) {
    const { fight, boss, act, coach } = show
    const { spots, bellY } = show.view
    const at = bellAt(show)
    switch (e.type) {
      case 'throw': {
        const t = e.thing
        const from = act.origin(show, t)
        show.from.set(t.id, from)
        if (t.drop !== undefined) {
          // Hung out, a long way off. It is dropped later.
          band.play('peg')
          break
        }
        if (t.kind === 'steam') {
          band.play('simmer')
          break
        }
        boss.threwAt = fight.time
        boss.threw = t
        if (t.was) {
          // Straight off the stamp, and nothing puffs.
          band.play('stamp')
          band.play(t.kind === 'small' ? 'back' : 'heave')
          if (t.kind === 'small') coach.again++
          else add(from.x, from.y - 210, 0.7, { kind: 'word', text: 'INTEREST!', size: 50, fill: CREAM })
        } else if (t.kind === 'small') {
          band.play('spit')
          add(from.x, from.y, 0.3, { kind: 'puff', size: 70 })
        } else if (t.kind === 'sweep') band.play('swoop')
        else {
          band.play('heave')
          // It came down from the ceiling, and brought some of it along.
          if (from.y < 0) for (const side of [-70, 60]) add(from.x + side, 16, 0.5, { kind: 'puff', size: 80 })
        }
        break
      }
      case 'call': {
        const t = e.thing
        band.play(act.calls ?? 'call', { beat: fight.beat, lane: t.lane, big: t.kind !== 'small' })
        coach.called++
        break
      }
      case 'plug':
        band.play('plug', { beat: fight.beat, lane: e.thing.lane, big: e.thing.kind !== 'small' })
        break
      case 'swap': {
        band.play('swap')
        if (coach.crossed++ < 3) add(spots[e.thing.lane], bellY - 400, 0.6, { kind: 'word', text: 'CROSSED LINE!', size: 40, fill: CREAM })
        break
      }
      case 'drop':
        band.play('unpeg')
        boss.threwAt = fight.time
        boss.threw = e.thing
        break
      case 'ring':
        band.play('ring', { beat: fight.beat })
        add(at.x, at.y - 95, 0.45, { kind: 'waves' })
        break
      case 'rung': {
        const t = e.thing
        band.play('rung', { beat: fight.beat, perfect: t.perfect })
        add(spots[t.lane] + 6, bellY - 214, 0.2, { kind: 'star', size: t.perfect ? 92 : 62, color: t.perfect ? BRASS : CREAM })
        if (t.perfect) add(spots[t.lane], bellY - 318, 0.55, { kind: 'word', text: 'DING!', size: 58, fill: BRASS })
        coach.rung++
        break
      }
      case 'dizzy':
        band.play('dizzy')
        break
      case 'hop':
        band.play('hop')
        add(at.x, bellY, 0.25, { kind: 'puff', size: 46 })
        break
      case 'bump':
        band.play('bump')
        break
      case 'thud': {
        const t = e.thing
        if (t.kind === 'sweep') {
          band.play(act.dips ?? 'chime', { beat: fight.beat })
          shake(7)
          for (const side of [-120, 120]) add(spots[t.lane] + side, bellY + 6, 0.3, { kind: 'puff', size: 50 })
          break
        }
        if (t.kind === 'steam') {
          band.play('steam')
          if (fight.lane !== t.lane) coach.hopped++
          break
        }
        band.play('thud')
        shake(t.kind === 'slam' ? 26 : 15)
        for (const side of [-90, 90]) add(spots[t.lane] + side, bellY + 6, 0.42, { kind: 'puff', size: 95 })
        if (t.kind === 'slam') boss.landedAt = fight.time
        else if (fight.lane !== t.lane) coach[t.was ? 'grown' : 'hopped']++
        break
      }
      case 'hit': {
        const t = e.thing
        band.play('hit')
        boss.hitAt = fight.time
        boss.hard = !!t.perfect
        shake(t.perfect ? 9 : 5)
        add(boss.x + (t.id % 2 ? 104 : -104), boss.y - act.face - 93, 0.24, { kind: 'star', size: t.perfect ? 104 : 74, color: t.perfect ? BRASS : CREAM })
        break
      }
      case 'hurt':
        band.play('hurt')
        shake(20)
        add(at.x, bellY - 100, 0.32, { kind: 'star', size: 190, color: RED, behind: true })
        add(at.x, bellY - 300, 0.6, { kind: 'word', text: 'CLANG!', size: 54, fill: CREAM })
        say(`Clang! ${fight.hearts} of ${HEARTS} hearts left.`)
        break
      case 'shoved':
        boss.shove = { from: e.from, to: e.to, at: fight.time }
        break
      case 'poof': {
        const p = thingAt(show, e.thing)
        add(p.x, p.y, 0.35, { kind: 'puff', size: 90 })
        break
      }
      case 'change':
        boss.roared = false
        // Reaching a round is what opens the next stage, so it is written as it
        // is reached: a player may leave from here.
        note(false)
        band.mark(fight.beat)
        say(`${capital(act.name)} is getting angry. Round ${fight.phase + 1} of ${fight.stage.phases.length}.`)
        break
      case 'won':
      case 'lost':
        ended(e.type === 'won')
        break
    }
  }

  /** Writes down how far this fight has got, and what that has opened. */
  function note(won: boolean) {
    const { fight, record, pick } = show
    const now = recordFight(fight.stage.id, { level: fight.stage.level, round: fight.phase + 1, won, stars: fight.hearts, time: fight.since })
    show.record = { best: now.best, isBest: now.isBest, opened: now.opened ?? record.opened }
    pick.save = now.save
  }
  function ended(won: boolean) {
    const { boss, clock } = show
    // Written now and not when the card comes up, or a player who leaves while
    // the boss is still falling to bits has not won.
    note(won)
    band.play(won ? 'won' : 'lost')
    curtain = clock + (won ? 2.6 : 1.9)
    if (!won) return
    // The last hit's shake stops here: the room holds still for this.
    show.jolt = 0
    if (show.calm) return
    // What it was packed with, thrown wide, and from four places in turn: out of
    // one, each piece crossed where the last had been, and the spot flickered.
    for (let i = 0; i < 12; i++) {
      const side = [-1, 0.4, -0.4, 1][i % 4]
      const a = -Math.PI / 2 + side * 0.85 + Math.sin(i * 91.7) * 0.2
      const v = 750 + ((i * 137) % 100) * 6
      add(boss.x + side * 150, boss.y - 230, 2.4, { kind: 'cloth', vx: Math.cos(a) * v, vy: Math.sin(a) * v, look: (i + (i >> 2)) % 4 }, i * 0.13)
    }
  }

  /** Beats of the opening and of a change of temper, that only the picture has. */
  function stageBusiness() {
    const { fight, boss, act, view: v } = show
    if (fight.state === 'intro') {
      if (!boss.thudded && fight.beat >= 2) {
        boss.thudded = true
        boss.landedAt = fight.time
        band.play(act.arrives, { beat: fight.beat })
        if (act.heavy) {
          shake(22)
          for (const x of [-140, 140]) add(x, v.bossY + 6, 0.45, { kind: 'puff', size: 110 })
        }
      }
      if (!boss.woke && fight.beat >= 4) {
        boss.woke = true
        band.play('spit')
        add(0, (v.bossY + v.bellY) / 2 - 98, (60 / roundOf(fight).bpm) * 3.4, { kind: 'word', text: act.shout, size: act.shout.length > 6 ? 78 : 92, fill: CREAM })
      }
    }
    if (act.ends && fight.state === 'won' && !boss.ended && fight.time - fight.since > act.ends.at) {
      boss.ended = true
      band.play(act.ends.noise)
      // It raises dust, and does not shake the room: see `ended`.
      if (act.ends.dust) for (const x of [-150, 0, 150]) add(boss.x + x, v.bossY + 6, 0.5, { kind: 'puff', size: 120 })
    }
    if (fight.state === 'change' && !boss.roared && beatsIn(fight) >= 4) {
      boss.roared = true
      band.play('roar')
      shake(20)
    }
    for (const t of fight.things) {
      if (t.kind === 'big' && t.state === 'landed' && !show.puffed.has(t.id) && fight.time > t.land + 0.55) {
        show.puffed.add(t.id)
        band.play('poof')
        add(v.spots[t.lane], v.bellY - 70, 0.4, { kind: 'puff', size: 150 })
      }
    }
  }

  function advance(dt: number) {
    show.calm = calm()
    show.clock += dt
    show.jolt *= Math.exp(-dt * 9)
    if (show.jolt < 0.3) show.jolt = 0
    const { fight, clock, iris } = show
    if (show.mode === 'play') {
      fight.step(dt)
      band.follow(fight)
      for (const e of fight.events) happen(e)
      fight.events.length = 0
      stageBusiness()
      const { act, boss } = show
      act.move(show, dt)
      boss.y = boss.ground - boss.air
      if (curtain && clock > curtain && iris.to === 1) show.iris = { from: 0.62, to: 0, at: clock, long: 0.7 }
      if (iris.to === 0 && clock > iris.at + iris.long + 0.12) endCard()
    }
    show.fx = show.fx.filter((e) => clock < e.at + e.long + e.wait)
  }
  function endCard() {
    const { fight, act, record, pick } = show
    const won = fight.state === 'won'
    show.mode = 'over'
    show.modeAt = show.clock
    show.fx = []
    // On to the next from a win, or back to have another go from a loss. A loss
    // offers the next as well, if it is open.
    const next = STAGES[indexOf(fight.stage.id) + 1]
    show.after = { ways: next && isOpen(pick.save, next.id) ? ['retry', 'next', 'stages'] : ['retry', 'stages'], i: won ? 1 : 0 }
    const { ways, i } = show.after
    onMode()
    const opened = record.opened ? ` ${capital(STAGES[indexOf(record.opened)].place)} is open.` : ''
    say(
      (won
        ? `${act.beaten.join(' ')} ${fight.hearts} of ${HEARTS} stars.${record.isBest ? ' Your best yet.' : ''}`
        : `Out of order, in round ${fight.phase + 1} of ${fight.stage.phases.length}.`) + `${opened} Press Space for ${wayName(ways[i])}, or an arrow key for ${ways.filter((_, k) => k !== i).map(wayName).join(' or ')}.`,
    )
  }

  // ---- the title ----

  /** Back to the title, on the stage just opened or else the one just played. */
  function toTitle() {
    const { pick, record, fight } = show
    show.mode = 'title'
    show.modeAt = show.clock
    show.paused = false
    show.fx = []
    show.jolt = 0
    show.iris = { from: 0, to: 1, at: show.clock, long: 0.6 }
    pick.i = pick.from = indexOf(record.opened ?? fight.stage.id)
    pick.refused = null
    pick.turned = { way: 1, at: -9 }
    record.opened = null
    curtain = 0
    band.rest()
    onMode()
    sayStage()
  }
  function sayStage() {
    const { save: now, i } = show.pick
    say(`Stage ${i + 1} of ${STAGES.length}, on ${capital(show.level)}: ${STAGES[i].place}. ${capital(about(now, i, show.level).toLowerCase())}. Press Space to go in.`)
  }
  /** For the next fight. One that is on goes on as it was. */
  function setLevel(to: Level) {
    if (to === show.level) return
    show.level = to
    void band.wake().then(() => band.play('hop'))
    if (show.mode === 'title') sayStage()
  }
  /** Hops to a stage, if it is open. If not the bell stays, and says why. */
  function choose(i: number) {
    const { pick, clock } = show
    // The hop is not kept waiting for the sound to be let on.
    const awake = band.wake()
    if (i < 0 || i >= STAGES.length || i === pick.i) return
    if (!isOpen(pick.save, STAGES[i].id)) {
      pick.refused = { i, at: clock }
      void awake.then(() => band.play('bump'))
      say(`${capital(STAGES[i].place)} is locked. ${capital(needs(i).toLowerCase())}.`)
      return
    }
    stood[floorOf(pick.i)] = pick.i
    const way = Math.sign(floorOf(i) - floorOf(pick.i))
    pick.from = way ? i : pick.i
    pick.i = i
    pick.at = way ? -9 : clock
    if (way) {
      pick.turned = { way, at: clock }
      onMode()
    }
    pick.refused = null
    void awake.then(() => band.play('hop'))
    sayStage()
  }

  /** Up or down the stairs, to where it last stood there or to the furthest that is open. */
  function changeFloor() {
    if (show.mode !== 'title') return
    const { i, save: now } = show.pick
    const to = floorOf(i) ? 0 : 1
    const there = STAGES.map((_, k) => k).filter((k) => floorOf(k) === to)
    choose(stood[to] ?? there.reduce((far, k) => (isOpen(now, STAGES[k].id) ? k : far), there[0]))
  }

  function pause(on: boolean) {
    if (on && show.mode !== 'play') return
    show.paused = on
    if (on) band.rest()
    else void band.wake()
  }

  /** The title has a spot for every stage of a floor, and a fight has three. */
  const spotsNow = () => (show.mode === 'title' ? titleSpots(show.view) : show.view.spots)

  const ready = () => show.clock - show.modeAt > OVER_READY
  /** Takes one of the ways on from the end card. */
  function go(way: Way) {
    const awake = band.wake()
    const { id } = show.fight.stage
    if (way === 'stages') toTitle()
    else start(++seed, way === 'next' ? STAGES[indexOf(id) + 1].id : id)
    void awake.then(() => band.play('ring'))
  }
  /** Lights the sign on that side of the one that is lit. */
  function light(dir: number) {
    const { after } = show
    const i = after.i + dir
    if (i < 0 || i >= after.ways.length) return
    after.i = i
    void band.wake().then(() => band.play('hop'))
    say(`${wayName(after.ways[i])}. Press Space for it.`)
  }

  /**
   * A press of the bell that is not a move in the fight: it goes in, or takes
   * the way on that is lit, or goes on with one that is paused. True if it was
   * used up by that.
   */
  function answer(): boolean {
    const awake = band.wake()
    if (show.paused) {
      pause(false)
      return true
    }
    if (show.mode === 'title') {
      start(++seed, STAGES[show.pick.i].id)
      void awake.then(() => band.play('ring'))
      return true
    }
    if (show.mode === 'play') return false
    if (ready()) go(show.after.ways[show.after.i])
    return true
  }

  picture.resize(view)

  return {
    /** A tap or a click, at a place on the screen. */
    tap(x: number, y: number) {
      const { w, s } = show.view
      if (show.mode === 'over') {
        const way = ready() && wayAt(show.view, show.after, (x - w / 2) / s, y / s)
        if (way) go(way)
        return
      }
      const spots = spotsNow()
      const at = (x - w / 2) / s
      const near = spots.reduce((best, spot, i) => (Math.abs(spot - at) < Math.abs(spots[best] - at) ? i : best), 0)
      const picked = floorOf(show.pick.i) * A_FLOOR + near
      if (show.mode === 'title' && picked !== show.pick.i) {
        choose(picked)
        return
      }
      if (!answer()) show.fight.press(near)
    },
    ring() {
      if (!answer()) show.fight.ringBell()
    },
    move(dir: number) {
      if (show.paused) return
      if (show.mode === 'play') show.fight.move(dir)
      else if (show.mode === 'title') choose(show.pick.i + dir)
      else if (ready()) light(dir)
    },
    /** Leaves a fight that is paused, or the end card, for the title. */
    leave() {
      if (show.paused || show.mode === 'over') toTitle()
    },
    changeFloor,
    setLevel,
    level: () => show.level,
    /** The save, and which stage the title is on. */
    pick: () => show.pick,
    /** Where the title's parts are. */
    plan: () => planTitle(show.view),
    pause,
    paused: () => show.paused,
    mode: () => show.mode,
    fight: (): Fight => show.fight,
    view: () => show.view,
    resize(to: View) {
      show.view = to
      picture.resize(to)
    },
    advance,
    draw: () => picture.draw(show),

    // ---- for checks ----

    start,
    /** The signs on the end card, in CSS pixels, and which is lit. */
    signs: () => {
      const { view: v, after } = show
      return planOver(v, after.ways).signs.map((b, i) => ({ way: after.ways[i], lit: i === after.i, x: v.w / 2 + b.x * v.s, y: b.y * v.s, w: b.w * v.s, h: b.h * v.s }))
    },
    /** The spots on the floor of whatever is on the screen. */
    spots: spotsNow,
    /** The words on the screen, and where, in CSS pixels. */
    words: () => lettered.map((l) => ({ ...l, x: l.x / show.view.dpr, y: l.y / show.view.dpr, width: l.width / show.view.dpr, size: l.size / show.view.dpr })),
    /** What there is on the screen that is only for show. */
    motionSample: () => ({ clock: show.clock, jolt: show.jolt, cloths: show.fx.filter((e) => e.kind === 'cloth').length, thudded: show.boss.thudded }),
    bandLevel: () => band.level(),
  }
}
