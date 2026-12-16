// Lantern Keeper as YouTube Playables asks of it (#218 to #221).
//
// Playables needs every action to work by touch alone and by mouse alone,
// menus included, and Esc never cancelled. `platformers.mjs` covers the
// game's touch play with two thumbs; this file covers what a single pointer,
// a mouse with no touch, and the keyboard's Esc can and cannot do.
//
//   QA_URL=http://localhost:5173/games/ node qa/touch/lantern-keeper.mjs
import { chromium } from 'playwright-core'
import { browserLaunchOptions } from '../harness.mjs'
import { launchTouch, gameUrl, checker, ACT } from './driver.mjs'

const { check, finish } = checker()
let ok = true

/** The game's own screen, in game pixels. */
const W = 240
const H = 216

/** A point on the game's screen, in the page's coordinates. */
async function gamePoint(page, gx, gy) {
  const box = await page.locator('#game canvas').boundingBox()
  if (!box) throw new Error('no canvas')
  return { x: box.x + (gx * box.width) / W, y: box.y + (gy * box.height) / H }
}

/** Waits for the title to take input: its own cooldown is 200 ms. */
/**
 * Waits for the title. A break that never gets there must fail the check
 * that follows by its name, not end the run in a timeout, so this does not
 * throw.
 */
async function atTitle(page) {
  try {
    await page.waitForFunction(() => window.__game?.scene?.isActive('menu'), null, { timeout: 6000 })
  } catch {
    return
  }
  await page.waitForTimeout(400)
}

/** The middle of a title option, by its label, in game pixels. */
const option = (page, label) =>
  page.evaluate((label) => {
    const m = window.__game.scene.getScene('menu')
    const t = m.options.find((o) => o.text.replace('> ', '') === label)
    return t ? { x: t.x, y: t.y + t.height / 2 } : null
  }, label)

/** The middle of the way back on the title page that is showing. */
const back = (page) =>
  page.evaluate(() => {
    const m = window.__game.scene.getScene('menu')
    const view = m.viewMode === 'controls' ? m.controlsView : m.aboutView
    const z = view.list.find((o) => o.type === 'Zone')
    return z ? { x: z.x + z.width / 2, y: z.y + z.height / 2 } : null
  })

const viewMode = (page) => page.evaluate(() => window.__game.scene.getScene('menu').viewMode)

/**
 * Records whether each Esc keydown reached the end of the window's listeners
 * cancelled. Added after the game's own, so it sees what they did to it.
 */
const watchEsc = (page) =>
  page.evaluate(() => {
    window.__esc = []
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') window.__esc.push(e.defaultPrevented)
    })
  })
const escCancelled = (page) => page.evaluate(() => window.__esc.splice(0).some(Boolean))

/** A key held long enough for a frame to see it: Phaser polls once a frame. */
async function press(page, key) {
  await page.keyboard.down(key)
  await page.waitForTimeout(120)
  await page.keyboard.up(key)
  await page.waitForTimeout(150)
}

const overlay = (page) =>
  page.evaluate(() => {
    const o = document.getElementById('overlay')
    return o.classList.contains('hidden') ? null : (o.querySelector('h2')?.textContent ?? '')
  })

async function waitForPlay(page) {
  await page.waitForFunction(() => window.__game.scene.isActive('play'), null, { timeout: 20000 })
  await page.waitForTimeout(800)
}

/** The keeper's state, as the touch suite reads it. */
const keeper = (page) =>
  page.evaluate(() => {
    const s = window.__game.scene.getScene('play')
    const b = s.player.body
    return {
      x: s.player.x,
      vx: b.velocity.x,
      vy: b.velocity.y,
      grounded: b.blocked.down,
      wall: b.blocked.left ? 'left' : b.blocked.right ? 'right' : null,
      jumpsLeft: s.jumpsLeft,
      dashing: s.dashingUntil > s.time.now,
    }
  })

/**
 * The game played by one mouse pointer and nothing else (#219).
 *
 * A mouse cannot hold Right and press A at once, which a running jump and a
 * wall kick both need. The pad's corners are both arrows for this game, and
 * Up jumps, so the pointer does it by moving rather than by a second press.
 * The abilities are granted, as the touch suite grants them: what is under
 * test is the input path, not the order the stages give them in.
 */
async function mousePlay(page) {
  await page.evaluate(() => {
    const s = window.__game.scene.getScene('play')
    s.hasDash = true
    s.hasWallCling = true
    s.hasDoubleJump = true
  })
  const box = await page.locator('.d-pad').boundingBox()
  const rightArm = { x: box.x + (box.width * 5) / 6, y: box.y + box.height / 2 }
  const upRight = { x: box.x + (box.width * 5) / 6, y: box.y + box.height / 6 }
  const B = await page.locator('.a-btn[data-key="KeyX"]').boundingBox()
  const sample = async (ms, keep) => {
    const out = []
    for (let t = 0; t < ms; t += 30) {
      out.push(await keeper(page))
      await page.waitForTimeout(30)
    }
    return keep ? out.filter(keep) : out
  }

  // Run and jump at once, from the corner. Read quickly: a jump is about
  // half a second in the air, and the double jump below must land in it.
  await page.mouse.move(upRight.x, upRight.y)
  await page.mouse.down()
  const run = await sample(150)
  check(
    'one pointer on the upper-right corner runs and jumps at once',
    run.some((k) => k.vy < -60 && k.vx > 30),
    `peak vx ${Math.max(...run.map((k) => k.vx)).toFixed(0)}, least vy ${Math.min(...run.map((k) => k.vy)).toFixed(0)}`,
  )
  // Off the corner and back on is a second press of Up: a double jump.
  const before = await keeper(page)
  await page.mouse.move(rightArm.x, rightArm.y, { steps: 2 })
  await page.waitForTimeout(50)
  await page.mouse.move(upRight.x, upRight.y, { steps: 2 })
  await page.waitForTimeout(80)
  const after = await keeper(page)
  check(
    'rolling off the corner and back jumps again in the air',
    !before.grounded && after.jumpsLeft === before.jumpsLeft - 1,
    `${before.grounded ? 'landed first' : 'in the air'}, jumps left ${before.jumpsLeft} then ${after.jumpsLeft}`,
  )
  await page.mouse.up()
  await page.waitForTimeout(900)

  // B is a button of its own, so a click dashes in the way the keeper faces.
  await page.mouse.move(B.x + B.width / 2, B.y + B.height / 2)
  await page.mouse.down()
  const dash = await sample(150)
  await page.mouse.up()
  check('a click on B dashes', dash.some((k) => k.dashing))
  await page.waitForTimeout(600)

  // Walk into a wall, jump up it from the corner, cling with Right still
  // held, then roll off the corner and back: a wall kick away from it.
  await page.mouse.move(rightArm.x, rightArm.y)
  await page.mouse.down()
  let wall = false
  for (let i = 0; i < 60 && !wall; i++) {
    await page.waitForTimeout(100)
    wall = (await keeper(page)).wall === 'right'
  }
  check('a wall is reached by holding Right with the mouse', wall)
  // The jump rises about three tiles and the cling slides at 25 a second,
  // so the keeper is on the wall for about a second: the roll comes as soon
  // as the slide is seen.
  await page.mouse.move(upRight.x, upRight.y, { steps: 3 })
  const clung = []
  for (let i = 0; i < 40 && clung.length < 2; i++) {
    const k = await keeper(page)
    if (!k.grounded && k.wall === 'right' && k.vy > 0) clung.push(k.vy)
    await page.waitForTimeout(20)
  }
  check(
    'and the keeper clings to it, falling slowly',
    clung.length >= 2 && clung.every((v) => v <= 30),
    `falling vy ${clung.map((v) => v.toFixed(0)).join(',') || '(none)'}`,
  )
  await page.mouse.move(rightArm.x, rightArm.y, { steps: 2 })
  await page.waitForTimeout(40)
  await page.mouse.move(upRight.x, upRight.y, { steps: 2 })
  const kick = await sample(200)
  check('rolling onto the corner again kicks off the wall', kick.some((k) => k.vx < -60 && k.vy < 0), `least vx ${Math.min(...kick.map((k) => k.vx)).toFixed(0)}`)
  await page.mouse.up()
  await page.waitForTimeout(800)
}

/** The save as the game wrote it. */
const save = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('lantern_keeper_save') ?? 'null')?.d ?? null)

/**
 * Lights the Heart Tree in The Hollow, from the title, and waits for the
 * run's tally. Staged, as the touch suite stages a stage's closing lantern:
 * what is under test is what comes after it.
 */
async function reachTheTree(page) {
  await page.evaluate(() =>
    window.__game.scene.getScene('menu').scene.start('play', {
      levelKey: 'level4', hasDoubleJump: true, hasDash: true, hasWallCling: true, totalLanternsLit: 30,
    }),
  )
  await waitForPlay(page)
  await page.evaluate(() => {
    const s = window.__game.scene.getScene('play')
    s.lightLantern(s.lanterns.find((l) => l.name === 'heart_tree'))
  })
  // The tally comes five seconds after the tree is lit.
  await page.waitForTimeout(5800)
}

const endChoices = (page) =>
  page.evaluate(() => {
    const e = window.__game.scene.getScene('end')
    return e.children.list.filter((o) => o.type === 'Zone').map((z) => ({ x: z.x + z.width / 2, y: z.y + z.height / 2 }))
  })
const endWords = (page) =>
  page.evaluate(() => window.__game.scene.getScene('end').children.list.filter((o) => o.type === 'Text').map((t) => t.text).join(' '))
const active = (page, key) => page.evaluate((key) => window.__game.scene.isActive(key), key)

/** The end of the game, chosen by `act` at a point in game pixels (#220). */
async function theEnd(page, act, label) {
  await reachTheTree(page)
  await act({ x: W / 2, y: H / 2 })
  await page.waitForTimeout(700)
  check(`${label}: dismissing the tally opens the end`, await active(page, 'end'))
  check(`${label}: and it says there is no more to play`, /no more stages/i.test((await endWords(page)).replace(/\n/g, ' ')))
  const s = await save(page)
  check(`${label}: the save says the run is over and the game finished`, s?.runOver === true && s?.completed === true, JSON.stringify(s && { runOver: s.runOver, completed: s.completed }))
}

// ---------------------------------------------------- a mouse and no touch

async function desktop() {
  console.log('\n### lantern-keeper, a mouse and the keyboard ###\n')
  const log = []
  const browser = await chromium.launch(browserLaunchOptions())
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  page.on('pageerror', (e) => log.push({ kind: 'pageerror', text: e.message }))
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) log.push({ kind: 'console.error', text: m.text() })
  })
  const u = new URL(gameUrl('lantern-keeper'))
  u.searchParams.set('qa', '1')
  await page.goto(u.toString())
  await page.evaluate(() => localStorage.removeItem('lantern_keeper_save'))
  await page.reload()
  await atTitle(page)
  await watchEsc(page)

  const click = async (g) => {
    const p = await gamePoint(page, g.x, g.y)
    await page.mouse.click(p.x, p.y, { delay: 80 })
    await page.waitForTimeout(200)
  }

  // #218: the title's two pages close by a click, and by Esc.
  await click(await option(page, 'Controls'))
  check('a click opens Controls', (await viewMode(page)) === 'controls')
  await click(await back(page))
  check('a click on the way back closes it', (await viewMode(page)) === 'menu')
  await click(await option(page, 'About'))
  check('a click opens the story', (await viewMode(page)) === 'about')
  await press(page, 'Escape')
  check('Esc closes the story', (await viewMode(page)) === 'menu')
  await click(await option(page, 'Controls'))
  await press(page, 'Escape')
  check('Esc closes Controls', (await viewMode(page)) === 'menu')
  check('Esc is not cancelled on the title', !(await escCancelled(page)))

  await click(await option(page, 'Start Game'))
  await waitForPlay(page)
  check('a click starts the game', await page.evaluate(() => window.__game.scene.isActive('play')))

  await mousePlay(page)

  // #218: Esc pauses and resumes, and is never cancelled doing it. Phaser
  // cancels every key it captures, which is the default for `addKey`.
  await escCancelled(page)
  await press(page, 'Escape')
  check('Esc pauses the stage', (await overlay(page)) === 'PAUSED')
  check('and is not cancelled in play', !(await escCancelled(page)))
  const items = await page.evaluate(() => [...document.querySelectorAll('#overlay button')].map((b) => b.textContent.replace('> ', '').trim()))
  check('the pause menu goes to the Main Menu and exits nothing', items.includes('Main Menu') && !items.some((t) => /exit|quit/i.test(t)), items.join(', '))
  await press(page, 'Escape')
  check('Esc resumes', (await overlay(page)) === null)
  check('and is not cancelled in the pause menu', !(await escCancelled(page)))
  await press(page, 'Shift')
  check('SELECT opens the controls card', (await overlay(page)) === 'LANTERN KEEPER')
  await press(page, 'Escape')
  check('Esc closes it', (await overlay(page)) === null)
  check('and is not cancelled there', !(await escCancelled(page)))

  await press(page, 'Escape')
  await page.click('#btn-pause-menu')
  await atTitle(page)
  check('Main Menu goes to the title', await page.evaluate(() => window.__game.scene.isActive('menu')))

  // #220: the end, by mouse and by keys.
  await theEnd(page, click, 'by mouse')
  const [, title] = await endChoices(page)
  await page.waitForTimeout(300)
  await click(title)
  await atTitle(page)
  check('a click on Title goes to the title', await active(page, 'menu'))
  await click(await option(page, 'Continue'))
  await page.waitForTimeout(500)
  check('Continue on a finished run opens the end, not The Hollow', (await active(page, 'end')) && !(await active(page, 'play')))
  await page.waitForTimeout(300)
  await press(page, 'ArrowRight')
  await press(page, 'Enter')
  await atTitle(page)
  check('the keys choose Title on the end', await active(page, 'menu'))
  await click(await option(page, 'Continue'))
  await page.waitForTimeout(600)
  const [newGame] = await endChoices(page)
  await click(newGame)
  await waitForPlay(page)
  const fresh = await save(page)
  check(
    'New Game on the end starts at the first stage, still finished for the hub',
    (await page.evaluate(() => window.__game.scene.getScene('play').levelKey)) === 'level1' && fresh?.levelKey === 'level1' && fresh?.runOver === false && fresh?.completed === true,
    JSON.stringify(fresh && { levelKey: fresh.levelKey, runOver: fresh.runOver, completed: fresh.completed }),
  )

  ok = finish(log) && ok
  await browser.close()
}

// ------------------------------------------------------------- touch alone

async function phone() {
  console.log('\n### lantern-keeper, one finger ###\n')
  const t = await launchTouch(gameUrl('lantern-keeper'))
  const { page, hand } = t
  await page.evaluate(() => localStorage.removeItem('lantern_keeper_save'))
  await page.reload()
  await atTitle(page)

  const tap = async (g) => {
    const p = await gamePoint(page, g.x, g.y)
    await hand.tap(ACT, p.x, p.y, 100)
    await page.waitForTimeout(200)
  }

  // #218: the way back was a line of text a finger could not use.
  await tap(await option(page, 'Controls'))
  check('a tap opens Controls', (await viewMode(page)) === 'controls')
  await tap(await back(page))
  check('a tap on the way back closes it', (await viewMode(page)) === 'menu')
  await tap(await option(page, 'About'))
  await tap(await back(page))
  check('and closes the story', (await viewMode(page)) === 'menu')

  // #220: the end, by touch.
  await theEnd(page, tap, 'by touch')
  const [, title] = await endChoices(page)
  await page.waitForTimeout(300)
  await tap(title)
  await atTitle(page)
  check('a tap on Title goes to the title', await active(page, 'menu'))
  // B is the way back, on the pad's own button.
  await tap(await option(page, 'Continue'))
  await page.waitForTimeout(600)
  check('a tap on Continue opens the end again', await active(page, 'end'))
  const bBox = await page.locator('.a-btn[data-key="KeyX"]').boundingBox()
  await hand.tap(ACT, bBox.x + bBox.width / 2, bBox.y + bBox.height / 2, 120)
  await atTitle(page)
  check('and B on the pad goes back to the title', await active(page, 'menu'))

  ok = finish(t.log) && ok
  await t.browser.close()
}

// A half that throws is a failure with its name, and the other half still
// runs: a break early in one should not hide what the other would find.
for (const [name, half] of [['the desktop', desktop], ['the phone', phone]]) {
  try {
    await half()
  } catch (e) {
    check(`${name} played through without an error`, false, String(e).split('\n')[0])
  }
}

// Every check counts, including those of a half that threw before its own
// `finish`.
ok = finish() && ok
console.log(ok ? '\nALL PASSED' : '\nFAILURES')
process.exit(ok ? 0 : 1)
