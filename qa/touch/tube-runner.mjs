// Touch coverage for Tube Runner (#111), on the standalone stage (#120).
//
// The rules — the reachability bound, the generator, the collision test and
// the speed curve — are in `tube-runner/track_test.ts` under `npm run
// qa:units`, untouched by the rework. This file covers the seam.
//
// #120 replaced the d-pad with hold zones on the left and right halves of the
// canvas, so the checks that used to drive `shared/dpad.ts` drive those
// instead. The claims they encoded are the same and are worth restating,
// because they are what makes a *held* control different from a button:
// holding turns, letting go stops dead, and rolling a thumb from one side to
// the other reverses without ever passing through "not turning". A held
// direction that silently dropped would be invisible to a keyboard run and
// fatal here, since letting go is how you stop.
//
// One check is new, and it guards #120's own second note. The fairness bound
// in `track.ts` is derived from `ROTATE_SPEED` being a rate the player
// actually achieves; if the control eased into it, every generated track would
// be slightly harder than the bound promises — the exact unfairness the bound
// exists to rule out. Easing is the natural thing to add to a touch control,
// so the suite measures the rate at the start of a hold and again later and
// requires them to match, and requires both to match the constant the
// generator was told about.
//
// The tone checks are re-expressed rather than dropped. In four tones the
// claim was "obstacle rings hold the lightest tone and nothing else does". In
// full colour it is the same claim in luminance: the brightest surface on
// screen reaches the value the lighting table gives a ring, and the wall sits
// far below it.
//
// The ribs are guarded separately, by `ribPattern` below (#130). A frame-wide
// tone check cannot see them: collapsing `RIB_LUMA` into `WALL_LUMA` left
// every other check here green, because the rings still reached the top of the
// range and the wall still sat at the bottom — the ribs simply stopped
// existing in between, and nothing was asking about the middle.
import { launchTouch, canvasPoint, gameUrl, checker, PAD, ACT, checkSound } from './driver.mjs'

const { check, finish } = checker()

const state = (page) =>
  page.evaluate(() => ({
    screen: window.__game.screen(),
    rings: window.__game.rings(),
    best: window.__game.best(),
    angle: window.__game.angle(),
    speed: window.__game.speed(),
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

/** Luminance percentiles of the rendered frame, and how much of it is fogged out. */
const tones = (page) =>
  page.evaluate(() => {
    const { data } = window.__game.stage.readPixels()
    const lum = []
    for (let i = 0; i < data.length; i += 4) {
      lum.push((0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255)
    }
    lum.sort((a, b) => a - b)
    const pct = (p) => lum[Math.floor((lum.length - 1) * p)]
    return {
      p01: pct(0.01),
      p50: pct(0.5),
      p99: pct(0.99),
      dark: lum.filter((l) => l < 0.12).length / lum.length,
    }
  })

/**
 * Restarts into a fresh run and returns once it is going.
 *
 * The gestures below are measured inside the opening runway, where the track
 * has no rings yet. Anywhere else a held turn walks the player into the next
 * ring part-way through a measurement, and a run that ends mid-gesture looks
 * exactly like a control that stopped responding.
 */
/**
 * The shortest signed turn from `a` to `b`.
 *
 * `playerAngle` is normalised to [0, 2pi), so a turn that crosses zero reads
 * as a jump of nearly a full circle in the wrong direction. Comparing the raw
 * numbers reported a reversal as "0.90 to 6.10 — it went the other way", which
 * is exactly backwards.
 */
const turnBetween = (a, b) => {
  let d = b - a
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}

const freshRun = async (page) => {
  await page.evaluate(async () => {
    const g = window.__game
    const deadline = performance.now() + 12000
    const toward = (target) => {
      let d = target - g.angle()
      while (d > Math.PI) d -= Math.PI * 2
      while (d < -Math.PI) d += Math.PI * 2
      return Math.abs(d) < 0.05 ? 0 : d > 0 ? 1 : -1
    }
    // End whatever is running first, by steering at the solid half of each
    // ring. Skipping this when a run happened to be live was the bug: the
    // gesture was then measured on a run several seconds old, with a ring
    // already arriving, and it ended before the thumb had turned anything —
    // which reads as a control that does nothing.
    while (g.screen() === 'run' && performance.now() < deadline) {
      const gap = g.nextGapAngle()
      if (gap !== null) g.steer(toward(gap + Math.PI))
      await new Promise((r) => requestAnimationFrame(r))
    }
    g.steer(0)
    // Then start a new one. The end screen ignores input for half a second,
    // which is the same lock `shared/runSummary` applies and the same reason.
    while (g.screen() !== 'run' && performance.now() < deadline) {
      g.press()
      await new Promise((r) => setTimeout(r, 120))
    }
  })
  await page.waitForTimeout(120)
}

/** Steers toward each gap for `ms`, so a run survives long enough to measure. */
const survive = (page, ms) =>
  page.evaluate(async (limit) => {
    const g = window.__game
    const deadline = performance.now() + limit
    while (performance.now() < deadline && g.screen() === 'run') {
      const gap = g.nextGapAngle()
      if (gap !== null) {
        let d = gap - g.angle()
        while (d > Math.PI) d -= Math.PI * 2
        while (d < -Math.PI) d += Math.PI * 2
        g.steer(Math.abs(d) < 0.05 ? 0 : d > 0 ? 1 : -1)
      }
      await new Promise((r) => requestAnimationFrame(r))
    }
    g.steer(0)
  }, ms)

/**
 * The wall's rails, as they are drawn.
 *
 * This was #130's rib pattern, and the measurement changed with the thing it
 * measures. A hoop is a transverse band: it sweeps down a fixed column of the
 * screen as the player advances, so tracking the nearest band down one column
 * gave a sawtooth whose period was `RIB_SPACING / speed`. A longitudinal rail
 * has no such sweep — it runs *along* the tube, and the dashes that break it
 * into segments are a few pixels wide at phone size, so there is no column to
 * watch.
 *
 * What replaces it is read from the instance buffer the renderer draws from,
 * not from the `dash` records that fill it, and it makes two claims:
 *
 *   1. every dash is drawn on the wall. All `RAIL_SLOTS` of them, each at
 *      `RAIL_RADIUS` from the tube's axis. This is what catches a rail placed
 *      at the axis, or one left behind at a hoop's radius.
 *
 *   2. and they are **held in the world, not in the camera**. Every dash has to
 *      have stayed exactly where it was across the window — or jumped forward
 *      by one pool span, because it recycled as the player passed it. A wall
 *      that scrolls with the camera tells the player the run is standing still,
 *      and that is the defect the old rate check existed for.
 *
 * There is no longer a pixel check here, and the reason is measured rather than
 * assumed. A horizontal scan line does show narrow bands, but hiding the rails
 * entirely leaves seven or eight of them: in a tube, the ring arcs and the fog
 * edge cross any line as often as the rails do. The rails' own contribution is
 * two to five low-contrast edges at phone width, which is not a threshold
 * anything could sit on. The old check worked because a hoop's brightness band
 * was unmistakable; these are a texture, and the honest test of a texture is
 * where it is drawn.
 *
 * The distance is integrated from the game's own clock and speed rather than
 * wall time, for a reason this file has recorded since #182: the loop clamps a
 * long frame, so wall time over-counts how far the run actually went.
 *
 * What is also not claimed any more is a dash arrival rate per second. Ten
 * staggered rails put a dash past the player every 0.3 units, which at
 * cruising speed is thirty a second — a flicker, not a rhythm, and nothing a
 * 20-frames-a-second measurement could count honestly. The rails are structure
 * now; the ring sequence and `track.ts` are what keep the run's pace honest.
 */

const railPattern = (page, seconds) =>
  page.evaluate(
    async ({ seconds }) => {
      const g = window.__game
      const { RAIL_POOL_SPAN, RAIL_RADIUS, RAIL_SLOTS } = await import(
        '/games/tube-runner/game.ts'
      )
      const before = g.railDashes()
      let frames = 0
      let travelled = 0
      let lastT = g.clock()
      let lastSpeed = g.speed()
      const t0 = lastT
      while (g.clock() - t0 < seconds && g.screen() === 'run') {
        // Steer toward the gap, or the run ends inside the measurement.
        const gap = g.nextGapAngle()
        if (gap !== null) {
          let d = gap - g.angle()
          while (d > Math.PI) d -= Math.PI * 2
          while (d < -Math.PI) d += Math.PI * 2
          g.steer(Math.abs(d) < 0.05 ? 0 : d > 0 ? 1 : -1)
        }
        await new Promise((r) => requestAnimationFrame(r))

        const now = g.clock()
        const speed = g.speed()
        travelled += ((speed + lastSpeed) / 2) * (now - lastT)
        lastT = now
        lastSpeed = speed

        frames++
      }
      g.steer(0)
      return {
        frames,
        travelled,
        before,
        after: g.railDashes(),
        span: RAIL_POOL_SPAN,
        radius: RAIL_RADIUS,
        slots: RAIL_SLOTS,
        screen: g.screen(),
      }
    },
    { seconds },
  )

async function run() {
  console.log('\n### tube-runner ###\n')
  const t = await launchTouch(gameUrl('tube-runner'))
  const { page, hand } = t
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(1200)

  // ------------------------------------------------- the stage's contract

  const m = await canvasMetrics(page)
  check(
    'the canvas fills the viewport rather than a fixed 160x144 box',
    m.cssWidth === m.viewport.width && m.cssHeight === m.viewport.height,
    `canvas ${m.cssWidth}x${m.cssHeight}, viewport ${m.viewport.width}x${m.viewport.height}`,
  )
  check(
    'and its drawing buffer is scaled by the device pixel ratio, capped at 2',
    m.bufferWidth === Math.round(m.cssWidth * Math.min(m.dpr, 2)),
    `buffer ${m.bufferWidth} at dpr ${m.dpr}`,
  )

  const opening = await state(page)
  check('the game opens on the title screen', opening.screen === 'title')
  check(
    'the title panel names the game',
    await page.evaluate(() => document.querySelector('.tr-panel-title')?.textContent === 'Tube Runner'),
  )

  const left = await canvasPoint(page, 0.22, 0.5, '#stage canvas')
  const right = await canvasPoint(page, 0.78, 0.5, '#stage canvas')

  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(400)
  check('a tap starts a run', (await state(page)).screen === 'run')

  // --------------------------------------------------------- the hold zones

  await freshRun(page)
  const before = await state(page)
  await hand.down(PAD, right.x, right.y)
  await page.waitForTimeout(420)
  const heldRight = await state(page)
  const rightTurn = turnBetween(before.angle, heldRight.angle)
  check(
    'holding the right side turns the player',
    heldRight.screen === 'run' && Math.abs(rightTurn) > 0.4,
    `moved ${rightTurn.toFixed(3)} rad, screen=${heldRight.screen}`,
  )

  // Both samples are taken *after* the release has landed. A CDP gesture is a
  // round trip of well over a hundred milliseconds, and the player keeps
  // turning for all of it — so comparing the angle before the lift against the
  // angle after it measures the harness, not the game, and reports half a
  // radian of "drift" from a control that stopped on time.
  await hand.up(PAD)
  await page.waitForTimeout(120)
  const settled = await state(page)
  await page.waitForTimeout(320)
  const later = await state(page)
  check(
    'and letting go stops dead, with no drift',
    Math.abs(turnBetween(settled.angle, later.angle)) < 0.02,
    `drifted ${turnBetween(settled.angle, later.angle).toFixed(4)} rad in 320ms after the lift`,
  )

  await freshRun(page)
  const beforeLeft = await state(page)
  await hand.down(PAD, left.x, left.y)
  await page.waitForTimeout(420)
  const heldLeft = await state(page)
  await hand.up(PAD)
  const leftTurn = turnBetween(beforeLeft.angle, heldLeft.angle)
  check(
    'the two sides turn opposite ways',
    heldLeft.screen === 'run' && Math.sign(leftTurn) === -Math.sign(rightTurn) && Math.abs(leftTurn) > 0.4,
    `right ${rightTurn.toFixed(2)}, left ${leftTurn.toFixed(2)}, screen=${heldLeft.screen}`,
  )

  // Rolling a thumb across the middle without lifting. This is the case the
  // d-pad module existed for, and it is still the one that matters: a player
  // correcting an overshoot slides across rather than lifting and re-pressing,
  // and a control that only reads the press would keep turning the wrong way.
  await freshRun(page)
  await hand.down(PAD, right.x, right.y)
  await page.waitForTimeout(320)
  await hand.move(PAD, left.x, left.y)
  // Again, both samples after the move has landed, for the same reason.
  await page.waitForTimeout(120)
  const rollStart = await state(page)
  await page.waitForTimeout(320)
  const rollEnd = await state(page)
  await hand.up(PAD)
  // "Toward the left side" is the direction a left-side hold turned above,
  // not a sign written in here: #145 found the left of the screen had been
  // sending the runner right, and a check that hard-coded -1 for left would
  // have asserted the old mistake.
  const rollTurn = turnBetween(rollStart.angle, rollEnd.angle)
  check(
    'rolling a thumb to the other side reverses the turn',
    rollEnd.screen === 'run' && Math.sign(rollTurn) === Math.sign(leftTurn) && Math.abs(rollTurn) > 0.4,
    `turned ${rollTurn.toFixed(2)} rad after crossing the middle, toward the left side's ${Math.sign(leftTurn) > 0 ? '+' : '-'}`,
  )

  // Two thumbs down at once: the newest side wins. Cancelling to zero would
  // strand a player mid-turn at the moment they are trying to change their
  // mind, which is the worst possible time to stop responding.
  await freshRun(page)
  await hand.down(PAD, right.x, right.y)
  await page.waitForTimeout(200)
  await hand.down(ACT, left.x, left.y)
  await page.waitForTimeout(120)
  const twoStart = await state(page)
  await page.waitForTimeout(360)
  const twoEnd = await state(page)
  await hand.up(ACT)
  await hand.up(PAD)
  const twoTurn = turnBetween(twoStart.angle, twoEnd.angle)
  check(
    'a second thumb on the other side takes over',
    twoEnd.screen === 'run' && Math.sign(twoTurn) === Math.sign(leftTurn) && Math.abs(twoTurn) > 0.3,
    `turned ${twoTurn.toFixed(2)} rad once the second thumb landed`,
  )

  // ------------------------------- the runner moves, not the tube (#145)
  //
  // Everything above measures the runner's *angle*, and all of it passed when
  // the complaint was made: a left hold changed the angle, the camera followed
  // the angle exactly, and the player saw the tube turn with the runner pinned
  // in the middle. The angle cannot tell those apart. What the player sees can,
  // so this reads the runner's position on the screen — projected through the
  // camera by the game's QA handle — and requires a hold to carry them toward
  // the side held, and a release to bring them back.
  const onScreen = () => page.evaluate(() => window.__game.runnerScreen())
  const leanFrom = async (side) => {
    await freshRun(page)
    const start = await onScreen()
    await hand.down(PAD, side.x, side.y)
    await page.waitForTimeout(600)
    const held = await onScreen()
    await hand.up(PAD)
    await page.waitForTimeout(1200)
    const released = await onScreen()
    return { start, held, released }
  }
  const leftLean = await leanFrom(left)
  const rightLean = await leanFrom(right)
  check(
    'a run starts with the runner in the middle of the screen',
    Math.abs(leftLean.start.x) < 0.05 && Math.abs(rightLean.start.x) < 0.05,
    `x ${leftLean.start.x.toFixed(2)}, ${rightLean.start.x.toFixed(2)}`,
  )
  check(
    'holding the left side moves the runner left on the screen',
    leftLean.held.x < -0.25,
    `x ${leftLean.held.x.toFixed(2)} of the half-width`,
  )
  check(
    'and holding the right side moves them right',
    rightLean.held.x > 0.25,
    `x ${rightLean.held.x.toFixed(2)}`,
  )
  check(
    'and letting go brings them back to the middle',
    Math.abs(leftLean.released.x) < 0.1 && Math.abs(rightLean.released.x) < 0.1,
    `x ${leftLean.released.x.toFixed(2)}, ${rightLean.released.x.toFixed(2)} 1.2 s after the lift`,
  )

  // ------------------------------------------- the rate is not eased into
  //
  // #120's second note, checked rather than trusted. The generator's fairness
  // bound assumes the player turns at `ROTATE_SPEED` from the moment they ask.

  await freshRun(page)

  // Rates are measured against the game's own clock, not the wall's.
  //
  // The loop integrates rotation in simulated seconds and clamps a long frame,
  // so under a headless renderer that drops frames the angle advances less
  // than wall time says it should — through no fault of the control. Measured
  // against `performance.now()` that reads as a rate falling from 3.2 to 2.6,
  // which is indistinguishable from the easing this exists to rule out. The
  // game's clock is the denominator the game actually used.
  const rates = await page.evaluate(async () => {
    const g = window.__game
    const { ROTATE_SPEED } = await import('/games/tube-runner/track.ts')
    const samples = []
    g.steer(1)
    const start = performance.now()
    let last = { t: g.clock(), a: g.angle() }
    while (performance.now() - start < 900 && g.screen() === 'run') {
      await new Promise((r) => requestAnimationFrame(r))
      const clock = g.clock()
      if (clock - last.t >= 0.2) {
        samples.push(Math.abs(g.angle() - last.a) / (clock - last.t))
        last = { t: clock, a: g.angle() }
      }
    }
    g.steer(0)
    return { samples, rotateSpeed: ROTATE_SPEED, screen: g.screen() }
  })
  check(
    'the rate was measured on a live run, with samples to compare',
    rates.screen === 'run' && rates.samples.length >= 2,
    `${rates.samples.length} samples, screen=${rates.screen}`,
  )
  const [firstRate, ...restRates] = rates.samples
  check(
    'the turn reaches full rate immediately, with no ramp',
    firstRate !== undefined &&
      restRates.every((r) => Math.abs(r - firstRate) / firstRate < 0.15),
    rates.samples.map((r) => r.toFixed(2)).join(' '),
  )
  check(
    'and that rate is the one the fairness bound assumes',
    firstRate !== undefined && Math.abs(firstRate - rates.rotateSpeed) / rates.rotateSpeed < 0.12,
    `${firstRate?.toFixed(2)} against ROTATE_SPEED ${rates.rotateSpeed}`,
  )

  // ----------------------------------------------- the tube, as rendered

  // Retried, because `survive` steers toward each gap but the track gets
  // faster and a run does eventually end. Measuring a crashed frame would put
  // a ring across the whole viewport and flatter every number below.
  let live = null
  for (let attempt = 0; attempt < 4; attempt++) {
    await freshRun(page)
    await survive(page, 3500)
    live = await state(page)
    if (live.screen === 'run') break
  }
  check(
    'the tone checks below are measuring a live run',
    live?.screen === 'run',
    `screen=${live?.screen}, ${live?.rings} rings`,
  )

  const tone = await tones(page)
  // The defect CLAUDE.md counts six of, in the form this game can have it: the
  // one thing that can end a run drawn at its background's value.
  check(
    'the brightest surface reaches the value the table gives a ring',
    tone.p99 >= 0.85,
    `${tone.p99.toFixed(3)} — the ring's lit face, which nothing else in the frame reaches`,
  )
  check(
    'and the wall sits far below it',
    tone.p99 - tone.p50 >= 0.25,
    `wall ${tone.p50.toFixed(3)}, brightest ${tone.p99.toFixed(3)}`,
  )
  // The fogged far end. It used to fade to black, which against the wall this
  // pass made blue read as a hole punched through the end of the tube; it now
  // fades to the wall's own colour at `FOG_LUMA`. Both halves are needed. A
  // tube that fogs to the wall's colour and one that does not fog at all both
  // put a colour there, and only the second is wrong. The first check is the
  // old one inverted: this was a floor proving the black was there, and it is
  // a ceiling proving it is not.
  check(
    'the tube no longer fogs out to black in the distance',
    tone.dark < 0.005 && tone.p01 > 0.12,
    `${(tone.dark * 100).toFixed(2)}% of the frame below 0.12, ` +
      `darkest 1% at ${tone.p01.toFixed(3)}`,
  )
  // Dim blue, not a second wall. The far end is the wall's own colour, so the
  // margin between it and the lit wall is what keeps the tube receding; at zero
  // the fog would be invisible and the tube would end flat against the camera's
  // far plane.
  check(
    'and the far end still sits dimmer than the wall it is made of',
    tone.p50 - tone.p01 >= 0.08,
    `far end ${tone.p01.toFixed(3)}, wall ${tone.p50.toFixed(3)}`,
  )

  // -------------------------------------------------------- the rails, as drawn
  //
  // #130. Retried like the tone checks above, and for the same reason: the
  // measurement needs a run that stays alive for its whole window.
  let rail = null
  for (let attempt = 0; attempt < 3; attempt++) {
    await freshRun(page)
    rail = await railPattern(page, 3)
    if (rail.screen === 'run' && rail.frames >= 20) break
  }
  check(
    'the rail measurement ran on a live run, with frames to work from',
    rail?.screen === 'run' && rail.frames >= 20 && rail.travelled > 10,
    `${rail?.frames} frames over ${rail?.travelled.toFixed(1)} units, screen=${rail?.screen}`,
  )
  // 2% of the radius is loose enough for the instance buffer's float32 and
  // tight enough that a dash at the axis, or at a hoop's radius, misses it.
  const offWall = (rail?.after ?? []).filter(
    (d) => Math.abs(Math.hypot(d.x, d.y) - rail.radius) > rail.radius * 0.02,
  )
  check(
    'every rail dash is drawn on the wall',
    rail?.after.length === rail?.slots && offWall.length === 0,
    `${rail?.after.length}/${rail?.slots} dashes at radius ${rail?.radius.toFixed(2)}, ` +
      `${offWall.length} off the wall`,
  )
  // The defect the old rate check existed for: a pattern that scrolls with the
  // camera instead of the world. A dash held in the world is either exactly
  // where it was, or one pool span ahead because it was recycled behind the
  // player. A camera-held wall moves every one of them.
  // A thousandth, not an epsilon: the instance buffer is a Float32Array, so a
  // dash that jumped 36 units reads back as 35.999998 rather than 36. The two
  // values are a whole pool span apart, so nothing is hidden by the slack.
  const drift = rail ? rail.after.map((d, i) => d.z - rail.before[i].z) : []
  const held = drift.filter((d) => Math.abs(d) < 1e-3).length
  const recycled = drift.filter((d) => Math.abs(d - (rail?.span ?? 0)) < 1e-3).length
  check(
    'and every dash stays in the world as the run advances',
    drift.length > 0 && held + recycled === drift.length && (rail?.travelled ?? 0) > 10,
    `${held} held, ${recycled} recycled, ${drift.length - held - recycled} drifted ` +
      `over ${rail?.travelled.toFixed(1)} units`,
  )

  // ------------------------------------------------- crashing and retrying

  // Turn away from the gap and hold: the ring is solid everywhere else.
  await page.evaluate(async () => {
    const g = window.__game
    const deadline = performance.now() + 20000
    while (performance.now() < deadline && g.screen() === 'run') {
      const gap = g.nextGapAngle()
      if (gap !== null) {
        let d = gap + Math.PI - g.angle()
        while (d > Math.PI) d -= Math.PI * 2
        while (d < -Math.PI) d += Math.PI * 2
        g.steer(Math.abs(d) < 0.05 ? 0 : d > 0 ? 1 : -1)
      }
      await new Promise((r) => requestAnimationFrame(r))
    }
    g.steer(0)
  })
  const over = await state(page)
  check('hitting a ring ends the run', over.screen === 'over', `screen=${over.screen}`)
  check(
    'the end panel reports the run',
    await page.evaluate(() => document.querySelector('.tr-panel-body')?.textContent?.includes('rings')),
  )

  await page.waitForTimeout(700)
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(400)
  const retried = await state(page)
  check('a tap after it retries', retried.screen === 'run', `screen=${retried.screen}`)
  check('and the retry starts from nothing', retried.rings === 0)
  check('while the best is kept', retried.best === over.best, `best=${retried.best}`)

  // -------------------------------------------------------- the save survives

  const saved = over.best
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(1200)
  check('the best survives a reload', (await state(page)).best === saved, `${saved}`)
  check(
    'and it is stored through shared/storage, envelope and all',
    await page.evaluate(() => {
      try {
        const raw = JSON.parse(localStorage.getItem('tube_runner_save'))
        return raw && raw.v === 1 && typeof raw.d?.best === 'number'
      } catch {
        return false
      }
    }),
  )

  // ------------------------------------------------------------- the sound

  // Listened to rather than read off the label (#136). A tap starts or retries a
  // run, and both play a blip — but only from the title or the end screen: a
  // tap during a run steers, silently. This used to be four taps half a second
  // apart, on the bet that one would land after a crash. Under load the run
  // outlasted all four — the run's clock is clamped per frame, so a slow
  // machine stretches it — and the check heard nothing (peak 0.0000, twice).
  // So it waits for the run to end, waits out the end screen's input lock,
  // and taps once: one blip, at any frame rate.
  await checkSound({
    page,
    check,
    selector: '.tr-sound',
    play: async () => {
      await page.waitForFunction(() => window.__game.screen() !== 'run', null, { timeout: 30_000 })
      await page.waitForTimeout(700) // OVER_LOCK is 0.5 s, in real time
      await hand.tap(PAD, right.x, right.y)
      await page.waitForTimeout(400)
    },
  })

  check(
    'there is a way back to the hub',
    await page.evaluate(() => {
      const a = document.querySelector('.stage3d-back')
      return Boolean(a && a.getAttribute('href'))
    }),
  )

  const passed = finish(t.log)
  await t.browser.close()
  return passed
}

process.exit((await run()) ? 0 : 1)
