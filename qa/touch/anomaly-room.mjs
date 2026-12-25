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
import { launchTouch, openBrowser, canvasPoint, gameUrl, checker, PAD, ACT, checkSound } from './driver.mjs'

const { check, finish } = checker()

const state = (page) =>
  page.evaluate(() => ({
    round: window.__game.round(),
    misses: window.__game.misses(),
    phase: window.__game.phase(),
    look: window.__game.look(),
    view: window.__game.view(),
    pos: window.__game.position(),
    camPos: window.__game.cameraPosition(),
    playerVisible: window.__game.playerVisible(),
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

/**
 * Waits until the round has armed, and returns the state either way: the
 * caller checks `armed`.
 *
 * The game arms in its frame loop, and only on an object that has been seen
 * and is out of view now (#148), so this polls on `requestAnimationFrame`.
 * It cannot make a round arm. A player who has seen nothing, or is still
 * looking at all of what they saw, waits for ever; this gives up at
 * `limitMs`.
 */
async function waitArmed(page, limitMs = 8000) {
  await page
    .waitForFunction(() => window.__game.armed(), null, { polling: 'raf', timeout: limitMs })
    .catch(() => {})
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
  check(
    'opens in first-person at the centre of the room with the character mesh hidden',
    opening.view === 'first' &&
      !opening.playerVisible &&
      Math.hypot(opening.pos.x, opening.pos.z) < 1e-6,
    `view ${opening.view}, playerVisible ${opening.playerVisible}`,
  )
  // #148. The panel is the one thing on screen while the player is meant to
  // be looking at the room, so it must leave the room to look at.
  const panel = await page.evaluate(() => {
    const el = document.querySelector('.ar-panel')
    const r = el.getBoundingClientRect()
    const stick = document.querySelector('.ar-stick')
    const sr = stick?.getBoundingClientRect()
    return {
      shown: !el.hidden,
      top: r.top,
      height: window.innerHeight,
      title: el.querySelector('.ar-panel-title')?.textContent,
      stickShown: stick ? !stick.hidden : false,
      stickBottom: sr?.bottom ?? 0,
      stickCenter: sr ? { x: sr.left + sr.width / 2, y: sr.top + sr.height / 2 } : null,
    }
  })
  check(
    'the study panel says so, and leaves the room in view above it',
    panel.shown && panel.title === 'Study the room' && panel.top > panel.height * 0.5,
    `"${panel.title}", top at ${Math.round((panel.top / panel.height) * 100)}% of the screen`,
  )
  check(
    'the virtual movement stick is shown on touch and sits clear above the study panel',
    panel.stickShown && panel.stickBottom <= panel.top + 4,
    `stick bottom ${Math.round(panel.stickBottom)} vs panel top ${Math.round(panel.top)}`,
  )
  await page.waitForTimeout(1500)
  check('nothing changes while the room is being studied', !(await state(page)).armed)

  // -------------------------------------- touch stick walk & view switching

  if (panel.stickCenter) {
    const beforeWalk = await state(page)
    await hand.down(ACT, panel.stickCenter.x, panel.stickCenter.y)
    // Pull stick downward (walk south across the open rug) while also turning
    // the head with a second finger to verify real multi-touch.
    await hand.move(ACT, panel.stickCenter.x, panel.stickCenter.y + 30)
    const mid = await canvasPoint(page, 0.55, 0.4, '#stage canvas')
    await hand.down(PAD, mid.x, mid.y)
    await hand.move(PAD, mid.x - 80, mid.y)
    await page.waitForTimeout(550)
    await hand.up(PAD)
    await hand.up(ACT)
    await hand.settle()
    const afterWalk = await state(page)
    const walked = Math.hypot(afterWalk.pos.x - beforeWalk.pos.x, afterWalk.pos.z - beforeWalk.pos.z)
    check(
      'multi-touch: virtual stick walks while the other hand drags to look',
      walked > 0.3 && Math.abs(afterWalk.look.yaw - beforeWalk.look.yaw) > 0.2 && afterWalk.misses === 0,
      `walked ${walked.toFixed(2)} m, yaw ${beforeWalk.look.yaw.toFixed(2)} -> ${afterWalk.look.yaw.toFixed(2)}`,
    )
  } else {
    check('virtual movement stick has coordinates to drag', false)
  }

  // Toggle to 3rd-person via the HUD button and verify camera + player visibility.
  const viewAt = await page.evaluate(() => {
    const r = document.querySelector('.ar-view').getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })
  await hand.tap(PAD, viewAt.x, viewAt.y)
  await page.waitForTimeout(200)
  const third = await state(page)
  const thirdBtn = await page.evaluate(() => document.querySelector('.ar-view')?.textContent)
  check(
    'tapping the view button switches to third-person and shows the player character',
    third.view === 'third' &&
      thirdBtn === 'View: 3rd' &&
      third.playerVisible &&
      Math.abs(third.camPos.x) < 5 &&
      Math.abs(third.camPos.z) < 5 &&
      Math.hypot(third.camPos.x - third.pos.x, third.camPos.z - third.pos.z) > 0.5,
    `${thirdBtn}, playerVisible ${third.playerVisible}, cam (${third.camPos.x.toFixed(2)}, ${third.camPos.y.toFixed(2)}, ${third.camPos.z.toFixed(2)})`,
  )
  await hand.tap(PAD, viewAt.x, viewAt.y)
  await page.waitForTimeout(200)
  const backFirst = await state(page)
  check(
    'and tapping it again returns to first-person',
    backFirst.view === 'first' && !backFirst.playerVisible,
    `view ${backFirst.view}, playerVisible ${backFirst.playerVisible}`,
  )
  // Return to the centre for the look/outline checks below.
  await page.evaluate(() => window.__game.restart())
  await page.waitForTimeout(200)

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
    'pitch stops short of straight up however far you drag',
    Math.abs(pinned.look.pitch) <= (80 * Math.PI) / 180 + 1e-6,
    `${((pinned.look.pitch * 180) / Math.PI).toFixed(1)} degrees`,
  )
  check(
    'and the horizon never rolls',
    Math.abs(pinned.look.roll) < 1e-6,
    'yaw before pitch, so looking around cannot tip the room',
  )

  // --------------------------------------------- a drag is not a tap

  const steady = await state(page)
  check(
    'turning the room around costs no guesses',
    steady.misses === 0 && steady.round === 0,
    `${steady.misses} miss(es) after six full drags`,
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
  check('"Show objects" outlines all 12 objects and the exit door', shown === 13, `${shown} of 13`)
  await page.waitForTimeout(3200)
  const faded = await page.evaluate(() => window.__game.outlined())
  check('and they fade again', faded === 0, `${faded} left`)
  check('none of which cost a guess', (await state(page)).misses === before176.misses)

  // ------------------------------------------------ study, then ready

  // A slow look round, the way the panel asks: a pause at each eighth. The
  // game counts its own time, which falls behind the wall's on a busy machine,
  // so it goes round again for what has not been looked at for long enough.
  let studied = await state(page)
  for (let i = 0; i < 32 && (i < 8 || studied.seen.length < 12); i++) {
    await lookAt(page, (i / 8) * Math.PI * 2, -0.2)
    await page.waitForTimeout(450)
    studied = await state(page)
  }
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
    'to something the player has seen, starting at tier 1',
    armed.anomaly !== null && armed.seen.includes(armed.anomaly.id) && armed.anomaly.tier === 1,
    `${armed.anomaly?.id} (tier ${armed.anomaly?.tier}) among ${armed.seen.length} seen`,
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
    // Also verify switching into third-person mid-round still finds and flags
    // the anomaly cleanly without hitting the player mesh.
    await page.evaluate(() => window.__game.setView('third'))
    await page.waitForTimeout(150)
    const thirdAt = await findAnomaly(page)
    check('the changed object can also be located and flagged in third-person view', thirdAt !== null)
    const targetSpot = thirdAt ?? at
    const spot = await canvasPoint(page, targetSpot.nx, targetSpot.ny, '#stage canvas')
    const beforeHit = await state(page)
    await hand.tap(PAD, spot.x, spot.y)
    await page.waitForTimeout(250)
    const afterHit = await state(page)
    check(
      'tapping it scores the round',
      afterHit.round === beforeHit.round + 1 && afterHit.phase === 'right',
      `round ${beforeHit.round + 1} -> ${afterHit.round + 1} (${beforeHit.view})`,
    )
    const found = await page.evaluate(() => document.querySelector('.ar-panel-body')?.textContent ?? '')
    // #150. The room keeps its changes by design, and specific anomaly
    // summaries tell the player exactly what changed.
    check(
      'and explains the exact detail that changed and that it stays',
      /stays that way/.test(found) && Boolean(beforeHit.anomaly?.summary && found.includes(beforeHit.anomaly.summary)),
      `"${found.replace(/\n/g, ' / ')}"`,
    )
    await page.evaluate(() => window.__game.setView('first'))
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
  const browser = await openBrowser()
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
  /**
   * Turns until the centre of the screen is on the changed object, or on any
   * other; the id aimed at, or null.
   *
   * It turns inside one `evaluate`, so no frame runs while it sweeps. That is
   * only sound with a round already armed: unarmed, there is no change to aim
   * at or away from, and a frame after the sweep can arm one on whatever it
   * just aimed at.
   *
   * The grid is 2 degrees each way, from 60 degrees down to 24 up. The old
   * one, 7.5 by 8.6 from 26 down, could not put the change ahead in 35 of
   * 128 dealt rounds. The rug lies at the feet, 30 to 60 degrees down. A
   * moved clock is 5 degrees tall on the far wall, and a moved lamp's shade
   * is 3.5 wide. That cost 341 ms at worst.
   */
  const aimCentre = (wantAnomaly) =>
    page.evaluate((wantAnomaly) => {
      const g = window.__game
      if (!g.armed()) throw new Error('aimCentre: no round is armed, so nothing is the change and nothing is wrong')
      const wanted = g.anomaly().id
      const ahead = () => {
        const id = g.probe(0.5, 0.5)
        return id && (wantAnomaly ? id === wanted : id !== wanted) ? id : null
      }
      let id = ahead()
      for (let row = 0; !id && row < 43; row++) {
        for (let col = 0; !id && col < 180; col++) {
          const c = g.look()
          g.turn(-((col / 180) * Math.PI * 2 - c.yaw), -(-1.05 + row * 0.035 - c.pitch))
          id = ahead()
        }
      }
      return id
    }, wantAnomaly)

  /**
   * Waits for the round to arm, and checks that it did. False means stop:
   * every check after it needs a change to find.
   */
  const armedFor = async (name) => {
    const s = await waitArmed(page)
    check(name, s.armed, s.armed ? s.anomaly.label : `nothing changed, ${s.seen.length} of 12 seen`)
    return s.armed
  }

  // Desktop: virtual touch stick is hidden; WASD walks and V toggles camera view.
  check(
    'the virtual movement stick is hidden on a desktop pointer',
    await page.evaluate(() => document.querySelector('.ar-stick')?.hidden === true),
  )
  const beforeMove = await state(page)
  await page.keyboard.down('KeyS')
  await page.waitForTimeout(450)
  await page.keyboard.up('KeyS')
  const afterMove = await state(page)
  check(
    'WASD walks the player around the room on desktop',
    afterMove.pos.z > beforeMove.pos.z + 0.35,
    `z ${beforeMove.pos.z.toFixed(2)} -> ${afterMove.pos.z.toFixed(2)}`,
  )
  await key('KeyV')
  const afterV = await state(page)
  check(
    'V switches to third-person view and shows the player',
    afterV.view === 'third' && afterV.playerVisible,
    `view ${afterV.view}, playerVisible ${afterV.playerVisible}`,
  )
  await key('KeyV')
  const backV = await state(page)
  check(
    'pressing V again returns to first-person view',
    backV.view === 'first' && !backV.playerVisible,
    `view ${backV.view}`,
  )
  // Reset back to centre before the study sweep below.
  await page.evaluate(() => window.__game.restart())
  await page.waitForTimeout(150)

  // Study, by keyboard: hold a turn key until the game has counted every
  // object as seen. The round changes only something seen and out of view
  // (#148), so Space pressed at once starts a round that cannot arm until the
  // player turns; this check used to aim in that gap and lose the race. The
  // wait is on the game's count with frames running, not a time, so it holds
  // at any frame rate.
  await page.keyboard.down('ArrowLeft')
  const studied = await page
    .waitForFunction(() => window.__game.seen().length === 12, null, { polling: 'raf', timeout: 30_000 })
    .then(() => true, () => false)
  await page.keyboard.up('ArrowLeft')
  check('holding an arrow through the study sees the whole room', studied, `${(await state(page)).seen.length} of 12 seen`)
  await key('Space')
  check('Space ends the study and starts the search', (await state(page)).phase === 'looking')
  if (!(await armedFor('and a round arms behind the player\'s back'))) {
    await browser.close()
    return
  }

  // A wrong flag, and on to the same room.
  const wrongId = await aimCentre(false)
  await key('Space')
  const wrong = await state(page)
  check('Space flags what is ahead: a wrong object opens the miss panel', wrongId !== null && wrong.phase === 'wrong', `${wrongId}`)
  // Holding a turn or walk key behind the panel moves nothing, and V does not toggle (#185).
  const beforePanel = await state(page)
  await page.keyboard.down('ArrowLeft')
  await page.keyboard.down('KeyS')
  await page.keyboard.press('KeyV')
  await page.waitForTimeout(400)
  await page.keyboard.up('ArrowLeft')
  await page.keyboard.up('KeyS')
  const afterPanel = await state(page)
  check(
    'and held arrows, WASD, or V do not move or switch view behind the panel',
    Math.abs(afterPanel.look.yaw - beforePanel.look.yaw) < 1e-6 &&
      Math.hypot(afterPanel.pos.x - beforePanel.pos.x, afterPanel.pos.z - beforePanel.pos.z) < 1e-6 &&
      afterPanel.view === beforePanel.view,
    `yaw ${beforePanel.look.yaw.toFixed(3)} -> ${afterPanel.look.yaw.toFixed(3)}, pos z ${beforePanel.pos.z.toFixed(3)} -> ${afterPanel.pos.z.toFixed(3)}, view ${afterPanel.view}`,
  )
  await key('Enter')
  check('Enter closes the miss panel and the search goes on', (await state(page)).phase === 'looking')

  // Clicking the room on desktop enters FPS mouse view directly instead of
  // grab-and-drag, without spending a guess even when aimed at an object.
  await aimCentre(false)
  const beforeCanvasLock = await state(page)
  const promptShownBefore = await page.evaluate(() => document.querySelector('.ar-lock-prompt')?.hidden === false)
  await page.mouse.click(640, 400)
  await page.waitForTimeout(200)
  const afterCanvasLock = await state(page)
  const canvasLockEl = await page.evaluate(() => ({
    locked: document.pointerLockElement?.tagName ?? null,
    promptHidden: document.querySelector('.ar-lock-prompt')?.hidden === true,
  }))
  check(
    'clicking the room on desktop enters mouse view directly without spending a guess',
    promptShownBefore &&
      canvasLockEl.locked === 'CANVAS' &&
      canvasLockEl.promptHidden &&
      afterCanvasLock.phase === 'looking' &&
      afterCanvasLock.misses === beforeCanvasLock.misses,
    `locked ${canvasLockEl.locked}, misses ${beforeCanvasLock.misses} -> ${afterCanvasLock.misses}`,
  )
  // Moving the mouse with no button held turns the camera directly.
  const beforeMouseMove = await state(page)
  await page.mouse.move(720, 430, { steps: 4 })
  await page.waitForTimeout(150)
  const afterMouseMove = await state(page)
  check(
    'moving the mouse in mouse view turns the camera directly without dragging',
    afterMouseMove.look.yaw < beforeMouseMove.look.yaw - 0.08 &&
      afterMouseMove.look.pitch < beforeMouseMove.look.pitch - 0.02,
    `yaw ${beforeMouseMove.look.yaw.toFixed(2)} -> ${afterMouseMove.look.yaw.toFixed(2)}, pitch ${beforeMouseMove.look.pitch.toFixed(2)} -> ${afterMouseMove.look.pitch.toFixed(2)}`,
  )
  await page.evaluate(() => document.exitPointerLock?.())
  await page.waitForTimeout(150)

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
    `aimed at ${rightId}, locked ${lockedBefore} -> ${lockedAfter}, phase ${hit.phase}`)
  await key('Space')
  const next = await state(page)
  check('Space goes on to the next round', next.phase === 'looking' && next.round === beforeHit.round + 1, `round ${next.round + 1}`)

  if (!(await armedFor('and that round arms too'))) {
    await browser.close()
    return
  }

  // A locked click flags what is ahead, and nothing else. Under the lock the
  // pointer's position stays where the lock began. The press used to be
  // taken as a tap there too, before the click flagged the centre, so a
  // guess went on whatever the cursor had been over. Above, that is the
  // Mouse look button's corner, which holds an object only in some deals.
  // Here the mouse is left on another object and the lock is asked for from
  // the keyboard, so it freezes there in every deal.
  const decoyRun = await page.evaluate(() => {
    const g = window.__game
    const wanted = g.anomaly().id
    const findDecoy = () => {
      for (let ny = 0.06; ny <= 0.94; ny += 0.04) {
        for (let nx = 0.04; nx <= 0.96; nx += 0.04) {
          const id = g.probe(nx, ny)
          if (id && id !== wanted) return { nx, ny, id }
        }
      }
      return null
    }
    // Sweep pitches from level downward/upward so a floor-level target like
    // the rug is framed alongside room furniture rather than staring straight
    // down at bare floor.
    const pitches = []
    for (let p = -0.35; p <= 0.45; p += 0.07) pitches.push(p)
    for (let p = -0.42; p >= -1.05; p -= 0.07) pitches.push(p)
    for (const pitch of pitches) {
      for (let col = 0; col < 120; col++) {
        const c = g.look()
        g.turn(-((col / 120) * Math.PI * 2 - c.yaw), -(pitch - c.pitch))
        if (g.probe(0.5, 0.5) !== wanted) continue
        const d = findDecoy()
        if (d) return { ahead: wanted, decoy: d }
      }
    }
    return { ahead: wanted, decoy: null }
  })
  const lockAim = decoyRun.ahead
  const decoy = decoyRun.decoy
  if (decoy) {
    const at = await canvasPoint(page, decoy.nx, decoy.ny, '#stage canvas')
    // Unlocked, a mouse moving with no button held does not drag or flag.
    await page.mouse.move(at.x, at.y)
    await page.focus('.ar-look')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
    const aimed = await page.evaluate(([nx, ny]) => ({
      ahead: window.__game.probe(0.5, 0.5),
      under: window.__game.probe(nx, ny),
      locked: document.pointerLockElement?.tagName ?? null,
      misses: window.__game.misses(),
    }), [decoy.nx, decoy.ny])
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForTimeout(200)
    const scored = await state(page)
    check('and a locked click spends nothing on what the cursor was over when the lock began',
      aimed.locked === 'CANVAS' && aimed.ahead === lockAim && aimed.under === decoy.id &&
        scored.phase === 'right' && scored.misses === aimed.misses,
      `${aimed.ahead} ahead, ${aimed.under} under the cursor, locked ${aimed.locked}: phase ${scored.phase}, ${scored.misses - aimed.misses} guess(es) spent`)
  } else {
    check('another object is in view beside the change, to leave the cursor on', false, `${lockAim} ahead`)
  }
  // Schedule round 3 (index 2) as a "room is normal" round to test the exit
  // door flow deterministically before playing out the end-of-guesses check.
  await page.evaluate(() => window.__game.scheduleNormalForQA(2))
  // Clicking Next round with a mouse re-enters mouse view automatically.
  await page.click('.ar-panel .ar-btn-primary')
  await page.waitForTimeout(200)
  const relocked = await page.evaluate(() => document.pointerLockElement?.tagName ?? null)
  check('clicking Next round with a mouse re-enters mouse view automatically', relocked === 'CANVAS', `locked ${relocked}`)
  await page.evaluate(() => document.exitPointerLock?.())
  await page.waitForTimeout(150)
  if (!(await armedFor('and the normal round after it arms'))) {
    await browser.close()
    return
  }
  const normalState = await state(page)
  check(
    'a normal round targets the exit door with nothing changed',
    normalState.anomaly?.id === 'door' && normalState.anomaly?.kind === 'none',
    `${normalState.anomaly?.id} (${normalState.anomaly?.kind})`,
  )
  // Aim straight at the south-wall exit door and confirm "room is normal".
  const doorAim = await aimCentre(true)
  await page.evaluate(() => window.__game.point(0.5, 0.5))
  const doorLabel = await page.evaluate(() => window.__game.pointedLabel())
  await key('Space')
  const normalCleared = await state(page)
  const normalTitle = await page.evaluate(() => document.querySelector('.ar-panel-title')?.textContent ?? '')
  check(
    'flagging the exit door on a normal round clears it cleanly',
    doorAim === 'door' &&
      /exit door/i.test(doorLabel ?? '') &&
      normalCleared.phase === 'right' &&
      normalTitle === 'Room was normal',
    `aimed ${doorAim} ("${doorLabel}"), panel "${normalTitle}"`,
  )
  await key('Space')
  if (!(await armedFor('and the round after the normal round arms'))) {
    await browser.close()
    return
  }

  // Out of guesses, and Space starts again.
  for (let i = 0; i < 6 && (await state(page)).phase !== 'over'; i++) {
    await aimCentre(false)
    await key('Space')
    if ((await state(page)).phase === 'wrong') await key('Space')
  }
  const over = await state(page)
  await key('Space')
  const again = await state(page)
  check(
    'and when the guesses run out, Space starts a new run back at the centre',
    over.phase === 'over' &&
      again.phase === 'study' &&
      again.round === 0 &&
      Math.hypot(again.pos.x, again.pos.z) < 1e-6,
    `${over.phase} -> ${again.phase}, pos (${again.pos.x.toFixed(2)}, ${again.pos.z.toFixed(2)})`,
  )

  await browser.close()
}

process.exit((await run()) ? 0 : 1)
