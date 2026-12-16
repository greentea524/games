// Touch coverage for the Anomaly Room (#114), on the standalone stage (#118).
//
// The rules — that nothing is ever changed while it is on screen, and that
// every change is visible from where the player stands — are in
// `anomaly-room/anomaly_test.ts` under `npm run qa:units`, where they run
// headless in seconds against real frustum and raycast maths.
//
// What is left for here is the seam, and for this game the seam is unusually
// load-bearing: looking around is the entire verb, and a drag and a tap arrive
// through exactly the same events. The game separates them by distance and
// duration, so a suite that only ever sent clean gestures would never find the
// case that actually breaks — a slightly shaky tap that turns the room instead
// of flagging, or a short drag that flags something on the way past and spends
// a guess the player never meant to.
import { launchTouch, canvasPoint, gameUrl, checker, PAD, checkSound } from './driver.mjs'
import { chromium } from 'playwright-core'
import { browserLaunchOptions } from '../harness.mjs'

const { check, finish } = checker()

const state = (page) =>
  page.evaluate(() => ({
    round: window.__game.round(),
    misses: window.__game.misses(),
    phase: window.__game.phase(),
    look: window.__game.look(),
    armed: window.__game.armed(),
    anomaly: window.__game.anomaly(),
    seen: window.__game.seen(),
  }))

const canvasMetrics = (page) =>
  page.evaluate(() => {
    const c = document.querySelector('#stage canvas')
    return {
      cssWidth: c.clientWidth,
      cssHeight: c.clientHeight,
      bufferWidth: c.width,
      dpr: window.devicePixelRatio,
      viewport: { width: window.innerWidth, height: window.innerHeight },
    }
  })

/** Waits until the round has actually armed, which needs a frame or two. */
async function waitArmed(page, limitMs = 8000) {
  const deadline = Date.now() + limitMs
  while (Date.now() < deadline) {
    const s = await state(page)
    if (s.armed) return s
  }
  return state(page)
}

/**
 * Where the changed object is on screen, as normalised canvas coordinates, or
 * null if it is not in view.
 *
 * Found by sweeping the game's own `probe`, which resolves a screen point
 * exactly the way `flag` does. Working the position out here with a second
 * copy of the projection would check this suite's arithmetic rather than the
 * game's, and would happily pass while tapping flagged something else.
 */
const anomalyAt = (page) =>
  page.evaluate(() => {
    const g = window.__game
    const wanted = g.anomaly()?.id
    if (!wanted) return null
    for (let ny = 0.1; ny <= 0.92; ny += 0.02) {
      for (let nx = 0.05; nx <= 0.96; nx += 0.02) {
        if (g.probe(nx, ny) === wanted) return { nx, ny }
      }
    }
    return null
  })

/** Turns the head to an absolute yaw and pitch through the game's own API. */
async function lookAt(page, yaw, pitch) {
  await page.evaluate(([y, p]) => {
    const g = window.__game
    const c = g.look()
    g.turn(-(y - c.yaw), -(p - c.pitch))
  }, [yaw, pitch])
}

/** Sweeps the room until the changed object is on screen, and returns where. */
async function findAnomaly(page) {
  for (let i = 0; i < 24; i++) {
    await lookAt(page, (i / 24) * Math.PI * 2, i % 2 === 0 ? -0.15 : 0.15)
    const at = await anomalyAt(page)
    if (at) return at
  }
  return null
}

async function run() {
  console.log('\n### anomaly-room ###\n')
  const t = await launchTouch(gameUrl('anomaly-room'))
  const { page, hand } = t
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(1200)

  // ------------------------------------------------- the stage's contract

  const m = await canvasMetrics(page)
  check(
    'the canvas fills the viewport rather than a fixed box',
    m.cssWidth === m.viewport.width && m.cssHeight === m.viewport.height,
    `canvas ${m.cssWidth}x${m.cssHeight}, viewport ${m.viewport.width}x${m.viewport.height}`,
  )
  check(
    'and its drawing buffer is scaled by the device pixel ratio, capped at 2',
    m.bufferWidth === Math.round(m.cssWidth * Math.min(m.dpr, 2)),
    `buffer ${m.bufferWidth} at dpr ${m.dpr}`,
  )

  // ------------------------------------------------------- the game opens

  const opening = await state(page)
  check('with every guess intact, studying the room', opening.misses === 0 && opening.phase === 'study', opening.phase)
  // #148. The panel is the one thing on screen while the player is meant to
  // be looking at the room, so it must leave the room to look at.
  const panel = await page.evaluate(() => {
    const el = document.querySelector('.ar-panel')
    const r = el.getBoundingClientRect()
    return { shown: !el.hidden, top: r.top, height: window.innerHeight, title: el.querySelector('.ar-panel-title')?.textContent }
  })
  check(
    'the study panel says so, and leaves the room in view above it',
    panel.shown && panel.title === 'Study the room' && panel.top > panel.height * 0.5,
    `"${panel.title}", top at ${Math.round((panel.top / panel.height) * 100)}% of the screen`,
  )
  await page.waitForTimeout(1500)
  check('nothing changes while the room is being studied', !(await state(page)).armed)

  // ------------------------------------------------------ drag to look

  await lookAt(page, 0, 0)
  const centre = await canvasPoint(page, 0.5, 0.5, '#stage canvas')
  const before = await state(page)
  await hand.down(PAD, centre.x, centre.y)
  await hand.move(PAD, centre.x - 60, centre.y)
  await hand.move(PAD, centre.x - 140, centre.y)
  await hand.settle()
  const dragged = await state(page)
  await hand.up(PAD)
  check(
    'dragging left turns the head left',
    dragged.look.yaw > before.look.yaw + 0.3,
    `yaw ${before.look.yaw.toFixed(2)} -> ${dragged.look.yaw.toFixed(2)}`,
  )

  const beforePitch = (await state(page)).look.pitch
  await hand.down(PAD, centre.x, centre.y)
  await hand.move(PAD, centre.x, centre.y + 70)
  await hand.move(PAD, centre.x, centre.y + 150)
  await hand.settle()
  const pitched = await state(page)
  await hand.up(PAD)
  check(
    'and dragging down looks down',
    pitched.look.pitch < beforePitch - 0.3,
    `pitch ${beforePitch.toFixed(2)} -> ${pitched.look.pitch.toFixed(2)}`,
  )

  // The clamp #114 asks for. Without it a long drag rolls the view past
  // vertical and the room turns upside down, which no amount of dragging
  // recovers from.
  for (let i = 0; i < 6; i++) {
    await hand.down(PAD, centre.x, centre.y - 200)
    await hand.move(PAD, centre.x, centre.y + 200)
    await hand.up(PAD)
  }
  const pinned = await state(page)
  check(
    'pitch stops short of straight up or down however far you drag',
    Math.abs(pinned.look.pitch) <= (80 * Math.PI) / 180 + 1e-6,
    `${((pinned.look.pitch * 180) / Math.PI).toFixed(1)} degrees`,
  )
  check(
    'and the horizon never rolls',
    Math.abs(pinned.look.roll) < 1e-6,
    'yaw before pitch, so looking around cannot tip the room',
  )

  // ------------------------------------------------ the look joystick

  const stickBox = await page.evaluate(() => {
    const el = document.querySelector('.ar-stick')
    const r = el?.getBoundingClientRect()
    const button = document.querySelector('.ar-panel .ar-btn-primary')?.getBoundingClientRect()
    const overlaps = (a, b) =>
      Boolean(a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)
    return {
      shown: Boolean(el && !el.hidden && r && r.width > 0),
      inViewport: Boolean(
        r && r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight,
      ),
      overlapsButton: overlaps(r, button),
      cx: r ? r.left + r.width / 2 : 0,
      cy: r ? r.top + r.height / 2 : 0,
      rect: r ? `${Math.round(r.width)}x${Math.round(r.height)} at ${Math.round(r.left)},${Math.round(r.top)}` : 'none',
    }
  })
  check(
    'a look joystick is on screen, inside the viewport, on a touch device',
    stickBox.shown && stickBox.inViewport,
    stickBox.rect,
  )
  check(
    'and the study panel keeps its button clear of the joystick',
    stickBox.shown && !stickBox.overlapsButton,
    stickBox.overlapsButton ? 'button lies under the stick' : 'clear',
  )

  await lookAt(page, 0, 0)
  await hand.down(PAD, stickBox.cx, stickBox.cy)
  await hand.move(PAD, stickBox.cx + 44, stickBox.cy)
  await page.waitForTimeout(600)
  const stickRight = await state(page)
  await hand.move(PAD, stickBox.cx, stickBox.cy)
  await hand.move(PAD, stickBox.cx, stickBox.cy - 44)
  await page.waitForTimeout(600)
  const stickUp = await state(page)
  await hand.up(PAD)
  await page.waitForTimeout(200)
  const stickStopped = await state(page)
  await page.waitForTimeout(400)
  const stickSettled = await state(page)
  check(
    'pushing the joystick right turns the head right',
    stickRight.look.yaw < -0.15,
    `yaw 0.00 -> ${stickRight.look.yaw.toFixed(2)}`,
  )
  check(
    'and pushing it up looks up',
    stickUp.look.pitch > stickRight.look.pitch + 0.15,
    `pitch ${stickRight.look.pitch.toFixed(2)} -> ${stickUp.look.pitch.toFixed(2)}`,
  )
  check(
    'letting go of the joystick stops the turn',
    Math.abs(stickSettled.look.yaw - stickStopped.look.yaw) < 0.02 &&
      Math.abs(stickSettled.look.pitch - stickStopped.look.pitch) < 0.02,
    `yaw ${stickStopped.look.yaw.toFixed(3)} -> ${stickSettled.look.yaw.toFixed(3)}, pitch ${stickStopped.look.pitch.toFixed(3)} -> ${stickSettled.look.pitch.toFixed(3)}`,
  )

  // --------------------------------------------- a drag is not a tap

  const steady = await state(page)
  check(
    'turning the room around costs no guesses',
    steady.misses === 0 && steady.round === 0,
    `${steady.misses} miss(es) after six full drags and joystick turns`,
  )

  // ------------------------------------- what can be chosen is shown (#176)

  await lookAt(page, 0, 0.25)
  const object = await page.evaluate(() => {
    const g = window.__game
    for (let ny = 0.2; ny <= 0.7; ny += 0.02) {
      for (let nx = 0.1; nx <= 0.9; nx += 0.02) {
        const id = g.probe(nx, ny)
        if (id) return { nx, ny, id }
      }
    }
    return null
  })
  if (object) {
    const spot = await canvasPoint(page, object.nx, object.ny, '#stage canvas')
    await hand.down(PAD, spot.x, spot.y)
    await page.waitForTimeout(200)
    const pressed = await page.evaluate(() => ({
      id: window.__game.pointed(),
      outlined: window.__game.outlined(),
      label: document.querySelector('.ar-target')?.hidden === false ? document.querySelector('.ar-target').textContent : null,
    }))
    check(
      'pressing on an object outlines it and names it',
      pressed.id === object.id && pressed.outlined >= 1 && Boolean(pressed.label),
      `${pressed.id}, "${pressed.label}", ${pressed.outlined} outline(s)`,
    )
    // Slide off into a drag: it is no longer a choice, so the outline goes.
    await hand.move(PAD, spot.x - 60, spot.y)
    await hand.move(PAD, spot.x - 120, spot.y)
    await page.waitForTimeout(150)
    check('and dragging away drops the outline', (await page.evaluate(() => window.__game.pointed())) === null)
    await hand.up(PAD)
  } else {
    check('an object is on screen to press', false)
  }

  await lookAt(page, 0, 0.5)
  const wall = await canvasPoint(page, 0.5, 0.2, '#stage canvas')
  await hand.down(PAD, wall.x, wall.y)
  await page.waitForTimeout(150)
  check('pressing on the room itself outlines nothing', (await page.evaluate(() => window.__game.outlined())) === 0)
  await hand.up(PAD)

  await lookAt(page, 0, 0.25)
  const showAt = await page.evaluate(() => {
    const r = document.querySelector('.ar-show').getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })
  const before176 = await state(page)
  await hand.tap(PAD, showAt.x, showAt.y)
  await page.waitForTimeout(300)
  const shown = await page.evaluate(() => window.__game.outlined())
  check('"Show objects" outlines everything that can be chosen', shown === 12, `${shown} of 12`)
  await page.waitForTimeout(3200)
  const faded = await page.evaluate(() => window.__game.outlined())
  check('and they fade again', faded === 0, `${faded} left`)
  check('none of which cost a guess', (await state(page)).misses === before176.misses)

  // ------------------------------------------------ study, then ready

  // A slow look round, the way the panel asks: a pause at each eighth.
  for (let i = 0; i < 8; i++) {
    await lookAt(page, (i / 8) * Math.PI * 2, -0.2)
    await page.waitForTimeout(450)
  }
  const studied = await state(page)
  check('a slow look round sees the whole room', studied.seen.length === 12, `${studied.seen.length} of 12 seen`)

  const readyAt = await page.evaluate(() => {
    const r = document.querySelector('.ar-panel .ar-btn-primary').getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })
  await hand.tap(PAD, readyAt.x, readyAt.y)
  await page.waitForTimeout(250)
  check('tapping Ready starts the round', (await state(page)).phase === 'looking')

  const armed = await waitArmed(page)
  check('and something changes without being asked', armed.armed, armed.anomaly?.label ?? 'nothing')
  check(
    'to something the player has seen',
    armed.anomaly !== null && armed.seen.includes(armed.anomaly.id),
    `${armed.anomaly?.id} among ${armed.seen.length} seen`,
  )

  // ------------------------------------------------ tapping a wall is free

  await lookAt(page, 0, 0.5)
  const ceiling = await canvasPoint(page, 0.5, 0.2, '#stage canvas')
  const beforeWall = await state(page)
  await hand.tap(PAD, ceiling.x, ceiling.y)
  await page.waitForTimeout(250)
  const afterWall = await state(page)
  check(
    'tapping the room itself is neither right nor wrong',
    afterWall.misses === beforeWall.misses && afterWall.phase === 'looking',
    'a missed tap should not cost a life',
  )

  // ------------------------------------------------------- flagging

  await waitArmed(page)
  // Somewhere on screen that is a real object but not the changed one. `probe`
  // already returns null for the room's own shell, so anything it names is a
  // thing the player could legitimately flag.
  const wrongTarget = await page.evaluate(() => {
    const g = window.__game
    const wanted = g.anomaly()?.id
    for (let ny = 0.15; ny <= 0.9; ny += 0.02) {
      for (let nx = 0.05; nx <= 0.96; nx += 0.02) {
        const id = g.probe(nx, ny)
        if (id && id !== wanted) return { nx, ny, id }
      }
    }
    return null
  })
  if (wrongTarget) {
    const spot = await canvasPoint(page, wrongTarget.nx, wrongTarget.ny, '#stage canvas')
    const beforeMiss = await state(page)
    await hand.tap(PAD, spot.x, spot.y)
    await page.waitForTimeout(250)
    const afterMiss = await state(page)
    check(
      'flagging the wrong object costs a guess',
      afterMiss.misses === beforeMiss.misses + 1 && afterMiss.phase === 'wrong',
      `flagged ${wrongTarget.id}, ${afterMiss.misses} miss(es)`,
    )
    check(
      'and the round is unchanged, not replaced',
      afterMiss.anomaly?.label === beforeMiss.anomaly?.label && afterMiss.round === beforeMiss.round,
      'a miss costs a guess, not the round',
    )
    await page.evaluate(() => window.__game.next())
    await page.waitForTimeout(200)
  } else {
    check('a wrong object is reachable to flag', false, 'nothing else was on screen')
  }

  const at = await findAnomaly(page)
  check('the changed object can be found by looking around', at !== null)
  if (at) {
    const spot = await canvasPoint(page, at.nx, at.ny, '#stage canvas')
    const beforeHit = await state(page)
    await hand.tap(PAD, spot.x, spot.y)
    await page.waitForTimeout(250)
    const afterHit = await state(page)
    check(
      'tapping it scores the round',
      afterHit.round === beforeHit.round + 1 && afterHit.phase === 'right',
      `round ${beforeHit.round + 1} -> ${afterHit.round + 1}`,
    )
    const found = await page.evaluate(() => document.querySelector('.ar-panel-body')?.textContent ?? '')
    // #150. The room keeps its changes by design, and a player who was not
    // told so took it for a reset that never happened.
    check('and says the change stays', /stays that way/.test(found), `"${found.split('\n').pop()}"`)
  }

  // ---------------------------------------------------------- the sound

  check(
    'mouse look is not offered on a touch device',
    await page.evaluate(() => document.querySelector('.ar-look')?.hidden === true),
    'nothing to lock on a phone',
  )
  // Listened to rather than read off the label (#136). This game is the reason
  // `MUTE_SETTLE_MS` exists: its master gain fades with `setTargetAtTime`, so
  // measuring the instant the button is clicked catches the ramp.
  await checkSound({
    page,
    check,
    selector: '.ar-sound',
    play: async () => {
      const spot = await canvasPoint(page, 0.5, 0.5, '#stage canvas')
      for (let i = 0; i < 4; i++) {
        await hand.tap(PAD, spot.x, spot.y)
        await page.waitForTimeout(500)
      }
    },
  })

  // ------------------------------------------------------------- the save

  await page.evaluate(async () => {
    const { recordRun } = await import('/games/anomaly-room/save.ts')
    recordRun(5, false)
  })
  check(
    'a finished run is stored through shared/storage, envelope and all',
    await page.evaluate(() => {
      try {
        const raw = JSON.parse(localStorage.getItem('anomaly_room_save'))
        return raw && raw.v === 1 && raw.d?.best === 5 && raw.d?.cleared === 0
      } catch {
        return false
      }
    }),
  )

  // The best is shown where the next run starts, read from that same save.
  await page.reload()
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(800)
  const nextStudy = await page.evaluate(() => document.querySelector('.ar-panel-body')?.textContent ?? '')
  check('and the next run opens with the best in view', /Your best: 5 of 8/.test(nextStudy), `"${nextStudy.split('\n').pop()}"`)

  check(
    'there is a way back to the hub',
    await page.evaluate(() => {
      const a = document.querySelector('.stage3d-back')
      return Boolean(a && a.getAttribute('href'))
    }),
  )

  await desktop(t.log)

  const passed = finish(t.log)
  await t.browser.close()
  return passed
}

/**
 * A whole run with the keyboard alone, and Mouse look letting go at a panel
 * (#185). On a desktop, because a touch device is not offered Mouse look.
 *
 * Space only ever flags the centre of the screen, so the head is turned
 * through the game's own API until `probe(0.5, 0.5)` names what is wanted:
 * the same aiming a player does with the arrows, without the walk.
 */
async function desktop(log) {
  console.log('\n### anomaly-room, keyboard and mouse look ###\n')
  const browser = await chromium.launch(browserLaunchOptions())
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  page.on('pageerror', (e) => log.push({ kind: 'pageerror', text: e.message }))
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) log.push({ kind: 'console.error', text: m.text() })
  })
  // The game publishes window.__game only when asked (#98), as launchTouch does.
  const u = new URL(gameUrl('anomaly-room'))
  u.searchParams.set('qa', '1')
  await page.goto(u.toString())
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(1000)

  const key = async (code) => {
    await page.keyboard.press(code)
    await page.waitForTimeout(150)
  }
  /** Turns until the centre of the screen is on `want(id)`; true if it got there. */
  const aimCentre = (wantAnomaly) =>
    page.evaluate((wantAnomaly) => {
      const g = window.__game
      const wanted = g.anomaly()?.id
      for (let i = 0; i < 48 * 7; i++) {
        const id = g.probe(0.5, 0.5)
        if (id && (wantAnomaly ? id === wanted : id !== wanted)) return id
        const c = g.look()
        const yaw = ((i % 48) / 48) * Math.PI * 2
        const pitch = -0.45 + Math.floor(i / 48) * 0.15
        g.turn(-(yaw - c.yaw), -(pitch - c.pitch))
      }
      return null
    }, wantAnomaly)

  check(
    'a desktop has no look joystick',
    await page.evaluate(() => document.querySelector('.ar-stick')?.hidden === true),
    'the mouse and arrow keys are the controls there',
  )

  // Study, by keyboard.
  await key('Space')
  check('Space ends the study and starts the search', (await state(page)).phase === 'looking')
  await waitArmed(page)

  // A wrong flag, and on to the same room.
  const wrongId = await aimCentre(false)
  await key('Space')
  const wrong = await state(page)
  check('Space flags what is ahead: a wrong object opens the miss panel', wrongId !== null && wrong.phase === 'wrong', `${wrongId}`)
  // Holding a turn key behind the panel turns nothing (#185).
  const lookBefore = (await state(page)).look
  await page.keyboard.down('ArrowLeft')
  await page.waitForTimeout(400)
  await page.keyboard.up('ArrowLeft')
  const lookAfter = (await state(page)).look
  check('and a held arrow does not turn the room behind the panel', Math.abs(lookAfter.yaw - lookBefore.yaw) < 1e-6,
    `yaw ${lookBefore.yaw.toFixed(3)} -> ${lookAfter.yaw.toFixed(3)}`)
  await key('Enter')
  check('Enter closes the miss panel and the search goes on', (await state(page)).phase === 'looking')

  // The right one, with Mouse look on: the lock lets go at the panel.
  await page.click('.ar-look')
  await page.waitForTimeout(200)
  const lockedBefore = await page.evaluate(() => document.pointerLockElement?.tagName ?? null)
  const rightId = await aimCentre(true)
  const beforeHit = await state(page)
  // A click where the mouse already is. Moving it first is a movement under
  // the lock, which turns the head off what was aimed at.
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForTimeout(200)
  const hit = await state(page)
  const lockedAfter = await page.evaluate(() => document.pointerLockElement?.tagName ?? null)
  check('a click under Mouse look scores the round, and lets the pointer go for the panel',
    lockedBefore === 'CANVAS' && rightId !== null && hit.phase === 'right' && lockedAfter === null,
    `locked ${lockedBefore} -> ${lockedAfter}, phase ${hit.phase}`)
  await key('Space')
  const next = await state(page)
  check('Space goes on to the next round', next.phase === 'looking' && next.round === beforeHit.round + 1, `round ${next.round + 1}`)

  // Out of guesses, and Space starts again.
  await waitArmed(page)
  for (let i = 0; i < 6 && (await state(page)).phase !== 'over'; i++) {
    await aimCentre(false)
    await key('Space')
    if ((await state(page)).phase === 'wrong') await key('Space')
  }
  const over = await state(page)
  await key('Space')
  const again = await state(page)
  check('and when the guesses run out, Space starts a new run', over.phase === 'over' && again.phase === 'study' && again.round === 0,
    `${over.phase} -> ${again.phase}`)

  await browser.close()
}

process.exit((await run()) ? 0 : 1)
