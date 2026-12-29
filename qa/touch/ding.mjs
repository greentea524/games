// Ding!, played through its page.
//
// ding/rules_test.ts plays the fight itself, hundreds of times over, and
// ding/scene_test.ts holds the layout by arithmetic. What is left is what only
// a page can get wrong: that a thumb, a mouse and a key each do what they say,
// that a stage can be chosen by each of them and a locked one cannot, that the
// words and the hearts are where a player can see them, that a fight is kept,
// and that there is sound.
//
// The page's own frames are held, and the suite hands them out through
// `__game.run`. So nothing here depends on how fast this machine draws. Every
// press is a real one: the suite asks `ding-player.mjs` what a good player
// would do now, does it with a thumb or a key, and lets the game move on.
import { launchTouch, gameUrl, checker, checkSound, audioPeak, heard, resetAudio, until, AUDIBLE, PAD } from './driver.mjs'
import { teach } from '../ding-player.mjs'

let ok = true

async function open(options) {
  const t = await launchTouch(gameUrl('ding'), options)
  await t.page.waitForFunction(() => window.__game)
  await teach(t.page)
  await t.page.evaluate(() => window.__game.freeze())
  return t
}
/** What a player has done before, written as the game writes it, and the page opened on it. */
async function withSave(page, rounds, level = 'easy') {
  await page.evaluate((l) => localStorage.setItem('ding_level', l), level)
  await page.evaluate((r) => localStorage.setItem('ding_save', JSON.stringify({ v: 1, d: r })), Object.fromEntries(Object.entries(rounds).map(([id, round]) => [id, { round, won: 0 }])))
  await page.reload()
  await page.waitForFunction(() => window.__game)
  await teach(page)
  await page.evaluate(() => {
    window.__game.freeze()
    window.__game.run(1)
  })
}
const read = (page) =>
  page.evaluate(() => {
    const g = window.__game
    const f = g.fight()
    return { stage: f.stage.id, on: f.stage.level, chosen: g.pick().i, locked: g.pick().refused?.i ?? null, mode: g.mode(), state: f.state, phase: f.phase, hearts: f.hearts, rang: f.ring?.at ?? null, goal: f.goal, time: f.time, paused: g.paused(), words: g.words().map((w) => w.text) }
  })
const run = (page, seconds, play = false) =>
  page.evaluate(([s, p]) => window.__game.run(s, p ? window.__player.act : undefined), [seconds, play])
/** Where a spot on the floor is, on the screen: one for each stage on the title, and three after. */
const spotAt = (page, lane) =>
  page.evaluate((i) => {
    const v = window.__game.view()
    return { x: v.w / 2 + window.__game.spots()[i] * v.s, y: (v.bellY - 60) * v.s }
  }, lane)

/**
 * Plays on until the end card, or for `seconds`, with `press` for a hand. The
 * game stops wherever a good player would act, and nothing moves until the
 * press has been made.
 */
async function playOn(page, press, seconds = 140) {
  let presses = 0
  for (let spent = 0; spent < seconds; ) {
    const now = await page.evaluate(() => {
      const g = window.__game
      let t = 0
      while (t < 2) {
        if (g.mode() !== 'play') return { t, over: true }
        const what = window.__player.next(g.fight())
        if (what) return { t, what }
        g.advance(1 / 60)
        t += 1 / 60
      }
      return { t }
    })
    spent += now.t
    if (now.over) break
    if (!now.what) continue
    await press(now.what)
    presses++
    await run(page, 1 / 60)
  }
  return presses
}

/** The middle of a sign on the end card, and which signs there are, with the lit one starred. */
const signAt = async (page, way) => {
  const b = (await page.evaluate(() => window.__game.signs())).find((s) => s.way === way)
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 }
}
const signs = async (page) => (await page.evaluate(() => window.__game.signs())).map((s) => s.way + (s.lit ? '*' : '')).join()

/** Which level the page's two buttons say is chosen, and whether they are there to be pressed. */
const levels = async (page) => ({
  shown: await page.isVisible('#level'),
  chosen: await page.evaluate(() => [...document.querySelectorAll('#level [aria-pressed=true]')].map((b) => b.dataset.level).join()),
})

/**
 * Whether each thing that is called has its number over its spot before it is
 * thrown. On Hard, where a lamp is lit for the least time.
 */
const called = (page, stage) =>
  page.evaluate((stage) => {
    const g = window.__game
    g.setLevel('hard')
    g.start(5, stage)
    g.setLevel('easy')
    const seen = new Map()
    const flown = new Set()
    for (let i = 0; i < 60 * 30 && flown.size < 8; i++) {
      window.__player.act(g.fight())
      g.advance(1 / 60)
      g.draw()
      const { spots, s, w } = g.view()
      const f = g.fight()
      for (const x of f.things) {
        if (x.called === undefined || seen.has(x.id)) continue
        if (x.told) flown.add(x.id)
        else if (g.words().some((l) => l.text === String(x.turn) && Math.abs(l.x + l.width / 2 - (w / 2 + spots[x.lane] * s)) < 90 * s)) seen.set(x.id, x.turn)
      }
      for (const id of seen.keys()) flown.add(id)
    }
    return { seen: [...seen.values()], all: flown.size }
  }, stage)

/**
 * Whether each thing can be seen coming, and on the spot it will land on: `when`
 * is the moment to look, and `band` how high up. The picture is drawn with the
 * thing and without it, so what is counted is only what is drawn for it.
 */
const seenComing = (page, stage) =>
  page.evaluate((stage) => {
    const g = window.__game
    const { when, band } = {
      // Still pegged to the line, over where it will let go.
      laundry: { when: (x) => (x.drop === undefined ? null : x.drop - 0.12), band: (v) => [v.bossY - 470, v.bossY - 330] },
      // The last plug, a moment after it has gone in.
      switchboard: { when: (x) => (x.plugged && (x.to === undefined || x.lane === x.to) ? (x.swap ?? x.warn) + 0.35 : null), band: (v) => [v.bellY - 330, v.bellY - 230] },
      // The floor, before the steam is up.
      boiler: { when: (x) => (x.kind === 'steam' ? x.land - 0.4 : null), band: (v) => [v.bellY - 60, v.bellY + 40] },
    }[stage]
    g.setLevel('hard')
    g.start(5, stage)
    g.setLevel('easy')
    const canvas = document.querySelector('#game')
    const small = Object.assign(document.createElement('canvas'), { width: 390, height: 844 })
    const c = small.getContext('2d', { willReadFrequently: true })
    const look = () => {
      g.draw()
      c.drawImage(canvas, 0, 0, 390, 844)
      return c.getImageData(0, 0, 390, 844).data
    }
    const out = []
    const done = new Set()
    for (let i = 0; i < 60 * 60 && done.size < 10 && g.mode() === 'play'; i++) {
      window.__player.act(g.fight())
      g.advance(1 / 60)
      const f = g.fight()
      const x = f.things.find((x) => x.state === 'coming' && !done.has(x.id) && when(x) !== null && f.time >= when(x) && f.time < when(x) + 0.05)
      if (!x) continue
      done.add(x.id)
      const v = g.view()
      const withIt = look()
      const at = f.things.indexOf(x)
      f.things.splice(at, 1)
      const without = look()
      f.things.splice(at, 0, x)
      const [top, foot] = band(v).map((y) => Math.round(y * v.s))
      const lanes = v.spots.map((spot) => {
        const mid = Math.round(v.w / 2 + spot * v.s)
        let n = 0
        for (let y = top; y < foot; y++) {
          for (let px = Math.max(0, mid - 45); px < Math.min(390, mid + 45); px++) {
            const k = (y * 390 + px) * 4
            if (Math.abs(withIt[k] - without[k]) + Math.abs(withIt[k + 1] - without[k + 1]) + Math.abs(withIt[k + 2] - without[k + 2]) > 60) n++
          }
        }
        return n
      })
      out.push({ lane: x.lane, lanes, ahead: x.land - f.time })
    }
    return { all: out.length, wrong: out.filter((o) => o.lanes[o.lane] < 120 || o.lanes.some((n, i) => i !== o.lane && n >= o.lanes[o.lane])), ahead: Math.min(...out.map((o) => o.ahead)), least: Math.min(...out.map((o) => o.lanes[o.lane])) }
  }, stage)

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

// --------------------------------------------------------- a phone, by thumb

async function phone() {
  const { check, finish } = checker()
  const t = await open()
  const { page, hand } = t
  try {
    await run(page, 1)
    let now = await read(page)
    check('it opens on its title', now.mode === 'title' && now.words.includes('DING!'), now.words.join(' / '))
    const thumb = async (what) => {
      const lane = what.ring ? (await read(page)).goal : what.to
      const at = await spotAt(page, lane)
      await hand.down(PAD, at.x, at.y)
      await hand.up(PAD)
    }
    check('with the bell on the first stage of four', now.chosen === 0 && ['LOBBY', 'LIFT HALL', 'BALLROOM', 'CHECKOUT'].every((w) => now.words.includes(w)), now.words.join(' / '))
    let level = await levels(page)
    check('and Easy chosen, by a player who has chosen nothing', level.shown && level.chosen === 'easy', JSON.stringify(level))
    await thumb({ to: 1 })
    await run(page, 0.4)
    now = await read(page)
    check('a tap on a locked stage does not go in, or move the bell', now.mode === 'title' && now.chosen === 0 && now.locked === 1, `${now.mode}, on ${now.chosen}`)
    check('and says what opens it', now.words.includes('REACH ROUND 3 IN THE LOBBY FIRST'), now.words.join(' / '))
    await thumb({ to: 0 })
    now = await read(page)
    check('a tap on the bell starts the fight it is on', now.mode === 'play' && now.state === 'intro' && now.stage === 'trunk', `${now.mode}, ${now.state}, ${now.stage}`)
    check('and is not itself a ring', now.rang === null, `rang at ${now.rang}`)
    check('it is on Easy, and the choice is put away', now.on === 'easy' && !(await levels(page)).shown, now.on)

    const presses = await playOn(page, thumb)
    now = await read(page)
    check('a whole fight is won by thumb', now.mode === 'over' && now.state === 'won', `${now.state} in ${now.time.toFixed(0)} s, ${presses} taps, ${now.hearts} hearts`)
    await run(page, 1.5)
    now = await read(page)
    check('the end card says so, and that it is the best', now.words.includes('CLAIMED!') && now.words.includes('YOUR BEST YET!'), now.words.join(' / '))
    check('and what it has opened', now.words.includes('THE LIFT HALL IS OPEN!'))
    check('and which level it was on', now.words.some((w) => /^TIME \d:\d\d ON EASY$/.test(w)), now.words.join(' / '))
    const said = await page.textContent('#said')
    check('and says it to a screen reader', /claimed/i.test(said) && /best/i.test(said) && /lift hall is open/i.test(said), `"${said}"`)


    // What to do next is asked, and not taken for granted.
    const press = async ({ x, y }) => {
      await hand.down(PAD, x, y)
      await hand.up(PAD)
    }
    let ways = await signs(page)
    check('it offers another go, the next stage and all of them, with the next lit', ways === 'retry,next*,stages' && ['RETRY', 'NEXT', 'ALL'].every((w) => now.words.includes(w)), ways)
    const card = await page.evaluate(() => ({ x: window.__game.view().w / 2, y: window.__game.words().find((w) => w.text === 'CLAIMED!').y }))
    await press(card)
    check('a tap on the card goes nowhere', (await read(page)).mode === 'over')
    await press(await signAt(page, 'retry'))
    now = await read(page)
    check('a tap on Retry plays it again', now.mode === 'play' && now.time < 0.1 && now.hearts === 3 && now.stage === 'trunk', `${now.mode}, ${now.hearts} hearts, ${now.stage}`)

    // Never pressing is a fight lost, and a loss costs the best nothing.
    await run(page, 40)
    now = await read(page)
    check('doing nothing loses', now.mode === 'over' && now.state === 'lost' && now.words.includes('ORDER'), now.words.join(' / '))
    check('and opens nothing', !now.words.some((w) => w.endsWith('IS OPEN!')))
    ways = await signs(page)
    check('a loss has Retry lit, and still offers a next stage that is open', ways === 'retry*,next,stages', ways)
    await thumb({ to: 1 })
    now = await read(page)
    check('so a ding there is another go', now.mode === 'play' && now.time < 0.1 && now.stage === 'trunk', `${now.mode}, ${now.stage}`)
    await run(page, 40)
    await press(await signAt(page, 'stages'))
    await run(page, 1)
    now = await read(page)
    check('a tap on All stages goes back to them', now.mode === 'title' && now.chosen === 0, `${now.mode}, on ${now.chosen}`)
    await thumb({ to: 1 })
    await run(page, 0.5)
    now = await read(page)
    check('the lift hall can be hopped to now', now.chosen === 1 && now.words.includes('MEET THE LIFT'), now.words.join(' / '))
    await thumb({ to: 1 })
    now = await read(page)
    check('and gone into', now.mode === 'play' && now.stage === 'lift', `${now.mode}, ${now.stage}`)

    await page.reload()
    await page.waitForFunction(() => window.__game)
    await page.evaluate(() => {
      window.__game.freeze()
      window.__game.run(1)
    })
    now = await read(page)
    check('a reload stands the bell on the furthest stage open', now.mode === 'title' && now.chosen === 1, `on ${now.chosen}`)
    await thumb({ to: 0 })
    await run(page, 0.5)
    now = await read(page)
    const best = now.words.find((w) => w.startsWith('YOUR BEST'))
    check('and the best is kept with its own stage', /^YOUR BEST: 3 STARS IN \d:\d\d$/.test(best ?? ''), best ?? 'not shown')

    // The other level: its own bests, and a harder fight, by thumb.
    const tap = async (selector) => {
      const r = await (await page.$(selector)).boundingBox()
      await hand.down(PAD, r.x + r.width / 2, r.y + r.height / 2)
      await hand.up(PAD)
      await until(() => page.getAttribute(selector, 'aria-pressed'), (s) => s === 'true', 2000)
      await run(page, 0.1)
    }
    await tap('#level [data-level=hard]')
    now = await read(page)
    level = await levels(page)
    check('a tap on Hard chooses it, and goes nowhere', level.chosen === 'hard' && now.mode === 'title' && now.chosen === 0, `${level.chosen}, ${now.mode}`)
    check('the best on Easy is still told, as that', now.words.some((w) => /^YOUR BEST ON EASY: 3 STARS IN \d:\d\d$/.test(w)), now.words.join(' / '))
    const slow = await page.evaluate(() => window.__game.fight().stage.phases.map((p) => p.bpm))
    await thumb({ to: 0 })
    const fast = await page.evaluate(() => window.__game.fight().stage.phases.map((p) => p.bpm))
    now = await read(page)
    check('and the next fight is on it, and faster', now.mode === 'play' && now.on === 'hard' && fast.every((b, i) => b > slow[i]), `${slow.join()} then ${fast.join()}`)
    await page.reload()
    await page.waitForFunction(() => window.__game)
    level = await levels(page)
    check('the level is kept', level.shown && level.chosen === 'hard', JSON.stringify(level))
    await page.goto(new URL('../', gameUrl('ding')).toString())
    const badge = await until(
      () => page.evaluate(() => document.querySelector('a[href$="/ding/"]')?.closest('.game-card')?.textContent ?? document.querySelector('a[href$="/ding/"]')?.textContent ?? ''),
      (s) => /3 of 24 stars/.test(s),
      10_000,
    )
    check("the stars are on the hub's card", /3 of 24 stars/.test(badge), badge.slice(0, 90))
  } catch (e) {
    check('the phone half ran to its end', false, e.stack)
  } finally {
    ok = finish(t.log) && ok
    await t.browser.close()
  }
}

// ------------------------------------------- a desktop, by keys and by mouse

async function desktop() {
  const { check, finish } = checker()
  const t = await open({ viewport: { width: 1280, height: 720 } })
  const { page } = t
  try {
    await withSave(page, { trunk: 3, lift: 3 })
    let now = await read(page)
    check('it opens on the furthest stage open', now.mode === 'title' && now.chosen === 2, `on ${now.chosen}`)
    for (const _ of [0, 1, 2]) {
      await page.keyboard.press('ArrowLeft')
      await run(page, 0.3)
    }
    now = await read(page)
    check('the arrows hop from stage to stage, and stop at the end', now.mode === 'title' && now.chosen === 0, `on ${now.chosen}`)
    // Clicked, and then Space: the button must not take it.
    await page.click('#level [data-level=hard]')
    await page.keyboard.press('Space')
    now = await read(page)
    check('Hard can be clicked, and Space goes in on it', now.mode === 'play' && now.stage === 'trunk' && now.on === 'hard', `${now.mode}, ${now.stage}, ${now.on}`)
    const keys = async (what) => {
      if (what.ring) return page.keyboard.press('Space')
      const from = (await read(page)).goal
      for (let i = from; i !== what.to; i += Math.sign(what.to - from)) {
        await page.keyboard.press(what.to > from ? 'ArrowRight' : 'ArrowLeft')
        // Two spots away is two hops, and the second is taken after the first.
        await run(page, 0.16)
      }
    }
    await playOn(page, keys)
    now = await read(page)
    check('a whole fight on Hard is won by keyboard', now.state === 'won', `${now.state} in ${now.time.toFixed(0)} s, ${now.hearts} hearts`)
    await run(page, 1.5)

    const mouse = async (what) => {
      const at = await spotAt(page, what.ring ? (await read(page)).goal : what.to)
      await page.mouse.click(at.x, at.y)
    }
    const next = await signAt(page, 'next')
    await page.mouse.click(next.x, next.y)
    now = await read(page)
    check('a click on Next stage goes to it, on the same level', now.mode === 'play' && now.stage === 'lift' && now.on === 'hard', `${now.mode}, ${now.stage}, ${now.on}`)
    await playOn(page, mouse)
    now = await read(page)
    check('and that is won by mouse alone', now.state === 'won', `${now.state} in ${now.time.toFixed(0)} s, ${now.hearts} hearts`)

    // Pause, by each way to it, and on again.
    await run(page, 1.5)
    const lit = [await signs(page)]
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft']) {
      await page.keyboard.press(key)
      lit.push(await signs(page))
    }
    const on = lit.map((s) => s.split(',').find((w) => w.endsWith('*'))).join(' ')
    const heardOf = await page.textContent('#said')
    check('the arrows light each sign in turn, and stop at the ends', on === 'next* stages* stages* next* retry* retry*', on)
    check('and each is said to a screen reader', /^Retry/.test(heardOf), `"${heardOf}"`)
    await page.keyboard.press('Space')
    now = await read(page)
    check('Space takes the lit one, and is not itself a ring', now.mode === 'play' && now.stage === 'lift' && now.time < 0.1 && now.rang === null, `${now.mode}, ${now.stage}, rang at ${now.rang}`)
    await run(page, 3)
    const stopped = async () => (await read(page)).paused
    await page.evaluate(() => {
      window.__escape = null
      window.addEventListener('keydown', (e) => e.code === 'Escape' && (window.__escape = e.defaultPrevented))
    })
    await page.keyboard.press('Escape')
    await page.evaluate(() => window.__game.draw())
    now = await read(page)
    check('Escape pauses, and is left to the page', now.paused && (await page.evaluate(() => window.__escape)) === false, `paused ${now.paused}`)
    check('and the screen says so', now.words.includes('PAUSED'), now.words.join(' / '))
    await page.keyboard.press('Space')
    now = await read(page)
    check('Space goes on, and does not ring', !now.paused && now.rang === null, `paused ${now.paused}, rang at ${now.rang}`)
    await page.click('#pause')
    const byButton = await stopped()
    const label = await page.getAttribute('#pause', 'aria-label')
    await page.click('#pause')
    check('the button pauses and goes on', byButton && !(await stopped()) && label === 'Go on', `"${label}"`)

    // Out of a fight and into another room, with no key and no thumb.
    await page.keyboard.press('KeyP')
    await page.evaluate(() => window.__game.draw())
    const way = await page.evaluate(() => {
      const r = document.querySelector('#paused').getBoundingClientRect()
      const words = window.__game.words()
      const over = words.filter((l) => l.x < r.right && r.left < l.x + l.width && l.y < r.bottom && r.top < l.y + l.size).map((l) => l.text)
      return { w: r.width, h: r.height, words: words.length, over }
    })
    check('a pause offers the stages and the options, clear of what it says', way.w > 100 && way.h >= 96 && way.words >= 2 && !way.over.length, JSON.stringify(way))
    await page.click('#leave')
    await run(page, 0.6)
    now = await read(page)
    check('and goes back to them', now.mode === 'title' && !now.paused && now.chosen === 1 && !(await page.isVisible('#leave')), `${now.mode}, on ${now.chosen}`)
    await page.focus('#level [data-level=easy]')
    await page.keyboard.press('Space')
    now = await read(page)
    const eased = await levels(page)
    check('Easy is reached with Tab, and Space there only chooses it', eased.shown && eased.chosen === 'easy' && now.mode === 'title', `${eased.chosen}, ${now.mode}`)
    await mouse({ to: 2 })
    await run(page, 0.5)
    await mouse({ to: 2 })
    now = await read(page)
    check('the mouse chooses one and goes in', now.mode === 'play' && now.stage === 'chandelier', `${now.mode}, ${now.stage}`)

    // The button has just been clicked. Space must be the game's again.
    await page.click('#pause')
    await page.click('#pause')
    await run(page, 3)
    await page.keyboard.press('Space')
    now = await read(page)
    check('a clicked button does not keep Space', now.rang === now.time && !now.paused, `rang at ${now.rang}, paused ${now.paused}`)
    // One reached with Tab must keep it.
    await run(page, 1)
    await page.focus('#mute')
    await page.keyboard.press('Space')
    now = await read(page)
    const muted = await page.getAttribute('#mute', 'aria-pressed')
    check('and one reached with Tab does', now.rang !== now.time && muted === 'true', `rang at ${now.rang}, muted ${muted}`)
    await page.reload()
    await page.waitForFunction(() => window.__game)
    check('mute is kept', (await page.getAttribute('#mute', 'aria-pressed')) === 'true')
  } catch (e) {
    check('the desktop half ran to its end', false, e.stack)
  } finally {
    ok = finish(t.log) && ok
    await t.browser.close()
  }
}

// ------------------------------------------- the lift and the ballroom, and all the rooms

async function stages() {
  const { check, finish } = checker()
  const t = await open()
  const { page, hand } = t
  try {
    await withSave(page, { trunk: 3 })
    const thumb = async (what) => {
      const at = await spotAt(page, what.ring ? (await read(page)).goal : what.to)
      await hand.down(PAD, at.x, at.y)
      await hand.up(PAD)
    }
    await thumb({ to: 1 })

    // The call, for a player with the sound off: each lamp is over its spot
    // with its place in the order, before the thing it stands for is thrown.
    // This deal calls one spot twice running, with both lamps lit at once. On
    // Hard, where a lamp is lit for the least time.
    const calls = await called(page, 'lift')
    check('each call is shown over its spot, with its number, before it is thrown', calls.all >= 8 && calls.seen.length === calls.all, `${calls.seen.join(' ')} of ${calls.all}`)

    const presses = await playOn(page, thumb)
    let now = await read(page)
    check('the lift is beaten by thumb', now.mode === 'over' && now.state === 'won' && now.stage === 'lift', `${now.state} in ${now.time.toFixed(0)} s, ${presses} taps, ${now.hearts} hearts`)
    await run(page, 1.5)
    now = await read(page)
    check('and has its own end card', now.words.includes('GOING') && now.words.includes('DOWN!') && now.words.includes('THE BALLROOM IS OPEN!'), now.words.join(' / '))
    // What was asked for: a ding after a win used to start the same fight again.
    await thumb({ to: 1 })
    now = await read(page)
    check('and a ding goes on to the ballroom', now.mode === 'play' && now.stage === 'chandelier' && now.time < 0.1, `${now.mode}, ${now.stage}`)
    await playOn(page, thumb)
    await run(page, 1.5)
    now = await read(page)
    check('the chandelier is beaten by thumb, on Easy', now.on === 'easy' && now.state === 'won' && now.stage === 'chandelier' && now.words.includes('LIGHTS') && now.words.includes('THE CHECKOUT IS OPEN!'), `${now.state} in ${now.time.toFixed(0)} s, ${now.hearts} hearts: ${now.words.join(' / ')}`)

    const all = await signAt(page, 'stages')
    await hand.down(PAD, all.x, all.y)
    await hand.up(PAD)
    await run(page, 1)
    now = await read(page)
    check('going back stands the bell on the stage just opened', now.mode === 'title' && now.chosen === 3, `${now.mode}, on ${now.chosen}`)

    // A fight left in round 3 has still reached it.
    await withSave(page, { trunk: 2 })
    await thumb({ to: 0 })
    await page.evaluate(() => {
      const g = window.__game
      while (g.fight().phase < 2 && g.mode() === 'play') {
        window.__player.act(g.fight())
        g.advance(1 / 60)
      }
      g.draw()
    })
    await page.keyboard.press('Escape')
    await page.click('#leave')
    await run(page, 0.5)
    now = await read(page)
    check('a fight left in round 3 has opened the next stage', now.mode === 'title' && now.chosen === 1, `${now.mode}, on ${now.chosen}`)

    // Eight rooms, by what is on the walls: the same patches of each.
    const rooms = await page.evaluate(() => {
      const g = window.__game
      const canvas = document.querySelector('#game')
      const small = Object.assign(document.createElement('canvas'), { width: 40, height: 86 })
      const c = small.getContext('2d', { willReadFrequently: true })
      return ['trunk', 'lift', 'chandelier', 'bill', 'laundry', 'switchboard', 'boiler', 'firebell', 'trunk'].map((id) => {
        g.start(1, id)
        g.run(0.9)
        c.drawImage(canvas, 0, 0, 40, 86)
        return [...c.getImageData(0, 0, 40, 86).data]
      })
    })
    const apart = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / (40 * 86 * 3)
    const again = rooms.pop()
    const one = rooms[0]
    const gaps = rooms.flatMap((a, i) => rooms.slice(i + 1).map((b) => apart(a, b)))
    check('the eight rooms are eight places', Math.min(...gaps) > 14 && apart(one, again) < 0.5, `${gaps.map((g) => g.toFixed(0)).join(', ')} levels apart, ${apart(one, again).toFixed(1)} from itself`)

    // And eight tunes: every room has a band in it, and the lift can be heard.
    await page.keyboard.press('Space')
    for (const id of ['trunk', 'lift', 'chandelier', 'bill', 'laundry', 'switchboard', 'boiler', 'firebell']) {
      await page.evaluate((id) => {
        window.__game.start(1, id)
        window.__game.freeze(false)
      }, id)
      await page.waitForTimeout(500)
      await resetAudio(page)
      const { peak } = await heard(page)
      check(`${id}: the band plays`, peak >= AUDIBLE, `peak ${peak.toFixed(4)}`)
    }
    await page.evaluate(() => {
      const g = window.__game
      g.freeze()
      g.start(1, 'lift')
      window.__sound.silence()
      const near = () => g.fight().things.some((x) => x.called !== undefined && x.called - g.fight().time < 0.03)
      while (!near() && g.fight().time < 20) g.advance(1 / 60)
    })
    await page.waitForTimeout(1500)
    await resetAudio(page)
    await page.waitForTimeout(300)
    const quiet = await audioPeak(page)
    await page.evaluate(() => window.__game.run(0.06))
    const call = await heard(page)
    check('a call is heard with the band stopped', quiet.peak < AUDIBLE && call.peak >= AUDIBLE, `peak ${quiet.peak.toExponential(1)}, then ${call.peak.toFixed(4)}`)
  } catch (e) {
    check('the other two stages ran to their end', false, e.stack)
  } finally {
    ok = finish(t.log) && ok
    await t.browser.close()
  }
}

// ------------------------------------------------- the checkout, and its twist

async function checkout() {
  const { check, finish } = checker()
  const t = await open()
  const { page, hand } = t
  try {
    await withSave(page, { trunk: 3, lift: 3, chandelier: 3 }, 'hard')
    const thumb = async (what) => {
      const at = await spotAt(page, what.ring ? (await read(page)).goal : what.to)
      await hand.down(PAD, at.x, at.y)
      await hand.up(PAD)
    }
    // Four spots across a phone, and a thumb for each.
    const chose = []
    for (const i of [0, 2, 1, 3]) {
      await thumb({ to: i })
      await run(page, 0.5)
      chose.push((await read(page)).chosen)
    }
    check('each of the four can be tapped, on a phone', chose.join() === '0,2,1,3', chose.join())
    await page.keyboard.press('ArrowRight')
    await run(page, 0.5)
    let now = await read(page)
    check('and an arrow from the last goes on down the stairs, which are open to all', now.mode === 'title' && now.chosen === 4 && now.words.includes('MEET THE WASHING MACHINE'), `on ${now.chosen}: ${now.words.join(' / ')}`)

    // What it bats back is new here, so the first few are named where they will
    // land, and the first to grow is told to be hopped.
    const told = await page.evaluate(() => {
      const g = window.__game
      g.start(3, 'bill')
      const seen = new Map()
      let hop = false
      let interest = false
      for (let i = 0; i < 60 * 90 && !(hop && interest); i++) {
        window.__player.act(g.fight())
        g.advance(1 / 60)
        const f = g.fight()
        const back = f.things.filter((x) => x.was && x.told && x.state === 'coming')
        if (!back.length) continue
        g.draw()
        const { s, w } = g.view()
        const at = (word, lane) => g.words().some((l) => l.text === word && Math.abs(l.x + l.width / 2 - w / 2 - g.spots()[lane] * s) < 60 * s)
        for (const x of back) {
          // As it is batted, while the bell is still where the last one landed.
          if (x.kind === 'small' && seen.size < 3 && !seen.has(x.id)) seen.set(x.id, at('AGAIN!', x.lane))
          if (x.kind === 'big') {
            hop ||= g.words().some((l) => l.text === 'HOP!')
            interest ||= g.words().some((l) => l.text === 'INTEREST!')
          }
        }
      }
      return { again: [...seen.values()], hop, interest }
    })
    check('the first three it bats back are named, over where they will land', told.again.length === 3 && told.again.every(Boolean), told.again.join())
    check('and the first with interest says so, and to hop', told.hop && told.interest, `hop ${told.hop}, interest ${told.interest}`)

    await page.evaluate(() => {
      window.__game.pause(true)
      window.__game.leave()
    })
    await run(page, 0.6)
    await thumb({ to: 3 })
    const presses = await playOn(page, thumb)
    now = await read(page)
    check('the bill is beaten by thumb, on Hard', now.on === 'hard' && now.mode === 'over' && now.state === 'won' && now.stage === 'bill', `${now.stage}: ${now.state} in ${now.time.toFixed(0)} s, ${presses} taps, ${now.hearts} hearts`)
    await run(page, 1.5)
    now = await read(page)
    check('and is paid in full', now.words.includes('PAID') && now.words.includes('IN FULL!'), now.words.join(' / '))
    const ways = await signs(page)
    await thumb({ to: 1 })
    now = await read(page)
    check('and a ding takes it', ways === 'retry,next*,stages' && now.mode === 'play' && now.stage === 'laundry' && now.on === 'hard', `${ways}, then ${now.mode}, ${now.stage}`)
  } catch (e) {
    check('the checkout ran to its end', false, e.stack)
  } finally {
    ok = finish(t.log) && ok
    await t.browser.close()
  }
}

// ------------------------------------------------- downstairs, and the way there

const thumbOf = (page, hand) => async (what) => {
  const at = await spotAt(page, what.ring ? (await read(page)).goal : what.to)
  await hand.down(PAD, at.x, at.y)
  await hand.up(PAD)
}
/** A real tap on one of the page's own buttons. A click comes after the tap that made it. */
async function tapButton(page, hand, selector) {
  const box = await page.locator(selector).boundingBox()
  await hand.down(PAD, box.x + box.width / 2, box.y + box.height / 2)
  await hand.up(PAD)
  // Two inside 300 ms and the zoom guard sends the second one's click itself.
  await page.waitForTimeout(400)
}
const sign = (page) => page.evaluate(() => {
  const b = document.querySelector('#floor')
  return b.checkVisibility() ? b.textContent : null
})
/** Beats a stage from its start by thumb, on Easy, and says what the end card says. */
async function beat(page, check, thumb, stage, words) {
  await page.evaluate((id) => window.__game.start(3, id), stage)
  const presses = await playOn(page, thumb)
  await run(page, 1.5)
  const now = await read(page)
  check(`the ${stage} is beaten by thumb`, now.mode === 'over' && now.state === 'won' && now.stage === stage && words.every((w) => now.words.includes(w)), `${now.state} in ${now.time.toFixed(0)} s, ${presses} taps, ${now.hearts} hearts: ${now.words.join(' / ')}`)
}

async function downstairs() {
  const { check, finish } = checker()
  const t = await open()
  const { page, hand } = t
  try {
    const thumb = thumbOf(page, hand)
    // A new player: the way down is open, and only the stairs are.
    await withSave(page, {})
    let now = await read(page)
    check('a new player starts upstairs, with a sign to the way down', now.chosen === 0 && (await sign(page)) === 'Downstairs', `on ${now.chosen}, ${await sign(page)}`)
    await tapButton(page, hand, '#floor')
    await run(page, 1)
    now = await read(page)
    check('and a tap on it goes down, with nothing beaten', now.mode === 'title' && now.chosen === 4 && now.words.includes('LAUNDRY') && (await sign(page)) === 'Upstairs', `on ${now.chosen}: ${now.words.join(' / ')}`)
    await thumb({ to: 1 })
    await run(page, 0.4)
    now = await read(page)
    check('the next one down there is still to be opened', now.mode === 'title' && now.chosen === 4 && now.locked === 5 && now.words.includes('REACH ROUND 3 IN THE LAUNDRY FIRST'), `on ${now.chosen}: ${now.words.join(' / ')}`)
    await tapButton(page, hand, '#floor')
    await run(page, 1)
    const up = (await read(page)).chosen
    await tapButton(page, hand, '#floor')
    await run(page, 1)
    await thumb({ to: 0 })
    now = await read(page)
    check('the way up goes back to the lobby, and a ring down there plays the laundry', up === 0 && now.mode === 'play' && now.stage === 'laundry', `${up}, then ${now.mode}, ${now.stage}`)
    await withSave(page, { laundry: 1 })
    now = await read(page)
    check('whoever has played only down there comes back to it', now.chosen === 4 && (await sign(page)) === 'Upstairs', `on ${now.chosen}, ${await sign(page)}`)

    // Whoever had got to the end of the four-stage game.
    await withSave(page, { trunk: 3, lift: 3, chandelier: 3, bill: 3 })
    now = await read(page)
    check('whoever has met the bill finds the laundry open', now.chosen === 4 && now.words.includes('MEET THE WASHING MACHINE') && ['LAUNDRY', 'PHONES', 'BOILERS', 'FIRE DOOR'].every((w) => now.words.includes(w)) && !now.words.includes('LOBBY'), `on ${now.chosen}: ${now.words.join(' / ')}`)
    check('and a sign to the way up', (await sign(page)) === 'Upstairs', `${await sign(page)}`)
    await tapButton(page, hand, '#floor')
    await run(page, 1)
    now = await read(page)
    check('a tap on that goes up', now.mode === 'title' && now.chosen === 3 && now.words.includes('LOBBY') && !now.words.includes('LAUNDRY') && (await sign(page)) === 'Downstairs', `on ${now.chosen}, ${await sign(page)}`)
    await thumb({ to: 1 })
    await run(page, 0.5)
    await tapButton(page, hand, '#floor')
    await run(page, 1)
    const below = (await read(page)).chosen
    await tapButton(page, hand, '#floor')
    await run(page, 1)
    now = await read(page)
    check('each floor is found as it was left', below === 4 && now.chosen === 1, `${below}, then ${now.chosen}`)
    const steps = []
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft']) {
      await page.keyboard.press(key)
      await run(page, 1)
      steps.push((await read(page)).chosen)
    }
    check('the arrows take the stairs too, as far as is open', steps.join() === '2,3,4,4,3', steps.join())
    await thumb({ to: 0 })
    await run(page, 0.5)
    await page.keyboard.press('ArrowRight')
    await run(page, 0.5)
    // Clicked, and then Space: the sign must not take it.
    await page.click('#floor')
    await run(page, 1)
    await page.keyboard.press('Space')
    now = await read(page)
    check('Space after a click on the sign goes in', now.mode === 'play' && now.stage === 'laundry' && now.on === 'easy' && (await sign(page)) === null, `${now.mode}, ${now.stage}`)

    // Each of these can be seen coming before it is on its way down.
    const line = await seenComing(page, 'laundry')
    check('the washing is on the line, over where it will drop', line.all >= 10 && !line.wrong.length, `${line.all} looked at, ${line.least} pixels or more, ${JSON.stringify(line.wrong)}`)
    const told = await page.evaluate(() => {
      const g = window.__game
      g.start(3, 'switchboard')
      const seen = { crossed: 0, swaps: 0, counts: false }
      for (let i = 0; i < 60 * 40 && seen.swaps < 3; i++) {
        window.__player.act(g.fight())
        g.advance(1 / 60)
        const f = g.fight()
        if (!f.things.some((x) => x.plugged && x.state === 'coming')) continue
        const fresh = f.things.some((x) => x.to !== undefined && x.lane === x.to && f.time - x.swap > 0.1 && f.time - x.swap < 0.1 + 1 / 60)
        if (!fresh && seen.counts) continue
        g.draw()
        const words = g.words().map((l) => l.text)
        seen.counts ||= words.includes('THE LAST PLUG COUNTS!')
        if (fresh) {
          seen.swaps++
          if (words.includes('CROSSED LINE!')) seen.crossed++
        }
      }
      return seen
    })
    check('a swap says so, and the rule is told', told.crossed === 3 && told.swaps === 3 && told.counts, JSON.stringify(told))
    const plugs = await seenComing(page, 'switchboard')
    check('the last plug is in over the spot it means, in good time', plugs.all >= 10 && !plugs.wrong.length && plugs.ahead > 0.55, `${plugs.all} looked at, ${plugs.least} pixels or more, ${plugs.ahead.toFixed(2)} s ahead, ${JSON.stringify(plugs.wrong)}`)

    // Afresh, or the phone room has been opened by looking at it.
    await withSave(page, { trunk: 3, lift: 3, chandelier: 3, bill: 3 })
    await beat(page, check, thumb, 'laundry', ['ALL', 'WASHED UP!', 'THE PHONE ROOM IS OPEN!'])
    await thumb({ to: 1 })
    now = await read(page)
    check('and a ding goes on to the phone room', now.mode === 'play' && now.stage === 'switchboard' && now.time < 0.1, `${now.mode}, ${now.stage}`)
    await beat(page, check, thumb, 'switchboard', ['HUNG', 'UP!', 'THE BOILER ROOM IS OPEN!'])
  } catch (e) {
    check('downstairs ran to its end', false, e.stack)
  } finally {
    ok = finish(t.log) && ok
    await t.browser.close()
  }
}

async function firedoor() {
  const { check, finish } = checker()
  const t = await open()
  const { page, hand } = t
  try {
    const thumb = thumbOf(page, hand)
    await withSave(page, { trunk: 3, lift: 3, chandelier: 3, bill: 3, laundry: 3, switchboard: 3 })
    const steam = await seenComing(page, 'boiler')
    check('a spot that steam is about to shut is marked', steam.all >= 6 && !steam.wrong.length, `${steam.all} looked at, ${steam.least} pixels or more, ${JSON.stringify(steam.wrong)}`)
    const clangs = await called(page, 'firebell')
    check('each clang is shown over its spot, with its number, before anything is thrown', clangs.all >= 8 && clangs.seen.length === clangs.all, `${clangs.seen.join(' ')} of ${clangs.all}`)

    await withSave(page, { trunk: 3, lift: 3, chandelier: 3, bill: 3, laundry: 3, switchboard: 3 })
    await beat(page, check, thumb, 'boiler', ['OUT OF', 'STEAM!', 'THE FIRE DOOR IS OPEN!'])
    const ways = await signs(page)
    await thumb({ to: 1 })
    let now = await read(page)
    check('and a ding goes on to the fire door', ways === 'retry,next*,stages' && now.mode === 'play' && now.stage === 'firebell' && now.time < 0.1, `${ways}, then ${now.stage}`)
    await beat(page, check, thumb, 'firebell', ['FALSE', 'ALARM!'])
    now = await read(page)
    const last = await signs(page)
    await thumb({ to: 1 })
    await run(page, 1)
    const after = await read(page)
    check('there is no next stage after the last, and a ding goes back to them all', !now.words.some((l) => l.endsWith('IS OPEN!')) && last === 'retry,stages*' && after.mode === 'title' && after.chosen === 7, `${last}, then ${after.mode}, on ${after.chosen}`)
    await page.keyboard.press('ArrowRight')
    await run(page, 0.5)
    now = await read(page)
    check('and there is nothing past the last', now.mode === 'title' && now.chosen === 7, `on ${now.chosen}`)
  } catch (e) {
    check('the fire door ran to its end', false, e.stack)
  } finally {
    ok = finish(t.log) && ok
    await t.browser.close()
  }
}

// ------------------------------------------------------- shapes and the sound

async function shapes() {
  const { check, finish } = checker()
  const t = await open()
  const { page } = t
  try {
    await page.keyboard.press('Space')
    await run(page, 6, true)
    const at = (await read(page)).time
    for (const [w, h] of [[390, 844], [320, 568], [844, 390], [820, 1180], [1440, 900]]) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForFunction(([w, h]) => window.__game.view().w === w && window.__game.view().h === h, [w, h])
      const got = await page.evaluate(() => {
        const g = window.__game
        g.draw()
        const box = (s) => {
          const r = document.querySelector(s).getBoundingClientRect()
          return { x: r.x, y: r.y, w: r.width, h: r.height }
        }
        const { hearts, strap } = g.view().hud
        const canvas = document.querySelector('#game')
        return {
          boxes: { hearts, strap, back: box('.stage3d-back'), mute: box('#mute'), pause: box('#pause') },
          canvas: [canvas.clientWidth, canvas.clientHeight, canvas.width, canvas.height],
          dpr: g.view().dpr,
          scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
          time: g.fight().time,
        }
      })
      const names = Object.entries(got.boxes)
      const bad = []
      for (const [i, [a, p]] of names.entries()) {
        if (p.x < 0 || p.y < 0 || p.x + p.w > w || p.y + p.h > h) bad.push(`${a} is off the screen`)
        for (const [b, q] of names.slice(i + 1)) if (overlap(p, q)) bad.push(`${a} is over ${b}`)
      }
      const [cw, ch, pw, ph] = got.canvas
      if (cw !== w || ch !== h || pw !== Math.round(w * got.dpr) || ph !== Math.round(h * got.dpr)) bad.push(`the picture is ${got.canvas}`)
      if (got.scroll[0] > w || got.scroll[1] > h) bad.push(`the page scrolls: ${got.scroll}`)
      check(`${w} by ${h}: the hearts, the strap and the page's buttons are clear of each other`, !bad.length, bad.join('; ') || `strap ${got.boxes.strap.w.toFixed(0)} px`)
      if (got.time !== at) check(`${w} by ${h}: the fight goes on from where it was`, false, `${at} -> ${got.time}`)
    }

    // The words, where a player reads them: the title and both end cards.
    for (const [w, h] of [[320, 568], [844, 390], [1440, 900]]) {
      await page.setViewportSize({ width: w, height: h })
      await page.reload()
      await page.waitForFunction(() => window.__game)
      await teach(page)
      const { cards, page: parts } = await page.evaluate(() => {
        const g = window.__game
        g.freeze()
        g.run(1)
        const cards = { title: g.words() }
        const page = ['#level', '.stage3d-back', '#mute', '#options', '#floor', '#story'].map((s) => {
          const r = document.querySelector(s).getBoundingClientRect()
          return { s, x: r.x, y: r.y, w: r.width, h: r.height }
        })
        // The most a card can have to say: each win but the last opens a stage.
        for (const id of ['trunk', 'lift', 'chandelier', 'bill', 'laundry', 'switchboard', 'boiler', 'firebell']) {
          g.start(3, id)
          for (let i = 0; i < 60 * 120 && g.mode() === 'play'; i++) {
            window.__player.act(g.fight())
            g.advance(1 / 60)
          }
          g.run(1.5)
          cards[`${id} won`] = g.words()
        }
        g.start(3, 'trunk')
        g.run(40)
        cards.lost = g.words()
        g.leave()
        g.run(1)
        cards['every stage open'] = g.words()
        g.changeFloor()
        g.run(1)
        cards.downstairs = g.words()
        return { cards, page }
      })
      const bad = []
      const boxOf = (l) => ({ x: l.x, y: l.y, w: l.width, h: l.size })
      for (const [i, p] of parts.entries()) {
        for (const q of parts.slice(i + 1)) if (overlap(p, q)) bad.push(`${p.s} is over ${q.s}`)
        for (const card of ['title', 'every stage open', 'downstairs']) for (const l of cards[card]) if (overlap(boxOf(l), p)) bad.push(`${card}: ${l.text} is under ${p.s}`)
      }
      // The size ding/scene_test.ts takes it to be, on every screen it tries.
      const [level] = parts
      const [stairs, tale] = parts.slice(-2)
      if (stairs.w !== 92 || stairs.h !== 44 || stairs.x < 0 || stairs.x + stairs.w > w || stairs.y + stairs.h > h) bad.push(`Downstairs is ${JSON.stringify(stairs)}`)
      if (tale.w !== 76 || tale.h !== 44 || tale.x < 0 || tale.y + tale.h > h) bad.push(`Story is ${JSON.stringify(tale)}`)
      if (level.w !== (w < 360 ? 96 : 116) || level.h !== 44 || Math.abs(level.x + level.w - (w - 108)) > 0.5) bad.push(`the levels are ${JSON.stringify(level)}`)
      for (const [card, words] of Object.entries(cards)) {
        for (const l of words) {
          if (l.x < 0 || l.x + l.width > w || l.y < 0 || l.y + l.size > h) bad.push(`${card}: ${l.text}`)
          if (l.size < 7.5) bad.push(`${card}: ${l.text} is ${l.size.toFixed(1)} px`)
        }
        for (const [i, a] of words.entries()) {
          for (const b of words.slice(i + 1)) {
            if (overlap(boxOf(a), boxOf(b))) bad.push(`${card}: ${a.text} is over ${b.text}`)
          }
        }
      }
      const all = Object.values(cards).flat()
      check(`${w} by ${h}: every word is on the screen, and none is over another`, !bad.length && all.length >= 120, bad.join('; ') || `${all.length} lines, the smallest ${Math.min(...all.map((l) => l.size)).toFixed(1)} px`)
    }

    // Sound: the tune, then a noise with the tune stopped (#142).
    await page.evaluate(() => window.__game.freeze(false))
    await page.keyboard.press('Space')
    await checkSound({
      page,
      check,
      // From the top each time: a fight nobody plays is soon over, and quiet.
      play: async () => {
        await page.evaluate(() => window.__game.start(1))
        await page.waitForTimeout(2500)
      },
      toggle: () => page.click('#mute'),
      label: () => page.getAttribute('#mute', 'aria-pressed'),
    })
    await page.evaluate(() => window.__sound.silence())
    await page.waitForTimeout(1200)
    await resetAudio(page)
    await page.evaluate(() => window.__sound.effect())
    const noise = await heard(page)
    check('the bell is heard with the band stopped', noise.peak >= AUDIBLE, `peak ${noise.peak.toFixed(4)}`)
    await page.evaluate(() => window.__game.start(1))
    await page.waitForTimeout(700)
    await resetAudio(page)
    const before = await heard(page)
    await page.evaluate(() => window.__game.pause(true))
    await page.waitForTimeout(700)
    await resetAudio(page)
    await page.waitForTimeout(1200)
    const paused = await audioPeak(page)
    check('a pause stops the band', before.peak >= AUDIBLE && paused.peak < AUDIBLE, `peak ${before.peak.toFixed(4)}, then ${paused.peak.toExponential(2)}`)
  } catch (e) {
    check('the shapes and the sound ran to their end', false, e.stack)
  } finally {
    ok = finish(t.log) && ok
    await t.browser.close()
  }
}

// ---------------------------------------------- the story and the options

const panel = (page) =>
  page.evaluate(() => {
    const open = [...document.querySelectorAll('.ding-panel')].filter((p) => p.checkVisibility())
    if (!open.length) return null
    const card = open[0].querySelector('[role=dialog]')
    const seen = (e) => e && e.checkVisibility({ visibilityProperty: true })
    return {
      count: open.length,
      name: card.getAttribute('aria-label'),
      page: [...card.querySelectorAll('.ding-tab')].findIndex((b) => b.getAttribute('aria-current') === 'page'),
      covered: [...card.querySelectorAll('.ding-covered')].filter(seen).map((e) => e.textContent).join(' // '),
      hidden: card.querySelectorAll('.ding-covered').length,
      tabs: [...card.querySelectorAll('.ding-tab')].filter(seen).map((b) => b.textContent.trim()).join(' '),
      text: [...card.querySelectorAll('.ding-text')].filter(seen).map((e) => e.textContent).join(' // '),
      next: !!seen(card.querySelector('.ding-side .ding-button--red')),
    }
  })
const volumes = (page) => page.evaluate(() => [...document.querySelectorAll('.ding-panel--options [role=meter]')].map((m) => m.getAttribute('aria-valuenow')).join())

async function menus() {
  const { check, finish } = checker()
  const t = await open()
  const { page, hand } = t
  try {
    await run(page, 1)
    const tapOn = async (selector) => {
      const box = await page.locator(selector).boundingBox()
      await hand.down(PAD, box.x + box.width / 2, box.y + box.height / 2)
      await hand.up(PAD)
      // A click comes after the tap that made it.
      await page.waitForTimeout(60)
    }
    await tapOn('#story')
    let now = await panel(page)
    check('a tap on Story opens it at the start, for a new player', now?.count === 1 && now.name === 'Story' && now.page === 0 && /midnight|twelve/i.test(now.text), JSON.stringify(now))
    check('with the pictures of what is not open yet still covered', now?.hidden === 8 && now.covered === '' && now.tabs === 'Start 1 2 3 4 End', `${now?.hidden} covered, ${now?.tabs}`)
    await tapOn('.ding-tab:nth-child(3)')
    now = await panel(page)
    check('one of those can be read, and says how to see its picture', now.page === 2 && /lovely manners/.test(now.text) && now.covered === 'Reach round 3 in the lobby to see the picture.', `"${now.text.slice(0, 40)}", "${now.covered}"`)
    // Over the Story button, on purpose: closed on the press and not the click,
    // the panel is gone before the click, which then opens it again (#200). And
    // not hard on the last tap: the zoom guard sends the second of two quick
    // ones itself, to where it began, and the fault would not show.
    await page.waitForTimeout(400)
    const outside = await page.evaluate(() => {
      const { bottom } = document.querySelector('.ding-panel--story .ding-card').getBoundingClientRect()
      const r = document.querySelector('#story').getBoundingClientRect()
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, clear: r.top > bottom }
    })
    await hand.down(PAD, outside.x, outside.y)
    await hand.up(PAD)
    await page.waitForTimeout(150)
    check('a tap beside it closes it, and does nothing behind it', outside.clear && (await panel(page)) === null && (await read(page)).mode === 'title' && (await read(page)).chosen === 0)

    // Whoever has been everywhere has all of it, with a picture for each.
    await page.evaluate(() => localStorage.setItem('ding_save', JSON.stringify({ v: 1, d: Object.fromEntries(['trunk', 'lift', 'chandelier', 'bill', 'laundry', 'switchboard', 'boiler', 'firebell'].map((id) => [id, { round: 3, won: 1 }])) })))
    await page.reload()
    await page.waitForFunction(() => window.__game)
    await page.evaluate(() => {
      window.__game.freeze()
      window.__game.run(1)
      window.__game.changeFloor()
      window.__game.move(-1)
      window.__game.run(1)
    })
    await tapOn('#story')
    now = await panel(page)
    check('after that it opens at the stage the bell is on', now.page === 3 && now.hidden === 0 && /waltz/.test(now.text), `page ${now.page}, "${now.text.slice(0, 40)}"`)
    const pictures = await page.evaluate(() => {
      const still = document.querySelector('.ding-still')
      const small = Object.assign(document.createElement('canvas'), { width: 64, height: 36 })
      const c = small.getContext('2d', { willReadFrequently: true })
      const each = [...document.querySelectorAll('.ding-tab')].map((tab) => {
        tab.click()
        c.drawImage(still, 0, 0, 64, 36)
        return { name: still.getAttribute('aria-label'), px: [...c.getImageData(0, 0, 64, 36).data] }
      })
      const apart = (a, b) => a.px.reduce((n, v, i) => n + Math.abs(v - b.px[i]), 0) / a.px.length
      let least = Infinity
      each.forEach((a, i) => each.slice(i + 1).forEach((b) => (least = Math.min(least, apart(a, b)))))
      return { least, names: each.map((e) => e.name) }
    })
    check('every page has a picture of its own, with a name', pictures.least > 6 && new Set(pictures.names).size === 11, `${pictures.least.toFixed(1)} apart or more: ${pictures.names.join(', ')}`)
    now = await panel(page)
    check('the last page is the end, with no next', now.page === 10 && !now.next && /Ding!$/.test(now.text), `page ${now.page}, next ${now.next}`)
    await tapOn('.ding-button--floor')
    now = await panel(page)
    check('its own sign goes to the start of the other floor', now.page === 0 && now.tabs === 'Start 1 2 3 4 End', `page ${now.page}, ${now.tabs}`)
    await page.waitForTimeout(400)
    await tapOn('.ding-tab:nth-child(6)')
    await page.waitForTimeout(400)
    const morning = await panel(page)
    await tapOn('.ding-side .ding-button--red')
    now = await panel(page)
    check('and Next goes on from the end of one to the other', /Ding!$/.test(morning.text) && morning.next && now.page === 6 && now.tabs === '5 6 7 8 End' && /washing machine/.test(now.text), `page ${now.page}, ${now.tabs}`)

    // The keyboard belongs to the panel: it turns pages, and nothing is played.
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft')
    now = await panel(page)
    const said = await page.textContent('#said')
    check('the arrows turn its pages, and say them to a screen reader', now.page === 3 && /ballroom/i.test(said) && /waltz/.test(said), `page ${now.page}, "${said.slice(0, 50)}"`)
    await page.keyboard.press('Space')
    await page.keyboard.press('KeyP')
    const behind = await read(page)
    check('and nothing is played behind it', behind.mode === 'title' && behind.chosen === 2 && (await panel(page)) !== null, `${behind.mode}, on ${behind.chosen}`)
    await page.keyboard.press('Escape')
    check('Escape closes it', (await panel(page)) === null)

    // All of it is on the screen, or can be scrolled to. For a new player, whose
    // pages are the longest: each says what uncovers its picture as well.
    await withSave(page, {})
    for (const [w, h] of [[390, 844], [320, 568], [375, 553], [568, 320], [844, 390], [1440, 900]]) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForFunction(([w, h]) => window.__game.view().w === w && window.__game.view().h === h, [w, h])
      const bad = []
      for (const [opener, kind] of [['#story', 'story'], ['#options', 'options']]) {
        await page.click(opener)
        const got = await page.evaluate((kind) => {
          const p = document.querySelector(`.ding-panel--${kind}`)
          const bad = []
          if (p.scrollWidth > p.clientWidth) bad.push(`${kind} is ${p.scrollWidth - p.clientWidth} too wide`)
          for (const b of p.querySelectorAll('button')) {
            if (!b.checkVisibility({ visibilityProperty: true })) continue
            const r = b.getBoundingClientRect()
            const text = document.createRange()
            text.selectNodeContents(b)
            const words = text.getBoundingClientRect()
            if (r.width < 34 || r.height < 38) bad.push(`"${b.textContent}" is ${r.width.toFixed(0)} by ${r.height.toFixed(0)}`)
            if (words.width > r.width - 4) bad.push(`"${b.textContent}" does not fit its button`)
          }
          p.scrollTop = 1e6
          const foot = p.querySelector('.ding-foot').getBoundingClientRect()
          if (foot.bottom > innerHeight || foot.top < 0) bad.push(`the foot of ${kind} cannot be reached`)
          return bad
        }, kind)
        bad.push(...got)
        await page.keyboard.press('Escape')
      }
      check(`${w} by ${h}: both panels fit, and can be closed by hand`, !bad.length, bad.join('; '))
    }
  } catch (e) {
    check('the story ran to its end', false, e.stack)
  } finally {
    ok = finish(t.log) && ok
    await t.browser.close()
  }
}

async function options() {
  const { check, finish } = checker()
  const t = await open({ viewport: { width: 1280, height: 720 } })
  const { page } = t
  try {
    await run(page, 1)
    // What lands shakes the picture, until it is told not to.
    const jolts = () =>
      page.evaluate(() => {
        const g = window.__game
        g.start(3, 'trunk')
        let most = 0
        for (let i = 0; i < 60 * 12; i++) {
          g.advance(1 / 60)
          most = Math.max(most, g.motionSample().jolt)
        }
        g.pause(true)
        g.leave()
        g.run(1)
        return most
      })
    const film = () => page.evaluate(() => ['#grain', '#dark'].map((s) => document.querySelector(s).checkVisibility()).join())
    const shaken = await jolts()
    const filmed = await film()
    await page.click('#options')
    check('the options open on the title', (await panel(page))?.name === 'Options' && (await volumes(page)) === '5,5', await volumes(page))
    await page.click('[aria-label="Screen shake"]')
    await page.click('[aria-label="Old film look"]')
    const off = await page.evaluate(() => [...document.querySelectorAll('[role=switch]')].map((b) => b.textContent + b.getAttribute('aria-checked')).join())
    check('both switches say they are off', off === 'Offfalse,Offfalse', off)
    await page.keyboard.press('Escape')
    const still = await jolts()
    check('with the shake off nothing shakes, and with it on it did', shaken > 5 && still === 0, `${shaken.toFixed(1)}, then ${still}`)
    check('with the film look off it is gone, and it was there', filmed === 'true,true' && (await film()) === 'false,false', `${filmed}, then ${await film()}`)

    // From a pause, and back to it. The band is only woken to be listened to.
    await page.evaluate(() => window.__game.freeze(false))
    await page.keyboard.press('Space')
    await page.waitForTimeout(500)
    await page.keyboard.press('KeyP')
    await page.click('#paused-options')
    for (let i = 0; i < 5; i++) await page.click('[aria-label="Music quieter"]')
    check('a volume goes down to nothing, and stops there', (await volumes(page)) === '0,5', await volumes(page))
    // Forced, because Playwright will not press what says it is disabled. A thumb will.
    await page.click('[aria-label="Music quieter"]', { force: true })
    check('and no further', (await volumes(page)) === '0,5', await volumes(page))
    await page.click('.ding-panel--options .ding-button--red')
    const after = await until(() => page.evaluate(() => ({ paused: window.__game.paused(), band: window.__game.bandLevel()?.state })), (s) => s.band === 'suspended')
    check('Done goes back to the pause, with the band at rest', after.paused && after.band === 'suspended' && (await page.isVisible('#paused-options')), JSON.stringify(after))

    // Heard, and not only shown (#136). A fight has both: the boss makes a noise
    // as it arrives, over the band's count. So each is heard without the other,
    // and there is nothing at all with both of them off. A press goes on with
    // the fight and not a script, because it is the press that wakes the sound,
    // and a page that is asleep is silent whatever its volumes.
    const awake = () => page.evaluate(() => window.__game.bandLevel()?.state === 'running')
    const listen = async (ms) => {
      if (await page.evaluate(() => window.__game.paused())) await page.keyboard.press('Space')
      await until(awake, (is) => is)
      await page.evaluate(() => window.__game.start(1))
      await page.waitForTimeout(700)
      await resetAudio(page)
      if (!ms) return heard(page)
      await page.waitForTimeout(ms)
      return audioPeak(page)
    }
    const setTo = async (label, times) => {
      if (!(await page.evaluate(() => window.__game.paused()))) await page.keyboard.press('KeyP')
      await page.click('#paused-options')
      for (let i = 0; i < times; i++) await page.click(`[aria-label="${label}"]`)
      const at = await volumes(page)
      await page.keyboard.press('Escape')
      return at
    }
    const noises = await listen()
    check('with the music off the noises are heard', noises.peak >= AUDIBLE, noises.peak.toFixed(4))
    const bothOff = await setTo('Sounds quieter', 5)
    const nothing = await listen(3500)
    const listening = await awake()
    check('with both off a fight is silent', bothOff === '0,0' && nothing.peak < AUDIBLE && listening, `${bothOff}, ${nothing.peak.toExponential(2)}, ${listening ? 'awake' : 'asleep'}`)
    const turned = await setTo('Music louder', 5)
    const band = await listen()
    check('and with the sounds off the band plays', turned === '5,0' && band.peak >= AUDIBLE, `${turned}, ${band.peak.toFixed(4)}`)
    await page.evaluate(() => window.__sound.silence())
    await page.waitForTimeout(1200)
    await resetAudio(page)
    await page.evaluate(() => window.__sound.effect())
    await page.waitForTimeout(900)
    const none = await audioPeak(page)
    const hearing = await awake()
    check('but the bell is not heard', none.peak < AUDIBLE && hearing, `${none.peak.toExponential(2)}, ${hearing ? 'awake' : 'asleep'}`)

    await page.keyboard.press('KeyM')
    const muted = await page.getAttribute('#mute', 'aria-pressed')
    await setTo('Sounds louder', 2)
    check('turning one up lets the sound back on', muted === 'true' && (await page.getAttribute('#mute', 'aria-pressed')) === 'false')

    await page.reload()
    await page.waitForFunction(() => window.__game)
    await page.evaluate(() => window.__game.freeze())
    const kept = `${await volumes(page)}, ${await page.evaluate(() => [...document.querySelectorAll('[role=switch]')].map((b) => b.textContent).join())}, ${await film()}`
    check('all of it is kept', kept === '5,2, Off,Off, false,false', kept)

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.click('#options')
    check('a player whose device asks for less motion is not offered the shake', !(await page.isVisible('[aria-label="Screen shake"]')) && (await page.isVisible('[aria-label="Old film look"]')))
    await page.click('text=Read the story')
    const story = await panel(page)
    check('the story can be read from there', story.count === 1 && story.name === 'Story', JSON.stringify(story))

    // A window with no room on the title for the way down has it in here.
    await page.keyboard.press('Escape')
    await page.evaluate(() => localStorage.setItem('ding_save', JSON.stringify({ v: 1, d: Object.fromEntries(['trunk', 'lift', 'chandelier', 'bill'].map((id) => [id, { round: 3, won: 0 }])) })))
    await page.reload()
    await page.waitForFunction(() => window.__game)
    const both = async () => {
      await page.click('#options')
      const there = { sign: await page.isVisible('#floor'), here: await page.isVisible('.ding-button--wide') }
      await page.keyboard.press('Escape')
      return there
    }
    const wide = await both()
    await page.setViewportSize({ width: 420, height: 420 })
    await page.waitForFunction(() => window.__game.view().w === 420)
    const small = await both()
    check('the way down is in here where the title has no room for it, and only there', wide.sign && !wide.here && !small.sign && small.here, JSON.stringify({ wide, small }))
    await page.click('#options')
    await page.click('.ding-button--wide')
    const gone = await read(page)
    check('and takes it', gone.chosen === 3 && (await panel(page)) === null, `on ${gone.chosen}`)
  } catch (e) {
    check('the options ran to their end', false, e.stack)
  } finally {
    ok = finish(t.log) && ok
    await t.browser.close()
  }
}

/** A block of WCAG's, 341 by 256 CSS pixels, and the quarter of it that may flash. */
const BLOCK = [341, 256]
const LIMIT = (BLOCK[0] * BLOCK[1]) / 4

/**
 * Puts a meter in the page. `meter.frame()` draws, and gives the most of any
 * block that got lighter and darker more than three times in the last second,
 * in CSS pixels of a screen 1440 wide. WCAG 2.3.1 counts that only where it
 * goes together. This counts every spot, together or not, which is stricter.
 */
const teachMeter = (page) =>
  page.evaluate((BLOCK) => {
    const FPS = 30
    window.__meter = () => {
      const g = window.__game
      const view = g.view()
      // Four pixels of the wide screen to a spot, whatever size it is drawn at.
      const [w, h] = [360, Math.round((360 * view.h) / view.w)]
      const canvas = document.querySelector('canvas')
      const small = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true })
      small.imageSmoothingQuality = 'high'
      const linear = Float32Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4))
      const n = w * h
      // Where each spot last turned, which way it is going, and its turns in the last second.
      const turned = new Float32Array(n).fill(-1)
      const way = new Int8Array(n)
      const turns = new Uint8Array(n)
      const past = []
      // A flash is there and back, so three are six turns.
      const over = (x, y) => turns[y * w + x] > 6
      return {
        frame() {
          g.advance(1 / 60)
          g.advance(1 / 60)
          g.draw()
          small.drawImage(canvas, 0, 0, w, h)
          const d = small.getImageData(0, 0, w, h).data
          const now = new Uint8Array(n)
          for (let i = 0; i < n; i++) {
            const l = 0.2126 * linear[d[i * 4]] + 0.7152 * linear[d[i * 4 + 1]] + 0.0722 * linear[d[i * 4 + 2]]
            const by = l - turned[i]
            if (turned[i] < 0 || Math.sign(by) === way[i]) turned[i] = l
            else if (Math.abs(by) >= 0.1 && Math.min(l, turned[i]) < 0.8) {
              way[i] = Math.sign(by)
              turned[i] = l
              now[i] = 1
            }
          }
          past.push(now)
          const old = past.length > FPS ? past.shift() : null
          // A running total, so any block is four sums.
          const sum = new Uint32Array((w + 1) * (h + 1))
          const at = (x, y) => sum[y * (w + 1) + x]
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const i = y * w + x
              turns[i] += now[i] - (old ? old[i] : 0)
              sum[(y + 1) * (w + 1) + x + 1] = (over(x, y) ? 1 : 0) + at(x + 1, y) + at(x, y + 1) - at(x, y)
            }
          }
          const [bw, bh] = BLOCK.map((b) => Math.round(b / 4))
          let most = 0
          for (let y = 0; y + bh <= h; y++) for (let x = 0; x + bw <= w; x++) most = Math.max(most, at(x + bw, y + bh) - at(x, y + bh) - at(x + bw, y) + at(x, y))
          return most * 16
        },
        /** How many spots of the walls, down each side where nothing in a fight goes, are over. */
        walls() {
          let all = 0
          for (let y = Math.round(h * 0.25); y < h * 0.6; y++) for (let x = 0; x < w * 0.1; x++) all += over(x, y) + over(w - 1 - x, y)
          return all
        },
      }
    }
    /** Plays a stage up to `when`, trying another deal if it is lost first. */
    window.__playTo = (stage, when) => {
      const g = window.__game
      for (const seed of [3, 4, 5]) {
        g.start(seed, stage)
        for (let i = 0; i < 60 * 200 && g.fight().state !== 'lost'; i++) {
          window.__player.act(g.fight())
          g.advance(1 / 60)
          if (when(g.fight())) return true
        }
      }
      return false
    }
  }, BLOCK)

const EIGHT = ['trunk', 'lift', 'chandelier', 'bill', 'laundry', 'switchboard', 'boiler', 'firebell']
/** A page of the wide screen's shape at half its size, which draws in a quarter of the time. */
async function wide() {
  const t = await open({ viewport: { width: 720, height: 450 } })
  const cdp = await t.page.context().newCDPSession(t.page)
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 720, height: 450, deviceScaleFactor: 1, mobile: true })
  await until(() => t.page.evaluate(() => window.__game.view().dpr), (dpr) => dpr === 1)
  await teachMeter(t.page)
  await t.page.evaluate(() => window.__game.setLevel('hard'))
  return t
}

/** Every boss beaten, on a wide screen, where the most of it is large enough to flicker. */
async function wins() {
  const { check, finish } = checker()
  const t = await wide()
  try {
    for (const stage of EIGHT) {
      const { won, area } = await t.page.evaluate((stage) => {
        const won = window.__playTo(stage, (f) => f.state === 'won')
        const meter = window.__meter()
        let area = 0
        // Until the curtain is down.
        for (let f = 0; f < 30 * 3.4; f++) area = Math.max(area, meter.frame())
        return { won, area }
      }, stage)
      check(`${stage}: winning flickers over less than a quarter of any block`, won && area < LIMIT, won ? `${area} of ${LIMIT} px` : 'not won')
    }
  } catch (e) {
    check('the wins ran to their end', false, e.stack)
  } finally {
    ok = finish(t.log) && ok
    await t.browser.close()
  }
}

/**
 * The first of every last round, which is the busiest there is. Bosses and what
 * they throw cross the screen, and that is the fight, so some of it is over the
 * mark. What must not add to it is the room, or a boss that only trembles.
 */
async function fights() {
  const { check, finish } = checker()
  const t = await wide()
  try {
    const each = []
    for (const stage of EIGHT) {
      const one = await t.page.evaluate(
        ([stage, limit]) => {
          const there = window.__playTo(stage, (f) => f.phase === 2 && f.state === 'fight')
          const meter = window.__meter()
          let walls = 0
          let over = 0
          const frames = 30 * 6
          for (let f = 0; f < frames; f++) {
            window.__player.act(window.__game.fight())
            if (meter.frame() >= limit) over++
            walls = Math.max(walls, meter.walls())
          }
          return { there, walls, over: over / frames }
        },
        [stage, LIMIT],
      )
      each.push(one)
      // The laundry's washing slides along its line in front of them.
      check(`${stage}: what lands does not set the walls flickering`, one.there && one.walls <= (stage === 'laundry' ? 100 : 0), `${one.walls} spots, and ${Math.round(one.over * 100)}% of the round over the mark in the middle`)
    }
    const most = Math.max(...each.map((o) => o.over))
    check('no boss is over the mark for more than three fifths of it', most < 0.6, `${EIGHT[each.findIndex((o) => o.over === most)]}, ${Math.round(most * 100)}%`)
    const mean = each.reduce((a, o) => a + o.over, 0) / each.length
    check('and the last rounds are over the mark for less than half the time', mean < 0.5, `${Math.round(mean * 100)}%`)
  } catch (e) {
    check('the fights ran to their end', false, e.stack)
  } finally {
    ok = finish(t.log) && ok
    await t.browser.close()
  }
}

const PARTS = { phone, desktop, stages, checkout, downstairs, firedoor, shapes, menus, options, wins, fights }
// `QA_PART=phone node qa/touch/ding.mjs` runs one of them.
const only = process.env.QA_PART
if (only && !PARTS[only]) throw new Error(`no part called ${only}`)
for (const [name, part] of Object.entries(PARTS)) {
  if (only && only !== name) continue
  console.log(`\n### ding: ${name} ###\n`)
  await part()
}
process.exit(ok ? 0 : 1)
