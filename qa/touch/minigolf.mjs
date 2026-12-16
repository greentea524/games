// Touch coverage for Minigolf (#113), on the standalone 3D stage (#118).
//
// The course itself — whether each hole can be finished, whether a rail is
// tall enough for the green it edges, whether the at-rest detector can tell
// slow from stopped — is checked headless in `minigolf/course_test.ts` and
// `minigolf/rest_test.ts`, where a full round costs milliseconds instead of
// half a minute of wall clock.
//
// What is left for this file is the part those cannot see: that a slingshot
// drag on a real canvas becomes the stroke the player meant. That control is
// the reason #113's original design was rewritten — it specified a charging
// meter on a d-pad, which went with the GameBoy shell — so it is the thing
// most worth driving with an actual finger.
import {
  AUDIBLE,
  MUTE_SETTLE_MS,
  PAD,
  audioPeak,
  canvasPoint,
  centreOf,
  checkSound,
  checker,
  gameUrl,
  launchTouch,
  resetAudio,
} from './driver.mjs'

const { check, finish } = checker()

const state = (page) =>
  page.evaluate(() => ({
    hole: window.__game.hole(),
    name: window.__game.holeName(),
    par: window.__game.par(),
    strokes: window.__game.strokes(),
    phase: window.__game.phase(),
    canPutt: window.__game.canPutt(),
    aim: window.__game.aim(),
    ball: window.__game.ball(),
    speed: window.__game.ballSpeed(),
    card: window.__game.card(),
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

/** The drag distance the game reads as full power, in CSS pixels. */
const powerRadius = (page) =>
  page.evaluate(() => {
    const c = document.querySelector('#stage canvas')
    return Math.max(50, Math.min(c.clientWidth, c.clientHeight) * 0.28)
  })

/** Waits for the ball to be struck and come to rest again. */
async function settle(page, limitMs = 20_000) {
  const deadline = Date.now() + limitMs
  while (Date.now() < deadline) {
    const s = await state(page)
    if (s.phase !== 'rolling' && s.canPutt) return s
    if (s.phase === 'holed' || s.phase === 'card') return s
  }
  return state(page)
}

/**
 * Plays one stroke as a thumb does: press on the ball, pull back, release.
 *
 * `dx`/`dz` point the way the ball should *go*; the drag is the opposite, which
 * is the whole slingshot idea and the thing worth driving through real events
 * rather than through `setAim`.
 */
async function putt(page, hand, dx, dz, power) {
  // A new hole's ball settles onto the tee for 14 to 17 frames before it can
  // be struck. A fixed wait covered that only at about 40 frames a second,
  // and a press before then is refused: every try below it read as a miss.
  await page.waitForFunction(() => window.__game.canPutt(), null, { timeout: 10_000 }).catch(() => {})
  const radius = await powerRadius(page)
  const start = await canvasPoint(page, 0.5, 0.62, '#stage canvas')
  await hand.down(PAD, start.x, start.y)
  // A first small move, so the drag is a drag and not a tap.
  await hand.move(PAD, start.x - dx * radius * 0.2, start.y - dz * radius * 0.2)
  await hand.move(PAD, start.x - dx * radius * power, start.y - dz * radius * power)
  await hand.settle()
  const held = await state(page)
  await hand.up(PAD)
  return held
}

async function run() {
  console.log('\n### minigolf ###\n')
  const t = await launchTouch(gameUrl('minigolf'))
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

  // ------------------------------------------------------------ how to play
  //
  // A button opens the instructions over the course. While they are open a
  // drag on them is not a putt, and Space does not charge behind them.

  const helpShown = () => page.evaluate(() => {
    const h = document.querySelector('.mg-help')
    return { open: !!h && !h.hidden && getComputedStyle(h).display !== 'none', headings: [...document.querySelectorAll('.mg-help-heading')].map((n) => n.textContent) }
  })
  const helpBtn = await centreOf(page, '.mg-help-btn')
  await hand.tap(PAD, helpBtn.x, helpBtn.y)
  await hand.settle()
  const opened = await helpShown()
  check(
    'the How to play button opens the instructions, touch and keyboard both',
    opened.open && opened.headings.some((h) => /touch/i.test(h)) && opened.headings.some((h) => /keyboard/i.test(h)),
    opened.headings.join(' / '),
  )
  // On the card itself: a press on the dimmed course round it closes them.
  const under = await centreOf(page, '.mg-help-card')
  await hand.down(PAD, under.x, under.y)
  await hand.move(PAD, under.x, under.y + 120)
  await hand.settle()
  await hand.up(PAD)
  await hand.settle()
  const dragged = await state(page)
  check('and a drag on them is not a putt', dragged.strokes === 0 && dragged.aim.power === 0 && (await helpShown()).open,
    `strokes ${dragged.strokes}, power ${dragged.aim.power.toFixed(2)}`)
  const close = await centreOf(page, '.mg-help-close')
  await hand.tap(PAD, close.x, close.y)
  await hand.settle()
  check('and Got it closes them', !(await helpShown()).open)

  // From the keyboard: H opens them with Got it focused, so Space closes them
  // rather than charging a putt behind them; and the next Space is a putt,
  // not a press of a button that kept the focus.
  const spaceFor = async (ms) => {
    await page.keyboard.down('Space')
    await page.waitForTimeout(ms)
    await page.keyboard.up('Space')
    await hand.settle()
  }
  await page.keyboard.press('KeyH')
  await hand.settle()
  const byKey = (await helpShown()).open
  await spaceFor(400)
  const shut = await state(page)
  check('H opens them, and Space then closes them without a putt',
    byKey && !(await helpShown()).open && shut.strokes === 0 && shut.aim.power === 0, `strokes ${shut.strokes}`)
  await spaceFor(400)
  await settle(page)
  const after = await state(page)
  check('and the next Space putts, and does not open them again',
    after.strokes === 1 && !(await helpShown()).open, `strokes ${after.strokes}`)
  await page.evaluate(() => window.__game.goTo(0))
  await hand.settle()

  // ------------------------------------------------------------ the keyboard
  //
  // #184. The arrows turned an aim nobody could see until Space was held,
  // and the angle they turned was kept apart from the game's aim, so it
  // survived into the next hole. Read from what is drawn: the preview is a
  // pale cream nothing else on the course is.

  const cream = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              const { data } = window.__game.stage.readPixels()
              let n = 0
              for (let i = 0; i < data.length; i += 4) {
                if (data[i] > 235 && data[i + 1] > 225 && data[i + 2] > 180 && data[i + 2] < 225) n++
              }
              resolve(n)
            }),
          ),
        ),
    )
  const angle = (a) => Math.atan2(a.x, a.z)
  /** The turn from one aim to another, wrapped to -π..π. */
  const turnFrom = (a, b) => Math.atan2(Math.sin(angle(b) - angle(a)), Math.cos(angle(b) - angle(a)))
  const press = async (key, ms = 40) => {
    await page.keyboard.down(key)
    await page.waitForTimeout(ms)
    await page.keyboard.up(key)
    await hand.settle()
  }

  const still = await cream()
  const atRest = await state(page)
  await press('ArrowLeft', 300)
  const turned = await state(page)
  const shown = await cream()
  check(
    'an arrow key turns the aim and shows it before Space is held',
    turned.aim.preview && turnFrom(atRest.aim, turned.aim) > 0.2 && shown > still + 20,
    `turned ${turnFrom(atRest.aim, turned.aim).toFixed(2)} rad, ${still} -> ${shown} preview pixels`,
  )
  await press('Space', 20)
  const tapped = await state(page)
  check(
    'and a Space too short to charge is no stroke, and leaves the direction shown',
    tapped.strokes === 0 && tapped.canPutt && tapped.aim.preview && (await cream()) > still + 20,
    `strokes ${tapped.strokes}`,
  )

  await page.evaluate(() => window.__game.goTo(1))
  await hand.settle()
  const next = await state(page)
  // The turn a press should make is the tap's step plus the turning rate for
  // as long as the page saw the key held, read from the events' own times.
  // Not from this script's clock: on a renderer drawing six frames a second
  // each key event waits for a frame, and a 40 ms press reached the page as
  // a 264 ms hold.
  await page.evaluate(() => {
    window.__keys = []
    for (const type of ['keydown', 'keyup']) window.addEventListener(type, (e) => window.__keys.push(e.timeStamp))
  })
  await press('ArrowRight')
  const nudged = await state(page)
  const heldMs = await page.evaluate(() => window.__keys[1] - window.__keys[0])
  const expected = -(0.03 + 1.6 * Math.min(0.25, heldMs / 1000))
  const step = turnFrom(next.aim, nudged.aim)
  check(
    'a new hole starts its aim afresh, at the cup, and the arrows turn from there',
    // One short press turns right from the new hole's aim by what it should,
    // and no more; the stale angle jumped by the whole turn made on the last
    // hole.
    !next.aim.preview && Math.abs(turnFrom(turned.aim, next.aim)) > 0.1 && Math.abs(step - expected) < 0.04,
    `hole 2 aim ${angle(next.aim).toFixed(2)}, a press the page saw for ${Math.round(heldMs)} ms moved it ${step.toFixed(3)}, ${expected.toFixed(3)} expected`,
  )
  await page.evaluate(() => window.__game.goTo(0))
  await settle(page)

  // ------------------------------------------------------------ the drag

  const radius = await powerRadius(page)
  const origin = await canvasPoint(page, 0.5, 0.62, '#stage canvas')
  await hand.down(PAD, origin.x, origin.y)
  await hand.move(PAD, origin.x, origin.y + radius * 0.5)
  await hand.settle()
  const pulledBack = await state(page)
  check(
    'pulling back toward the player aims up the hole',
    pulledBack.aim.z < -0.6,
    `aim ${pulledBack.aim.x.toFixed(2)}, ${pulledBack.aim.z.toFixed(2)}`,
  )
  check(
    'and half the power radius is about half power',
    Math.abs(pulledBack.aim.power - 0.5) < 0.12,
    `power ${pulledBack.aim.power.toFixed(2)}`,
  )

  await hand.move(PAD, origin.x, origin.y + radius * 0.9)
  await hand.settle()
  const pulledFar = await state(page)
  check(
    'pulling further increases the power',
    pulledFar.aim.power > pulledBack.aim.power + 0.25,
    `${pulledBack.aim.power.toFixed(2)} -> ${pulledFar.aim.power.toFixed(2)}`,
  )

  // Sideways, to prove the aim is a direction and not just a magnitude.
  await hand.move(PAD, origin.x - radius * 0.6, origin.y)
  await hand.settle()
  const pulledLeft = await state(page)
  check(
    'pulling left aims right',
    pulledLeft.aim.x > 0.8,
    `aim.x ${pulledLeft.aim.x.toFixed(2)}`,
  )
  // Released back at the origin, so exploring the aim does not cost a stroke.
  // Letting the pull go from where it was struck the ball sideways, banked it
  // into the cup, and advanced the hole underneath the next check — which then
  // compared stroke counts across two different holes.
  await hand.move(PAD, origin.x, origin.y)
  await hand.up(PAD)
  await page.waitForTimeout(400)

  // ------------------------------------------------ a tap does not putt
  //
  // #113 asks for this explicitly, and it is worth a check of its own: a
  // mis-started drag that gets played costs a stroke the player never took.

  const beforeTap = await state(page)
  check(
    'releasing a pull back at the ball plays no stroke either',
    beforeTap.strokes === 0 && beforeTap.hole === 0,
    `hole ${beforeTap.hole + 1}, ${beforeTap.strokes} stroke(s)`,
  )
  const tap = await canvasPoint(page, 0.5, 0.62, '#stage canvas')
  await hand.down(PAD, tap.x, tap.y)
  await hand.move(PAD, tap.x + 2, tap.y + 2)
  await hand.up(PAD)
  await page.waitForTimeout(400)
  const afterTap = await state(page)
  check(
    'a tap with no pull is a cancel, not a stroke',
    afterTap.strokes === beforeTap.strokes && afterTap.phase === 'aiming',
    `${beforeTap.strokes} -> ${afterTap.strokes} strokes`,
  )

  // ---------------------------------------------------- a stroke is played

  await page.evaluate(() => window.__game.goTo(0))
  await page.waitForTimeout(500)
  const teed = await state(page)
  await putt(page, hand, 0, -1, 0.85)
  // Sampled while the ball is moving, not after. The first version checked the
  // speed once the stroke ended, which passes for the wrong reason on a stroke
  // that ends in the cup: the ball is holed at speed, and reads as a ball that
  // was never allowed to stop.
  let struckWhileRolling = false
  let sawItRolling = false
  for (let i = 0; i < 120; i++) {
    const s = await state(page)
    if (s.speed > 1) {
      sawItRolling = true
      if (s.canPutt) struckWhileRolling = true
    }
    if (s.phase !== 'rolling') break
  }
  const rolled = await settle(page)
  check(
    'releasing strikes the ball',
    rolled.strokes === teed.strokes + 1,
    `${rolled.strokes} stroke(s)`,
  )
  check(
    'and it travels up the hole',
    rolled.ball.z < teed.ball.z - 3,
    `z ${teed.ball.z.toFixed(2)} -> ${rolled.ball.z.toFixed(2)}`,
  )
  check(
    'no second stroke is allowed while the ball is still moving',
    sawItRolling && !struckWhileRolling,
    sawItRolling ? 'canPutt stayed false for the whole roll' : 'never saw the ball moving',
  )

  // ------------------------------------------------------------- the cup
  //
  // The cup is a hole the ball falls into. It used to vanish the ball the
  // moment it came near enough and slow enough, so a holed ball was never
  // seen in the cup, and the flag stood in the middle of it throughout.

  await page.evaluate(() => window.__game.goTo(0))
  await page.waitForTimeout(500)
  const standing = await page.evaluate(() => window.__game.cupView())
  check('the flag stands in the cup before the putt', standing.flagLift === 0, `lift ${standing.flagLift}`)
  let sunk = null
  const tries = []
  for (const power of [0.85, 0.8, 0.9, 0.75, 0.95, 0.7]) {
    await page.evaluate(() => window.__game.goTo(0))
    await page.waitForTimeout(400)
    const held = await putt(page, hand, 0, -1, power)
    const after = await settle(page)
    tries.push(`${held.aim.power.toFixed(2)} at ${held.aim.x.toFixed(2)},${held.aim.z.toFixed(2)} → ${after.phase} z ${after.ball.z.toFixed(2)}`)
    if (after.phase === 'holed') {
      sunk = after
      break
    }
  }
  check('a straight putt on the Opener drops', sunk !== null, tries.join('; '))
  if (sunk) {
    // Settled: time for the drop, and for the flag to finish lifting.
    await page.waitForTimeout(1500)
    const { CUP_DEPTH, BALL_RADIUS } = await page.evaluate(async () => {
      const m = await import('/games/minigolf/physics.ts')
      return { CUP_DEPTH: m.CUP_DEPTH, BALL_RADIUS: m.BALL_RADIUS }
    })
    const v = await page.evaluate(() => window.__game.cupView())
    check('the holed ball is drawn, down in the cup', v.ballDrawn && v.ballDepth > BALL_RADIUS,
      `${v.ballDrawn ? 'drawn' : 'hidden'}, centre ${v.ballDepth.toFixed(3)} below the rim`)
    check('and rests on the cup\'s floor', Math.abs(v.ballDepth - (CUP_DEPTH - BALL_RADIUS)) < 0.02, `${v.ballDepth.toFixed(3)}`)
    check('and the flag has been lifted out for it', v.flagLift === 1, `lift ${v.flagLift.toFixed(2)}`)
  }

  // ------------------------------------------------------ the climb on Rise
  //
  // The reason this hole exists, and the one that was unplayable in review: a
  // ramp to a raised green. Getting the ball onto the upper level is the whole
  // hole, and no amount of aiming does it if the geometry is wrong.
  //
  // Found by name: #141 put holes in front of it, and this used to be goTo(2).

  const riseAt = await page.evaluate(async () => {
    const { HOLES } = await import('/games/minigolf/holes.ts')
    return HOLES.findIndex((h) => h.name === 'Rise')
  })
  await page.evaluate((i) => window.__game.goTo(i), riseAt)
  await page.waitForTimeout(600)
  const atTee = await state(page)
  check('and the ball starts on the lower green', atTee.ball.y < 0.3, `y ${atTee.ball.y.toFixed(2)}`)

  let climbed = null
  for (let attempt = 0; attempt < 3 && !climbed; attempt++) {
    await putt(page, hand, 0, -1, 1)
    const after = await settle(page)
    if (after.ball.y > 0.8) climbed = after
    if (after.phase === 'holed' || after.phase === 'card') {
      climbed = after
      break
    }
  }
  check(
    'a full-power putt carries the ball up the ramp to the raised green',
    climbed !== null,
    climbed ? `y ${climbed.ball.y.toFixed(2)}` : 'never left the lower green',
  )

  // --------------------------------------------------------- the scorecard

  const holes = await page.evaluate(async () => {
    const { HOLES } = await import('/games/minigolf/holes.ts')
    return HOLES.length
  })
  await page.evaluate((n) => {
    window.__game.restartCourse()
    for (let i = 0; i < n; i++) window.__game.nextHole()
  }, holes)
  await page.waitForTimeout(400)
  const finished = await state(page)
  check(
    'playing past the last hole ends the round',
    finished.phase === 'card',
    `phase ${finished.phase}`,
  )
  check(
    'and the scorecard has a row per hole',
    (await page.evaluate(() => document.querySelectorAll('.mg-card-row').length)) === holes,
    `${holes} holes`,
  )

  // -------------------------------------------------------------- the save

  await page.evaluate(async () => {
    const { recordRound } = await import('/games/minigolf/save.ts')
    const { COURSES } = await import('/games/minigolf/holes.ts')
    recordRound(COURSES[0], 7)
  })
  check(
    'a finished round is stored through shared/storage, envelope and all, under its course',
    await page.evaluate(async () => {
      const { COURSES } = await import('/games/minigolf/holes.ts')
      try {
        const raw = JSON.parse(localStorage.getItem('minigolf_save'))
        return raw && raw.v === 1 && raw.d?.bests?.[COURSES[0].key] === 7 && raw.d?.rounds >= 1
      } catch {
        return false
      }
    }),
  )

  // A best from the three-hole course (#141). Par there was 8, so a stored 5
  // is a score no nine-hole round can touch; kept, it would stand for ever,
  // in the game and on the hub's badge. The save is written exactly as the
  // old game wrote it — no course key — and read back through both readers.
  const stale = await page.evaluate(async () => {
    localStorage.setItem('minigolf_save', JSON.stringify({ v: 1, d: { best: 5, rounds: 4 } }))
    const { bestOn, loadGolfSave, recordRound } = await import('/games/minigolf/save.ts')
    const { COURSES } = await import('/games/minigolf/holes.ts')
    const { readStatuses } = await import('/games/shared/completion.ts')
    const read = () => {
      const save = loadGolfSave()
      return { save: { best: bestOn(save, COURSES[0]), rounds: save.rounds }, hub: readStatuses().minigolf.progress }
    }
    const before = read()
    recordRound(COURSES[0], 29)
    const after = read()
    return { before, after }
  })
  check(
    'a best from the old three-hole course is not a best on this one',
    stale.before.save.best === 0 && stale.before.hub === null,
    `game best ${stale.before.save.best}, hub badge ${JSON.stringify(stale.before.hub)}`,
  )
  check(
    'but the rounds played on it still count',
    stale.before.save.rounds === 4,
    `${stale.before.save.rounds} rounds`,
  )
  check(
    'and the next round on this course is the best',
    stale.after.save.best === 29 && stale.after.hub === 'Best 29',
    `game best ${stale.after.save.best}, hub badge ${JSON.stringify(stale.after.hub)}`,
  )

  // ------------------------------------------------------------ the courses
  //
  // #197. Three courses, picked from a card the Courses button opens. Each
  // check reads what the player sees: the label, the hint, the ice on the
  // screen and the snow in the air, with the Parkland as the control.

  /** Pixels of the Alpine's glacier ice: a strong blue no sky here reaches. */
  const ice = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              const { data } = window.__game.stage.readPixels()
              let n = 0
              for (let i = 0; i < data.length; i += 4) {
                if (data[i] < 90 && data[i + 2] > 210 && data[i + 1] > 100 && data[i + 1] < 190) n++
              }
              resolve(n)
            }),
          ),
        ),
    )
  const pickerShown = () =>
    page.evaluate(() => {
      const p = document.querySelector('.mg-picker')
      return {
        open: !!p && !p.hidden,
        courses: [...document.querySelectorAll('.mg-course')].map((b) => b.dataset.course),
      }
    })
  const playing = () =>
    page.evaluate(() => {
      const hint = document.querySelector('.mg-hint')
      return {
        course: window.__game.course().id,
        hole: window.__game.hole(),
        strokes: window.__game.strokes(),
        label: document.querySelector('.mg-hole').textContent,
        hint: hint.hidden ? null : hint.textContent,
        snow: window.__game.snow(),
      }
    })

  await page.evaluate(() => window.__game.goTo(0))
  await page.waitForTimeout(400)
  const parkland = { ...(await playing()), ice: await ice() }
  check(
    'the game opens on the Parkland, with no snow and no ice',
    parkland.course === 'parkland' && parkland.snow.flakes === 0 && parkland.ice < 50,
    `${parkland.label}; ${parkland.ice} ice pixels`,
  )

  const coursesBtn = await centreOf(page, '.mg-courses-btn')
  await hand.tap(PAD, coursesBtn.x, coursesBtn.y)
  await hand.settle()
  const listed = await pickerShown()
  check(
    'Courses opens a card of the three courses',
    listed.open && listed.courses.join() === 'parkland,alpine,desert',
    listed.courses.join(', '),
  )
  const alpineBtn = await centreOf(page, '.mg-course[data-course="alpine"]')
  await hand.tap(PAD, alpineBtn.x, alpineBtn.y)
  await hand.settle()
  await page.waitForTimeout(600)
  const alpine = { ...(await playing()), ice: await ice(), open: (await pickerShown()).open }
  check(
    'and a tap on the Alpine starts it from its first tee',
    !alpine.open && alpine.course === 'alpine' && alpine.hole === 0 && alpine.strokes === 0 && alpine.label.startsWith('Alpine 1/6'),
    alpine.label,
  )
  check('and its first tee says what ice and snow do', /ice/i.test(alpine.hint ?? '') && /snow/i.test(alpine.hint ?? ''), String(alpine.hint))
  check('and the ice is on the screen', alpine.ice > 2000, `${alpine.ice} ice pixels against ${parkland.ice} on the Parkland`)
  await page.waitForTimeout(600)
  const later = await playing()
  check(
    'and snow is falling',
    alpine.snow.flakes > 0 && later.snow.first && later.snow.first.y !== alpine.snow.first.y,
    `${alpine.snow.flakes} flakes; the first at y ${alpine.snow.first?.y.toFixed(2)} then ${later.snow.first?.y.toFixed(2)}`,
  )

  // By keyboard: C opens the card on the course being played; Space does
  // not putt behind it; Escape closes it; Tab and Enter choose.
  await page.keyboard.press('KeyC')
  await hand.settle()
  const cKey = await page.evaluate(() => ({ open: !document.querySelector('.mg-picker').hidden, focus: document.activeElement?.dataset?.course }))
  await page.keyboard.down('Space')
  await page.waitForTimeout(300)
  await page.keyboard.up('Space')
  await hand.settle()
  const behind = await state(page)
  check(
    'C opens the card, with the course being played in focus, and Space does not putt behind it',
    cKey.open && cKey.focus === 'alpine' && behind.strokes === 0 && behind.aim.power === 0,
    `focus ${cKey.focus}, ${behind.strokes} strokes`,
  )
  await page.keyboard.press('Escape')
  await hand.settle()
  check('and Escape closes it, on the same course', !(await pickerShown()).open && (await playing()).course === 'alpine')
  await page.keyboard.press('KeyC')
  await hand.settle()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await hand.settle()
  await page.waitForTimeout(600)
  const desert = { ...(await playing()), ice: await ice() }
  check(
    'and Tab then Enter picks the next course: the Desert, without snow or ice',
    desert.course === 'desert' && desert.label.startsWith('Desert 1/6') && desert.snow.flakes === 0 && desert.ice < 50,
    `${desert.label}; ${desert.ice} ice pixels`,
  )
  check('and its first tee says what sand does', /sand/i.test(desert.hint ?? ''), String(desert.hint))

  // The Desert's scorecard: one row per Desert hole, and a way to another course.
  const desertHoles = await page.evaluate(() => window.__game.course().holes.length)
  await page.evaluate((n) => {
    for (let i = 0; i < n; i++) window.__game.nextHole()
  }, desertHoles)
  await page.waitForTimeout(400)
  const card = await page.evaluate(() => ({
    title: document.querySelector('.mg-panel-title').textContent,
    rows: document.querySelectorAll('.mg-card-row').length,
    other: (() => {
      const b = [...document.querySelectorAll('.mg-panel-buttons button')].find((n) => n.textContent === 'Choose a course')
      return !!b && !b.hidden
    })(),
  }))
  check(
    "the Desert's scorecard has its own six holes, and offers another course",
    card.title === 'Desert scorecard' && card.rows === desertHoles && card.other,
    `${card.title}, ${card.rows} rows`,
  )
  const other = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.mg-panel-buttons button')].find((n) => n.textContent === 'Choose a course')
    const r = b.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })
  await hand.tap(PAD, other.x, other.y)
  await hand.settle()
  check('and Choose a course opens the card', (await pickerShown()).open)
  const parkBtn = await centreOf(page, '.mg-course[data-course="parkland"]')
  await hand.tap(PAD, parkBtn.x, parkBtn.y)
  await hand.settle()
  const home = await playing()
  check('and the Parkland is a tap away again', home.course === 'parkland' && home.hole === 0, home.label)

  // ------------------------------------------------------------- the sound

  await checkSound({
    page,
    check,
    selector: '.mg-sound-btn',
    play: async () => {
      await page.evaluate(() => window.__sound.effect())
      await page.waitForTimeout(350)
    },
  })

  await page.waitForTimeout(350)
  await resetAudio(page)
  await page.waitForTimeout(750)
  const music = await audioPeak(page)
  check(
    'course music is audible on its own',
    !music.missing && music.peak >= AUDIBLE,
    `peak ${music.peak?.toFixed(4)} against floor ${AUDIBLE}`,
  )
  await page.evaluate(() => window.__sound.silence())
  await page.waitForTimeout(MUTE_SETTLE_MS)
  await resetAudio(page)
  await page.waitForTimeout(400)
  const silenced = await audioPeak(page)
  check(
    'silencing the music leaves the room quiet',
    silenced.peak < AUDIBLE,
    `peak ${silenced.peak?.toExponential(2)} against floor ${AUDIBLE}`,
  )
  await resetAudio(page)
  await page.evaluate(() => window.__sound.effect())
  await page.waitForTimeout(250)
  const effectOnly = await audioPeak(page)
  check(
    'and golf effects remain audible on their own',
    effectOnly.peak >= AUDIBLE,
    `peak ${effectOnly.peak?.toFixed(4)} against floor ${AUDIBLE}`,
  )

  const soundClear = await page.evaluate(() => {
    const r = (sel) => document.querySelector(sel)?.getBoundingClientRect()
    const overlaps = (a, b) => !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    const sound = r('.mg-sound-btn')
    const others = ['.stage3d-back', '.mg-help-btn', '.mg-courses-btn', '.mg-status'].map(r)
    return !!sound && sound.left >= 0 && sound.right <= innerWidth && sound.bottom <= innerHeight && others.every((o) => !overlaps(sound, o))
  })
  check('the sound button sits on screen clear of the other HUD controls', soundClear)

  // ------------------------------------------------------- back to the hub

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
