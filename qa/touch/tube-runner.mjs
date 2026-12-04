// Touch coverage for Tube Runner (#111, #189), on the standalone stage.
//
// Milestone 4 adds lanes, the swipe verbs and the arches. A tap asks for one
// lane, a swipe up jumps and a swipe down slides; the first arch is at 86 u
// and only a slide goes under it. A run ends at the first hurdle, arch or
// bend gate it does not answer, so the suite is split into separate runs, and
// every phase starts from the title the way a player does.
//
// What is asserted: the deck and the runner are drawn; one tap takes the next
// lane and a second tap cannot leave the deck; a real Space press jumps and
// lands; a real swipe up jumps and a real swipe down slides and stands up
// again; a jump timed at the first hurdle clears it; a missed hurdle ends the
// run with a panel that names it; a run in a bend's inside lane takes it while
// the same run in the outside lane hits its gate; a swipe down clears the
// first arch and the same arch without one ends the run; the button restarts;
// and a run that jumps every hurdle and slides every arch reaches the cap,
// where a timed slide clears the next arch too. The bounds themselves, and
// their controls, are in `jump_test.ts` and `bend_test.ts`.
import {
  AUDIBLE,
  MUTE_SETTLE_MS,
  PAD,
  audioPeak,
  canvasPoint,
  checker,
  gameUrl,
  launchTouch,
  resetAudio,
} from './driver.mjs'

const { check, finish } = checker()

const state = (page) =>
  page.evaluate(() => ({
    screen: window.__game.screen(),
    distance: window.__game.distance(),
    speed: window.__game.speed(),
    lateral: window.__game.lateral(),
    lane: window.__game.lane(),
    height: window.__game.height(),
    sliding: window.__game.sliding(),
    stride: window.__game.stridePhase(),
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

/** What the renderer has allocated, and whether it is drawing at all. */
const drawStats = (page) =>
  page.evaluate(() => {
    const info = window.__game.stage.renderer.info
    return {
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      calls: info.render.calls,
      triangles: info.render.triangles,
    }
  })

/**
 * Jumps in the page when the run reaches a distance.
 *
 * Timed against the game's own `distance()` in a rAF loop, not against wall
 * time or a CDP round trip: the clearance window is 239 ms at the opening
 * speed and this container runs game time at about half wall time, so a late
 * call is a missed hurdle. 2.2 u before the hurdle is inside the window at
 * every speed from 7 to 14 (`jump_test.ts` measures the ends).
 */
const jumpAt = (page, distance) =>
  page.evaluate(async (at) => {
    const g = window.__game
    return await new Promise((resolve) => {
      const tick = () => {
        if (g.screen() !== 'run') {
          resolve({ ok: false, why: g.screen(), distance: g.distance() })
          return
        }
        if (g.distance() >= at) {
          g.jump()
          resolve({ ok: true, at: g.distance(), height: g.height() })
          return
        }
        requestAnimationFrame(tick)
      }
      tick()
    })
  }, distance)

/** Holds the page until the run reaches a distance, or ends, or times out. */
const waitTo = (page, distance, seconds = 6) =>
  page.evaluate(
    async ({ at, limit }) => {
      const g = window.__game
      const deadline = g.clock() + limit
      while (g.screen() === 'run' && g.distance() < at && g.clock() < deadline) {
        await new Promise((r) => requestAnimationFrame(r))
      }
      return { screen: g.screen(), distance: g.distance(), speed: g.speed() }
    },
    { at: distance, limit: seconds },
  )

/** Slides in the page when the run reaches a distance, timed like a jump. */
const slideAt = (page, distance) =>
  page.evaluate(async (at) => {
    const g = window.__game
    return await new Promise((resolve) => {
      const tick = () => {
        if (g.screen() !== 'run') {
          resolve({ ok: false, why: g.screen(), distance: g.distance() })
          return
        }
        if (g.distance() >= at) {
          g.slide()
          resolve({ ok: true, at: g.distance(), sliding: g.sliding() })
          return
        }
        requestAnimationFrame(tick)
      }
      tick()
    })
  }, distance)

/**
 * A real swipe: down, four moves, up.
 *
 * The game reads a gesture on release, so the moves are what make it a swipe
 * rather than a lane tap. The distance is CSS pixels, well over the game's
 * 26 px threshold either way.
 */
const swipe = async (page, hand, from, dy) => {
  await hand.down(PAD, from.x, from.y)
  for (let i = 1; i <= 4; i++) {
    await hand.move(PAD, from.x, from.y + (dy * i) / 4)
    await page.waitForTimeout(24)
  }
  await hand.up(PAD)
}

/**
 * The same swipe in one move.
 *
 * Used where the release has to land in a window: every CDP call costs a
 * frame on this software renderer, and four moves' worth of latency at 10 u/s
 * is most of the slide's 0.35 s low body. One move still carries 120 px, well
 * over the game's 26 px threshold.
 */
const swipeQuick = async (hand, from, dy) => {
  await hand.down(PAD, from.x, from.y)
  await hand.move(PAD, from.x, from.y + dy)
  await hand.up(PAD)
}

/** Holds the page until the run is past a distance, or ends, or times out. */
const waitPast = (page, distance, seconds = 4) =>
  page.evaluate(
    async ({ at, limit }) => {
      const g = window.__game
      const deadline = g.clock() + limit
      while (g.screen() === 'run' && g.distance() < at && g.clock() < deadline) {
        await new Promise((r) => requestAnimationFrame(r))
      }
      return {
        screen: g.screen(),
        distance: g.distance(),
        speed: g.speed(),
        height: g.height(),
      }
    },
    { at: distance, limit: seconds },
  )

/** Holds the page until the run ends, then reads the over panel. */
const waitOver = (page, seconds = 8) =>
  page.evaluate(async (limit) => {
    const g = window.__game
    const deadline = g.clock() + limit
    while (g.screen() === 'run' && g.clock() < deadline) {
      await new Promise((r) => requestAnimationFrame(r))
    }
    return {
      screen: g.screen(),
      distance: g.distance(),
      title: document.querySelector('.tr-panel-title')?.textContent ?? '',
      body: document.querySelector('.tr-panel-body')?.textContent ?? '',
      button: document.querySelector('.tr-btn-primary')?.textContent ?? '',
    }
  }, seconds)

/**
 * Runs to the speed cap, answering every hazard on the way.
 *
 * The plan is the course's own lists in distance order: a jump 2.2 u before a
 * hurdle, a slide at 0.3 s before an arch (the duck takes 0.1 s, and a slide
 * started much earlier has ended before the beam arrives). The last jump it
 * takes is the cap hurdle itself, in the same loop: leaving it to a later
 * CDP call risks arriving after the window, which at 14 u/s closes 1.2 u
 * before the bar. The loop ends once the cap is reached *and* the cap hurdle
 * has been jumped.
 */
const runToCap = (page, { events, capIndex }) =>
  page.evaluate(
    async (plan) => {
      const g = window.__game
      let next = 0
      let jumps = 0
      let slides = 0
      const done = () => g.speed() >= 14 && next > plan.capIndex
      while (g.screen() === 'run' && !done()) {
        const event = plan.events[next]
        if (event) {
          const lead = event.verb === 'jump' ? 2.2 : g.speed() * 0.3
          if (g.distance() >= event.s - lead) {
            if (event.verb === 'jump') {
              g.jump()
              jumps++
            } else {
              g.slide()
              slides++
            }
            next++
          }
        }
        await new Promise((r) => requestAnimationFrame(r))
      }
      return {
        screen: g.screen(),
        speed: g.speed(),
        distance: g.distance(),
        jumps,
        slides,
      }
    },
    { events, capIndex },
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
    await page.evaluate(
      () => document.querySelector('.tr-panel-title')?.textContent === 'Tube Runner',
    ),
  )

  const left = await canvasPoint(page, 0.22, 0.5, '#stage canvas')
  const right = await canvasPoint(page, 0.78, 0.5, '#stage canvas')

  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(400)
  check('a tap starts a run', (await state(page)).screen === 'run')

  // ------------------------------------------------------- the road moves

  const start = await state(page)
  const startClock = await page.evaluate(() => window.__game.clock())
  // By distance, not by wall time: on a fast renderer 2.5 s of game time is
  // 17 u, past the 16 u hurdle, and this phase is about the run not ending
  // early. 9 u is still the opening straight at every speed.
  await waitTo(page, 9, 8)
  const moving = await state(page)
  const movedClock = (await page.evaluate(() => window.__game.clock())) - startClock
  // Against the game's own clock, not the wall's: the loop clamps a long
  // frame, so a renderer without a GPU runs less game time than wall time and
  // a wall-time threshold measures the container (#182's lesson).
  const rate = (moving.distance - start.distance) / movedClock
  check(
    'the run advances at the speed it reports',
    moving.distance > start.distance && Math.abs(rate - moving.speed) / moving.speed < 0.1,
    `${(moving.distance - start.distance).toFixed(1)} u in ${movedClock.toFixed(2)} s of ` +
      `game time, ${rate.toFixed(2)} against ${moving.speed.toFixed(2)} u/s`,
  )
  check(
    'and the stride advances with it',
    moving.stride > start.stride,
    `${start.stride.toFixed(2)} -> ${moving.stride.toFixed(2)} rad`,
  )
  const base = await page.evaluate(
    async (path) => (await import(path)).speedAt(0),
    '/games/tube-runner/course.ts',
  )
  check(
    'speed follows the course curve and has begun to climb',
    moving.speed > base && moving.speed <= 14,
    `${moving.speed.toFixed(2)} u/s from a base of ${base}`,
  )
  check(
    'and the run is still going on the opening straight',
    moving.screen === 'run',
    `screen=${moving.screen} at ${moving.distance.toFixed(1)} u`,
  )

  // The scene is drawn, not just simulated.
  //
  // Every state check above passed on a build where the road, the runner and
  // the lane dashes all sat below the tube's curved floor, hidden by its
  // back-side wall: the frame was a featureless tunnel and the game was, by
  // its own numbers, perfect. This is the check that sees the picture — the
  // lesson `static/qa/README.md` and the DMG contrast rules already record.
  const painted = await page.evaluate(() => {
    const { data, width, height } = window.__game.stage.readPixels()
    let mint = 0
    let amber = 0
    // Rows are bottom-up, so the lower part of the picture is the low rows.
    for (let y = 0; y < Math.floor(height * 0.6); y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        const r = data[i]
        const g = data[i + 1]
        const b = data[i + 2]
        // The runner's mint, against the deck's blue. The lit faces reach
        // (170, 240, 225) and the ambient-only body about (120, 190, 175), so
        // the band has to take both; the deck is (130, 163, 178) and the wall
        // darker still, both with blue at or above green.
        if (g > 140 && g > b + 6 && r < 160) mint++
        // The lane dashes' amber, against everything else on screen.
        if (r > 200 && r > g + 25 && g > b + 20) amber++
      }
    }
    return { mint, amber, width, height }
  })
  check(
    'the deck and the runner are actually drawn',
    painted.mint > 600 && painted.amber > 400,
    `${painted.mint} mint runner pixels, ${painted.amber} amber lane pixels ` +
      `in the lower 60% of ${painted.width}x${painted.height}`,
  )

  // -------------------------------------------------------------- the lanes
  //
  // A tap asks for one lane and the body walks to it at LANE_RATE; holding
  // the side adds nothing. Each side gets a fresh run: these phases are short
  // on purpose, because the first hurdle at 16 u must not end them.

  /** The lane's width, from the page's own rules. */
  const laneWidth = await page.evaluate(async (path) => {
    const m = await import(path)
    return m.LANE_WIDTH
  }, '/games/tube-runner/course.ts')

  /**
   * Reads the runner after a lane request, on the game's clock.
   *
   * A lane takes 0.267 s of game time, and every CDP round trip spends some
   * of the run: a wall wait long enough on a slow renderer is most of the
   * 16 u to the first hurdle on a fast one. One wait in game time and one
   * round trip keep each run on the opening straight.
   */
  const laneSettled = (seconds) =>
    page.evaluate(async (d) => {
      const g = window.__game
      const deadline = g.clock() + d
      while (g.clock() < deadline && g.screen() === 'run') {
        await new Promise((r) => requestAnimationFrame(r))
      }
      return {
        screen: g.screen(),
        distance: g.distance(),
        lateral: g.lateral(),
        lane: g.lane(),
        x: g.runnerScreen().x,
      }
    }, seconds)

  /** A fresh run, started from the title the way a player does. */
  const laneRun = async () => {
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('#stage canvas')
    await page.waitForTimeout(900)
    await hand.tap(PAD, right.x, right.y)
  }

  // One run per lane question: the taps and round trips spend 5-7 u each,
  // and the 16 u hurdle ends a run that tries to ask all three in one.
  await laneRun()
  await hand.tap(PAD, right.x, right.y)
  const rightLane = await laneSettled(0.55)
  check(
    'a tap on the right side takes the next lane',
    rightLane.screen === 'run' &&
      rightLane.lane === 1 &&
      Math.abs(rightLane.lateral - laneWidth) < 1e-6 &&
      rightLane.x > 0.2,
    `lane ${rightLane.lane}, ${rightLane.lateral.toFixed(2)} u across the deck, ` +
      `x ${rightLane.x.toFixed(2)} of the half-width, ${rightLane.distance.toFixed(1)} u in`,
  )
  await laneRun()
  await hand.tap(PAD, right.x, right.y)
  await hand.tap(PAD, right.x, right.y)
  const outer = await laneSettled(0.55)
  check(
    'and a second tap cannot leave the deck — the outside lane is the end',
    outer.screen === 'run' && Math.abs(outer.lateral - laneWidth) < 1e-6,
    `${outer.lateral.toFixed(3)} u, lane ${outer.lane}`,
  )
  const later = await laneSettled(0.3)
  check(
    'a lane stays where it was left',
    Math.abs(later.lateral - outer.lateral) < 0.005,
    `${outer.lateral.toFixed(3)} -> ${later.lateral.toFixed(3)} u`,
  )

  await laneRun()
  const statsBefore = await drawStats(page)
  await hand.tap(PAD, left.x, left.y)
  await laneSettled(0.3)
  await hand.tap(PAD, left.x, left.y)
  const leftLane = await laneSettled(0.55)
  check(
    'two taps on the left reach the other lane',
    leftLane.screen === 'run' &&
      leftLane.lane === -1 &&
      Math.abs(leftLane.lateral + laneWidth) < 1e-6 &&
      leftLane.x < -0.2,
    `lane ${leftLane.lane}, ${leftLane.lateral.toFixed(2)} u across the deck, ` +
      `x ${leftLane.x.toFixed(2)} of the half-width`,
  )

  // ------------------------------------------- the rules drive the drawing

  const statsAfter = await drawStats(page)
  check(
    'nothing is allocated while the road runs',
    statsAfter.geometries === statsBefore.geometries &&
      statsAfter.textures === statsBefore.textures,
    `${statsBefore.geometries}/${statsBefore.textures} -> ` +
      `${statsAfter.geometries}/${statsAfter.textures} (geometries/textures)`,
  )
  check(
    'and the scene is being drawn',
    statsAfter.calls > 0 && statsAfter.triangles > 0,
    `${statsAfter.calls} draw calls, ${statsAfter.triangles} triangles`,
  )

  // --------------------------------------------------------- the jump
  //
  // A fresh run again: this one is allowed to reach the hurdles, and to end.

  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(400)

  const firstHurdle = await page.evaluate(
    async (path) => (await import(path)).hurdleAt(0),
    '/games/tube-runner/course.ts',
  )
  const secondHurdle = await page.evaluate(
    async (path) => (await import(path)).hurdleAt(1),
    '/games/tube-runner/course.ts',
  )

  // The jump, through the real keyboard. The other jumps in this suite call
  // `game.jump()` in the page so they can be timed against the distance; this
  // one presses Space through the browser, which is the control a desktop
  // player has, and it is the only check that the key reaches `main.ts`'s
  // handler and the handler reaches the game. The arc is polled for one
  // second of game time: the jump lasts 0.467 s and the first hurdle is 16 u
  // out, so the runner lands well before it.
  await page.keyboard.press('Space')
  const arc = await page.evaluate(async () => {
    const g = window.__game
    const started = g.clock()
    let peak = 0
    while (g.clock() - started < 1.0 && g.screen() === 'run') {
      peak = Math.max(peak, g.height())
      await new Promise((r) => requestAnimationFrame(r))
    }
    return { peak, height: g.height(), screen: g.screen(), distance: g.distance() }
  })
  check(
    'a real Space press jumps and lands',
    arc.screen === 'run' && arc.peak > 0.6 && arc.height === 0,
    `peak ${arc.peak.toFixed(2)} u, back to ${arc.height} u at ${arc.distance.toFixed(1)} u`,
  )

  // The two swipe verbs, each on a fresh run. A swipe is read on release, so
  // an upward one must jump without also moving a lane.
  const swipeFrom = await canvasPoint(page, 0.5, 0.6, '#stage canvas')
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(350)
  await swipe(page, hand, swipeFrom, -120)
  const swipedUp = await page.evaluate(async () => {
    const g = window.__game
    const deadline = g.clock() + 1.2
    let left = false
    let peak = 0
    while (g.clock() < deadline && g.screen() === 'run') {
      peak = Math.max(peak, g.height())
      if (g.height() > 0) left = true
      // Stop at the landing: the arc is what this checks, and on a fast
      // renderer the 16 u hurdle can end the run a beat later.
      if (left && g.height() === 0) break
      await new Promise((r) => requestAnimationFrame(r))
    }
    return { left, peak, height: g.height(), screen: g.screen(), distance: g.distance() }
  })
  check(
    'a swipe up jumps and lands',
    swipedUp.left && swipedUp.screen === 'run' && swipedUp.peak > 0.6 && swipedUp.height === 0,
    `peak ${swipedUp.peak.toFixed(2)} u, back to ${swipedUp.height} u at ${swipedUp.distance.toFixed(1)} u`,
  )

  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(350)
  await swipe(page, hand, swipeFrom, 120)
  await page.waitForTimeout(150)
  const slid = await state(page)
  check(
    'a swipe down slides',
    slid.screen === 'run' && slid.sliding,
    `sliding ${slid.sliding} at ${slid.distance.toFixed(1)} u`,
  )
  const stood = await page.evaluate(async () => {
    const g = window.__game
    const started = g.clock()
    while (g.sliding() && g.clock() - started < 1.5 && g.screen() === 'run') {
      await new Promise((r) => requestAnimationFrame(r))
    }
    return { sliding: g.sliding(), screen: g.screen(), distance: g.distance() }
  })
  check(
    'and stands up when the slide ends',
    !stood.sliding && stood.screen === 'run',
    `sliding ${stood.sliding} at ${stood.distance.toFixed(1)} u`,
  )

  // The first hurdle at 7 u/s: take off 2.2 u before it, land past it.
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(350)
  const firstJump = await jumpAt(page, firstHurdle - 2.2)
  const afterFirst = await waitPast(page, firstHurdle + 1.5, 3)
  check(
    'a jump timed at the first hurdle clears it',
    firstJump.ok && afterFirst.screen === 'run' && afterFirst.distance > firstHurdle,
    `${firstJump.ok ? `took off at ${firstJump.at.toFixed(2)} u` : firstJump.why}, ` +
      `screen=${afterFirst.screen} at ${afterFirst.distance.toFixed(1)} u, ` +
      `speed ${afterFirst.speed.toFixed(2)} u/s`,
  )

  // The next hurdle, not jumped: it must end the run. The first bend in
  // between (a left 30 at 30 u) is passed in the middle lane, which is one of
  // the two the gate leaves open.
  const crashed = await waitOver(page, 8)
  check(
    'a hurdle that is not jumped ends the run',
    crashed.screen === 'over' && Math.abs(crashed.distance - secondHurdle) < 1,
    `screen=${crashed.screen} at ${crashed.distance.toFixed(1)} u, ` +
      `hurdle ${secondHurdle}`,
  )
  check(
    'and the over panel says what happened',
    crashed.title === 'Hit a hurdle' && crashed.body.includes(`${Math.floor(crashed.distance)} m`),
    `"${crashed.title}" / "${crashed.body}"`,
  )
  check('with a button to run again', crashed.button === 'Again', `"${crashed.button}"`)

  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(400)
  const retried = await state(page)
  check(
    'and pressing again starts a fresh run',
    retried.screen === 'run' && retried.distance < 8,
    `screen=${retried.screen}, ${retried.distance.toFixed(1)} u after ${crashed.distance.toFixed(1)} u`,
  )

  // ------------------------------------------------------- the bend's gate
  //
  // The first bend is a left 30 at 30 u, with its gate on the outside (right)
  // lane for its first 3 u. Two runs, identical except for the lane: the
  // inside one takes the bend, the outside one hits the gate. The inside run
  // is the outside one's control — same hurdle, same take-off, same distance,
  // only the lane differs — and the straight-course control, the same offset
  // where there is no bend, is in `bend_test.ts`.
  const firstBend = await page.evaluate(
    async (path) => (await import(path)).BENDS[0],
    '/games/tube-runner/course.ts',
  )

  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(300)
  await hand.tap(PAD, left.x, left.y)
  const insideJump = await jumpAt(page, firstHurdle - 2.2)
  const insideBend = await waitPast(page, firstBend.start + 4, 6)
  const insideState = await state(page)
  check(
    'a run in the inside lane takes the first bend',
    insideJump.ok &&
      insideState.lane === -1 &&
      insideBend.screen === 'run' &&
      insideBend.distance > firstBend.start + 3,
    `lane ${insideState.lane}, screen=${insideBend.screen} at ` +
      `${insideBend.distance.toFixed(1)} u, gate ${firstBend.start}-${firstBend.start + 3}`,
  )

  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(300)
  await hand.tap(PAD, right.x, right.y)
  const outsideJump = await jumpAt(page, firstHurdle - 2.2)
  const gateHit = await waitOver(page, 6)
  check(
    'and the same run in the outside lane hits the gate',
    outsideJump.ok &&
      gateHit.screen === 'over' &&
      Math.abs(gateHit.distance - firstBend.start) < 1.5,
    `screen=${gateHit.screen} at ${gateHit.distance.toFixed(1)} u, ` +
      `gate ${firstBend.start}, outside lane ${firstBend.outside}`,
  )
  check(
    'and the panel names the gate, not a hurdle',
    gateHit.title === 'Clipped a gate' &&
      gateHit.body.includes(`${Math.floor(gateHit.distance)} m`),
    `"${gateHit.title}" / "${gateHit.body}"`,
  )

  // ------------------------------------------------------------- the arches
  //
  // The first arch is at 86 u, after both hurdles: the run jumps them, then
  // swipes down. The swipe starts 5.5 u out: the game reads it on release,
  // and this container's CDP round trip costs about 2-3 u at this speed, so
  // the release lands inside the 0.1 s duck and the window (about 0.27 s at
  // 10 u/s) rather than before it. The same run without the swipe is the
  // control.
  const firstArch = await page.evaluate(
    async (path) => (await import(path)).archAt(0),
    '/games/tube-runner/course.ts',
  )

  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(350)
  const archJump1 = await jumpAt(page, firstHurdle - 2.2)
  const archJump2 = await jumpAt(page, secondHurdle - 2.2)
  const approach = await waitTo(page, firstArch - 5.5, 8)
  await swipeQuick(hand, swipeFrom, 120)
  const archPass = await waitPast(page, firstArch + 2.5, 4)
  check(
    'a swipe down slides under the first arch',
    archJump1.ok &&
      archJump2.ok &&
      approach.screen === 'run' &&
      archPass.screen === 'run' &&
      archPass.distance > firstArch,
    `${archJump1.ok ? `jumps ${archJump1.at.toFixed(0)}/${archJump2.at.toFixed(0)}` : 'missed a hurdle'}, ` +
      `screen=${archPass.screen} at ${archPass.distance.toFixed(1)} u, arch ${firstArch}`,
  )

  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(350)
  const controlJump1 = await jumpAt(page, firstHurdle - 2.2)
  const controlJump2 = await jumpAt(page, secondHurdle - 2.2)
  const archHit = await waitOver(page, 12)
  check(
    'and the same arch without a slide ends the run',
    controlJump1.ok &&
      controlJump2.ok &&
      archHit.screen === 'over' &&
      Math.abs(archHit.distance - firstArch) < 1 &&
      archHit.title === 'Clipped an arch',
    `screen=${archHit.screen} at ${archHit.distance.toFixed(1)} u, arch ${firstArch}, ` +
      `"${archHit.title}"`,
  )

  // The arch control's over panel is up; this is the run the cap checks use,
  // from the beginning and in the middle lane.
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(400)

  // ------------------------------------------------------ the cap, 14 u/s
  //
  // The ramp ends at 192 u, and the next hurdle is the first at or after it.
  // Every hurdle on the way is jumped, so the run arrives at the cap alive
  // and the window is measured against the fastest the course gets. Every
  // gate in between is taken in the middle lane, which is the lane the
  // player who never steers is in.

  const plan = await page.evaluate(async (path) => {
    const m = await import(path)
    const events = []
    for (let i = 0; m.hurdleAt(i) < 300; i++) events.push({ s: m.hurdleAt(i), verb: 'jump' })
    for (let i = 0; m.archAt(i) < 300; i++) events.push({ s: m.archAt(i), verb: 'slide' })
    events.sort((a, b) => a.s - b.s)
    return events
  }, '/games/tube-runner/course.ts')
  const capJumpIndex = plan.findIndex((e) => e.verb === 'jump' && e.s >= 192) // first at/after 192
  const capDistance = plan[capJumpIndex].s
  const capJumps = plan.filter((e) => e.verb === 'jump' && e.s <= capDistance).length
  const cap = await runToCap(page, { events: plan, capIndex: capJumpIndex })
  check(
    'the run reaches the 14 u/s cap by jumping every hurdle and sliding every arch',
    cap.screen === 'run' && cap.speed >= 13.99 && cap.jumps === capJumps,
    `screen=${cap.screen}, speed ${cap.speed.toFixed(2)} u/s at ${cap.distance.toFixed(1)} u, ` +
      `${cap.jumps} jumps and ${cap.slides} slides`,
  )

  const capAfter = await waitPast(page, capDistance + 1.5, 3)
  check(
    'and a jump timed at the cap clears the next hurdle',
    capAfter.screen === 'run' && capAfter.distance > capDistance && capAfter.speed >= 13.99,
    `screen=${capAfter.screen} at ${capAfter.distance.toFixed(1)} u, ` +
      `hurdle ${capDistance}, speed ${capAfter.speed.toFixed(2)} u/s`,
  )

  // The first arch after the cap hurdle: a timed slide, the cap's answer to
  // the slow arch the swipe check took.
  const capArch = plan.find((e) => e.verb === 'slide' && e.s > capDistance)
  await waitTo(page, capArch.s - 6, 8)
  const capSlide = await slideAt(page, capArch.s - 4)
  const capArchPass = await waitPast(page, capArch.s + 3, 4)
  check(
    'and a slide timed at the cap clears the next arch',
    capSlide.ok &&
      capArchPass.screen === 'run' &&
      capArchPass.distance > capArch.s &&
      capArchPass.speed >= 13.99,
    `${capSlide.ok ? `slid at ${capSlide.at.toFixed(1)} u` : capSlide.why}, ` +
      `screen=${capArchPass.screen} at ${capArchPass.distance.toFixed(1)} u, arch ${capArch.s}`,
  )

  // ------------------------------------------------------------- the sound

  // Milestone 2's sounds are the start blip, the jump and the crash. The start
  // blip is still the one under test: it is checked by muting *before* pressing
  // Run, and unmuting is the control that the same call is audible when the
  // toggle is off.
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)

  const soundText = () => page.textContent('.tr-sound')
  const onLabel = await soundText()
  await page.evaluate(() => document.querySelector('.tr-sound').click())
  const offLabel = await soundText()
  check('the sound control reports it off', offLabel !== onLabel, `${onLabel} -> ${offLabel}`)

  await resetAudio(page)
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(MUTE_SETTLE_MS)
  const quiet = await audioPeak(page)
  check(
    'a blip while muted makes no sound',
    !quiet.missing && quiet.peak < AUDIBLE,
    quiet.missing
      ? 'window.__audio is absent — the probe did not install'
      : `peak ${quiet.peak.toExponential(2)} against floor ${AUDIBLE}`,
  )

  await resetAudio(page)
  await page.evaluate(() => document.querySelector('.tr-sound').click())
  await page.waitForTimeout(MUTE_SETTLE_MS)
  const again = await audioPeak(page)
  check(
    'and unmuting is audible',
    !again.missing && again.peak >= AUDIBLE,
    again.missing ? 'window.__audio is absent' : `peak ${again.peak.toFixed(4)}`,
  )
  check('the control reports it back on', (await soundText()) === onLabel, onLabel)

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
