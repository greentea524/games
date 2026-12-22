// A quick second tap on a DOM button still clicks it (shared/noZoom.ts).
//
// The zoom guard cancels the `touchend` of any tap within 300 ms of the last,
// which is how iOS double-tap zoom is stopped. Cancelling `touchend` also
// cancels that tap's `click`, and every HUD button in the three.js games acts
// on `click`. So two quick taps on Potion Sort's Undo undid once, and a
// Level Select tile tapped just after a tab was lost. `zoom.mjs` asserts
// a double tap still presses A twice, which is true, and could not see this:
// A is driven from `touchstart`.
//
// Each check here also asserts that the second `touchend` was cancelled. That
// proves the two taps fell inside the window, and that the zoom is still
// blocked.
//
// The guard reads its window from `Date.now()`, so the suite holds that clock
// and says how far apart the taps are. Spaced by real waits, two taps meant to
// be 100 ms apart were past 300 on a busy machine, and the suite failed on the
// machine and not on the guard.
import { launchTouch, gameUrl, checker, PAD } from './driver.mjs'

const { check, finish } = checker()
let ok = true

/** Longer than the guard's window, so the next tap is the first in its own. */
const QUIET_MS = 350

/**
 * Records every touchend's `defaultPrevented`, after the guard has run, and
 * stops the clock the guard reads. Only `advance` moves it after this.
 */
async function watchTouchEnds(page) {
  await page.evaluate(() => {
    window.__ends = []
    document.addEventListener('touchend', (e) => window.__ends.push(e.defaultPrevented))
    let now = Date.now()
    Date.now = () => now
    window.__advance = (ms) => (now += ms)
  })
}
const advance = (page, ms) => page.evaluate((by) => void window.__advance(by), ms)
const endCount = (page) => page.evaluate(() => window.__ends.length)

/** Counts clicks that reach the elements matching `selector`. */
async function countClicks(page, selector) {
  await page.evaluate((sel) => {
    window.__clicks = 0
    for (const node of document.querySelectorAll(sel)) {
      node.addEventListener('click', () => window.__clicks++)
    }
  }, selector)
}

const centre = (page, selector, text) =>
  page.evaluate(
    ([sel, txt]) => {
      const nodes = [...document.querySelectorAll(sel)]
      const node = txt === undefined ? nodes[0] : nodes.find((n) => n.textContent.includes(txt))
      if (!node) return null
      const r = node.getBoundingClientRect()
      const x = r.left + r.width / 2
      const y = r.top + r.height / 2
      // Uncovered, or a tap here would be testing whatever lies on top.
      const top = document.elementFromPoint(x, y)
      return r.width > 0 && top && node.contains(top) ? { x, y } : null
    },
    [selector, text],
  )

/** A short tap, over once the page has had its touchend. */
async function quickTap(page, hand, pos) {
  const before = await endCount(page)
  await hand.down(PAD, pos.x, pos.y)
  await page.waitForTimeout(30)
  await hand.up(PAD)
  await page.waitForFunction((n) => window.__ends.length > n, before, { timeout: 5000 })
}

/** Two short taps whose touchends are `apart` ms apart by the guard's clock. */
async function doubleTap(page, hand, first, second = first, apart = 100) {
  await advance(page, QUIET_MS)
  await quickTap(page, hand, first)
  await advance(page, apart)
  await quickTap(page, hand, second)
}

/** The touchends since `from`, and whether the second of them was cancelled. */
async function lastPair(page, from) {
  const ends = (await page.evaluate(() => window.__ends)).slice(from)
  return { ends, guarded: ends.length === 2 && ends[0] === false && ends[1] === true }
}

const waitIdle = (page) =>
  page.evaluate(async () => {
    const deadline = performance.now() + 5000
    while (window.__game.isAnimating() && performance.now() < deadline) {
      await new Promise((r) => requestAnimationFrame(r))
    }
  })

async function tapFlask(page, hand, index) {
  const pos = await page.evaluate((i) => window.__game.flaskScreenPos(i), index)
  if (!pos) throw new Error(`no screen position for flask ${index}`)
  await advance(page, QUIET_MS)
  await hand.tap(PAD, pos.x, pos.y)
  await hand.settle()
}

// ------------------------------------------------------------- Potion Sort

{
  console.log('\n### potion-sort: quick taps on the HUD ###\n')
  const t = await launchTouch(gameUrl('potion-sort'))
  const { page, hand } = t
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(1500)
  await watchTouchEnds(page)

  // Two pours into the two empty flasks of level 1, which are legal whatever
  // colour is on top.
  await tapFlask(page, hand, 0)
  await tapFlask(page, hand, 3)
  await waitIdle(page)
  await tapFlask(page, hand, 1)
  await tapFlask(page, hand, 4)
  await waitIdle(page)
  const before = await page.evaluate(() => window.__game.state().moves)

  const undo = await centre(page, '.ps-actions button', 'Undo')
  if (!undo) throw new Error('Potion Sort has no Undo button in view')
  await countClicks(page, '.ps-actions button')
  let from = await endCount(page)
  await doubleTap(page, hand, undo)
  await page.waitForTimeout(200)
  await waitIdle(page)
  const after = await page.evaluate(() => window.__game.state().moves)
  const undoPair = await lastPair(page, from)
  check(
    'two taps on Undo 100 ms apart undo two pours',
    before === 2 && after === 0,
    `moves ${before} -> ${after}`,
  )
  check(
    'and the second tap was inside the zoom window, and cancelled',
    undoPair.guarded,
    `touchend defaultPrevented: [${undoPair.ends.join(', ')}]`,
  )

  // Level Select: a tab, and a tile 100 ms later.
  await advance(page, QUIET_MS)
  const label = await centre(page, '.ps-status')
  if (!label) throw new Error('Potion Sort has no level label in view')
  await quickTap(page, hand, label)
  await page.waitForFunction(() => !document.querySelector('.ps-levels').hidden, null, {
    timeout: 2000,
  })
  const tab = await centre(page, '.ps-levels-tab', 'L1–15')
  const tile = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.ps-tile')].find(
      (n) => n.querySelector('.ps-tile-num').textContent === '1',
    )
    if (!b) return null
    const r = b.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })
  if (!tab || !tile) throw new Error('Level Select has no L1–15 tab or level 1 tile in view')
  from = await endCount(page)
  await doubleTap(page, hand, tab, tile)
  await page.waitForTimeout(200)
  const open = await page.evaluate(() => !document.querySelector('.ps-levels').hidden)
  const tilePair = await lastPair(page, from)
  check(
    'a level tile tapped 100 ms after a tab is chosen',
    !open,
    open ? 'Level Select is still open: the tile tap was lost' : 'Level Select closed on the tile',
  )
  check(
    'and that tap was inside the zoom window, and cancelled',
    tilePair.guarded,
    `touchend defaultPrevented: [${tilePair.ends.join(', ')}]`,
  )

  ok = finish(t.log) && ok
  await t.browser.close()
}

// ------------------------------------------------ every other three.js game

// One button each that is on screen and harmless to press twice. Deep
// Signal (voxel-digger/) is not here. Its one button in play was Undo, which
// the detector hunt removed (#203); How to play (#205) covers itself with its
// panel on the first tap, so a second lands on the panel; and Dig another is
// gone after one press. Undo was held to two undos as well as two clicks,
// through `prepare`, `actions` and `disables`; those stay for the next button
// that needs them.
const GAMES = [
  { name: 'tower-stacker', button: '.ts-sound' },
  { name: 'tube-runner', button: '.tr-sound' },
  { name: 'tilt-maze', button: '.tm-btn:not(.tm-btn-primary)' },
  { name: 'minigolf', button: '.mg-view-btn' },
  { name: 'anomaly-room', button: '.ar-show' },
]

for (const { name, button, prepare, actions, disables } of GAMES) {
  console.log(`\n### ${name}: quick taps on ${button} ###\n`)
  const t = await launchTouch(gameUrl(name))
  const { page, hand } = t
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(1500)
  await watchTouchEnds(page)
  await prepare?.(page)
  await hand.settle()
  const pos = await centre(page, button)
  if (!pos) throw new Error(`${name} has no ${button} in view`)
  await countClicks(page, button)
  const before = await actions?.(page)
  await doubleTap(page, hand, pos)
  const clicks = await page.evaluate(() => window.__clicks)

  // A browser that clicks the second tap anyway must not make it act twice.
  // That click is staged with the mouse, the only trusted click a page can be
  // sent without a touch first, at once and then after the guard has lapsed.
  // The second must count, or the first proves nothing.
  let ghost = null
  if (!disables) {
    await page.mouse.click(pos.x, pos.y)
    const soon = await page.evaluate(() => window.__clicks)
    await advance(page, 500)
    await page.mouse.click(pos.x, pos.y)
    await page.waitForTimeout(100)
    ghost = { soon: soon - clicks, later: (await page.evaluate(() => window.__clicks)) - soon }
  }
  await page.waitForTimeout(200)
  const pair = await lastPair(page, 0)
  check(`two taps 100 ms apart click ${button} twice`, clicks === 2, `${clicks} clicks`)
  if (ghost) {
    check(
      "and the browser's own click for that tap, if it sends one, is dropped",
      ghost.soon === 0 && ghost.later === 1,
      `a mouse click at once added ${ghost.soon}, half a second later ${ghost.later}`,
    )
  }
  if (actions) {
    const after = await actions(page)
    check('and undo two digs', before === 2 && after === 0, `digs ${before} -> ${after}`)
  }
  check(
    'and the second tap was inside the zoom window, and cancelled',
    pair.guarded,
    `touchend defaultPrevented: [${pair.ends.join(', ')}]`,
  )
  const from = await endCount(page)
  await doubleTap(page, hand, pos, pos, QUIET_MS)
  const slow = (await lastPair(page, from)).ends
  check(
    `and two taps ${QUIET_MS} ms apart are left alone`,
    slow.join() === 'false,false',
    `touchend defaultPrevented: [${slow.join(', ')}]`,
  )
  ok = finish(t.log) && ok
  await t.browser.close()
}

// ----------------------------------------------- a control driven by touch

// Cart & Crate's Start acts on `touchstart`, cancels it, and listens for
// `click` as well, for a mouse. A cancelled touchstart means no click, and
// the guard must not send one, or the pause menu toggles twice.
{
  console.log('\n### cart-crate: quick taps on Start ###\n')
  const t = await launchTouch(gameUrl('cart-crate'))
  const { page, hand } = t
  await page.waitForSelector('canvas')
  await page.waitForTimeout(2000)
  await watchTouchEnds(page)
  const start = await centre(page, '#btn-start')
  if (!start) throw new Error('Cart & Crate has no Start button in view')
  await countClicks(page, '#btn-start')
  await doubleTap(page, hand, start)
  await page.waitForTimeout(200)
  const clicks = await page.evaluate(() => window.__clicks)
  const pair = await lastPair(page, 0)
  check(
    'a button that cancels its own touchstart is sent no click',
    clicks === 0,
    `${clicks} clicks`,
  )
  check(
    'and the second tap was inside the zoom window, and cancelled',
    pair.guarded,
    `touchend defaultPrevented: [${pair.ends.join(', ')}]`,
  )
  ok = finish(t.log) && ok
  await t.browser.close()
}

process.exit(ok ? 0 : 1)
