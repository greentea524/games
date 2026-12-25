// Deep Signal played through the digger's own eyes: the first-person view.
//
//   npm run qa:touch -- voxel-eyes
//
// It is the yard with the camera somewhere else, so the rules, the controls
// and the readings are held by `voxel-digger.mjs`. This is what moving the
// camera can break: a body drawn round the eye, a wall seen through from
// inside a pit, a stick that walks some other way than the picture faces, a
// spade that is not there, and a choice of view that is lost.
//
// The spade's own geometry is `voxel-digger/hands_test.ts`, headless.
import { chromium } from 'playwright-core'
import { browserLaunchOptions } from '../harness.mjs'
import { checker, gameUrl, launchTouch } from './driver.mjs'

const { check, finish } = checker()
const SEED = 7
const PAD = 1
const ACT = 2

const frames = (page, n = 2) =>
  page.evaluate(async (n) => {
    for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r))
  }, n)

const look = (page) =>
  page.evaluate(() => {
    const g = window.__game
    const dot = document.querySelector('.vd-dot')
    const btn = document.querySelector('.vd-eyes-btn')
    const r = dot.getBoundingClientRect()
    return {
      eyes: g.eyes(),
      mode: g.mode(),
      phase: g.phase(),
      digs: g.digs(),
      digger: g.digger(),
      camera: g.camera(),
      dot: dot.hidden ? null : { x: r.left + r.width / 2, y: r.top + r.height / 2 },
      middle: { x: innerWidth / 2, y: innerHeight / 2 },
      button: btn.hidden ? null : btn.textContent,
      hint: document.querySelector('.vd-hint').textContent,
    }
  })

/** Pixels a named object of the scene changes, drawn and hidden in one task. */
const pixelsOf = (page, name) =>
  page.evaluate(async (name) => {
    const g = window.__game
    const frame = () => new Promise((r) => requestAnimationFrame(r))
    let scene = null
    const render = g.stage.render
    g.stage.render = (s, c) => {
      scene = s
      render(s, c)
    }
    await frame()
    await frame()
    g.stage.render = render
    const obj = scene.getObjectByName(name)
    const was = obj.visible
    const on = g.stage.readPixels().data.slice()
    obj.visible = false
    const off = g.stage.readPixels().data
    obj.visible = was
    let n = 0
    for (let i = 0; i < on.length; i += 4) if (Math.abs(on[i] - off[i]) + Math.abs(on[i + 1] - off[i + 1]) + Math.abs(on[i + 2] - off[i + 2]) > 20) n++
    return n
  }, name)

/** Where a cell's top is on the page, and a cell the digger faces. */
const aheadCell = (page) => page.evaluate(() => window.__game.probe(0.5, 0.45)?.cell ?? null)
const screenX = (page, cell) => page.evaluate((c) => window.__game.pointOf(c, 1, -1).nx, cell)

/**
 * Seed 7 with a pit one cube wide and three deep at 6,6, and a gap one cube
 * high and two long off its floor, toward −z. Left standing on the lawn.
 */
const STAGE = (seed) => {
  const g = window.__game
  g.restart(seed)
  const { size: N, height: H } = g.world()
  const K = (x, y, z) => (x * H + y) * N + z
  const scoop = (x, y, z, pose) => {
    g.setDigger(pose)
    const a = g.aim()
    if (!a || a.cell !== K(x, y, z) || !g.dig()) throw new Error(`cannot dig ${x},${y},${z}`)
    g.finishDig()
  }
  const floor = H - 3
  for (let y = H - 1; y >= floor; y--) scoop(6, y, 6, { x: 6, y: y + 0.5, z: 6, yaw: 0, pitch: -1.4 })
  // Level with the feet: from the pit's floor, looking down at its side, and
  // then from inside the gap that leaves, ducked.
  scoop(6, floor, 5, { x: 6, y: floor - 0.5, z: 6, yaw: 0, pitch: -0.9 })
  scoop(6, floor, 4, { x: 6, y: floor - 0.5, z: 5, yaw: 0, pitch: -0.1, ducked: true })
  g.setDigger({ x: 6, y: H - 0.5, z: 9.4, yaw: 0, pitch: -0.7 })
  return { floor: floor - 0.5, lawn: H - 0.5, first: K(6, H - 1, 6), wall: K(5, floor + 1, 6) }
}

const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
/** The first-person button against the rest of the HUD, at this shape of screen. */
async function checkButton(page, shape) {
  const boxes = await page.evaluate(() => {
    const out = {}
    for (const sel of ['.vd-eyes-btn', '.stage3d-back', '.vd-help-btn', '.vd-view-btn', '.vd-sound-btn', '.vd-status', '.vd-hint', '.vd-stick-rest', '.vd-hand-jump', '.vd-hand-dig']) {
      const el = document.querySelector(sel)
      if (el.closest('[hidden]')) continue
      const r = el.getBoundingClientRect()
      out[sel] = { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
    }
    return { out, w: innerWidth, h: innerHeight }
  })
  const { '.vd-eyes-btn': own, ...rest } = boxes.out
  const over = Object.entries(rest).filter(([, b]) => overlaps(own, b)).map(([k]) => k)
  check(
    `${shape}: the first-person button is on the screen, clear of the rest of the HUD`,
    !!own && own.left >= 0 && own.top >= 0 && own.right <= boxes.w && own.bottom <= boxes.h && over.length === 0 && Object.keys(rest).length >= 6,
    own ? `at ${Math.round(own.left)},${Math.round(own.top)}, ${over.length ? `over ${over.join(', ')}` : `clear of ${Object.keys(rest).length}`}` : 'not shown',
  )
  const dot = await look(page)
  check(
    `${shape}: the dot is the middle of the picture, and the middle is what a dig takes`,
    !!dot.dot && Math.hypot(dot.dot.x - dot.middle.x, dot.dot.y - dot.middle.y) < 1.5 && (await page.evaluate(() => window.__game.probe(0.5, 0.5)?.cell === window.__game.aim()?.cell && !!window.__game.aim())),
    dot.dot ? `${dot.dot.x.toFixed(1)},${dot.dot.y.toFixed(1)} of ${dot.middle.x},${dot.middle.y}` : 'no dot',
  )
}

const tapOn = async (page, hand, sel) => {
  const b = await page.locator(sel).boundingBox()
  await hand.tap(ACT, b.x + b.width / 2, b.y + b.height / 2)
  await page.waitForTimeout(350)
  await frames(page)
}

async function phone() {
  console.log('\n### voxel-digger through its eyes, by touch ###\n')
  const t = await launchTouch(gameUrl('voxel-digger'))
  const { page, hand } = t
  await page.waitForSelector('#stage > canvas')
  await page.waitForTimeout(600)
  const stage = await page.evaluate(STAGE, SEED)
  await frames(page, 3)

  const behind = await look(page)
  check(
    'the game opens from behind the digger, with First person offered and no dot',
    !behind.eyes && behind.button === 'First person' && behind.dot === null && behind.camera.boom > 1,
    `"${behind.button}", ${behind.camera.boom.toFixed(1)} behind`,
  )
  check('from behind, the digger is drawn and the hands in front of its eyes are not', (await pixelsOf(page, 'digger')) > 200 && (await pixelsOf(page, 'hands')) === 0)

  await tapOn(page, hand, '.vd-eyes-btn')
  const eyes = await look(page)
  const high = eyes.camera.y - eyes.digger.y
  check(
    'a tap on it puts the camera in the digger’s eyes, looking where it looks',
    eyes.eyes &&
      eyes.button === 'From behind' &&
      Math.hypot(eyes.camera.x - eyes.digger.x, eyes.camera.z - eyes.digger.z) < 0.01 &&
      Math.abs(high - 1.4) < 0.02 &&
      Math.abs(eyes.camera.yaw - eyes.digger.yaw) < 1e-6 &&
      Math.abs(eyes.camera.pitch - eyes.digger.pitch) < 1e-6,
    `"${eyes.button}", ${high.toFixed(2)} over its feet`,
  )
  check(
    'and the round goes on where it was',
    eyes.digs === behind.digs && Math.hypot(eyes.digger.x - behind.digger.x, eyes.digger.z - behind.digger.z) < 0.01 && eyes.digger.yaw === behind.digger.yaw,
    `${eyes.digs} digs`,
  )
  const body = await pixelsOf(page, 'digger')
  const hands = await pixelsOf(page, 'hands')
  check('its own body is not drawn round the eye, and the spade in its hands is', body === 0 && hands > 2000, `${body} pixels of body, ${hands} of spade and hands`)
  await checkButton(page, 'a phone held upright')

  // The stick walks the way the picture faces, and a thumb on the right turns it.
  const box = await page.locator('#stage > canvas').boundingBox()
  const at = (nx, ny) => ({ x: box.x + box.width * nx, y: box.y + box.height * ny })
  await page.evaluate((y) => window.__game.setDigger({ x: 9, y, z: 11, yaw: 0.6, pitch: -0.5 }), stage.lawn)
  await frames(page)
  const w0 = (await look(page)).digger
  const thumb = at(0.25, 0.7)
  await hand.down(PAD, thumb.x, thumb.y)
  await hand.move(PAD, thumb.x, thumb.y - 20)
  await hand.move(PAD, thumb.x, thumb.y - 40)
  await hand.settle()
  await page.waitForTimeout(450)
  await hand.up(PAD)
  await hand.settle()
  const w1 = (await look(page)).digger
  const [dx, dz] = [w1.x - w0.x, w1.z - w0.z]
  const along = dx * -Math.sin(0.6) + dz * -Math.cos(0.6)
  const aside = dx * Math.cos(0.6) + dz * -Math.sin(0.6)
  check('the stick pushed up walks into the picture', along > 0.5 && Math.abs(aside) < along * 0.2, `${along.toFixed(2)} ahead, ${aside.toFixed(2)} aside`)

  const cell = await aheadCell(page)
  const x0 = await screenX(page, cell)
  const spot = at(0.72, 0.42)
  await hand.down(ACT, spot.x, spot.y)
  await hand.move(ACT, spot.x + 20, spot.y)
  await hand.move(ACT, spot.x + 40, spot.y)
  await hand.settle()
  await hand.up(ACT)
  await frames(page)
  const x1 = await screenX(page, cell)
  check('the right thumb dragged right turns right, and what was ahead goes left', x1 < x0 - 0.05, `x ${x0.toFixed(2)} -> ${x1.toFixed(2)}`)

  // Dig, by its button. The spade leaves where it is carried, and the hole is
  // where the dot was.
  await page.evaluate((y) => window.__game.setDigger({ x: 9, y, z: 9, yaw: 0.35, pitch: -0.95 }), stage.lawn)
  await frames(page)
  const target = await page.evaluate(() => {
    const g = window.__game
    window.__held = 0
    const watch = () => {
      window.__held = Math.max(window.__held, g.motionSample().held)
      if (window.__held >= 0) requestAnimationFrame(watch)
    }
    watch()
    return { cell: g.aim().cell, digs: g.digs() }
  })
  await tapOn(page, hand, '.vd-hand-dig')
  await page.waitForFunction((n) => window.__game.digs() > n && !window.__game.digging(), target.digs, { timeout: 8000 }).catch(() => {})
  const dug = await page.evaluate(() => {
    const g = window.__game
    const held = window.__held
    window.__held = -1
    return { digs: g.digs(), last: g.readings().at(-1).at, held, now: g.motionSample().held }
  })
  check('Dig takes out what the dot is on, once', dug.digs === target.digs + 1 && dug.last === target.cell, `${target.digs} -> ${dug.digs} digs`)
  check('and the spade is swung to it and comes back', dug.held > 0.25 && dug.now < 0.05, `${dug.held.toFixed(2)} from where it is carried, then ${dug.now.toFixed(2)}`)

  // No reading hangs in the picture once it has been read (#215).
  await page.waitForTimeout(2600)
  await frames(page)
  const pins = await page.evaluate(() => [...document.querySelectorAll('.vd-marker')].filter((el) => !el.hidden && el.getBoundingClientRect().width > 0 && +getComputedStyle(el).opacity > 0.02 && getComputedStyle(el).visibility !== 'hidden').length)
  check('and its number does not stay in the picture', pins === 0, `${pins} still up`)

  await walls(page, stage)
  await crawl(page, stage)

  // Out to the survey and back, and through the end of a round.
  await page.evaluate((y) => window.__game.setDigger({ x: 6, y, z: 9.4, yaw: 0, pitch: -0.7 }), stage.lawn)
  await tapOn(page, hand, '.vd-view-btn')
  const survey = await look(page)
  const seen = await pixelsOf(page, 'digger')
  const floating = await pixelsOf(page, 'hands')
  check(
    'the survey shows the digger whole, with no dot, no hands and no first-person button',
    survey.mode === 'survey' && survey.dot === null && survey.button === null && seen > 20 && floating === 0,
    `${seen} pixels of digger, ${floating} of hands`,
  )
  await tapOn(page, hand, '.vd-view-btn')
  const back = await look(page)
  check('and the yard is still seen through its eyes after it', back.mode === 'yard' && back.eyes && back.dot !== null)
  await page.evaluate(() => {
    window.__game.giveUp()
  })
  await frames(page, 3)
  const over = await look(page)
  await page.evaluate((s) => window.__game.restart(s), SEED)
  await frames(page, 3)
  const next = await look(page)
  check('the end of a round has no dot and no button, and the next round is through its eyes too', over.phase === 'over' && over.dot === null && over.button === null && next.eyes && next.dot !== null)

  // The choice is kept, either way.
  await page.reload()
  await page.waitForSelector('#stage > canvas')
  await page.waitForFunction(() => window.__game?.digger())
  await frames(page, 3)
  const kept = await look(page)
  check('first person is remembered the next time the game is opened', kept.eyes && kept.button === 'From behind' && kept.dot !== null)
  await tapOn(page, hand, '.vd-eyes-btn')
  const out = await look(page)
  check('and the same button goes back behind the digger', !out.eyes && out.dot === null && out.camera.boom > 1 && (await pixelsOf(page, 'hands')) === 0)
  await page.reload()
  await page.waitForSelector('#stage > canvas')
  await page.waitForFunction(() => window.__game?.digger())
  check('which is remembered too', !(await look(page)).eyes)

  const passed = finish(t.log)
  await t.browser.close()
  return passed
}

/**
 * In the pit, pressed against each side in turn, the picture is all soil: the
 * near plane never cuts a wall open. What is past a wall is the sky's colour,
 * read from a frame that shows it. The control is a near plane at half a cube.
 */
async function walls(page, stage) {
  const seen = await page.evaluate(async (floor) => {
    const g = window.__game
    const frame = () => new Promise((r) => requestAnimationFrame(r))
    let scene = null
    let camera = null
    const render = g.stage.render
    g.stage.render = (s, c) => {
      scene = s
      camera = c
      render(s, c)
    }
    // The sky, from the lawn, looking up.
    g.setDigger({ x: 11, y: g.world().height - 0.5, z: 11, yaw: 0, pitch: 1 })
    await frame()
    await frame()
    const px = g.stage.readPixels()
    const mid = (Math.floor(px.height * 0.9) * px.width + Math.floor(px.width * 0.5)) * 4
    const sky = [...px.data.slice(mid, mid + 3)]
    const open = () => {
      const { data } = g.stage.readPixels()
      let n = 0
      for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - sky[0]) + Math.abs(data[i + 1] - sky[1]) + Math.abs(data[i + 2] - sky[2]) < 12) n++
      return n
    }
    let most = 0
    let control = 0
    let inSoil = 0
    let nearest = 9
    const looks = [0, 1, 2, 3].map((i) => (i * Math.PI) / 2)
    for (const yaw of looks) {
      g.setDigger({ x: 6, y: floor, z: 6, yaw, pitch: -0.2 })
      for (let i = 0; i < 20; i++) {
        g.steer({ forward: 1, strafe: 0, jump: false })
        await frame()
        if (g.camera().inSoil) inSoil++
      }
      g.steer({ forward: 0, strafe: 0, jump: false })
      await frame()
      const c = g.camera()
      // A wall ahead at 5.5 or 6.5: how far the eye is from it.
      if (yaw !== 0) nearest = Math.min(nearest, 0.5 - Math.max(Math.abs(c.x - 6), Math.abs(c.z - 6)))
      most = Math.max(most, open())
      const near = camera.near
      camera.near = 0.5
      camera.updateProjectionMatrix()
      control = Math.max(control, open())
      camera.near = near
      camera.updateProjectionMatrix()
    }
    g.stage.render = render
    return { most, control, inSoil, nearest, sky, scene: !!scene }
  }, stage.floor)
  check('pressed against each side of a pit, no wall is cut open', seen.most === 0 && seen.inSoil === 0 && seen.nearest < 0.31, `${seen.most} pixels of sky, the eye ${seen.nearest.toFixed(2)} from the wall`)
  check('the control: with the near plane at half a cube there is sky through it', seen.control > 1000, `${seen.control} pixels of sky ${seen.sky.join(',')}`)
}

/** Into a gap one cube high: the eye comes down with the digger, never through the ceiling. */
async function crawl(page, stage) {
  const went = await page.evaluate(async (floor) => {
    const g = window.__game
    const frame = () => new Promise((r) => requestAnimationFrame(r))
    g.setDigger({ x: 6, y: floor, z: 6, yaw: 0, pitch: -0.1 })
    for (let i = 0; i < 3; i++) await frame()
    let inSoil = 0
    let low = 9
    let far = 9
    let close = 9
    let of = 0
    const start = g.camera().y - g.digger().y
    for (let i = 0; i < 90 && far > 4.4; i++) {
      g.steer({ forward: 1, strafe: 0, jump: false })
      await frame()
      const [c, d] = [g.camera(), g.digger()]
      of++
      if (c.inSoil) inSoil++
      low = Math.min(low, c.y - d.y)
      far = Math.min(far, d.z)
      // Under the gap's ceiling, a cube over its floor.
      if (d.z < 5.5) close = Math.min(close, floor + 1 - c.y)
    }
    g.steer({ forward: 0, strafe: 0, jump: false })
    for (let i = 0; i < 3; i++) await frame()
    return { start, low, far, inSoil, of, close, ducked: g.digger().ducked, aim: g.probe(0.5, 0.5)?.cell === g.aim()?.cell }
  }, stage.floor)
  check(
    'walking into a gap one cube high, the eye comes down with the digger and is never in the soil over it',
    went.ducked && went.far < 4.9 && went.inSoil === 0 && went.start > 1.35 && went.low < 0.65 && went.close >= 0.29 && went.aim,
    `eye ${went.start.toFixed(2)} -> ${went.low.toFixed(2)} over its feet, ${went.close.toFixed(2)} under the ceiling, ${went.inSoil} of ${went.of} frames in soil`,
  )
}

async function shapes() {
  let all = true
  for (const [shape, viewport] of [
    ['a phone on its side', { width: 844, height: 390 }],
    ['a small phone', { width: 320, height: 568 }],
  ]) {
    const t = await launchTouch(gameUrl('voxel-digger'), { viewport })
    await t.page.waitForSelector('#stage > canvas')
    await t.page.waitForTimeout(500)
    await t.page.evaluate(() => {
      window.__game.restart(7)
      window.__game.setEyes(true)
    })
    await frames(t.page, 3)
    await checkButton(t.page, shape)
    all = finish(t.log) && all
    await t.browser.close()
  }
  return all
}

async function desktop() {
  console.log('\n### voxel-digger through its eyes, with a mouse and keys ###\n')
  const log = []
  const browser = await chromium.launch(browserLaunchOptions())
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  page.on('pageerror', (e) => log.push({ kind: 'pageerror', text: e.message }))
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) log.push({ kind: 'console.error', text: m.text() })
  })
  const u = new URL(gameUrl('voxel-digger'))
  u.searchParams.set('qa', '1')
  await page.goto(u.toString())
  await page.waitForSelector('#stage > canvas')
  await page.waitForTimeout(600)
  const stage = await page.evaluate(STAGE, SEED)
  await frames(page, 3)

  const before = await look(page)
  await page.keyboard.press('KeyC')
  await frames(page)
  const c = await look(page)
  check('C puts the camera in the digger’s eyes, and the hint says what C does now', c.eyes && before.hint.includes('C for first person') && c.hint.includes('C to look from behind'), `"${c.hint.slice(-70)}"`)
  await checkButton(page, 'a desktop')

  // A held key repeats, and would flick between the two. Four presses in all:
  // after an odd number, changing at every one ends where changing once does.
  await page.keyboard.down('KeyC')
  for (let i = 0; i < 3; i++) await page.keyboard.down('KeyC')
  await page.keyboard.up('KeyC')
  check('held down, C changes the view once', !(await look(page)).eyes)
  await page.keyboard.press('KeyC')
  await page.keyboard.press('KeyV')
  await page.keyboard.press('KeyC')
  await page.keyboard.press('KeyV')
  await frames(page)
  const same = await look(page)
  check('and in the survey it changes nothing', same.mode === 'yard' && same.eyes)

  // The mouse looks round without a drag, and a click digs.
  await page.evaluate((y) => window.__game.setDigger({ x: 9, y, z: 9, yaw: 0.35, pitch: -0.95 }), stage.lawn)
  await frames(page)
  await page.mouse.move(640, 400)
  await page.mouse.down()
  await page.waitForFunction(() => document.pointerLockElement, null, { timeout: 4000 }).catch(() => {})
  await page.mouse.up()
  await page.waitForTimeout(150)
  const l0 = await look(page)
  await page.mouse.move(670, 400, { steps: 3 })
  await page.waitForTimeout(120)
  const l1 = await look(page)
  const locked = await page.evaluate(() => document.pointerLockElement?.tagName ?? null)
  check('after a click the mouse looks round with no button held, and that click dug nothing', locked === 'CANVAS' && l1.digger.yaw < l0.digger.yaw - 0.02 && l1.camera.yaw === l1.digger.yaw && l0.digs === before.digs, `yaw ${l0.digger.yaw.toFixed(2)} -> ${l1.digger.yaw.toFixed(2)}`)
  const aim = await page.evaluate(() => window.__game.aim()?.cell)
  await page.mouse.down()
  await page.mouse.up()
  // Changed in the middle of a dig, the dig goes on.
  await page.keyboard.press('KeyC')
  await page.waitForFunction((n) => window.__game.digs() > n && !window.__game.digging(), l1.digs, { timeout: 8000 }).catch(() => {})
  const clicked = await page.evaluate(() => ({ digs: window.__game.digs(), last: window.__game.readings().at(-1).at, eyes: window.__game.eyes() }))
  check('the next click digs what the dot is on, and going behind the digger mid-dig does not lose it', clicked.digs === l1.digs + 1 && clicked.last === aim && !clicked.eyes, `${l1.digs} -> ${clicked.digs} digs`)
  await page.keyboard.press('KeyC')
  await page.evaluate(() => document.exitPointerLock())

  // Out of a pit, the sky can be looked up at.
  await page.evaluate((y) => window.__game.setDigger({ x: 6, y, z: 6, yaw: 0, pitch: 0 }), stage.floor)
  await page.keyboard.down('ArrowUp')
  await page.waitForFunction(() => window.__game.digger().pitch > 1.1, null, { timeout: 4000 }).catch(() => {})
  await page.keyboard.up('ArrowUp')
  const up = await look(page)
  await page.keyboard.press('KeyC')
  await frames(page)
  const down = await look(page)
  check('from the bottom of a pit it can look up at the sky, further than from behind', up.digger.pitch > 1.1 && down.digger.pitch < 0.7, `${up.digger.pitch.toFixed(2)}, and ${down.digger.pitch.toFixed(2)} from behind`)

  const passed = finish(log)
  await browser.close()
  return passed
}

// One part by its name, for running them side by side; all of them without.
const PARTS = { phone, shapes, desktop }
const named = process.env.QA_PART
if (named && !PARTS[named]) throw new Error(`no part called ${named}`)
const results = []
for (const part of named ? [PARTS[named]] : Object.values(PARTS)) results.push(await part())
process.exit(results.every(Boolean) ? 0 : 1)
