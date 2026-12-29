// Touch coverage for Deck Runner (#111, #189), on the standalone stage.
//
// Milestone 6 adds the fork: the second period's first bend splits the deck
// around its middle lane, and the outside branch is the only way through. A
// tap asks for one lane, a swipe up jumps and a swipe down slides; the first
// arch is at 86 u, the first barrel at 127, the first pit at 169.9 and the
// first fork at 184. A run carries three lives, and a demand it does not
// answer takes two of them before it is behind the runner, so a phase that
// must end on a chosen demand spends the first two lives at the opening hurdle
// and lets the third go there. Every phase starts from the title the way a
// player does.
//
// What is asserted: the deck and the runner are drawn; one tap takes the next
// lane and a second tap cannot leave the deck; a real Space press jumps and
// lands; a real swipe up jumps and a real swipe down slides and stands up
// again; a jump timed at the first hurdle clears it; a missed hurdle ends the
// run with a panel that names it, and a life that only costs one names it in the
// same words for a couple of seconds and then leaves; a run in a bend's inside lane takes it while
// the same run in the outside lane hits its gate; a swipe down clears the
// first arch and the same arch without one ends the run; staying in the middle
// hits the first barrel while moving left clears it, and the same run then
// falls in the first pit; the button restarts; a run that answers every
// obstacle, fork and gate reaches the cap, where a timed slide clears the next
// arch too; a run that takes the fork's inside branch is stopped by its wall
// with the fork's own name, and a run that stays in the middle lane falls
// through the gap with the other one; both over panels say which branch was
// open; the frame at the entry holds the inside wall, the middle gap and the
// lips, so a fork that is only simulated fails; a seeded low best is drawn as a
// band, labelled beside the score, and flashes and sounds when crossed; and the
// coin pill counts the middle-lane coins the run takes, the over panel reports
// the run's total, the count comes through both respawns at one hurdle —
// including the 'past' one that skips ground without running it — and the
// pickup itself is heard through the audio probe, alone and silenced by mute.
// The track picker is tapped on the title and on the over panel, with a
// different record seeded for each track: the title and the panel may show the
// selected track's best and no other's, and both buttons must be on screen.
// The bounds themselves, and their controls, are in `jump_test.ts`,
// `course_test.ts`, `bend_test.ts`, `fork_test.ts` and `coin_test.ts`.
//
// The stages (#253) are the second half, `stages()`: stage 1 played from the
// picker over its finish and its card held to `stageScore`, stage 2 lost with
// nothing written, the streak's multiplier (#257) read off the pill as it rises
// and at a crash with the coins added up as they are taken, and the picker, the run and the card measured on five
// shapes of screen. The rules of each stage are `stages_test.ts`'s.
import {
  AUDIBLE,
  MUTE_SETTLE_MS,
  PAD,
  audioPeak,
  heard,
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
    position: window.__game.position(),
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
 * Timed against the game's own `position()` in a rAF loop, not against wall
 * time or a CDP round trip: the clearance window is 239 ms at the opening
 * speed and this container runs game time at about half wall time, so a late
 * call is a missed hurdle. 2.2 u before the hurdle is inside the window at
 * every speed from 7 to 14 (`jump_test.ts` measures the ends). `position()`,
 * not `distance()`: the score is the furthest point of the run, and a crash
 * moves the runner past the hazard without running that step.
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
        if (g.position() >= at) {
          g.jump()
          resolve({ ok: true, at: g.position(), height: g.height() })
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
      while (g.screen() === 'run' && g.position() < at && g.clock() < deadline) {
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
        if (g.position() >= at) {
          g.slide()
          resolve({ ok: true, at: g.position(), sliding: g.sliding() })
          return
        }
        requestAnimationFrame(tick)
      }
      tick()
    })
  }, distance)

/**
 * Slides a fixed fraction of a second before a distance.
 *
 * The duck takes 0.1 s and the low body lasts 0.35 s, so the arch has to fall
 * inside that window at whatever speed the run has reached. A fixed distance
 * before the arch does not: 3 u is 0.43 s at 7 u/s and 0.21 s at the cap, and
 * the slow run stands up before it arrives.
 */
const slideBefore = (page, distance, seconds = 0.3) =>
  page.evaluate(
    async ({ at, lead }) => {
      const g = window.__game
      return await new Promise((resolve) => {
        const tick = () => {
          if (g.screen() !== 'run') {
            resolve({ ok: false, why: g.screen(), distance: g.distance() })
            return
          }
          if (g.position() >= at - g.speed() * lead) {
            g.slide()
            resolve({ ok: true, at: g.position(), sliding: g.sliding() })
            return
          }
          requestAnimationFrame(tick)
        }
        tick()
      })
    },
    { at: distance, lead: seconds },
  )

/** Moves one lane when the run comes within `lead` units of `distance`. */
const moveAt = (page, distance, direction, lead = 6) =>
  page.evaluate(
    async ({ at, dir, ahead }) => {
      const g = window.__game
      return await new Promise((resolve) => {
        const tick = () => {
          if (g.screen() !== 'run') {
            resolve({ ok: false, why: g.screen(), distance: g.distance() })
            return
          }
          if (g.position() >= at - ahead) {
            g.move(dir)
            resolve({ ok: true, at: g.position(), lane: g.lane() })
            return
          }
          requestAnimationFrame(tick)
        }
        tick()
      })
    },
    { at: distance, dir: direction, ahead: lead },
  )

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
      while (g.screen() === 'run' && g.position() < at && g.clock() < deadline) {
        await new Promise((r) => requestAnimationFrame(r))
      }
      return {
        screen: g.screen(),
        distance: g.distance(),
        position: g.position(),
        speed: g.speed(),
        height: g.height(),
        lane: g.lane(),
      }
    },
    { at: distance, limit: seconds },
  )

/**
 * Holds the page until the run ends, then reads the over panel.
 *
 * A run carries three lives, and a respawn puts the runner back in front of
 * the demand that killed them, so an unanswered demand ends the run on its
 * third hit rather than its first. The windows cover all three, on a software
 * renderer.
 */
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
      hint: document.querySelector('.tr-panel-hint')?.textContent ?? '',
      button: document.querySelector('.tr-btn-primary')?.textContent ?? '',
    }
  }, seconds)

/**
 * Holds the page until the run ends, reading the crash pose as it plays.
 *
 * A life is taken the instant the hit happens; the panel waits for the pose.
 * `bottom` is the lowest the drawn figure went below the deck, read from
 * `motionSample().bob` — `height()` is the rule's deck height and stays zero
 * for a fall. A run that skips the pose ends the screen on the drop frame, so
 * the window never runs and `bottom` stays at its initial value.
 */
const waitOverAfterFall = (page, seconds = 25) =>
  page.evaluate(async (limit) => {
    const g = window.__game
    const from = g.lives()
    const deadline = g.clock() + limit
    while (g.screen() === 'run' && g.lives() === from && g.clock() < deadline) {
      await new Promise((r) => requestAnimationFrame(r))
    }
    let bottom = Infinity
    const start = g.clock()
    while (g.screen() === 'run' && g.clock() - start < 0.3) {
      bottom = Math.min(bottom, g.motionSample().bob)
      await new Promise((r) => requestAnimationFrame(r))
    }
    while (g.screen() === 'run' && g.clock() < deadline) {
      await new Promise((r) => requestAnimationFrame(r))
    }
    return {
      bottom,
      screen: g.screen(),
      distance: g.distance(),
      title: document.querySelector('.tr-panel-title')?.textContent ?? '',
      body: document.querySelector('.tr-panel-body')?.textContent ?? '',
      hint: document.querySelector('.tr-panel-hint')?.textContent ?? '',
      button: document.querySelector('.tr-btn-primary')?.textContent ?? '',
    }
  }, seconds)

/**
 * Waits out a crash pose's skid, then takes the placement.
 *
 * A crash's first moment moves the runner while the road stops, so "the place
 * has not changed" no longer separates the pose from the get-up: it breaks on
 * the skid's first frame and reports that as the placement. The gate check
 * read 30.7 u that way instead of the 33 it comes back to, which is why this
 * is one helper rather than a loop in each check. It waits for the place to
 * settle for 0.15 s, then for the next change of place, which is the
 * placement. `onFrame` sees every frame before it, so the climb-out checks
 * keep their lowest bob and last drawn frame.
 *
 * Installed on the page once and again for every reload; the game's handle is
 * passed in, because a reload makes a new one.
 */
const SETTLE_CRASH = () => {
  window.__settleCrash = async (g, limit = 3, onFrame = () => {}) => {
    let lastPos = g.position()
    let stillSince = g.clock()
    const until = g.clock() + limit
    while (g.screen() === 'run' && g.clock() - stillSince < 0.15 && g.clock() < until) {
      onFrame()
      await new Promise((r) => requestAnimationFrame(r))
      const pos = g.position()
      if (pos !== lastPos) {
        lastPos = pos
        stillSince = g.clock()
      }
    }
    while (g.screen() === 'run' && g.position() === lastPos && g.clock() < until) {
      onFrame()
      await new Promise((r) => requestAnimationFrame(r))
    }
    return { last: lastPos, placed: g.position() }
  }
}

/**
 * Holds the page until a fall costs a life, then reads the climb out of it.
 *
 * A fall that is not the last life comes back at the hole's far lip with the
 * get-up played from under the deck. Three reads: the lowest the drawn body
 * went, the first frame of the get-up (below the deck), and the body standing
 * on it. `ran` is past all of them, which is the run moving again.
 *
 * The pose starts with a skid, so the runner's place still moves for a moment
 * after the life is gone. The helper follows that, then the still stretch,
 * and takes the last drawn frame before the placement — the state the get-up
 * has to begin from.
 */
const waitClimbOut = (page, seconds = 25) =>
  page.evaluate(async (limit) => {
    const g = window.__game
    const before = g.lives()
    const deadline = g.clock() + limit
    while (g.screen() === 'run' && g.lives() === before && g.clock() < deadline) {
      await new Promise((r) => requestAnimationFrame(r))
    }
    const lost = { lives: g.lives(), position: g.position(), screen: g.screen() }
    // The road skids to a stop over the first moment of the pose, so the place
    // still moves after the life is gone. Sample every frame up to the
    // placement, which is the state the get-up has to begin from.
    let bottom = Infinity
    let lastDrawn = null
    await window.__settleCrash(g, 3, () => {
      bottom = Math.min(bottom, g.motionSample().bob)
      lastDrawn = g.drawn()
    })
    // The placement is the climb's first frame, so read it before the next one.
    const getUp = {
      position: g.position(),
      bob: g.motionSample().bob,
      tilt: g.bodyTilt(),
      drawn: g.drawn(),
    }
    // Upright is the end of the get-up; the run starts on the next frame.
    const up = g.clock() + 1.5
    while (g.screen() === 'run' && g.bodyTilt() > 0.02 && g.clock() < up) {
      await new Promise((r) => requestAnimationFrame(r))
    }
    const after = {
      bob: g.motionSample().bob,
      tilt: g.bodyTilt(),
      position: g.position(),
      lives: g.lives(),
      screen: g.screen(),
    }
    const runUntil = g.clock() + 1.5
    while (g.screen() === 'run' && g.position() < after.position + 0.5 && g.clock() < runUntil) {
      await new Promise((r) => requestAnimationFrame(r))
    }
    return { lost, bottom, lastDrawn, getUp, after, ran: g.position(), screen: g.screen() }
  }, seconds)

/**
 * Runs to the speed cap, answering every demand on the way.
 *
 * The plan is the course's own schedule in distance order. A jump is taken
 * 2.2 u before its hurdle or pit (inside the clearance window at every speed);
 * a slide 0.3 s before its arch (the duck takes 0.1 s and the low body lasts
 * 0.35 s); a gate or a barrel is met in the middle lane — a gate walls one
 * outside lane, and a middle barrel is left for the left lane; a fork is taken
 * on its open outside branch, 10 u out. The run returns to the middle after
 * any move, so the next gate is never taken in a lane it walls.
 *
 * The loop stops after the cap jump *and* the gate that follows it. Leaving
 * that gate to a later CDP call would take it from whatever lane the barrel
 * strategy had left the runner in, and at 14 u/s the next call is 2 u of
 * reaction at best.
 *
 * `untilLoss` stops at the first life lost instead. A run that takes a demand
 * the wrong way is put back on the deck just past it and runs on, so a notice
 * read has to leave the moment it happens, not at the cap.
 */
const runToCap = (page, { events, stopIndex, untilLoss = false }) =>
  page.evaluate(
    async (plan) => {
      const g = window.__game
      const livesAtStart = g.lives()
      let next = 0
      let jumps = 0
      let slides = 0
      let lanes = 0
      let landmarks = 0
      let forkEntry = -1
      let forkPixels = null
      /**
       * The frame at the fork's entry: the inside wall, the middle gap and the
       * lips, in the regions a gate would not put them. The first fork is a
       * left bend, so its inside wall is on the left; a gate's red is on the
       * outside lane, and cannot stand in for the fork.
       */
      const countFork = () => {
        const { data, width, height } = g.stage.readPixels()
        let wall = 0
        let gap = 0
        let lip = 0
        for (let y = Math.floor(height * 0.2); y < Math.floor(height * 0.85); y++) {
          for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4
            const r = data[i]
            const gg = data[i + 1]
            const b = data[i + 2]
            if (x < width * 0.55 && r > 110 && r > gg + 40 && r > b + 40) wall++
            else if (x > width * 0.25 && x < width * 0.75 && r < 26 && gg < 26 && b < 32) gap++
            else if (x > width * 0.15 && x < width * 0.85 && r > 205 && gg > 185 && b > 150 && r >= b + 25) lip++
          }
        }
        return { wall, gap, lip, width, height }
      }
      const done = () =>
        (plan.untilLoss && g.lives() < livesAtStart) ||
        (g.speed() >= 14 && next > plan.stopIndex)
      while (g.screen() === 'run' && !done()) {
        const event = plan.events[next]
        if (event) {
          const lead =
            event.verb === 'jump'
              ? 2.2
              : event.verb === 'slide'
                ? g.speed() * 0.3
                : event.verb === 'fork'
                  ? 10
                  : 6
          if (g.position() >= event.s - lead) {
            if (event.verb === 'jump') {
              g.jump()
              jumps++
            } else if (event.verb === 'slide') {
              g.slide()
              slides++
            } else if (event.verb === 'fork') {
              // The fork opens one outer branch. From the lane on the other
              // side that is two lanes of travel, so both requests are made
              // here and the body crosses them at LANE_RATE.
              const here = g.lane()
              const moves = event.lane - here
              for (let i = 0; i < Math.abs(moves); i++) g.move(Math.sign(moves))
              lanes += Math.abs(moves)
              forkEntry = event.s
            } else {
              const here = g.lane()
              // The middle is safe for every gate, and a barrel in an outer
              // lane leaves it open. A middle barrel is answered with the
              // left lane, which is one tap from either other lane.
              const target = event.verb === 'barrel' && event.lane === 0 ? -1 : 0
              if (here !== target) {
                g.move(Math.sign(target - here))
                lanes++
              }
            }
            next++
          }
        }
        if (forkEntry >= 0 && !forkPixels && g.position() >= forkEntry) forkPixels = countFork()
        landmarks = Math.max(landmarks, g.roadDetail().landmarks)
        await new Promise((r) => requestAnimationFrame(r))
      }
      return {
        screen: g.screen(),
        speed: g.speed(),
        distance: g.distance(),
        jumps,
        slides,
        lanes,
        landmarks,
        forkPixels,
      }
    },
    { events, stopIndex, untilLoss },
  )

async function run() {
  console.log('\n### tube-runner ###\n')
  // `?track=` opens Endless, which is what this half plays: the game without
  // it opens on the stage picker, and `stages()` below plays that.
  const t = await launchTouch(`${gameUrl('tube-runner')}?track=opening`)
  const { page, hand } = t
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(1200)
  // Every crash pose skids before its placement; one helper waits it out.
  await page.addInitScript(SETTLE_CRASH)
  await page.evaluate(SETTLE_CRASH)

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

  const left = await canvasPoint(page, 0.22, 0.5, '#stage canvas')
  const right = await canvasPoint(page, 0.78, 0.5, '#stage canvas')

  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(400)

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

  // ------------------------------------------------------- the road's detail
  //
  // The road used to be a flat blue ribbon for its whole length. These are the
  // generated marks, seams, lamps and kerb studs, and they are checked twice:
  // the scene must hold them, and the frame must show them. The pixel pair
  // hides the detail and reads the same strips again, so a feature that is in
  // the scene graph but not on the deck fails.

  const detail = await page.evaluate(() => window.__game.roadDetail())
  check(
    'the road carries wear, wall seams, lamps and kerb studs, not one flat colour',
    detail.deck >= 8 && detail.wall >= 4 && detail.lamps >= 1 && detail.kerb >= 4,
    JSON.stringify(detail),
  )

  const wear = await page.evaluate(() => {
    const g = window.__game
    const read = () => g.stage.readPixels()
    // `roadDetailVisible` draws its own frame, so the two reads are the same
    // camera pose. Anything that differs is the detail and nothing else — not
    // a frame of travel, not the runner's lean, not the fog.
    g.roadDetailVisible(false)
    const without = read()
    g.roadDetailVisible(true)
    const withDetail = read()

    let lower = 0
    let all = 0
    const lowerRows = Math.floor(without.height * 0.6)
    for (let y = 0; y < without.height; y++) {
      for (let x = 0; x < without.width; x++) {
        const i = (y * without.width + x) * 4
        const diff =
          Math.abs(withDetail.data[i] - without.data[i]) +
          Math.abs(withDetail.data[i + 1] - without.data[i + 1]) +
          Math.abs(withDetail.data[i + 2] - without.data[i + 2])
        if (diff > 18) {
          all++
          if (y < lowerRows) lower++
        }
      }
    }
    return { lower, all, width: without.width, height: without.height }
  })
  check(
    'and the generated detail is painted on the road, not only in the scene',
    wear.lower > 250 && wear.all > 500,
    `${wear.lower} changed pixels in the lower 60%, ${wear.all} in the frame, ` +
      `of ${wear.width}x${wear.height}`,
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

  /** The same, with the start's blip and its first metres settled. */
  const freshRun = async () => {
    await laneRun()
    await page.waitForTimeout(350)
  }

  /**
   * Spends a run's first two lives on the opening hurdles and leaves it
   * running on the last one, just past the second.
   *
   * A crash resumes on the spot, half a unit past the demand that took the
   * life, so a run that answers nothing loses the 16 u hurdle, then the 50 u
   * one, and goes on. Every check that needs a run on its last life starts
   * here. The two hits are read as they happen, and their placements are the
   * rule itself: the runner is back on the deck just past what took the life,
   * not carried down the road.
   */
  const lastLifePastTwoHurdles = () =>
    page.evaluate(async () => {
      const g = window.__game
      const hits = []
      let lives = g.lives()
      const deadline = g.clock() + 40
      while (g.screen() === 'run' && g.clock() < deadline) {
        if (g.lives() !== lives) {
          const at = { lives: g.lives(), distance: g.distance(), position: g.position() }
          // The crash pose plays before the respawn. Sample it for a third of
          // a second of game time, which covers the top of the throw, and
          // read the drawn height rather than the rule's `height()`, which
          // is the deck's and does not move for a hit.
          const start = g.clock()
          let top = -Infinity
          while (g.screen() === 'run' && g.clock() - start < 0.35) {
            top = Math.max(top, g.motionSample().bob)
            await new Promise((r) => requestAnimationFrame(r))
          }
          // The pose skids first, so wait it out: the placement is where the
          // runner is put back — just past the hazard, not where it stopped.
          await window.__settleCrash(g, 1.5)
          // The get-up starts on the frame the placement lands, so the drawn
          // tilt is read here: a runner put back on the road is over their
          // knees for a moment, not standing as if nothing happened.
          hits.push({ ...at, position: g.position(), top, tilt: g.bodyTilt() })
          lives = g.lives()
          if (lives <= 1) break
        }
        await new Promise((r) => requestAnimationFrame(r))
      }
      return { hits, lives: g.lives(), screen: g.screen(), distance: g.distance() }
    })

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


  // ------------------------------------------------------ the saved best
  //
  // Seed a best a few metres out, so a normal run reaches it before the first
  // hurdle at 16 u. The band is the only cool-white thing on the opening
  // straight: the pit and fork lips are warm cream, the dashes amber and the
  // runner mint. The start blip is reset out before the crossing, so the sound
  // check is the best chime and not the button. Five metres keeps the band
  // close enough that the fog has not washed it toward the tunnel colour.

  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)
  await page.evaluate(() => {
    localStorage.setItem('tube_runner_save', JSON.stringify({ v: 2, d: { best: 5, runs: 1 } }))
  })
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)

  // Both readings are waiting in the page before the tap. Asked for after it, a
  // busy machine had run past the best before the first one was taken.
  const beforeBest = page.evaluate(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(r))
    while (window.__game.screen() !== 'run' || window.__game.distance() < 0.3) await frame()
    const { data, width, height } = window.__game.stage.readPixels()
    let white = 0
    let longest = 0
    for (let y = 0; y < Math.floor(height * 0.8); y++) {
      let row = 0
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        // Cool white, not the warm cream of a hazard band: the band is fogged
        // toward the tunnel's blue, so it is dimmer than its 0xf4fbff source.
        if (data[i] > 150 && data[i + 1] > 180 && data[i + 2] > 185 && data[i + 2] >= data[i + 1]) {
          row++
        }
      }
      white += row
      if (row > longest) longest = row
    }
    const reading = {
      best: window.__game.best(),
      runs: window.__game.runs(),
      distance: window.__game.distance(),
      passed: window.__game.passedBest(),
      label: document.querySelector('.tr-best')?.textContent ?? '',
      shown: !document.querySelector('.tr-best')?.hidden,
      white,
      longest,
      width,
      height,
    }
    // The start blip is over by half way there.
    while (window.__game.distance() < 2.5) await frame()
    window.__audio?.reset()
    return reading
  })
  const crossing = page.evaluate(async ({ at, floor }) => {
    const g = window.__game
    while (g.screen() !== 'run') await new Promise((r) => requestAnimationFrame(r))
    const deadline = g.clock() + 8
    while (g.screen() === 'run' && g.distance() < at && g.clock() < deadline) {
      await new Promise((r) => requestAnimationFrame(r))
    }
    let flash = false
    let score = false
    const flashDeadline = g.clock() + 1
    while (g.screen() === 'run' && (!flash || !score) && g.clock() < flashDeadline) {
      flash = document.querySelector('.tr-flash')?.classList.contains('on') ?? false
      score = document.querySelector('.tr-score')?.classList.contains('hit') ?? false
      if (!flash || !score) await new Promise((r) => requestAnimationFrame(r))
    }
    // The chime starts with the frame, but the peak-held probe settles a beat
    // later, and later still on a busy machine. A crash makes a sound of its
    // own, so the listen ends there.
    const lives = g.lives()
    for (let i = 0; i < 30 && g.lives() === lives && !(window.__audio?.peak() >= floor); i++)
      await new Promise((r) => setTimeout(r, 50))
    return {
      passed: g.passedBest(),
      distance: g.distance(),
      screen: g.screen(),
      flash,
      score,
      peak: window.__audio?.peak?.() ?? -1,
    }
  }, { at: 5, floor: AUDIBLE })
  await hand.tap(PAD, right.x, right.y)
  const savedBest = await beforeBest
  const crossedBest = await crossing

  check(
    'the saved best is shown beside the live distance',
    savedBest.best === 5 &&
      savedBest.runs === 1 &&
      savedBest.shown &&
      savedBest.label === 'best 5 m' &&
      !savedBest.passed &&
      savedBest.distance < 5,
    `"${savedBest.label}", ${savedBest.distance.toFixed(1)} u in, passed ${savedBest.passed}`,
  )
  check(
    'and a cool-white band is drawn across the deck at it',
    savedBest.white > 80 && savedBest.longest > 20,
    `${savedBest.white} band pixels, ${savedBest.longest} in the longest row, ` +
      `at ${savedBest.width}x${savedBest.height}`,
  )

  check(
    'crossing it sets the run flag and flashes the HUD',
    crossedBest.passed &&
      crossedBest.screen === 'run' &&
      crossedBest.flash &&
      crossedBest.score,
    `passed ${crossedBest.passed} at ${crossedBest.distance.toFixed(1)} u, ` +
      `screen ${crossedBest.screen}, flash ${crossedBest.flash}, score ${crossedBest.score}`,
  )
  check(
    'and the crossing makes a sound',
    crossedBest.peak >= AUDIBLE,
    `peak ${crossedBest.peak.toExponential(2)} against floor ${AUDIBLE}`,
  )

  // ---------------------------------------------- the saved best coin haul
  //
  // The haul is a record of its own, not the coins of the best-distance run,
  // and the title and the over panel are the only two places that show it.
  // Both saves below are seeded high enough that no run in this phase can
  // beat either number: what the panel must report is the save's haul, not
  // the coins the run happened to take. The second save is the migration — a
  // v2 save written before the field existed, which has to read as zero.

  const seedSave = async (save) => {
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('#stage canvas')
    await page.waitForTimeout(900)
    await page.evaluate((d) => {
      localStorage.setItem('tube_runner_save', JSON.stringify(d))
    }, save)
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('#stage canvas')
    await page.waitForTimeout(900)
    return page.evaluate(() => ({
      screen: window.__game.screen(),
      best: window.__game.best(),
      bestCoins: window.__game.bestCoins(),
      runs: window.__game.runs(),
      title: document.querySelector('.tr-panel-title')?.textContent ?? '',
      body: document.querySelector('.tr-panel-body')?.textContent ?? '',
    }))
  }

  const haulSave = await seedSave({ v: 2, d: { best: 200, bestCoins: 40, runs: 3 } })
  check(
    'the title shows the saved best coin haul beside the best distance',
    haulSave.screen === 'title' &&
      haulSave.best === 200 &&
      haulSave.bestCoins === 40 &&
      haulSave.title === 'Deck Runner' &&
      haulSave.body.includes('Best 200 m · best haul 40 coins.'),
    `best ${haulSave.best} m / haul ${haulSave.bestCoins}, "${haulSave.body}"`,
  )

  // The same save, played to a real end. The run takes coins before it is
  // over, and the panel still has to report the save's 40: a panel that
  // printed the run's total would be short of it.
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(350)
  const haulOver = await waitOver(page, 24)
  const haulRun = await page.evaluate(() => ({
    coins: window.__game.coins(),
    best: window.__game.best(),
    bestCoins: window.__game.bestCoins(),
    record: window.__game.lastRecord(),
  }))
  check(
    'and the over panel shows the saved haul beside the same distance',
    haulOver.screen === 'over' &&
      haulOver.body.includes('Best 200 m · best haul 40 coins.') &&
      !haulRun.record &&
      haulRun.best === 200 &&
      haulRun.bestCoins === 40 &&
      haulRun.coins > 0 &&
      haulRun.coins < 40,
    `"${haulOver.body}", the run took ${haulRun.coins} coins, ` +
      `best ${haulRun.best} m / haul ${haulRun.bestCoins}, record ${haulRun.record}`,
  )

  const legacySave = await seedSave({ v: 2, d: { best: 200, runs: 3 } })
  check(
    'a v2 save with no bestCoins reads as zero and says so on the title',
    legacySave.screen === 'title' &&
      legacySave.best === 200 &&
      legacySave.bestCoins === 0 &&
      Number.isFinite(legacySave.bestCoins) &&
      legacySave.body.includes('Best 200 m · best haul 0 coins.'),
    `best ${legacySave.best} m / haul ${legacySave.bestCoins}, "${legacySave.body}"`,
  )

  // ---------------------------------------------------- the tracks' records
  //
  // A record is only a best on the track it was set on, so the title and the
  // over panel show the selected track's record and nothing else (#189). Both
  // are seeded where no run here can reach them — the opening's 120 m and
  // 7-coin haul, the alternate's 300 and 40 — so every number on screen is the
  // save's and a new best cannot quietly stand in for it. A picker that shared
  // one record would read 120 while the alternate is selected, and 300 back on
  // the opening; the checks below are each other's control.
  //
  // The picker is driven by a thumb on the button, which is also what puts it
  // on the phone's screen: a box that overflows the viewport or sits under
  // another control still has a size and a position, so the buttons are read
  // by `elementFromPoint` as well as by their rects.

  const records = await seedSave({
    v: 3,
    d: {
      tracks: {
        opening: { best: 120, bestCoins: 7, runs: 2 },
        alt: { best: 300, bestCoins: 40, runs: 1 },
      },
    },
  })
  check(
    "the title shows the opening track's record, not the alternate's",
    records.screen === 'title' &&
      records.best === 120 &&
      records.bestCoins === 7 &&
      records.runs === 2 &&
      records.body.includes('Best 120 m · best haul 7 coins.') &&
      !records.body.includes('Best 300 m'),
    `best ${records.best} m / haul ${records.bestCoins}, runs ${records.runs}, ` +
      `"${records.body}"`,
  )

  /** What the picker looks like where a thumb meets it. */
  const pickerState = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.tr-track')].map((button) => {
        const r = button.getBoundingClientRect()
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return {
          label: button.textContent ?? '',
          pressed: button.getAttribute('aria-pressed') === 'true',
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
          onScreen:
            r.width > 0 &&
            r.height > 0 &&
            r.left >= 0 &&
            r.top >= 0 &&
            r.right <= window.innerWidth &&
            r.bottom <= window.innerHeight,
          hit: at === button || button.contains(at),
          viewport: `${window.innerWidth}x${window.innerHeight}`,
        }
      }),
    )

  const picker = await pickerState()
  check(
    'the title offers both tracks and marks the opening as the selected one',
    picker.length === 2 &&
      picker[0]?.label === 'Opening' &&
      picker[0]?.pressed === true &&
      picker[1]?.label === 'Alternate' &&
      picker[1]?.pressed === false,
    picker.map((b) => `${b.label}${b.pressed ? ' (selected)' : ''}`).join(', '),
  )
  check(
    'and both buttons are inside the phone screen, whole and uncovered',
    picker.length === 2 && picker.every((b) => b.onScreen && b.hit),
    picker
      .map(
        (b) =>
          `${b.label} ${Math.round(b.left)}..${Math.round(b.right)} x ` +
          `${Math.round(b.top)}..${Math.round(b.bottom)} in ${b.viewport}` +
          `${b.hit ? '' : ', covered'}`,
      )
      .join('; '),
  )

  const alternate = picker[1]
  if (!alternate) throw new Error('the title has no alternate button to tap')
  await hand.tap(
    PAD,
    (alternate.left + alternate.right) / 2,
    (alternate.top + alternate.bottom) / 2,
  )
  await page.waitForTimeout(200)

  const alternateTitle = await page.evaluate(() => ({
    screen: window.__game.screen(),
    track: window.__game.track(),
    best: window.__game.best(),
    bestCoins: window.__game.bestCoins(),
    runs: window.__game.runs(),
    body: document.querySelector('.tr-panel-body')?.textContent ?? '',
    buttons: [...document.querySelectorAll('.tr-track')].map((b) => ({
      label: b.textContent ?? '',
      pressed: b.getAttribute('aria-pressed') === 'true',
    })),
    search: window.location.search,
  }))
  check(
    "tapping Alternate on the title switches to the alternate's record",
    alternateTitle.screen === 'title' &&
      alternateTitle.track === 'alt' &&
      alternateTitle.best === 300 &&
      alternateTitle.bestCoins === 40 &&
      alternateTitle.runs === 1 &&
      alternateTitle.body.includes('Best 300 m · best haul 40 coins.') &&
      !alternateTitle.body.includes('Best 120 m') &&
      alternateTitle.buttons.find((b) => b.label === 'Alternate')?.pressed === true &&
      alternateTitle.buttons.find((b) => b.label === 'Opening')?.pressed === false &&
      alternateTitle.search.includes('track=alt'),
    `track ${alternateTitle.track}, best ${alternateTitle.best} m / ` +
      `haul ${alternateTitle.bestCoins}, runs ${alternateTitle.runs}, ` +
      `"${alternateTitle.body}", url "${alternateTitle.search}"`,
  )

  // A run on the alternate, left to end on its own: nothing is answered, so
  // the three lives go at the first demands and the panel comes up well short
  // of 300. It must still report 300 and 40 — the alternate's record — and the
  // opening's 120 must be nowhere on it.
  await hand.tap(PAD, right.x, right.y)
  const alternateOver = await waitOver(page, 30)
  const alternateRun = await page.evaluate(() => ({
    screen: window.__game.screen(),
    track: window.__game.track(),
    distance: window.__game.distance(),
    best: window.__game.best(),
    bestCoins: window.__game.bestCoins(),
    runs: window.__game.runs(),
    record: window.__game.lastRecord(),
  }))
  check(
    "the over panel shows the alternate's record, not the opening's",
    alternateOver.screen === 'over' &&
      alternateRun.screen === 'over' &&
      alternateRun.track === 'alt' &&
      alternateRun.best === 300 &&
      alternateRun.bestCoins === 40 &&
      alternateRun.runs === 2 &&
      !alternateRun.record &&
      alternateRun.distance < 300 &&
      alternateOver.body.includes('Best 300 m · best haul 40 coins.') &&
      !alternateOver.body.includes('Best 120 m'),
    `ran ${alternateRun.distance.toFixed(1)} m on ${alternateRun.track}, ` +
      `${alternateRun.runs} runs, best ${alternateRun.best} m / ` +
      `haul ${alternateRun.bestCoins}, record ${alternateRun.record}, ` +
      `"${alternateOver.body}"`,
  )

  // The picker is offered on the over panel too, and a switch there returns to
  // the title. The opening's 120 and 7 must be back, and its run count must
  // still be 2: the alternate's run was recorded against the alternate, not
  // against whichever record the panel happened to be showing.
  const backToOpening = await page.evaluate(() => {
    const button = [...document.querySelectorAll('.tr-track')].find(
      (b) => b.textContent === 'Opening',
    )
    if (!button) return null
    const r = button.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })
  if (!backToOpening) throw new Error('the over panel has no Opening button to tap')
  await hand.tap(PAD, backToOpening.x, backToOpening.y)
  await page.waitForTimeout(200)
  const openingAgain = await page.evaluate(() => ({
    screen: window.__game.screen(),
    track: window.__game.track(),
    best: window.__game.best(),
    bestCoins: window.__game.bestCoins(),
    runs: window.__game.runs(),
    body: document.querySelector('.tr-panel-body')?.textContent ?? '',
  }))
  check(
    "and switching back shows the opening's record, which the run left alone",
    openingAgain.screen === 'title' &&
      openingAgain.track === 'opening' &&
      openingAgain.best === 120 &&
      openingAgain.bestCoins === 7 &&
      openingAgain.runs === 2 &&
      openingAgain.body.includes('Best 120 m · best haul 7 coins.') &&
      !openingAgain.body.includes('Best 300 m'),
    `track ${openingAgain.track}, best ${openingAgain.best} m / ` +
      `haul ${openingAgain.bestCoins}, runs ${openingAgain.runs}, ` +
      `"${openingAgain.body}"`,
  )

  // --------------------------------------------------------- the jump
  //
  // A fresh run again: this one is allowed to reach the hurdles, and to end.

  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(400)

  const openingObstacles = await page.evaluate(
    async (path) => {
      const m = await import(path)
      return [0, 1, 2].map((i) => m.obstacleAt(i))
    },
    '/games/tube-runner/course.ts',
  )
  const firstHurdle = openingObstacles[0].s
  const secondHurdle = openingObstacles[1].s
  // The first arch, at 86 u: the third demand a run that misses both hurdles
  // meets, and where that run ends once its lives are gone.
  const firstArch = openingObstacles[2].s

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

  // A missed hurdle does not end the run. A crash costs a life and the runner
  // is back on the deck just past the demand that took it, so a run that
  // answers nothing loses the 16 u hurdle, then the 50 u one, and ends at the
  // 86 u arch it did not slide — the third demand it missed. The first bend in
  // between (a left 30 at 30 u) is passed in the middle lane, which the gate
  // leaves open.
  await freshRun()
  const twoMisses = await lastLifePastTwoHurdles()
  check(
    'a missed hurdle costs one of three lives, and the run goes on just past it',
    twoMisses.hits.length === 2 &&
      twoMisses.hits[0].lives === 2 &&
      Math.abs(twoMisses.hits[0].distance - firstHurdle) < 2.5 &&
      twoMisses.hits[0].position > firstHurdle &&
      twoMisses.hits[0].position < firstHurdle + 2.5 &&
      twoMisses.hits[1].lives === 1 &&
      Math.abs(twoMisses.hits[1].distance - secondHurdle) < 2.5 &&
      twoMisses.hits[1].position > secondHurdle &&
      twoMisses.hits[1].position < secondHurdle + 2.5 &&
      twoMisses.screen === 'run',
    twoMisses.hits
      .map(
        (hit) =>
          `${hit.lives} lives at ${hit.distance.toFixed(1)} u, ` +
          `on from ${hit.position.toFixed(1)} u`,
      )
      .join('; ') || 'no life was lost',
  )
  // The pose is what says a life was taken, and it plays on the spot: the
  // body is off the deck before the get-up puts it back. A crash with no pose
  // leaves the drawn height at the run's own 0.04 u, and this is red.
  check(
    'a crash throws the runner off the deck before it gets up',
    twoMisses.hits.length === 2 && twoMisses.hits.every((hit) => hit.top > 0.2),
    twoMisses.hits.map((hit) => `${hit.top.toFixed(2)} u up`).join('; ') || 'no life was lost',
  )
  check(
    'and the runner gets up from the deck instead of standing there',
    twoMisses.hits.length === 2 && twoMisses.hits.every((hit) => hit.tilt > 0.3),
    twoMisses.hits.map((hit) => `${hit.tilt.toFixed(2)} rad at the get-up`).join('; ') ||
      'no life was lost',
  )
  const crashed = await waitOver(page, 25)
  // The score is the ground the run actually covered. A crash placement is not
  // run, so with two of them behind it the score sits a few units short of the
  // demand it ended at; six still names that demand, which is 30 u from its
  // neighbour. Positions, not the score, are what the placement checks read.
  check(
    'the run carries on past both hurdles and ends at the arch it did not slide',
    crashed.screen === 'over' && Math.abs(crashed.distance - firstArch) < 6,
    `screen=${crashed.screen} at ${crashed.distance.toFixed(1)} u, ` +
      `first arch ${firstArch}`,
  )
  check(
    'and the over panel says what happened',
    crashed.title === 'Clipped an arch' &&
      crashed.body.includes(`${Math.floor(crashed.distance)} m`),
    `"${crashed.title}" / "${crashed.body}"`,
  )

  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(400)
  const retried = await state(page)
  check(
    'and pressing again starts a fresh run',
    retried.screen === 'run' && retried.distance < 8,
    `screen=${retried.screen}, ${retried.distance.toFixed(1)} u after ${crashed.distance.toFixed(1)} u`,
  )

  // Three lives. The run above is fresh at the start and nothing jumps the
  // first hurdle, so the hurdle takes one life and the run goes on. The over
  // panel waits for the third; the checks on either side of this one are the
  // run that did end.
  //
  // The life that goes is the only mid-run sight of a cause, so the notice is
  // read as it arrives and again as it leaves. It is held for a couple of
  // seconds of wall time while the road runs on, and the next hurdle at 50 u
  // is far enough away that the hold ends first, so the wait is for it to
  // clear on its own. `screen === 'run'` at the moment it clears is what tells
  // a brief notice from the over panel clearing it.
  const firstLife = await page.evaluate(async () => {
    const g = window.__game
    const before = g.lives()
    const notice = () => document.querySelector('.tr-loss')
    const readNotice = () => ({
      shown: notice()?.classList.contains('on') ?? false,
      title: document.querySelector('.tr-loss-title')?.textContent ?? '',
      hint: document.querySelector('.tr-loss-hint')?.textContent ?? '',
      hintShown: document.querySelector('.tr-loss-hint')?.hidden === false,
    })
    const deadline = g.clock() + 12
    while (g.lives() === before && g.clock() < deadline) {
      await new Promise((r) => requestAnimationFrame(r))
    }
    const noticeAtLoss = readNotice()
    // Read with the notice: the wait below outlasts the second death at the
    // same hurdle, so `g.lives()` at the end of it is not the first loss.
    const afterLoss = g.lives()
    let cleared = null
    let off = 0
    const wallDeadline = performance.now() + 6000
    while (g.screen() === 'run' && performance.now() < wallDeadline) {
      off = readNotice().shown ? 0 : off + 1
      // Three frames off, not one: a second death inside the hold fades the
      // same notice back in.
      if (off >= 3) {
        cleared = { screen: g.screen(), lives: g.lives() }
        break
      }
      await new Promise((r) => requestAnimationFrame(r))
    }
    return {
      before,
      after: afterLoss,
      livesAtClear: g.lives(),
      screen: g.screen(),
      distance: g.distance(),
      noticeAtLoss,
      cleared,
    }
  })
  // The words are the HUD's own cause table, the one the over panel draws
  // from. No run can end at this first hurdle now — there is no second demand
  // before it to take the other lives — so the notice is where they are seen,
  // and a copy written in the check would pass on drift the table would not.
  check(
    'and the lost life says what took it, then leaves while the run goes on',
    firstLife.after === 2 &&
      firstLife.noticeAtLoss.shown &&
      firstLife.noticeAtLoss.title === 'Hit a hurdle' &&
      !firstLife.noticeAtLoss.hintShown &&
      firstLife.cleared?.screen === 'run',
    `"${firstLife.noticeAtLoss.title}" (${firstLife.noticeAtLoss.shown ? 'shown' : 'not shown'}, ` +
      `hint ${firstLife.noticeAtLoss.hintShown ? `"${firstLife.noticeAtLoss.hint}"` : 'none'}) ` +
      `against the cause table's "Hit a hurdle", ` +
      `${firstLife.cleared ? `cleared with the run at ${firstLife.cleared.screen}` : 'never cleared'}`,
  )

  // ------------------------------------------------------------- the coins
  //
  // Coins hang in the clear window after a demand, in the middle lane only and
  // at most three to a run. The opening run meets two runs before the second
  // hurdle — three coins at 18.8-21.2 u and three at 35.2-37.6 u — and the
  // runner is already in the middle for the first bend's gate on the way. The
  // second hurdle at 50 u is then left unjumped, so it takes the first life
  // and the run goes on just past it; the arch at 86 u takes the second, and
  // the barrel at 127 u the third, which is where the panel comes up. The pill
  // has to count 0, 3 and 6 as those coins land; the count has to be the same
  // either side of both crashes, because a crash is not a reset and the step
  // it skipped was never run; and the over panel has to report the run's final
  // total, not the count a crash interrupted. Bounds and controls are in
  // `coin_test.ts`.
  //
  // Each reading is staged so it can fail: a pill that hardcodes its text
  // never reaches 3 or 6, a crash that zeroed `coins` drops the first and
  // second readings, and an over panel that reports the interrupted count
  // fails because the run takes more coins after the first crash. The 6 is
  // written down, not merely compared with the game, so a run that collected
  // nothing cannot pass by agreeing with itself.

  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(300)

  const coinRun = await page.evaluate(async (plan) => {
    const g = window.__game
    const pill = () => {
      const box = document.querySelector('.tr-coins')
      const rect = box?.getBoundingClientRect()
      return {
        count: document.querySelector('.tr-coin-count')?.textContent ?? '',
        label: box?.getAttribute('aria-label') ?? '',
        hidden: box?.hidden ?? true,
        width: rect?.width ?? 0,
        height: rect?.height ?? 0,
      }
    }
    // The HUD refreshes on a 120 ms timer, so a milestone is read a beat after
    // the game reaches it. The next coin is at least 14 u away at both reads,
    // so the run cannot take another one in that beat.
    const settle = () => new Promise((r) => setTimeout(r, 300))
    // A life goes on the hit; the placement waits for the crash pose. The
    // position is read once the runner has moved again, which is the placement
    // itself: just past the hazard.
    const settleRespawn = async () => {
      await window.__settleCrash(g, 1.5)
      return g.position()
    }
    const start = { screen: g.screen(), coins: g.coins(), pill: pill() }
    let jumped = false
    let at3 = null
    let at6 = null
    let first = null
    let second = null
    let over = null
    let lives = g.lives()
    const deadline = g.clock() + 120
    while (g.clock() < deadline) {
      if (g.screen() === 'over') {
        over = {
          coins: g.coins(),
          distance: g.distance(),
          body: document.querySelector('.tr-panel-body')?.textContent ?? '',
          pill: pill(),
        }
        break
      }
      if (g.screen() !== 'run') break
      if (!jumped && g.position() >= plan.hurdle - 2.2) {
        g.jump()
        jumped = true
      }
      if (!at3 && g.coins() >= 3) {
        await settle()
        at3 = { coins: g.coins(), position: g.position(), pill: pill() }
      }
      if (!at6 && g.coins() >= 6) {
        await settle()
        at6 = { coins: g.coins(), position: g.position(), pill: pill() }
      }
      const now = g.lives()
      if (lives === 3 && now === 2) {
        first = { coins: g.coins(), position: await settleRespawn(), pill: pill() }
      }
      if (lives === 2 && now === 1) {
        second = { coins: g.coins(), position: await settleRespawn(), pill: pill() }
      }
      lives = now
      await new Promise((r) => requestAnimationFrame(r))
    }
    return { start, jumped, at3, at6, first, second, over, screen: g.screen() }
  }, { hurdle: firstHurdle })

  check(
    'the coin pill is shown with the run, counting from zero',
    coinRun.start.screen === 'run' &&
      coinRun.start.coins === 0 &&
      coinRun.start.pill.count === '0' &&
      coinRun.start.pill.label === '0 coins' &&
      !coinRun.start.pill.hidden &&
      coinRun.start.pill.width > 0 &&
      coinRun.start.pill.height > 0,
    `"${coinRun.start.pill.count}" / "${coinRun.start.pill.label}", ` +
      `${coinRun.start.pill.width.toFixed(0)}x${coinRun.start.pill.height.toFixed(0)} px, ` +
      `hidden ${coinRun.start.pill.hidden}`,
  )
  check(
    'the pill counts the coins the run has taken, and keeps up',
    coinRun.at3 !== null &&
      coinRun.at6 !== null &&
      coinRun.at3.coins === 3 &&
      coinRun.at3.pill.count === '3' &&
      coinRun.at3.pill.label === '3 coins' &&
      coinRun.at6.coins === 6 &&
      coinRun.at6.pill.count === '6' &&
      coinRun.at6.pill.label === '6 coins',
    `${coinRun.at3?.pill.count} at ${coinRun.at3?.coins} coins ` +
      `(${coinRun.at3?.position.toFixed(1)} u), ` +
      `${coinRun.at6?.pill.count} at ${coinRun.at6?.coins} coins ` +
      `(${coinRun.at6?.position.toFixed(1)} u)`,
  )
  check(
    'a crash puts the runner back on the road just past the hurdle, with the coins already taken',
    coinRun.first !== null &&
      coinRun.first.position > secondHurdle &&
      coinRun.first.position < secondHurdle + 2.5 &&
      coinRun.first.coins === 6,
    coinRun.first
      ? `${coinRun.first.position.toFixed(2)} u against the hurdle at ${secondHurdle} u, ` +
        `${coinRun.first.coins} coins`
      : 'no crash at the second hurdle was seen',
  )
  check(
    'and the next crash leaves it running past the arch with the count intact',
    coinRun.second !== null &&
      coinRun.second.position > firstArch &&
      coinRun.second.position < firstArch + 2.5 &&
      coinRun.second.coins > (coinRun.first?.coins ?? 0) &&
      coinRun.second.pill.count === String(coinRun.second.coins),
    coinRun.second
      ? `${coinRun.second.position.toFixed(2)} u past the arch at ${firstArch} u, ` +
        `${coinRun.second.coins} coins, pill "${coinRun.second.pill.count}"`
      : 'no crash at the arch was seen',
  )
  check(
    'the over panel says how many coins the run took',
    coinRun.over !== null &&
      coinRun.second !== null &&
      coinRun.over.body.includes(`ran ${Math.floor(coinRun.over.distance)} m`) &&
      coinRun.over.body.includes(
        `and took ${coinRun.over.coins} ${coinRun.over.coins === 1 ? 'coin' : 'coins'}.`,
      ) &&
      coinRun.over.coins > (coinRun.second?.coins ?? 0) &&
      coinRun.over.pill.hidden,
    coinRun.over
      ? `"${coinRun.over.body}", ${coinRun.over.coins} coins at ` +
        `${coinRun.over.distance.toFixed(1)} u, pill hidden ${coinRun.over.pill.hidden}`
      : 'the run did not end',
  )

  // ------------------------------------------------------ the coin's sound
  //
  // The checks above read the count; not one of them listens. A `playCoin`
  // wired to nothing, a note at a gain of zero, or a pickup reachable past the
  // mute would pass every one of them — the blind spot #144 found in Cart &
  // Crate, where effects that had never made a sound kept a whole suite green.
  //
  // The first coin run follows the first hurdle, and the deck makes no sound
  // between the jump's note and the coins: that gap is where the listen
  // starts, and the silence read in it is what makes "on its own" a claim
  // rather than a hope. A second fresh run takes the same three coins under
  // mute, as the control. They cannot share a run: the coin runs are 14 u
  // apart with a bend between, so setting up for one can arrive at the next.
  const firstCoins = await page.evaluate(async (path) => {
    const m = await import(path)
    const run = m.coinRunAt(0)
    return { start: run.coins[0]?.s ?? null, count: run.coins.length }
  }, '/games/tube-runner/course.ts')

  /**
   * Runs the page on until the run has taken `target` coins, jumping the first
   * hurdle when asked. Timed against the game's own `position()` in a rAF loop,
   * like `jumpAt`: a CDP round trip per hurdle is most of the opening speed.
   */
  const runToCoins = (target, hurdle = null) =>
    page.evaluate(
      async ({ at, jumpAt: hurdleAt }) => {
        const g = window.__game
        let jumped = false
        const deadline = g.clock() + 20
        while (g.screen() === 'run' && g.coins() < at && g.clock() < deadline) {
          if (!jumped && hurdleAt !== null && g.position() >= hurdleAt - 2.2) {
            g.jump()
            jumped = true
          }
          await new Promise((r) => requestAnimationFrame(r))
        }
        return { coins: g.coins(), screen: g.screen(), position: g.position(), lives: g.lives() }
      },
      { at: target, jumpAt: hurdle },
    )

  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)
  await hand.tap(PAD, right.x, right.y)
  // The press's own start blip, then listen to the run's soundtrack before
  // silencing music so the coin pickup below is still heard alone.
  await page.waitForTimeout(350)
  await resetAudio(page)
  // Two seconds at most: the first hurdle is about that far off.
  const runMusic = await heard(page, 2000)
  check(
    'a run plays background music',
    !runMusic.missing && runMusic.peak >= AUDIBLE,
    runMusic.missing
      ? 'window.__audio is absent'
      : `peak ${runMusic.peak.toFixed(4)} against floor ${AUDIBLE}`,
  )
  await page.evaluate(() => window.__sound.silence())

  // From past the jump's note (100 ms, from take-off) to short of the first
  // coin. The page listens by itself: asked call by call, a busy machine had
  // run on to the coins before the answer came.
  const listened = page.evaluate(
    async ({ from, to }) => {
      const g = window.__game
      const reach = async (s) => {
        const deadline = g.clock() + 6
        while (g.screen() === 'run' && g.position() < s && g.clock() < deadline)
          await new Promise((r) => requestAnimationFrame(r))
      }
      await reach(from)
      window.__audio?.reset()
      await reach(to)
      return { peak: window.__audio?.peak() ?? -1, coins: g.coins(), position: g.position(), screen: g.screen() }
    },
    { from: firstHurdle - 1, to: firstCoins.start - 1.2 },
  )
  const audibleJump = await jumpAt(page, firstHurdle - 2.2)
  const before = await listened
  check(
    'with music silenced, the deck between the jump and the coins is silent, so the listen is the coins alone',
    audibleJump.ok &&
      before.screen === 'run' &&
      before.peak >= 0 &&
      before.peak < AUDIBLE &&
      before.coins === 0 &&
      before.position < firstCoins.start,
    `jump ${audibleJump.ok ? 'cleared' : 'missed'}, peak ` +
      `${before.peak.toExponential(2)} at ${before.position.toFixed(1)} u with ` +
      `${before.coins} coins, first coin ${firstCoins.start}, floor ${AUDIBLE}`,
  )

  const taken = await runToCoins(firstCoins.count)
  // The coins are 1.2 u apart — about 160 ms at the opening speed — and each
  // tone is 45 ms, so the last one is over before this reading.
  await page.waitForTimeout(250)
  const alone = await heard(page, 1000)
  const livesAfter = await page.evaluate(() => window.__game.lives())
  check(
    'the coin pickup is audible on its own',
    !alone.missing &&
      alone.peak >= AUDIBLE &&
      firstCoins.count === 3 &&
      taken.coins === 3 &&
      taken.coins > before.coins &&
      taken.screen === 'run' &&
      // A crash in the window would be a different sound at this peak.
      livesAfter === 3,
    alone.missing
      ? 'window.__audio is absent'
      : `peak ${alone.peak.toFixed(4)} at ${taken.coins} coins ` +
        `(${taken.position.toFixed(1)} u), ${livesAfter} lives left, ` +
        `nothing else playing, floor ${AUDIBLE}`,
  )

  // The same three coins, muted from the title, so neither the start blip nor
  // the jump can be mistaken for the pickup.
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)
  await page.evaluate(() => document.querySelector('.tr-sound').click())

  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(400)
  await resetAudio(page)
  const muted = await runToCoins(3, firstHurdle)
  // The same beat the audible run gets.
  await page.waitForTimeout(250)
  const coinQuiet = await audioPeak(page)
  check(
    'a coin pickup while muted makes no sound',
    !coinQuiet.missing &&
      coinQuiet.peak < AUDIBLE &&
      muted.coins === 3 &&
      muted.screen === 'run',
    coinQuiet.missing
      ? 'window.__audio is absent — the probe did not install'
      : `peak ${coinQuiet.peak.toExponential(2)} against floor ${AUDIBLE}, ` +
        `${muted.coins} coins taken by ${muted.position.toFixed(1)} u`,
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

  await freshRun()
  // One missed hurdle, then the outside lane: the gate is the second demand,
  // so it costs the second life. The gate cannot end a run now — the only
  // demand before it is the 16 u hurdle — so its words are read from the brief
  // loss notice, which draws them from the same cause table as the panel.
  const gateMiss = await page.evaluate(async () => {
    const g = window.__game
    const before = g.lives()
    const deadline = g.clock() + 15
    while (g.screen() === 'run' && g.lives() === before && g.clock() < deadline) {
      await new Promise((r) => requestAnimationFrame(r))
    }
    // The pose plays on the spot; the placement comes after it. The placement
    // is a fresh player built from the lane the crash happened in, so a lane
    // request inside the pose would be dropped: ask after this read.
    // The pose skids first; the placement is the change of place after it.
    await window.__settleCrash(g, 3)
    return { lives: g.lives(), position: g.position(), screen: g.screen() }
  })
  const outsideLane = await moveAt(page, firstBend.start, 1, 6)
  const gateHit = await page.evaluate(async () => {
    const g = window.__game
    const before = g.lives()
    const deadline = g.clock() + 12
    while (g.screen() === 'run' && g.lives() === before && g.clock() < deadline) {
      await new Promise((r) => requestAnimationFrame(r))
    }
    // Read with the loss: the hold is wall time and only a couple of seconds.
    const notice = document.querySelector('.tr-loss-title')?.textContent ?? ''
    const lane = g.lane()
    const crashAt = g.position()
    // The pose plays on the spot and skids; the placement lands just past the
    // gate, on the frame the get-up begins from.
    const { placed: placedAt } = await window.__settleCrash(g, 3)
    const placed = { position: placedAt, tilt: g.bodyTilt() }
    const after = g.clock() + 1.5
    while (g.screen() === 'run' && g.clock() < after) {
      await new Promise((r) => requestAnimationFrame(r))
    }
    return { lives: g.lives(), notice, lane, crashAt, placed, ran: g.position(), screen: g.screen() }
  })
  check(
    'and the same run in the outside lane hits the gate',
    gateMiss.lives === 2 &&
      gateMiss.screen === 'run' &&
      outsideLane.ok &&
      gateHit.lives === 1 &&
      gateHit.lane === 1 &&
      gateHit.notice === 'Clipped a gate',
    `${gateMiss.lives} lives after the hurdle, lane ${gateHit.lane}, ` +
      `${gateHit.lives} lives after the gate, "${gateHit.notice}", ` +
      `outside lane ${firstBend.outside}`,
  )
  check(
    'and the gate costs a life, not the run: the runner is put back just past it',
    gateHit.screen === 'run' &&
      gateHit.placed.position > firstBend.start + 3 &&
      gateHit.placed.position < firstBend.start + 6 &&
      gateHit.placed.tilt > 0.3 &&
      gateHit.ran > gateHit.placed.position + 0.5,
    `screen=${gateHit.screen} at ${gateHit.crashAt.toFixed(1)} u, ` +
      `on from ${gateHit.placed.position.toFixed(1)} u at ${gateHit.placed.tilt.toFixed(2)} rad, ` +
      `gate ${firstBend.start}-${firstBend.start + 3}, on to ${gateHit.ran.toFixed(1)} u`,
  )

  // ------------------------------------------------------------- the arches
  //
  // The first arch is at 86 u, after both hurdles: the run jumps them, then
  // swipes down. The swipe starts 5.5 u out: the game reads it on release,
  // and this container's CDP round trip costs about 2-3 u at this speed, so
  // the release lands inside the 0.1 s duck and the window (about 0.27 s at
  // 10 u/s) rather than before it. The same run without the swipe is the
  // control.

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

  await freshRun()
  const archMisses = await lastLifePastTwoHurdles()
  const archHit = await waitOver(page, 25)
  check(
    'and the same arch without a slide ends the run',
    archMisses.lives === 1 &&
      archMisses.screen === 'run' &&
      archHit.screen === 'over' &&
      Math.abs(archHit.distance - firstArch) < 6 &&
      archHit.title === 'Clipped an arch',
    `screen=${archHit.screen} at ${archHit.distance.toFixed(1)} u, arch ${firstArch}, ` +
      `"${archHit.title}"`,
  )

  // ------------------------------------------------------ barrels and pits
  //
  // The first barrel is at 127, in the middle lane, and the gate 14.4 u after
  // it walls the right lane: moving left answers both. The control stays in
  // the middle and must hit the barrel. The run that moves left goes on to the
  // first pit at 169.9, the next period's opening slot, and — without a jump —
  // must fall in it. Their bounds and controls are in `course_test.ts` and
  // `jump_test.ts`.
  const hazards = await page.evaluate(
    async (path) => {
      const m = await import(path)
      return { barrel: m.obstacleAt(3), pit: m.obstacleAt(4) }
    },
    '/games/tube-runner/course.ts',
  )
  const firstBarrel = hazards.barrel
  const firstPit = hazards.pit

  // The arch control's over panel is up; this run starts from it. Both
  // hurdles are left unjumped, so they cost two lives and the barrel is the
  // third miss, which is where the panel comes up.
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(350)
  const barrelMisses = await lastLifePastTwoHurdles()
  const barrelSlide = await slideBefore(page, firstArch)
  const barrelHit = await waitOver(page, 25)
  check(
    'staying in the middle ends the run at the first barrel',
    barrelMisses.lives === 1 &&
      barrelMisses.screen === 'run' &&
      barrelSlide.ok &&
      barrelHit.screen === 'over' &&
      Math.abs(barrelHit.distance - firstBarrel.s) < 6 &&
      barrelHit.title === 'Hit a barrel',
    `${barrelSlide.ok ? 'cleared the arch' : 'missed the arch'}, ` +
      `screen=${barrelHit.screen} at ${barrelHit.distance.toFixed(1)} u, ` +
      `barrel ${firstBarrel.s}, "${barrelHit.title}"`,
  )

  // The same run, but leaving the middle before the barrel. The gate at 141.4
  // walls the right lane, so the left lane is the one that answers both.
  await freshRun()
  const passMisses = await lastLifePastTwoHurdles()
  const passSlide = await slideBefore(page, firstArch)
  await moveAt(page, firstBarrel.s, -1)
  const passBarrel = await waitPast(page, firstBarrel.s + 3, 5)
  check(
    'moving left before the barrel clears it and the gate after it',
    passMisses.lives === 1 &&
      passMisses.screen === 'run' &&
      passSlide.ok &&
      passBarrel.screen === 'run' &&
      passBarrel.lane === -1 &&
      passBarrel.position > firstBarrel.s + 2,
    `lane ${passBarrel.lane}, screen=${passBarrel.screen} at ` +
      `${passBarrel.position.toFixed(1)} u (score ${passBarrel.distance.toFixed(1)}), ` +
      `barrel ${firstBarrel.s}`,
  )
  const pitHit = await waitOverAfterFall(page, 25)
  check(
    'and the same run falls in the pit it does not jump',
    pitHit.screen === 'over' &&
      Math.abs(pitHit.distance - firstPit.s) < 6 &&
      pitHit.title === 'Fell in a pit',
    `screen=${pitHit.screen} at ${pitHit.distance.toFixed(1)} u, pit ${firstPit.s}, ` +
      `"${pitHit.title}"`,
  )
  check(
    'and falling in the pit takes the runner below the deck before the panel',
    pitHit.bottom < -0.15,
    Number.isFinite(pitHit.bottom)
      ? `${pitHit.bottom.toFixed(2)} u below the deck`
      : 'the run ended without a fall pose',
  )
  check(
    'and the panel shows the distance with the best beside it',
    pitHit.body.includes(`${Math.floor(pitHit.distance)} m`) && /Best|new best/.test(pitHit.body),
    `"${pitHit.body}"`,
  )

  // A pit that is not the last life is a climb out, not an end. This run
  // answers the two hurdles, the arch and the barrel, so it reaches the pit
  // with all three lives and falls in it with two left.
  await freshRun()
  const climbJump1 = await jumpAt(page, firstHurdle - 2.2)
  const climbJump2 = await jumpAt(page, secondHurdle - 2.2)
  const climbSlide = await slideBefore(page, firstArch)
  await moveAt(page, firstBarrel.s, -1)
  const pitClimb = await waitClimbOut(page, 25)
  check(
    'a fall that is not the last life is climbed out of, not ended',
    climbJump1.ok &&
      climbJump2.ok &&
      climbSlide.ok &&
      pitClimb.lost.lives === 2 &&
      pitClimb.lost.screen === 'run' &&
      Math.abs(pitClimb.lost.position - firstPit.s) < 2 &&
      pitClimb.bottom < -0.15 &&
      pitClimb.getUp.bob < -0.5 &&
      pitClimb.getUp.tilt > 0.3,
    `${pitClimb.lost.lives} lives at ${pitClimb.lost.position.toFixed(1)} u, ` +
      `down ${pitClimb.bottom.toFixed(2)} u, up from ${pitClimb.getUp.bob.toFixed(2)} u ` +
      `at ${pitClimb.getUp.tilt.toFixed(2)} rad, pit ${firstPit.s}`,
  )
  check(
    'and the climb ends standing on the deck, with the run going on',
    pitClimb.after.bob > -0.05 &&
      pitClimb.after.tilt < 0.02 &&
      pitClimb.after.screen === 'run' &&
      pitClimb.screen === 'run' &&
      pitClimb.ran > pitClimb.after.position + 0.5,
    `on the deck at ${pitClimb.after.bob.toFixed(2)} u, ${pitClimb.after.tilt.toFixed(2)} rad, ` +
      `on from ${pitClimb.after.position.toFixed(1)} to ${pitClimb.ran.toFixed(1)} u`,
  )
  const handOff = Math.hypot(
    pitClimb.getUp.drawn.x - pitClimb.lastDrawn.x,
    pitClimb.getUp.drawn.y - pitClimb.lastDrawn.y,
    pitClimb.getUp.drawn.z - pitClimb.lastDrawn.z,
  )
  check(
    "and the climb begins at the fall's last drawn frame, not at a cut",
    handOff < 0.5,
    `${handOff.toFixed(2)} u from the last frame of the fall`,
  )

  // The pit is a jump: the cap run below takes it. A fresh run for the cap.
  await freshRun()

  // ------------------------------------------------------ the cap, 14 u/s
  //
  // The ramp ends at 192 u, and the next hurdle is the first at or after it.
  // Every hurdle on the way is jumped, so the run arrives at the cap alive
  // and the window is measured against the fastest the course gets. Every
  // gate in between is taken in the middle lane, and the first fork — the
  // second period's first bend, at 184 u — on its open outside branch.

  const plan = await page.evaluate(async (path) => {
    const m = await import(path)
    const events = []
    for (let i = 0; m.obstacleAt(i).s < 320; i++) {
      const o = m.obstacleAt(i)
      const verb =
        o.kind === 'hurdle' || o.kind === 'pit' ? 'jump' : o.kind === 'arch' ? 'slide' : 'barrel'
      events.push({ s: o.s, verb, lane: o.lane, kind: o.kind })
    }
    for (let cycle = 0; cycle <= 2; cycle++) {
      for (const bend of m.BENDS) {
        const s = bend.start + cycle * m.PERIOD
        // A hair inside the bend: the exact boundary can land on the straight
        // by floating point, which is `chunkAt`'s business, not the fork's.
        const fork = m.forkAt(m.chunkAt(s + 1e-6))
        if (fork) {
          events.push({
            s: fork.entry,
            verb: 'fork',
            lane: fork.open,
            wall: fork.wall,
            kind: 'fork',
          })
        } else {
          events.push({ s, verb: 'gate', lane: bend.outside, kind: 'gate' })
        }
      }
    }
    events.sort((a, b) => a.s - b.s)
    return events
  }, '/games/tube-runner/course.ts')
  const capJumpIndex = plan.findIndex((e) => e.verb === 'jump' && e.s >= 192) // first at/after 192
  const capDistance = plan[capJumpIndex].s
  const capJumps = plan.filter((e) => e.verb === 'jump' && e.s <= capDistance).length
  const capStopIndex = plan.findIndex((e) => e.verb === 'gate' && e.s > capDistance)
  const cap = await runToCap(page, { events: plan, stopIndex: capStopIndex })
  check(
    'the run reaches the 14 u/s cap by answering every obstacle, fork and gate on the way',
    cap.screen === 'run' && cap.speed >= 13.99 && cap.jumps === capJumps && cap.lanes === 4,
    `screen=${cap.screen}, speed ${cap.speed.toFixed(2)} u/s at ${cap.distance.toFixed(1)} u, ` +
      `${cap.jumps}/${capJumps} jumps, ${cap.slides} slides and ${cap.lanes} lane moves`,
  )
  check(
    'and the rare wall landmark is in the run, not only in the generator',
    cap.landmarks >= 1,
    `${cap.landmarks} landmark${cap.landmarks === 1 ? '' : 's'} seen`,
  )
  check(
    'the fork is drawn — its inside wall, middle gap and lips, not a gate',
    Boolean(cap.forkPixels) &&
      cap.forkPixels.wall > 2000 &&
      cap.forkPixels.gap > 2000 &&
      cap.forkPixels.lip > 500,
    cap.forkPixels
      ? `${cap.forkPixels.wall} wall pixels, ${cap.forkPixels.gap} gap pixels, ` +
        `${cap.forkPixels.lip} lip pixels at ${cap.forkPixels.width}x${cap.forkPixels.height}`
      : 'no fork frame was captured',
  )

  // The first arch after the cap hurdle: a timed slide, the cap's answer to
  // the slow arch the swipe check took. The page is told of it before the
  // hurdle: told after, a busy machine had run past the arch.
  const capArch = plan.find((e) => e.verb === 'slide' && e.s > capDistance)
  const capSliding = slideAt(page, capArch.s - 4)
  const capAfter = await waitPast(page, capDistance + 1.5, 3)
  check(
    'and a jump timed at the cap clears the next hurdle',
    capAfter.screen === 'run' && capAfter.distance > capDistance && capAfter.speed >= 13.99,
    `screen=${capAfter.screen} at ${capAfter.distance.toFixed(1)} u, ` +
      `hurdle ${capDistance}, speed ${capAfter.speed.toFixed(2)} u/s`,
  )

  const capSlide = await capSliding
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

  // Nothing is allocated while the road runs — measured once the pool has been
  // drawn. three.js registers a geometry the first time it renders it, and a
  // run's opening period is all first draws: measured on the opening track,
  // the count is still climbing at 149 u and holds at 94 geometries from
  // 156 u for the rest of a 300 u run. A baseline taken as a run starts is
  // therefore measuring those first draws, not a leak. This one is taken at
  // the cap, past that point, and read again after two seconds of the road.
  const statsWarm = await drawStats(page)
  const ranOn = await page.evaluate(async () => {
    const g = window.__game
    const until = g.clock() + 1
    while (g.clock() < until) {
      await new Promise((r) => requestAnimationFrame(r))
    }
    return { screen: g.screen(), position: g.position(), distance: g.distance() }
  })
  const statsLater = await drawStats(page)
  check(
    'nothing is allocated while the road runs',
    statsLater.geometries === statsWarm.geometries &&
      statsLater.textures === statsWarm.textures,
    `${statsWarm.geometries}/${statsWarm.textures} -> ` +
      `${statsLater.geometries}/${statsLater.textures} (geometries/textures) ` +
      `over ${(ranOn.distance - capArchPass.distance).toFixed(1)} u at ` +
      `${ranOn.distance.toFixed(1)} u, screen ${ranOn.screen}`,
  )

  // ---------------------------------------------------- the fork's wrong branch
  //
  // The cap run took the first fork on its open outside branch. This run takes
  // the same fork on its inside branch, which dead-ends at a wall just before
  // the bend's exit. The run must end there with the fork's own name — not a
  // silent merge and not a gate — which is the milestone's fatal-branch check.
  await freshRun()
  const wrongMisses = await lastLifePastTwoHurdles()

  const wrongPlan = plan.map((e) => (e.verb === 'fork' ? { ...e, lane: -e.lane } : e))
  const wrongFork = wrongPlan.find((e) => e.verb === 'fork')
  if (!wrongFork) throw new Error('the plan has no fork to take the wrong way')
  const wrongRun = await runToCap(page, {
    events: wrongPlan,
    stopIndex: wrongPlan.indexOf(wrongFork),
  })
  const wrong = await waitOver(page, 12)
  check(
    'and the inside branch is fatal rather than silent',
    wrongMisses.lives === 1 &&
      wrongMisses.screen === 'run' &&
      wrongRun.screen === 'over' &&
      wrong.screen === 'over' &&
      Math.abs(wrong.distance - wrongFork.wall) < 6 &&
      wrong.title === 'Took the dead branch',
    `screen=${wrong.screen} at ${wrong.distance.toFixed(1)} u, wall ${wrongFork.wall}, ` +
      `"${wrong.title}"`,
  )
  check(
    'and its panel says which branch was the open one',
    /outside/.test(wrong.hint) && /walled/.test(wrong.hint),
    `"${wrong.hint}"`,
  )

  // --------------------------------------------------------- the fork's gap
  //
  // The fork's other way to end a run. The middle lane is the gap for the whole
  // bend, so a run that never steers out of it is gone at the entry. The wall
  // check above says the dead branch is fatal; this says the gap is its own
  // death, with its own name and its own advice, rather than being folded into
  // the bend's gate or the wall.
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(400)
  const gapMisses = await lastLifePastTwoHurdles()
  const gapPlan = plan.map((e) => (e.verb === 'fork' ? { ...e, lane: 0 } : e))
  const gapFork = gapPlan.find((e) => e.verb === 'fork')
  if (!gapFork) throw new Error('the plan has no fork to take through the gap')
  const gapRun = await runToCap(page, {
    events: gapPlan,
    stopIndex: gapPlan.indexOf(gapFork),
  })
  const gap = await waitOver(page, 12)
  check(
    'and the middle lane is the split, named on the panel',
    gapMisses.lives === 1 &&
      gapMisses.screen === 'run' &&
      gapRun.screen === 'over' &&
      gap.screen === 'over' &&
      Math.abs(gap.distance - gapFork.s) < 6 &&
      gap.title === 'Fell through the split',
    `screen=${gap.screen} at ${gap.distance.toFixed(1)} u, entry ${gapFork.s}, ` +
      `"${gap.title}"`,
  )
  check(
    'and its panel says which lane to keep to',
    /middle lane/.test(gap.hint) && /outer branch/.test(gap.hint),
    `"${gap.hint}"`,
  )

  // ------------------------------------------- the notice's advice, on the fork
  //
  // The hurdle above is a cause with a headline and no advice. The fork is the
  // only demand the panel explains, so it is the only place the notice's second
  // line can be seen. This run answers everything up to the fork, so its wall
  // costs one of three lives and the road goes on — the notice has to be the
  // panel's words for that cause, which the two checks above have just read.
  await hand.tap(PAD, right.x, right.y)
  await page.waitForTimeout(400)
  const forkRun = await runToCap(page, {
    events: wrongPlan,
    stopIndex: wrongPlan.indexOf(wrongFork),
    untilLoss: true,
  })
  // The loop left on the life, so the notice is up: its hold is wall time and
  // this read is one round trip behind the crash.
  const forkNotice = await page.evaluate(() => ({
    shown: document.querySelector('.tr-loss')?.classList.contains('on') ?? false,
    title: document.querySelector('.tr-loss-title')?.textContent ?? '',
    hint: document.querySelector('.tr-loss-hint')?.textContent ?? '',
    hintShown: document.querySelector('.tr-loss-hint')?.hidden === false,
    lives: window.__game.lives(),
    screen: window.__game.screen(),
    distance: window.__game.distance(),
  }))
  check(
    'and on the fork the notice carries the panel’s advice, not just its name',
    forkRun.screen === 'run' &&
      forkNotice.shown &&
      forkNotice.screen === 'run' &&
      forkNotice.lives === 2 &&
      forkNotice.hintShown &&
      forkNotice.title === wrong.title &&
      forkNotice.hint === wrong.hint,
    `"${forkNotice.title}" / "${forkNotice.hint}" at ${forkNotice.distance.toFixed(1)} u, ` +
      `${forkNotice.lives} lives, screen=${forkNotice.screen}; ` +
      `the panel says "${wrong.title}" / "${wrong.hint}"`,
  )

  // ------------------------------------------------------------- the sound

  // Milestone 2's sounds are the start blip, the jump and the crash. The start
  // blip is still the one under test: it is checked by muting *before* pressing
  // Run, and unmuting is the control that the same call is audible when the
  // toggle is off.
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)

  // The coins above were taken muted, and the page has been opened again since.
  const soundText = () => page.textContent('.tr-sound')
  const kept = await soundText()
  check('mute is remembered when the page is opened again', kept === '♪ off', kept)
  if (kept === '♪ off') await page.evaluate(() => document.querySelector('.tr-sound').click())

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
  const again = await heard(page)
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

// ------------------------------------------------------------- the stages

/** The four shapes #253 names, and the square one between them. */
const SHAPES = [
  { width: 390, height: 844 },
  { width: 225, height: 800 },
  { width: 700, height: 700 },
  { width: 844, height: 390 },
  { width: 1600, height: 450 },
]

/**
 * What is wrong with the layout: a control off the screen, two over each
 * other, or one over the runner or the finish. Empty when nothing is.
 *
 * Boxes are the elements' own. `names` are selectors, and one that is not on
 * screen is skipped; how many were measured comes back too, so a page with
 * nothing on it cannot pass.
 */
const layoutFaults = (page, names) =>
  page.evaluate((selectors) => {
    const W = window.innerWidth
    const H = window.innerHeight
    const boxes = []
    for (const name of selectors) {
      for (const node of document.querySelectorAll(name)) {
        const r = node.getBoundingClientRect()
        if (r.width === 0 || getComputedStyle(node).visibility === 'hidden') continue
        boxes.push({ name: node.dataset.stage ? `stage ${node.dataset.stage}` : name, node, l: r.left, r: r.right, t: r.top, b: r.bottom })
      }
    }
    const faults = []
    for (const b of boxes) {
      if (b.l < -0.5 || b.t < -0.5 || b.r > W + 0.5 || b.b > H + 0.5) {
        faults.push(`${b.name} is off the screen`)
      }
    }
    const { runner, finish } = window.__game.screenBoxes()
    const drawn = (name, n) => ({
      name, l: ((n.left + 1) / 2) * W, r: ((n.right + 1) / 2) * W, t: ((1 - n.top) / 2) * H, b: ((1 - n.bottom) / 2) * H,
    })
    const all = [...boxes, drawn('the runner', runner)]
    if (finish && window.__game.screen() === 'run') all.push(drawn('the finish', finish))
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i]
        const b = all[j]
        if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) {
          faults.push(`${a.name} over ${b.name}`)
        }
      }
    }
    return { faults, measured: boxes.length, finish: Boolean(finish) }
  }, names)

const RUN_HUD = [
  '.stage3d-back', '.tr-sound', '.tr-score', '.tr-lives', '.tr-route', '.tr-speedo',
  '.tr-zone-banner.on', '.tr-loss.on', '.tr-hint',
]
const PANEL = [
  '.stage3d-back', '.tr-sound', '.tr-panel-title', '.tr-panel-body', '.tr-panel-hint',
  '.tr-stage', '.tr-outfit', '.tr-result-stars', '.tr-result-rows', '.tr-actions .tr-btn',
]

/** Measures the layout at every shape, and puts the phone's back. */
async function faultsAtEveryShape(page, names) {
  const out = []
  for (const shape of SHAPES) {
    await page.setViewportSize(shape)
    // The card's picture eases up to clear it, on frames that can be slow.
    await page.waitForTimeout(900)
    out.push({ shape: `${shape.width}x${shape.height}`, ...(await layoutFaults(page, names)) })
  }
  await page.setViewportSize(SHAPES[0])
  await page.waitForTimeout(300)
  return out
}
const describeFaults = (all) =>
  all
    .map((a) => `${a.shape}: ${a.faults.length ? a.faults.join(', ') : `${a.measured} clear`}`)
    .join('; ')

/** Stops the game's frames where they are, and starts them again. */
const freeze = (page) =>
  page.evaluate(() => {
    window.__raf ??= window.requestAnimationFrame.bind(window)
    window.__held = null
    window.requestAnimationFrame = (fn) => {
      window.__held = fn
      return 0
    }
  })
const thaw = (page) =>
  page.evaluate(() => {
    window.requestAnimationFrame = window.__raf
    if (window.__held) window.__raf(window.__held)
  })

/** Every demand of the stage being played, in distance order. */
const stagePlan = (page) =>
  page.evaluate(async (path) => {
    const m = await import(path)
    const course = m.stageCourse(m.STAGES[window.__game.stageNumber() - 1])
    const events = []
    for (let i = 0; i < course.obstacleCount; i++) {
      const o = course.obstacleAt(i)
      const verb = o.kind === 'arch' ? 'slide' : o.kind === 'barrel' ? 'barrel' : 'jump'
      events.push({ s: o.s, verb, lane: o.lane })
    }
    for (let i = 0; i <= course.chunkAt(course.finish).index; i++) {
      const ref = course.chunkFrom(i)
      const fork = course.forkAt(ref)
      if (fork) events.push({ s: fork.entry, verb: 'fork', lane: fork.open })
      else if (course.gateAt(ref)) events.push({ s: ref.start, verb: 'gate', lane: 0 })
    }
    return events.sort((a, b) => a.s - b.s)
  }, '/games/tube-runner/stages.ts')

/**
 * Watches a stage's run from inside the page until it is over (#257): what the
 * pill says a coin is worth each time that changes, how many demands were
 * behind the runner then, and what the coins come to at the worth in force as
 * each is taken. `window.__watched` is the promise of it.
 */
const watchStreak = (page) =>
  page.evaluate(async (path) => {
    const m = await import(path)
    const g = window.__game
    const course = m.stageCourse(m.STAGES[g.stageNumber() - 1])
    const frame = window.__raf ?? window.requestAnimationFrame.bind(window)
    const pill = document.querySelector('.tr-worth')
    const shown = () => (pill.getBoundingClientRect().width > 0 ? pill.textContent : '')
    window.__watched = (async () => {
      const says = [{ text: shown(), passed: 0, pulsed: false, lives: g.lives() }]
      let points = 0
      let coins = g.coins()
      let label = ''
      while (g.screen() === 'run') {
        await new Promise((r) => frame(r))
        points += m.COIN_POINTS * g.worth() * (g.coins() - coins)
        coins = g.coins()
        const text = g.screen() === 'run' ? shown() : says[says.length - 1].text
        if (text !== says[says.length - 1].text) {
          const passed = course.demandsPassed(0, g.position())
          says.push({ text, passed, pulsed: pill.classList.contains('up'), lives: g.lives() })
          label = pill.parentElement.getAttribute('aria-label')
        }
      }
      return { says, points, coins, label }
    })()
  }, '/games/tube-runner/stages.ts')
const describeStreak = ({ says }) =>
  says.map((s) => `"${s.text}" at ${s.passed} passed, ${s.lives} lives`).join('; ')

/** The panel as a player reads it, and what the game says beside it. */
const panelState = (page) =>
  page.evaluate(() => ({
    screen: window.__game.screen(),
    stage: window.__game.stageNumber(),
    result: window.__game.result(),
    lives: window.__game.lives(),
    coins: window.__game.coins(),
    title: document.querySelector('.tr-panel-title')?.textContent ?? '',
    body: document.querySelector('.tr-panel-body')?.textContent ?? '',
    score: document.querySelector('dd.tr-row-score')?.textContent ?? '',
    best: document.querySelector('dd.tr-row-best')?.textContent ?? '',
    coinRow: (document.querySelector('dt.tr-row-coins')?.textContent ?? '').replace(/\u00a0/g, ' '),
    parts: ['clear', 'coins', 'lives'].map((row) =>
      Number(document.querySelector(`dd.tr-row-${row}`)?.textContent.replace(',', '')),
    ),
    lit: document.querySelectorAll('.tr-result-stars .tr-star.lit').length,
    buttons: [...document.querySelectorAll('.tr-actions .tr-btn')]
      .filter((b) => b.getBoundingClientRect().width > 0)
      .map((b) => b.textContent),
    open: [...document.querySelectorAll('.tr-stage')].filter((b) => !b.disabled).map((b) => Number(b.dataset.stage)),
    save: localStorage.getItem('tube_runner_save'),
    search: window.location.search,
  }))

async function stages() {
  console.log('\n### tube-runner: the stages ###\n')
  const t = await launchTouch(gameUrl('tube-runner'))
  const { page, hand } = t
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(1200)
  const away = await canvasPoint(page, 0.5, 0.25, '#stage canvas')

  /** Taps the middle of the element a selector or a button's label finds. */
  const tapOn = async (selector, label) => {
    const at = await page.evaluate(
      ([s, text]) => {
        const node = [...document.querySelectorAll(s)].find((n) => !text || n.textContent === text)
        const r = node?.getBoundingClientRect()
        return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null
      },
      [selector, label],
    )
    if (!at) throw new Error(`nothing to tap: ${selector} ${label ?? ''}`)
    await hand.tap(PAD, at.x, at.y)
    await page.waitForTimeout(300)
  }

  // ----------------------------------------------------------- the picker

  const fresh = await panelState(page)
  check(
    'a new player opens on stage 1, with the other nine locked',
    fresh.screen === 'title' && fresh.stage === 1 && fresh.open.join() === '1',
    `stage ${fresh.stage}, open ${fresh.open.join()}`,
  )
  await hand.tap(PAD, away.x, away.y)
  await page.waitForTimeout(300)
  const tapped = await panelState(page)
  check('a tap on the road behind the picker starts nothing', tapped.screen === 'title', tapped.screen)
  await tapOn('.tr-stage[data-stage="2"]')
  const still = await panelState(page)
  check(
    'and a tap on a locked stage does not choose it',
    still.screen === 'title' && still.stage === 1,
    `${still.screen}, stage ${still.stage}`,
  )
  const pickerFaults = await faultsAtEveryShape(page, PANEL)
  check(
    'the picker fits every shape of screen, clear of itself and the runner',
    pickerFaults.every((a) => a.faults.length === 0 && a.measured === 17),
    describeFaults(pickerFaults),
  )

  // -------------------------------------------------- stage 1, to the finish

  await tapOn('.tr-btn-primary')
  await freeze(page)
  const startHud = await page.evaluate(() => ({
    screen: window.__game.screen(),
    zone: document.querySelector('.tr-route-zone')?.textContent,
    end: document.querySelector('.tr-route')?.getAttribute('aria-valuemax'),
    finish: window.__game.finish(),
  }))
  check(
    'Play starts it, and the strip names the stage and runs to its finish',
    startHud.screen === 'run' &&
      startHud.zone === 'Stage 1 · The Turbine' &&
      Number(startHud.end) === startHud.finish,
    `${startHud.screen}, "${startHud.zone}", to ${startHud.end} of ${startHud.finish}`,
  )
  const startFaults = await faultsAtEveryShape(page, RUN_HUD)
  check(
    'the run opens with nothing over the runner, at every shape',
    startFaults.every((a) => a.faults.length === 0 && a.measured >= 7),
    describeFaults(startFaults),
  )
  await watchStreak(page)
  await thaw(page)

  // Played by the run above that answers every demand, stopped short of the
  // line so the finish can be measured in view.
  const plan = await stagePlan(page)
  await page.evaluate(() => {
    const g = window.__game
    window.__raf ??= window.requestAnimationFrame.bind(window)
    window.__near = new Promise((resolve) => {
      const tick = () => {
        if (g.screen() !== 'run' || g.position() >= g.finish() - 9) {
          window.__held = null
          window.requestAnimationFrame = (fn) => {
            window.__held = fn
            return 0
          }
          const worth = document.querySelector('.tr-worth')
          resolve({
            screen: g.screen(), at: g.position(), lives: g.lives(), worth: worth.hidden ? '' : worth.textContent,
          })
          return
        }
        window.__raf(tick)
      }
      tick()
    })
  })
  void runToCap(page, { events: plan, stopIndex: Infinity }).catch(() => {})
  const near = await page.evaluate(() => window.__near)
  // The longest thing a run says: a life lost at a fork, with its advice.
  await page.evaluate(() => {
    document.querySelector('.tr-loss-title').textContent = 'Took the dead branch'
    const hint = document.querySelector('.tr-loss-hint')
    hint.hidden = false
    hint.textContent = 'The open branch is the outside of the bend. The inside one is walled.'
    document.querySelector('.tr-loss').classList.add('on')
  })
  const finishFaults = await faultsAtEveryShape(page, RUN_HUD)
  check(
    'nothing covers the finish or the runner as they come to it',
    // With x3 in the pill, which is as wide as it gets.
    near.screen === 'run' && near.worth === '×3' &&
      finishFaults.every((a) => a.faults.length === 0 && a.finish && a.measured >= 7),
    `${near.screen} at ${near.at.toFixed(1)} m, ${near.worth}; ${describeFaults(finishFaults)}`,
  )

  // Over the line with Space held down, and the card's button clicked on the
  // very frame it appears: a jump and a steering tap that came too late.
  await page.keyboard.down('Space')
  const crossing = page.evaluate(async () => {
    const g = window.__game
    const until = g.clock() + 6
    while (g.screen() === 'run' && g.clock() < until) await new Promise((r) => window.__raf(r))
    const at = g.position()
    document.querySelector('.tr-btn-primary').click()
    return { screen: g.screen(), at }
  })
  await thaw(page)
  const crossed = await crossing
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(200)
    await page.keyboard.down('Space')
  }
  await page.keyboard.up('Space')
  const cleared = await panelState(page)
  const owed = await page.evaluate(
    async ([path, run]) => (await import(path)).stageScore(run),
    ['/games/tube-runner/stages.ts', { coinPoints: cleared.parts[1], livesLeft: cleared.lives, cleared: true }],
  )
  const watched = await page.evaluate(() => window.__watched)
  check(
    'the finish ends the stage and shows it cleared',
    crossed.at >= startHud.finish && crossed.at < startHud.finish + 3 &&
      cleared.screen === 'over' && cleared.title === 'Stage 1 cleared',
    `"${cleared.title}" at ${crossed.at.toFixed(1)} m`,
  )
  check(
    'the pill says ×2 at 8 demands passed and ×3 at 16, with a pulse, and nothing before',
    watched.says.map((s) => s.text).join() === ',×2,×3' &&
      watched.says[1].passed === 8 && watched.says[2].passed === 16 &&
      watched.says[1].pulsed && watched.says[2].pulsed && watched.label.endsWith('now worth ×3'),
    `${describeStreak(watched)}, "${watched.label}"`,
  )
  check(
    'the coin row is what each coin was worth as it was taken, and names the best',
    watched.points === cleared.parts[1] && watched.points > 10 * cleared.coins &&
      cleared.coinRow.startsWith(`Coins ${cleared.coins} of `) && cleared.coinRow.endsWith('up to ×3'),
    `"${cleared.coinRow}" ${cleared.parts[1]}, ${watched.points} watched`,
  )
  check(
    "the card's rows add up to its score",
    cleared.parts.reduce((a, b) => a + b, 0) === Number(cleared.score.replace(',', '')),
    `${cleared.parts.join(' + ')} = ${cleared.score}`,
  )
  check(
    "the card's score is the rule's, for the coins and lives the game reports",
    cleared.coins > 0 && cleared.lives > 0 && cleared.score.replace(',', '') === String(owed),
    `${cleared.score} on the card, ${owed} for ${cleared.coins} coins and ${cleared.lives} lives`,
  )
  const kept = JSON.parse(cleared.save ?? '{}')?.d?.stages?.[0]
  check(
    'the score and the stars on the card are the ones saved',
    kept?.cleared === true && kept.score === owed && kept.stars === cleared.lit && cleared.lit > 0,
    `${JSON.stringify(kept)}, ${cleared.lit} stars lit`,
  )
  await hand.tap(PAD, away.x, away.y)
  await page.waitForTimeout(300)
  check(
    'a tap on the road behind the card starts nothing',
    (await panelState(page)).screen === 'over',
  )
  const cardFaults = await faultsAtEveryShape(page, PANEL)
  check(
    'the card fits every shape of screen, clear of itself and the runner',
    cardFaults.every((a) => a.faults.length === 0 && a.measured === 9),
    describeFaults(cardFaults),
  )

  // ------------------------------------------------- stage 2, lost on purpose

  await tapOn('.tr-actions .tr-btn', 'Next stage')
  const second = await panelState(page)
  check(
    'Next stage goes straight into stage 2',
    second.screen === 'run' && second.stage === 2,
    `${second.screen}, stage ${second.stage}`,
  )
  // Played as far as x2, and then not at all: the next demand is a fork, whose
  // middle is a hole.
  await watchStreak(page)
  await runToCap(page, { events: (await stagePlan(page)).slice(0, 9), stopIndex: Infinity, untilLoss: true })
  // On the last life two crashes have been skipped past, which the furthest
  // metre leaves out. Read once the runner is up and has run 3 m, because the
  // life goes before the second skip. The closest the strip comes is what
  // counts: a frame may fall between a move and the strip's redraw.
  const strip = page.evaluate(async () => {
    const g = window.__game
    const route = document.querySelector('.tr-route')
    const until = g.clock() + 40
    let gap = Infinity
    let short = Infinity
    let last = g.position()
    let ran = 0
    while (g.screen() === 'run' && g.clock() < until) {
      // A skip is one jump of the place, and running is many small ones.
      const step = g.position() - last
      last = g.position()
      if (g.lives() === 1 && step < 1.5) ran += step
      if (ran > 3) {
        gap = Math.min(gap, Math.abs(g.position() - Number(route.getAttribute('aria-valuenow'))))
        short = Math.min(short, g.position() - g.distance())
      }
      await new Promise((r) => requestAnimationFrame(r))
    }
    return { gap, short }
  })
  await waitOver(page, 40)
  const { gap, short } = await strip
  check(
    'after a crash the strip is where the runner is, not the metres run',
    gap < 1.5 && short > 2 && short < Infinity,
    `${gap.toFixed(1)} m out, where the metres run are ${short.toFixed(1)} short`,
  )
  await page.waitForTimeout(700)
  const lost = await panelState(page)
  check(
    'three crashes end it as not cleared, with what did it and no score',
    lost.screen === 'over' && lost.result?.cleared === false && lost.body.endsWith('not cleared') &&
      lost.title !== 'Run over' && !lost.buttons.includes('Next stage') && lost.best === 'none yet',
    `"${lost.title}", "${lost.body}", best ${lost.best}`,
  )
  const broken = await page.evaluate(() => window.__watched)
  // Whichever crash it was: a busy machine can steer into one before ×2.
  const doubled = broken.says.findIndex((s) => s.text === '×2')
  check(
    'and a crash took the multiplier off the pill',
    doubled > 0 && broken.says[doubled + 1]?.text === '' &&
      broken.says[doubled + 1].lives === broken.says[doubled].lives - 1,
    describeStreak(broken),
  )
  const purses = [cleared, lost].map((p) => JSON.parse(p.save).d.purse)
  const without = (save) => JSON.stringify({ ...JSON.parse(save).d, purse: 0 })
  check(
    'and all it changes in the save is the purse, by the coins each run took',
    lost.coins > 0 && purses[0] === cleared.coins && purses[1] === cleared.coins + lost.coins &&
      without(lost.save) === without(cleared.save),
    `${purses.join(' then ')} coins, for runs of ${cleared.coins} and ${lost.coins}`,
  )
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  const again = await panelState(page)
  check(
    'Enter on that card tries the stage again',
    again.screen === 'run' && again.stage === 2,
    `${again.screen}, stage ${again.stage}`,
  )

  // ------------------------------------------------ coming back, and Endless

  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)
  const back = await panelState(page)
  check(
    'coming back opens on stage 2, with stage 3 still locked',
    back.stage === 2 && back.open.join() === '1,2',
    `stage ${back.stage}, open ${back.open.join()}`,
  )
  await page.keyboard.press('ArrowLeft')
  const walked = (await panelState(page)).stage
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  const stopped = (await panelState(page)).stage
  check('the arrows walk the open stages and stop there', walked === 1 && stopped === 2, `${walked}, then ${stopped}`)
  await page.evaluate(() => {
    window.addEventListener('keydown', (e) => e.key === 'Escape' && (window.__escHere = e.defaultPrevented))
  })
  await page.keyboard.press('Escape')
  check(
    'Esc is never cancelled',
    (await page.evaluate(() => window.__escHere)) === false,
  )
  await tapOn('.tr-actions .tr-btn', 'Endless')
  const endless = await panelState(page)
  await hand.tap(PAD, away.x, away.y)
  await page.waitForTimeout(400)
  const endlessRun = await page.evaluate(() => ({
    screen: window.__game.screen(),
    end: String(window.__game.finish()),
  }))
  check(
    'Endless is its own choice: a tap anywhere runs it, and it has no finish',
    endless.stage === null && endless.search.includes('track=opening') &&
      endless.buttons.join() === 'Run,Stages,Outfits' &&
      endlessRun.screen === 'run' && endlessRun.end === 'Infinity',
    `${endless.buttons.join(' / ')}, "${endless.search}", ${endlessRun.screen} to ${endlessRun.end}`,
  )

  // ---------------------------------------------------------- a notched phone

  await page.goto(page.url().replace(/[?&]track=opening/, ''), { waitUntil: 'load' })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', {
    insets: { top: 47, bottom: 34, left: 44, right: 44 },
  })
  await page.waitForTimeout(900)
  const inset = await page.evaluate(() => {
    const box = (s) => document.querySelector(s).getBoundingClientRect()
    const actions = box('.tr-actions')
    return {
      back: [box('.stage3d-back').left, box('.stage3d-back').top],
      sound: [window.innerWidth - box('.tr-sound').right, box('.tr-sound').top],
      foot: window.innerHeight - actions.bottom,
    }
  })
  check(
    'a notch and a home bar push the edge controls in',
    inset.back[0] >= 56 && inset.back[1] >= 59 && inset.sound[0] >= 56 && inset.sound[1] >= 59 && inset.foot >= 58,
    JSON.stringify(inset),
  )

  const passed = finish(t.log)
  await t.browser.close()
  return passed
}

// ------------------------------------------------- the end of the campaign

/** Nine stages cleared, each with its own score, so a sum cannot be guessed. */
const NINE_CLEARED = {
  v: 4,
  d: {
    tracks: {},
    stages: Array.from({ length: 9 }, (_, i) => ({
      score: 1200 + 71 * i,
      stars: 1 + (i % 3),
      cleared: true,
    })),
  },
}

async function ending() {
  console.log('\n### tube-runner: the end of the campaign ###\n')
  const t = await launchTouch(gameUrl('tube-runner'))
  const { page, hand } = t
  await page.evaluate((s) => localStorage.setItem('tube_runner_save', JSON.stringify(s)), NINE_CLEARED)
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(1200)

  /** The panel, and the campaign's score worked out from the save alone. */
  const read = async () => ({
    ...(await panelState(page)),
    ...(await page.evaluate(async (path) => {
      const shown = (s) => {
        const node = document.querySelector(s)
        return node && node.getBoundingClientRect().width > 0 ? node.textContent : ''
      }
      const { d } = JSON.parse(localStorage.getItem('tube_runner_save'))
      const { campaignScore } = await import(path)
      return {
        total: shown('.tr-ending-score').replace(',', ''),
        mark: shown('.tr-campaign').replace(',', ''),
        owed: String(campaignScore(d.stages.map((s) => s.score))),
      }
    }, '/games/tube-runner/stages.ts')),
  })
  const atEnd = (p) => p.screen === 'title' && /no more/.test(p.body) && p.buttons.join() === 'Endless,Stages'

  /** Answers a button by a thumb, by a mouse, or by focusing it and pressing Enter. */
  const answer = async (how, selector) => {
    const box = await page.locator(selector).boundingBox()
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    if (how === 'tap') await hand.tap(PAD, at.x, at.y)
    else if (how === 'click') await page.mouse.click(at.x, at.y)
    else {
      await page.locator(selector).focus()
      await page.keyboard.press('Enter')
    }
    // Past the moment in which a panel that has just come up takes nothing.
    await page.waitForTimeout(600)
  }

  /** Plays the stage that is selected, from Space to its card. */
  const play = async () => {
    await page.keyboard.press('Space')
    await page.waitForFunction(() => window.__game.screen() === 'run')
    await runToCap(page, { events: await stagePlan(page), stopIndex: Infinity })
    await page.waitForTimeout(700)
    return read()
  }

  const before = await read()
  check(
    'with nine cleared the picker is on stage 10 and says nothing of an end',
    before.stage === 10 && before.mark === '' && before.buttons.includes('Endless'),
    `stage ${before.stage}, "${before.mark}", ${before.buttons.join(' / ')}`,
  )

  const first = await play()
  check(
    'clearing stage 10 shows its card, which goes on to something',
    first.title === 'Stage 10 cleared' && first.buttons.join() === 'Continue,Retry',
    `"${first.title}", ${first.buttons.join(' / ')}`,
  )
  await page.keyboard.press('Space')
  await page.waitForTimeout(600)
  const end = await read()
  check(
    'and then says that every stage is cleared and there are no more',
    atEnd(end) && end.title === 'Every zone cleared',
    `"${end.title}", "${end.body}", ${end.buttons.join(' / ')}`,
  )
  check(
    "with the campaign's score, as the save adds up",
    end.total === end.owed && Number(end.owed) > 9 * 1200,
    `${end.total} on screen, ${end.owed} from the save`,
  )
  const endFaults = await faultsAtEveryShape(page, [...PANEL, '.tr-ending-label', '.tr-ending-score', '.tr-ending-stars'])
  check(
    'the end screen fits every shape of screen, clear of itself and the runner',
    endFaults.every((a) => a.faults.length === 0 && a.measured === 9),
    describeFaults(endFaults),
  )

  await answer('tap', '.tr-to-stages')
  const picker = await read()
  check(
    'Stages goes back to a picker that is marked finished, with the score',
    picker.mark === `Every zone cleared · ${picker.owed}` && picker.buttons[0] === 'Play stage 10',
    `"${picker.mark}", ${picker.buttons.join(' / ')}`,
  )
  const pickerFaults = await faultsAtEveryShape(page, [...PANEL, '.tr-campaign'])
  check(
    'the finished picker still fits every shape of screen',
    pickerFaults.every((a) => a.faults.length === 0 && a.measured === 18),
    describeFaults(pickerFaults),
  )

  for (const how of ['tap', 'click', 'key']) {
    await answer(how, '.tr-campaign')
    const again = await read()
    await answer(how, '.tr-to-stages')
    const stagesUp = await read()
    await answer(how, '.tr-campaign')
    await answer(how, '.tr-btn-primary')
    const endless = await read()
    await answer(how, '.tr-to-stages')
    const back = await read()
    check(
      `by ${how}: the picker opens the end screen, and Stages and Endless leave it`,
      atEnd(again) && stagesUp.buttons[0] === 'Play stage 10' && stagesUp.total === '' &&
        endless.stage === null && endless.buttons.join() === 'Run,Stages,Outfits' && back.stage === 10,
      `end ${atEnd(again)}, ${stagesUp.buttons[0]}, ${endless.buttons.join(' / ')}, stage ${back.stage}`,
    )
  }

  const second = await play()
  check(
    'a second clear of stage 10 shows its card and offers the stages',
    second.title === 'Stage 10 cleared' && second.buttons.join() === 'Stages,Retry',
    `"${second.title}", ${second.buttons.join(' / ')}`,
  )
  await page.keyboard.press('Space')
  await page.waitForTimeout(600)
  const after = await read()
  check(
    'and does not show the end screen again',
    after.screen === 'title' && after.total === '' && after.buttons[0] === 'Play stage 10',
    after.buttons.join(' / '),
  )

  const passed = finish(t.log)
  await t.browser.close()
  return passed
}

// ------------------------------------------------------ the outfits (#258)

/** Coins for the first outfit and not the last, and stage 1 cleared. */
const COINS = {
  v: 4,
  d: { tracks: {}, stages: [{ score: 1200, stars: 2, cleared: true }], purse: 200 },
}

async function outfits() {
  console.log('\n### tube-runner: the outfits ###\n')
  const t = await launchTouch(gameUrl('tube-runner'))
  const { page, hand } = t
  const open = async () => {
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('#stage canvas')
    await page.waitForTimeout(900)
  }
  const seed = (save) =>
    page.evaluate((s) => localStorage.setItem('tube_runner_save', JSON.stringify(s)), save)
  await seed(COINS)
  await open()
  const away = await canvasPoint(page, 0.5, 0.2, '#stage canvas')
  const list = await page.evaluate(async (path) => (await import(path)).OUTFITS, '/games/tube-runner/outfits.ts')
  const [first, cheap, next] = list
  const last = list[list.length - 1]

  const tapOn = async (selector) => {
    const box = await page.locator(selector).boundingBox()
    if (!box) throw new Error(`nothing to tap: ${selector}`)
    await hand.tap(PAD, box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForTimeout(300)
  }
  const tile = (outfit) => `.tr-outfit[data-outfit="${outfit.id}"]`

  /** The panel and the save, and how much of the drawn figure is each jacket. */
  const read = async () => ({
    ...(await panelState(page)),
    ...(await page.evaluate((outfits) => {
      const { d } = JSON.parse(localStorage.getItem('tube_runner_save'))
      const { runner } = window.__game.screenBoxes()
      const { data, width, height } = window.__game.stage.readPixels()
      const hueOf = (r, g, b) => {
        const hi = Math.max(r, g, b)
        const lo = Math.min(r, g, b)
        // Greys, and the pale soles, have no hue to speak of.
        if (hi < 90 || (hi - lo) / hi < 0.14) return null
        const h = hi === r ? (g - b) / (hi - lo) : hi === g ? 2 + (b - r) / (hi - lo) : 4 + (r - g) / (hi - lo)
        return ((h * 60) + 360) % 360
      }
      const jackets = outfits.map((o) => hueOf(o.jacket >> 16, (o.jacket >> 8) & 255, o.jacket & 255))
      const drawn = Object.fromEntries(outfits.map((o) => [o.id, 0]))
      // The frame's rows start at the foot of the screen, as the box's do.
      for (let y = Math.floor(((runner.bottom + 1) / 2) * height); y < ((runner.top + 1) / 2) * height; y++) {
        for (let x = Math.floor(((runner.left + 1) / 2) * width); x < ((runner.right + 1) / 2) * width; x++) {
          const i = (y * width + x) * 4
          const hue = hueOf(data[i], data[i + 1], data[i + 2])
          if (hue === null || Math.max(data[i], data[i + 1], data[i + 2]) < 190) continue
          jackets.forEach((jacket, n) => {
            const off = Math.abs(jacket - hue)
            if (Math.min(off, 360 - off) < 12) drawn[outfits[n].id]++
          })
        }
      }
      return {
        purse: d.purse ?? 0, owned: d.owned ?? [], worn: d.outfit ?? '', drawn,
        dressed: window.__game.dressed(),
        states: [...document.querySelectorAll('.tr-outfit-state')].map((n) => n.textContent),
        stuck: document.querySelector('.tr-btn-primary').disabled,
      }
    }, list.map((o) => ({ id: o.id, jacket: o.colours.jacket })))),
  })
  const says = (p) => `${p.purse} coins, wears ${p.worn || 'nothing said'}, drawn in ${p.dressed} (${list.slice(0, 3).map((o) => `${o.id} ${p.drawn[o.id]}`).join(', ')} px)`
  const isDrawn = (p, outfit, not) => p.drawn[outfit.id] > 60 && p.drawn[outfit.id] > 4 * p.drawn[not.id]

  await tapOn('.tr-to-outfits')
  const up = await read()
  check(
    'Outfits opens on the six, with the purse, the prices and the one that is worn',
    up.title === 'Outfits' && up.body.startsWith('200 coins ') && up.dressed === first.id &&
      up.states.join() === ['Wearing', ...list.slice(1).map((o) => `${o.price} coins`)].join() &&
      up.buttons.join() === 'Done',
    `"${up.body}", ${up.states.join(' / ')}`,
  )

  await tapOn(tile(last))
  const dear = await read()
  await tapOn('.tr-btn-primary')
  await page.keyboard.press('Space')
  await page.waitForTimeout(200)
  const refused = await read()
  check(
    'one that costs too much is tried on, says how short the purse is, and takes nothing',
    dear.dressed === last.id && dear.buttons.join() === `${last.price - 200} coins short,Back` && dear.stuck &&
      refused.purse === 200 && refused.owned.length === 0 && refused.title === 'Outfits',
    `${dear.buttons.join(' / ')}; then ${says(refused)}`,
  )
  const faults = await faultsAtEveryShape(page, PANEL)
  check(
    'the outfits fit every shape of screen, clear of themselves and the runner',
    faults.every((a) => a.faults.length === 0 && a.measured === 12),
    describeFaults(faults),
  )

  await tapOn(tile(cheap))
  const tried = await read()
  await tapOn('.tr-outfits-back')
  const off = await read()
  check(
    'one only tried on is drawn, and comes off again with Back',
    isDrawn(tried, cheap, first) && tried.purse === 200 && isDrawn(off, first, cheap) &&
      off.purse === 200 && off.buttons[0] === 'Play stage 2',
    `${says(tried)}; then ${says(off)}`,
  )

  await tapOn('.tr-to-outfits')
  await tapOn(tile(cheap))
  await tapOn('.tr-btn-primary')
  const bought = await read()
  check(
    'one tap on Buy takes the price once and puts it on',
    bought.purse === 200 - cheap.price && bought.owned.join() === cheap.id && bought.worn === cheap.id &&
      isDrawn(bought, cheap, first) && bought.states[1] === 'Wearing' && bought.states[0] === 'Owned' &&
      bought.buttons.join() === 'Done',
    `${says(bought)}, ${bought.states.slice(0, 2).join(' / ')}`,
  )
  await open()
  const back = await read()
  check(
    'and it is still worn, and still drawn, after a reload',
    back.worn === cheap.id && isDrawn(back, cheap, first) && back.purse === bought.purse,
    says(back),
  )
  await tapOn('.tr-to-outfits')
  await tapOn(tile(first))
  const free = await read()
  check(
    'an outfit that is owned goes on with one tap, for nothing',
    free.worn === first.id && isDrawn(free, first, cheap) && free.purse === bought.purse,
    says(free),
  )

  // By keyboard, from Endless's title, where a press on the road would run.
  await seed({ ...COINS, d: { ...COINS.d, purse: 500 } })
  await page.goto(`${page.url().split('?')[0]}?qa=1&track=opening`, { waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)
  await page.locator('.tr-to-outfits').focus()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(150)
  await hand.tap(PAD, away.x, away.y)
  await page.waitForTimeout(300)
  const behind = await read()
  check(
    'over Endless too, where a tap on the road behind them runs nothing',
    behind.screen === 'title' && behind.title === 'Outfits' && behind.stage === null,
    `${behind.screen}, "${behind.title}"`,
  )
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowUp')
  await page.waitForTimeout(150)
  const walked = await read()
  // Held down, so its repeats are the presses that must not close the panel.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.down('Space')
    await page.waitForTimeout(80)
  }
  await page.keyboard.up('Space')
  const keyed = await read()
  check(
    'the arrows walk the outfits, and Space buys the one they stop on, once',
    walked.dressed === next.id && walked.purse === 500 && keyed.title === 'Outfits' &&
      keyed.purse === 500 - next.price && keyed.worn === next.id && isDrawn(keyed, next, first),
    `${says(walked)}; then ${says(keyed)}`,
  )
  await page.keyboard.press('Space')
  await page.waitForTimeout(200)
  const closed = await read()
  await page.keyboard.press('Space')
  await page.waitForTimeout(500)
  const ran = await read()
  check(
    'Space again closes them, and only then runs, in what was bought',
    closed.screen === 'title' && closed.title === 'Deck Runner' && closed.purse === keyed.purse &&
      ran.screen === 'run' && ran.dressed === next.id,
    `${closed.screen} "${closed.title}", then ${ran.screen} in ${ran.dressed}`,
  )

  const passed = finish(t.log)
  await t.browser.close()
  return passed
}

// Named on the command line, one part runs alone.
const parts = { run, stages, ending, outfits }
const only = process.argv.slice(2).filter((name) => name in parts)
const passes = []
for (const name of only.length ? only : Object.keys(parts)) passes.push(await parts[name]())
process.exit(passes.every(Boolean) ? 0 : 1)
