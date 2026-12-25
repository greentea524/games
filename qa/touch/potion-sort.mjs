// Touch, framing, keyboard, audio, and persistence QA for Potion Sort (#192).
import {
  AUDIBLE,
  MUTE_SETTLE_MS,
  PAD,
  audioPeak,
  heard,
  centreOf,
  checkSound,
  checker,
  gameUrl,
  launchTouch,
  resetAudio,
} from './driver.mjs'

const { check, finish } = checker()
let ok = true

const state = (page) =>
  page.evaluate(() => {
    const g = window.__game
    const s = g.state()
    return {
      level: g.level(),
      name: g.levelName(),
      moves: s.moves,
      selected: g.selected(),
      focused: g.focused(),
      animating: g.isAnimating(),
      solved: g.isSolved(),
      stuck: g.isStuck(),
      lengths: s.flasks.map((f) => f.length),
    }
  })

const canvasMetrics = (page) =>
  page.evaluate(() => {
    const c = document.querySelector('#stage canvas')
    return {
      cssWidth: c.clientWidth,
      cssHeight: c.clientHeight,
      bufferWidth: c.width,
      bufferHeight: c.height,
      dpr: window.devicePixelRatio,
      viewport: { width: window.innerWidth, height: window.innerHeight },
    }
  })

async function waitIdle(page, timeoutMs = 5000) {
  await page.evaluate(async (limit) => {
    const deadline = performance.now() + limit
    while (window.__game.isAnimating() && performance.now() < deadline) {
      await new Promise((r) => requestAnimationFrame(r))
    }
  }, timeoutMs)
}

async function tapFlask(page, hand, index) {
  const pos = await page.evaluate(
    (i) => window.__game.flaskScreenPos(i),
    index,
  )
  if (!pos) throw new Error(`no screen position for flask ${index}`)
  await hand.tap(PAD, pos.x, pos.y)
  await hand.settle()
}

async function run() {
  console.log('\n### potion-sort ###\n')
  const t = await launchTouch(gameUrl('potion-sort'))
  const { page, hand } = t
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(1500)

  // ------------------------------------------------- stage & resize contract

  const m = await canvasMetrics(page)
  check(
    'the canvas fills the viewport rather than a fixed box',
    m.cssWidth === m.viewport.width && m.cssHeight === m.viewport.height,
    `canvas ${m.cssWidth}x${m.cssHeight}, viewport ${m.viewport.width}x${m.viewport.height}`,
  )
  check(
    'and its drawing buffer is scaled by DPR, capped at 2',
    m.bufferWidth === Math.round(m.cssWidth * Math.min(m.dpr, 2)) &&
      m.bufferWidth <= m.cssWidth * 2,
    `buffer ${m.bufferWidth}x${m.bufferHeight} at dpr ${m.dpr}`,
  )

  await page.setViewportSize({ width: 500, height: 700 })
  await page.waitForTimeout(400)
  const resized = await canvasMetrics(page)
  check(
    'the canvas follows a resize',
    resized.cssWidth === 500 && resized.cssHeight === 700,
    `${resized.cssWidth}x${resized.cssHeight}`,
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400)

  // ------------------------------------------------ framing across all levels

  const levelCount = await page.evaluate(() => window.__game.levelCount())
  const checkAllLevelsFit = async () =>
    page.evaluate(() => {
      const g = window.__game
      const bad = []
      for (let i = 0; i < g.levelCount(); i++) {
        g.goTo(i)
        if (!g.flaskBoundsOnScreen()) bad.push(g.levelName())
      }
      return bad
    })

  const badUpright = await checkAllLevelsFit()
  check(
    'upright (390x844): every level frames all flasks on screen',
    badUpright.length === 0,
    badUpright.length ? `cropped: ${badUpright.join(', ')}` : `${levelCount} levels`,
  )

  const posBefore = await page.evaluate(() => {
    window.__game.goTo(7)
    return window.__game.flaskScreenPos(0)
  })
  await page.setViewportSize({ width: 844, height: 390 })
  await page.waitForTimeout(500)
  const posAfter = await page.evaluate(() => window.__game.flaskScreenPos(0))
  const badLandscape = await checkAllLevelsFit()
  check(
    `landscape (844x390): board reframes on resize and all ${levelCount} levels fit`,
    badLandscape.length === 0 &&
      (Math.abs(posBefore.x - posAfter.x) > 1 ||
        Math.abs(posBefore.y - posAfter.y) > 1),
    badLandscape.length ? `cropped: ${badLandscape.join(', ')}` : `${levelCount} levels`,
  )

  // The top HUD grows on a phone, where the label takes two lines (#199). On
  // a narrow window that is also short the board is framed by its height,
  // and the camera must keep it under the HUD's lowest row.
  const underHud = async () =>
    page.evaluate(() => {
      const g = window.__game
      const hudBottom = Math.max(
        ...['.stage3d-back', '.ps-status', '.ps-help-btn', '.ps-actions', '.ps-mode-toggle'].map(
          (sel) => document.querySelector(sel).getBoundingClientRect().bottom,
        ),
      )
      const under = []
      let closest = Infinity
      for (let i = 0; i < g.levelCount(); i++) {
        g.goTo(i)
        const gap = g.flaskTopOnScreen() - hudBottom
        closest = Math.min(closest, gap)
        if (gap < 0) under.push(g.levelName())
      }
      return { under, closest, hudBottom }
    })
  for (const [w, h] of [[470, 600]]) {
    await page.setViewportSize({ width: w, height: h })
    await page.waitForTimeout(400)
    const r = await underHud()
    check(
      `${w}x${h}: no flask, lifted, reaches up under the HUD`,
      r.under.length === 0,
      r.under.length
        ? `under the HUD: ${r.under.slice(0, 5).join(', ')}`
        : `HUD ends at ${r.hudBottom.toFixed(0)}px, closest flask ${r.closest.toFixed(0)}px below`,
    )
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400)
  await page.evaluate(() => window.__game.goTo(0))
  await page.waitForTimeout(200)

  // ----------------------------------------- touch play, invalid, undo, reset

  await tapFlask(page, hand, 0)
  check(
    'tapping a non-empty flask lifts and selects it',
    (await state(page)).selected === 0,
  )

  await tapFlask(page, hand, 3)
  await waitIdle(page)
  const afterPour = await state(page)
  check(
    'tapping an empty target pours the top layer and increments moves',
    afterPour.moves === 1 &&
      afterPour.lengths[0] === 3 &&
      afterPour.lengths[3] === 1 &&
      afterPour.selected === null,
    `moves=${afterPour.moves}, lengths=${afterPour.lengths.join(',')}`,
  )

  // Invalid pour: flask 1 (amber) onto flask 3 (crimson).
  await tapFlask(page, hand, 1)
  await tapFlask(page, hand, 3)
  const afterInvalid = await state(page)
  check(
    'tapping a mismatched color rejects the pour without incrementing moves',
    afterInvalid.moves === 1 &&
      afterInvalid.lengths[3] === 1 &&
      afterInvalid.selected === null,
  )

  const undoBtn = await centreOf(page, '.ps-actions button:nth-child(1)')
  await hand.tap(PAD, undoBtn.x, undoBtn.y)
  await hand.settle()
  const afterUndo = await state(page)
  check(
    'the Undo button restores the poured layer',
    afterUndo.moves === 0 &&
      afterUndo.lengths[0] === 4 &&
      afterUndo.lengths[3] === 0,
  )

  await tapFlask(page, hand, 0)
  await tapFlask(page, hand, 3)
  await waitIdle(page)
  await page.waitForTimeout(350)
  const restartBtn = await centreOf(page, '.ps-actions button:nth-child(2)')
  await hand.tap(PAD, restartBtn.x, restartBtn.y)
  await hand.settle()
  const afterRestart = await state(page)
  check(
    'the Restart button resets the level to move 0',
    afterRestart.moves === 0 &&
      afterRestart.lengths[0] === 4 &&
      afterRestart.lengths[3] === 0,
  )

  // ------------------------------------ keyboard play & How to play dialog

  await page.evaluate(() => window.__game.goTo(0))
  await page.waitForTimeout(150)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  const keySelected = await state(page)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  await waitIdle(page)
  const keyPoured = await state(page)
  check(
    'keyboard arrow keys and Space select and pour across flasks',
    keySelected.selected === 0 &&
      keyPoured.moves === 1 &&
      keyPoured.lengths[3] === 1,
    `selected=${keySelected.selected}, moves=${keyPoured.moves}`,
  )

  await page.keyboard.press('KeyZ')
  check(
    'pressing Z undoes the keyboard pour',
    (await state(page)).moves === 0,
  )

  await page.keyboard.press('Shift+Slash')
  const helpOpened = await page.evaluate(() => {
    const h = document.querySelector('.ps-help')
    return h && !h.hidden && getComputedStyle(h).display !== 'none'
  })
  check('pressing ? opens the How to play panel', helpOpened)

  const helpCard = await centreOf(page, '.ps-help-card')
  await hand.tap(PAD, helpCard.x, helpCard.y)
  await hand.settle()
  const blockedUnderHelp = await page.evaluate(() => ({
    stillOpen: !document.querySelector('.ps-help').hidden,
    selected: window.__game.selected(),
  }))
  check(
    'tapping while How to play is open does not select flasks behind it',
    blockedUnderHelp.stillOpen && blockedUnderHelp.selected === null,
  )

  await page.keyboard.press('Escape')
  const helpClosed = await page.evaluate(() => ({
    hidden: document.querySelector('.ps-help').hidden,
    helpBtnFocused:
      document.activeElement === document.querySelector('.ps-help-btn'),
  }))
  check(
    'Escape closes How to play and releases button focus',
    helpClosed.hidden && !helpClosed.helpBtnFocused,
  )

  // ------------------------------------------------ the next pick, mid-pour

  // Two pours in a row, the second from a flask the first does not touch.
  // The game used to ignore every tap until a pour had finished.
  const plan = await page.evaluate(async () => {
    const g = window.__game
    g.restart()
    const P = await import('/games/potion-sort/puzzle.ts')
    const s0 = g.state()
    const first = P.solvePuzzle(s0.flasks).moves[0]
    const s1 = P.applyPour(s0, first.from, first.to).state
    for (let c = 0; c < s1.flasks.length; c++) {
      if (c === first.from || c === first.to) continue
      for (let d = 0; d < s1.flasks.length; d++) {
        if (d !== c && P.canPour(s1, c, d)) {
          const s2 = P.applyPour(s1, c, d).state
          return { first, second: { from: c, to: d }, expect: s2.flasks.map((f) => f.join(',')) }
        }
      }
    }
    return null
  })
  if (!plan) throw new Error('no second pour clear of the first on this board')

  // Three taps take about as long as a pour, so this was a race the machine
  // could lose. The game's frames stop six into the pour instead, and run on
  // once the pick has been read: a tap is acted on as it arrives, not on a frame.
  const holdFirstPour = async () => {
    await page.evaluate(() => {
      const g = window.__game
      g.deselect()
      g.restart()
      const real = window.requestAnimationFrame.bind(window)
      let frames = 0
      const held = []
      window.__inAir = new Promise((stopped) => {
        // A pour that never starts must fail the check, not hang the suite.
        setTimeout(stopped, 8000)
        window.requestAnimationFrame = (fn) =>
          real((now) => {
            if (g.isAnimating() && ++frames > 6) {
              held.push(fn)
              stopped()
            } else fn(now)
          })
      })
      window.__runOn = () => {
        window.requestAnimationFrame = real
        for (const fn of held) real(fn)
      }
    })
    await tapFlask(page, hand, plan.first.from)
    const target = await page.evaluate((i) => window.__game.flaskScreenPos(i), plan.first.to)
    await hand.tap(PAD, target.x, target.y)
    await page.evaluate(() => window.__inAir)
  }
  const tapHeld = async (index) => {
    const at = await page.evaluate((i) => window.__game.flaskScreenPos(i), index)
    // No `settle`, which waits for the frames that are stopped.
    await hand.tap(PAD, at.x, at.y)
  }

  await holdFirstPour()
  await tapHeld(plan.second.from)
  const midPour = await page.evaluate(async () => {
    const g = window.__game
    const picked = { animating: g.isAnimating(), selected: g.selected(), moves: g.state().moves }
    window.__runOn()
    // The lifted flask bobs; sample a few frames, since the bob crosses 0.
    let bob = 0
    for (let i = 0; i < 6 && g.isAnimating(); i++) {
      await new Promise((r) => requestAnimationFrame(r))
      bob = Math.max(bob, Math.abs(g.decorativeOffset()))
    }
    return { ...picked, bob, stillPouring: g.isAnimating() }
  })
  check(
    'a flask tapped while a pour plays is picked at once, and lifts and bobs before the pour lands',
    midPour.animating && midPour.selected === plan.second.from && midPour.moves === 0 && midPour.bob > 0.005,
    `animating=${midPour.animating} selected=${midPour.selected} bob=${midPour.bob.toFixed(3)}`,
  )

  // Again, with the second pour confirmed while the first is in the air.
  await waitIdle(page, 8000)
  await holdFirstPour()
  await tapHeld(plan.second.from)
  await tapHeld(plan.second.to)
  const queuedNow = await state(page)
  await page.evaluate(() => window.__runOn())
  await waitIdle(page, 8000)
  const afterBoth = await state(page)
  const landed = await page.evaluate(() => window.__game.state().flasks.map((f) => f.join(',')))
  check(
    'and tapping its target queues that pour, which runs as soon as the first lands',
    queuedNow.animating &&
      queuedNow.moves === 0 &&
      afterBoth.moves === 2 &&
      !afterBoth.animating &&
      afterBoth.selected === null &&
      landed.join('|') === plan.expect.join('|'),
    `moves ${queuedNow.moves} -> ${afterBoth.moves}`,
  )
  await page.evaluate(() => window.__game.restart())

  // ------------------------------------------------ hint assist & +1 extra flask

  await page.keyboard.press('KeyH')
  const hinted = await page.evaluate(() => ({
    hint: window.__game.activeHint(),
    usedAssist: window.__game.usedAssist(),
  }))
  check(
    'pressing H sets an active solver hint and marks the level assisted',
    hinted.hint !== null && hinted.usedAssist,
    hinted.hint ? `${hinted.hint.from} -> ${hinted.hint.to}` : 'none',
  )
  if (hinted.hint) {
    await tapFlask(page, hand, hinted.hint.from)
    await tapFlask(page, hand, hinted.hint.to)
    await waitIdle(page)
  }
  const afterHintPour = await page.evaluate(() => ({
    moves: window.__game.state().moves,
    hint: window.__game.activeHint(),
  }))
  check(
    'pouring the hinted move executes cleanly and clears the active hint',
    afterHintPour.moves === 1 && afterHintPour.hint === null,
  )

  // The largest board: nine colors and two empty flasks, twelve with + Flask.
  const largest = await page.evaluate(() => {
    const g = window.__game
    let best = 0
    let bestCount = 0
    for (let i = 0; i < g.levelCount(); i++) {
      g.goTo(i)
      const n = g.state().flasks.length
      if (n > bestCount) {
        best = i
        bestCount = n
      }
    }
    g.goTo(best)
    return { index: best, count: bestCount, name: g.levelName() }
  })
  await page.waitForTimeout(350)
  const addFlaskCenter = await centreOf(page, '.ps-add-flask-btn')
  await hand.tap(PAD, addFlaskCenter.x, addFlaskCenter.y)
  await hand.settle()
  const afterAddFlask = await page.evaluate(() => ({
    count: window.__game.state().flasks.length,
    used: window.__game.extraFlasksUsed(),
    canAdd: window.__game.canAddExtraFlask(),
    btnDisabled: document.querySelector('.ps-add-flask-btn')?.disabled,
    btnText: document.querySelector('.ps-add-flask-btn')?.textContent ?? '',
    fits: window.__game.flaskBoundsOnScreen(),
  }))
  check(
    `+ Flask grows the largest level (L${largest.index + 1} ${largest.name}) to 12 flasks, framed on 390x844, and caps at +1`,
    largest.count === 11 &&
      afterAddFlask.count === 12 &&
      afterAddFlask.used === 1 &&
      !afterAddFlask.canAdd &&
      afterAddFlask.btnDisabled &&
      afterAddFlask.btnText.includes('(0)') &&
      afterAddFlask.fits,
    `count=${afterAddFlask.count}, btn=${afterAddFlask.btnText}`,
  )

  // On the most crowded board a tap still finds the flask under it: pour the
  // back row's first flask into the added one, last in the front row.
  await page.waitForTimeout(350)
  await tapFlask(page, hand, 0)
  await tapFlask(page, hand, 11)
  await waitIdle(page)
  const crowdedPour = await state(page)
  check(
    'and on those 12 flasks, tapping a back flask then the new front one pours between them',
    crowdedPour.moves === 1 &&
      crowdedPour.lengths[0] < 4 &&
      crowdedPour.lengths[11] > 0,
    `moves=${crowdedPour.moves}, lengths=${crowdedPour.lengths.join(',')}`,
  )

  // Every flask on every board takes a tap on its own middle. The front row
  // used to take the back row's outer flasks, from the first two-row board.
  const missedPicks = await page.evaluate(async (largestIndex) => {
    const g = window.__game
    const frames = async (n) => {
      for (let k = 0; k < n; k++) await new Promise((r) => requestAnimationFrame(r))
    }
    const rect = g.stage.renderer.domElement.getBoundingClientRect()
    const firstOfSize = new Map()
    for (let i = 0; i < g.levelCount(); i++) {
      g.goTo(i)
      const n = g.state().flasks.length
      if (!firstOfSize.has(n)) firstOfSize.set(n, i)
    }
    const missed = []
    for (const [n, i] of firstOfSize) {
      for (const extra of [false, true]) {
        g.goTo(i)
        if (extra) g.addExtraFlask()
        await frames(2)
        for (let f = 0; f < g.state().flasks.length; f++) {
          const p = g.flaskScreenPos(f)
          const hit = g.pickAtClientPoint(p.x + rect.left, p.y + rect.top)
          if (hit !== f) missed.push(`${n + (extra ? 1 : 0)} flasks: ${f} took ${hit}`)
        }
      }
    }
    // Leave the largest level as the restart check below expects it: grown.
    g.goTo(largestIndex)
    g.addExtraFlask()
    return missed
  }, largest.index)
  check(
    "on every board size, a tap on a flask's middle picks that flask",
    missedPicks.length === 0,
    missedPicks.length ? missedPicks.slice(0, 6).join('; ') : '5 to 12 flasks',
  )

  await page.evaluate(() => window.__game.restart())
  await page.waitForTimeout(200)
  const afterExtraRestart = await page.evaluate(() => ({
    count: window.__game.state().flasks.length,
    used: window.__game.extraFlasksUsed(),
    canAdd: window.__game.canAddExtraFlask(),
  }))
  check(
    'restarting after + Flask restores the original flask count and allowance',
    afterExtraRestart.count === 11 &&
      afterExtraRestart.used === 0 &&
      afterExtraRestart.canAdd,
  )

  const diffUi = await page.evaluate(() => {
    const g = window.__game
    const readBadge = () => {
      const b = document.querySelector('.ps-diff')
      return {
        text: b?.textContent ?? '',
        tier: b?.dataset.difficulty ?? '',
        hidden: b?.hidden ?? true,
      }
    }
    g.goTo(0)
    const l1 = readBadge()
    g.goTo(5)
    const l6 = { ...readBadge(), count: g.state().flasks.length }
    g.goTo(14)
    const l15 = readBadge()
    g.goTo(g.levelCount() - 1)
    const last = readBadge()

    // Every level's label, with a three-digit move count written in as the
    // widest the line gets, must stay clear of the way back. On a phone the
    // label is a line of its own with tier and moves under it (#199); none
    // may wrap further than Level 1's does.
    const backRect = document.querySelector('.stage3d-back').getBoundingClientRect()
    const status = document.querySelector('.ps-status')
    const moves = document.querySelector('.ps-moves')
    const measure = (i) => {
      g.goTo(i)
      moves.textContent = 'Moves 135'
      return status.getBoundingClientRect()
    }
    const oneLine = measure(0).height
    const crowded = []
    let tightest = Infinity
    for (let i = 0; i < g.levelCount(); i++) {
      const rect = measure(i)
      const gap = rect.left - backRect.right
      tightest = Math.min(tightest, gap)
      if (gap <= 0 || rect.height > oneLine + 2) crowded.push(g.levelName())
    }
    g.goTo(g.levelCount() - 1)
    const label = document.querySelector('.ps-level')
    const lastLabel = label.textContent
    // Control: a 36-letter name, where the longest is 11, crowds the way back
    // even on a line of its own.
    measure(g.levelCount() - 1)
    label.textContent = lastLabel.replace(/·.*$/, '· Quintessence of the Philosophers Stone')
    const tooLong = status.getBoundingClientRect()
    const controlCrowded =
      tooLong.left - backRect.right <= 0 || tooLong.height > oneLine + 2
    g.goTo(0)
    return { l1, l6, l15, last, lastLabel, crowded, tightest, controlCrowded }
  })
  check(
    'HUD difficulty pill updates across wave tiers',
    !diffUi.l1.hidden &&
      diffUi.l1.text === 'Easy' &&
      diffUi.l1.tier === 'easy' &&
      !diffUi.l6.hidden &&
      diffUi.l6.text === 'Hard' &&
      diffUi.l6.tier === 'hard' &&
      diffUi.l6.count === 6 &&
      !diffUi.l15.hidden &&
      diffUi.l15.text === 'Hard' &&
      diffUi.last.text === 'Hard',
    `L1=${diffUi.l1.text}, L6=${diffUi.l6.text}(${diffUi.l6.count}), L15=${diffUi.l15.text}, last=${diffUi.last.text}`,
  )
  check(
    `every level's label, at ${levelCount} levels and 135 moves, fits without wrapping and clear of Back on 390x844`,
    diffUi.crowded.length === 0 && diffUi.lastLabel.startsWith(`Level ${levelCount}/${levelCount} · `),
    diffUi.crowded.length
      ? `crowded: ${diffUi.crowded.join(', ')}`
      : `${diffUi.lastLabel}; tightest gap ${diffUi.tightest.toFixed(0)} px`,
  )
  check(
    'control: a 36-letter level name would crowd Back',
    diffUi.controlCrowded,
  )

  // ---------------------------------------------------------- sound control

  await checkSound({
    page,
    check,
    selector: '.ps-sound-btn',
    play: async () => {
      await page.evaluate(() => window.__sound.effect())
      await page.waitForTimeout(300)
    },
  })

  // Workshop music plays on its own without effects, and can be silenced cleanly.
  await page.waitForTimeout(350)
  await resetAudio(page)
  const music = await heard(page)
  check(
    'workshop music is audible on its own',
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
  const effectOnly = await heard(page, 3000)
  check(
    'and effects remain audible on their own',
    effectOnly.peak >= AUDIBLE,
    `peak ${effectOnly.peak?.toFixed(4)} against floor ${AUDIBLE}`,
  )

  // ------------------------------------------------------- daily puzzle mode

  await page.evaluate(() => window.__game.goTo(0))
  await page.waitForTimeout(150)
  await tapFlask(page, hand, 0)
  await tapFlask(page, hand, 3)
  await waitIdle(page)
  await page.waitForTimeout(350)

  const dailyBtn = await centreOf(page, '.ps-mode-daily')
  await hand.tap(PAD, dailyBtn.x, dailyBtn.y)
  await hand.settle()
  const dailyEntered = await page.evaluate(() => ({
    mode: window.__game.mode(),
    moves: window.__game.state().moves,
    levelText: document.querySelector('.ps-level')?.textContent ?? '',
    diffHidden: document.querySelector('.ps-diff')?.hidden === true,
    fits: window.__game.flaskBoundsOnScreen(),
    emptyIdx: window.__game.state().flasks.findIndex((f) => f.length === 0),
  }))
  check(
    'switching to Daily loads today’s framed puzzle with 0 moves and hides the campaign badge',
    dailyEntered.mode === 'daily' &&
      dailyEntered.moves === 0 &&
      dailyEntered.levelText.startsWith('Daily · ') &&
      dailyEntered.diffHidden &&
      dailyEntered.fits &&
      dailyEntered.emptyIdx >= 0,
    dailyEntered.levelText,
  )

  await tapFlask(page, hand, 0)
  await tapFlask(page, hand, dailyEntered.emptyIdx)
  await waitIdle(page)
  const dailyPoured = await state(page)
  await page.keyboard.press('KeyZ')
  const dailyUndone = await state(page)
  check(
    'Daily mode supports pouring and undoing',
    dailyPoured.moves === 1 && dailyUndone.moves === 0,
  )

  await page.waitForTimeout(350)
  const campaignBtn = await centreOf(page, '.ps-mode-campaign')
  await hand.tap(PAD, campaignBtn.x, campaignBtn.y)
  await hand.settle()
  const backToCampaign = await page.evaluate(() => ({
    mode: window.__game.mode(),
    moves: window.__game.state().moves,
  }))
  check(
    'switching back to Campaign preserves in-progress campaign moves',
    backToCampaign.mode === 'campaign' && backToCampaign.moves === 1,
  )

  // ------------------------------------- level completion, save & reload

  await page.evaluate(async () => {
    const g = window.__game
    g.restart()
    const { solvePuzzle } = await import('/games/potion-sort/puzzle.ts')
    const { LEVELS } = await import('/games/potion-sort/levels.ts')
    const solution = solvePuzzle(LEVELS[0].flasks)
    for (const move of solution.moves) {
      g.selectOrPour(move.from)
      g.selectOrPour(move.to)
      const deadline = performance.now() + 4000
      while (g.isAnimating() && performance.now() < deadline) {
        await new Promise((r) => requestAnimationFrame(r))
      }
    }
  })

  const solvedState = await state(page)
  const clearUi = await page.evaluate(() => {
    const p = document.querySelector('.ps-panel')
    const raw = localStorage.getItem('potion_sort_save')
    let parsed = null
    try {
      parsed = raw ? JSON.parse(raw) : null
    } catch {
      parsed = null
    }
    return {
      panelVisible: p && !p.hidden && getComputedStyle(p).display !== 'none',
      saved: parsed,
    }
  })

  check(
    'completing level 1 shows the clear panel and saves progress',
    solvedState.solved &&
      clearUi.panelVisible &&
      clearUi.saved?.v === 1 &&
      clearUi.saved?.d?.reached >= 1 &&
      clearUi.saved?.d?.bestMoves?.['0'] > 0,
    `moves=${solvedState.moves}`,
  )

  await page.keyboard.press('Space')
  await page.waitForTimeout(250)
  const advanced = await state(page)
  check(
    'pressing Space on the clear panel advances to level 2',
    advanced.level === 1 && !advanced.solved,
    `level ${advanced.level + 1} (${advanced.name})`,
  )

  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(1000)
  check(
    'saved progress survives a reload',
    (await state(page)).level === 1,
    `resumed at level ${(await state(page)).level + 1}`,
  )

  // ------------------------------------------------------ Level Select (#200)

  // A player partway through chapter 2: levels 1–20 cleared, 21 reached.
  await page.evaluate(async () => {
    const { LEVELS_KEY } = await import('/games/potion-sort/levels.ts')
    const bestMoves = {}
    for (let i = 0; i < 20; i++) bestMoves[String(i)] = 30 + i
    const raw = JSON.parse(localStorage.getItem('potion_sort_save'))
    raw.d = { ...raw.d, reached: 20, completed: false, bestMoves, levelsKey: LEVELS_KEY }
    localStorage.setItem('potion_sort_save', JSON.stringify(raw))
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(1000)

  const levelsUi = () =>
    page.evaluate(() => {
      const d = document.querySelector('.ps-levels')
      const tab = document.querySelector('.ps-levels-tab[aria-selected="true"]')
      const active = document.activeElement
      return {
        open: !!d && !d.hidden && getComputedStyle(d).display !== 'none',
        expanded: document.querySelector('.ps-status').getAttribute('aria-expanded'),
        tabs: [...document.querySelectorAll('.ps-levels-range')].map((t) => t.textContent),
        tab: tab?.querySelector('.ps-levels-range').textContent ?? null,
        count: tab?.querySelector('.ps-levels-count').textContent ?? null,
        tiles: [...document.querySelectorAll('.ps-tile')].map((b) => ({
          n: Number(b.querySelector('.ps-tile-num').textContent),
          diff: b.querySelector('.ps-tile-diff').textContent,
          foot: b.querySelector('.ps-tile-foot').textContent,
          locked: b.getAttribute('aria-disabled') === 'true',
          current: b.getAttribute('aria-current') === 'true',
        })),
        focusedTile: active?.classList.contains('ps-tile')
          ? Number(active.querySelector('.ps-tile-num').textContent)
          : null,
        focusedTab: active?.classList.contains('ps-levels-tab')
          ? active.querySelector('.ps-levels-range').textContent
          : null,
        focusReleased: active === document.body || active === null,
      }
    })
  const rectOf = (selector, text) =>
    page.evaluate(
      ([sel, txt]) => {
        const nodes = [...document.querySelectorAll(sel)]
        const node = txt === undefined ? nodes[0] : nodes.find((n) => n.textContent.includes(txt))
        if (!node) return null
        const r = node.getBoundingClientRect()
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, bottom: r.bottom, left: r.left, right: r.right }
      },
      [selector, text],
    )
  // A tap's click comes after its touchend, later than the two frames
  // `settle` waits on a slow renderer, so wait for the click itself. A tap
  // the page answers with no click at all gives up after a second.
  //
  // Taps here may follow each other as fast as a player's. They used to be
  // spaced 320 ms apart, because `shared/noZoom.ts` swallowed the click of a
  // tap inside its double-tap window. It delivers that click itself now, and
  // `clicks.mjs` holds it to that.
  const tapAt = async (pos) => {
    await page.evaluate(() => {
      window.__tapClicked = false
      window.addEventListener('click', () => (window.__tapClicked = true), { once: true, capture: true })
    })
    await hand.tap(PAD, pos.x, pos.y)
    await page.waitForFunction(() => window.__tapClicked, null, { timeout: 1000 }).catch(() => {})
    await hand.settle()
  }
  /** The tile showing level `n`, on whichever tab is shown. */
  const tileRect = (n) =>
    page.evaluate((num) => {
      const b = [...document.querySelectorAll('.ps-tile')].find(
        (t) => t.querySelector('.ps-tile-num').textContent === String(num),
      )
      if (!b) return null
      b.scrollIntoView({ block: 'nearest' })
      const r = b.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    }, n)

  const resumed = await state(page)
  await tapAt(await rectOf('.ps-level'))
  const opened = await levelsUi()
  const tile = (ui, n) => ui.tiles.find((t) => t.n === n)
  check(
    'tapping the level label opens Level Select on the chapter being played',
    opened.open &&
      opened.expanded === 'true' &&
      resumed.level === 20 &&
      opened.tab === 'L16–35' &&
      opened.count === '5/20' &&
      opened.tiles.length === 20 &&
      opened.tiles[0].n === 16 &&
      tile(opened, 21)?.current,
    `resumed at ${resumed.level + 1}, tab ${opened.tab} ${opened.count}, ${opened.tiles.length} tiles`,
  )
  check(
    'each tile names its tier in words, and says cleared with a best, open, or locked',
    opened.tiles.every((t) => ['Easy', 'Medium', 'Hard'].includes(t.diff)) &&
      tile(opened, 20).foot === '✓ Best 49' &&
      tile(opened, 21).foot === 'Not cleared' &&
      !tile(opened, 21).locked &&
      tile(opened, 22).foot === 'Locked' &&
      tile(opened, 22).locked &&
      opened.tiles.filter((t) => t.locked).length === 14,
    `L20 "${tile(opened, 20)?.foot}", L21 "${tile(opened, 21)?.foot}", L22 "${tile(opened, 22)?.foot}"`,
  )

  await tapAt(await rectOf('.ps-levels-tab', 'L1–15'))
  const firstTab = await levelsUi()
  check(
    'tapping a chapter tab shows its levels',
    firstTab.tab === 'L1–15' &&
      firstTab.count === '15/15' &&
      firstTab.tiles.length === 15 &&
      firstTab.tiles.every((t) => !t.locked && t.foot.startsWith('✓ Best')),
    `${firstTab.tab} ${firstTab.count}`,
  )

  // Over the board, inside the card; then outside it, over + Flask, which on
  // this phone is under the dialog's backdrop. Closing on pointerdown let
  // that tap's click fall through and spend the extra flask.
  await tapAt(await rectOf('.ps-levels-chapter'))
  const underCard = { ui: await levelsUi(), game: await state(page) }
  const card = await rectOf('.ps-levels-card')
  const addFlask = await rectOf('.ps-add-flask-btn')
  const outside = addFlask.top > card.bottom ? addFlask : { x: 195, y: card.top - 20 }
  await tapAt(outside)
  const underBackdrop = {
    ui: await levelsUi(),
    game: await state(page),
    extra: await page.evaluate(() => window.__game.extraFlasksUsed()),
    hint: await page.evaluate(() => window.__game.activeHint()),
  }
  check(
    'a tap on the open dialog reaches no flask, and a tap outside its card closes it and presses nothing behind',
    underCard.ui.open &&
      underCard.game.selected === null &&
      outside === addFlask &&
      !underBackdrop.ui.open &&
      underBackdrop.game.selected === null &&
      underBackdrop.extra === 0 &&
      underBackdrop.hint === null &&
      underBackdrop.game.level === 20,
    `card: open=${underCard.ui.open} selected=${underCard.game.selected}; outside: open=${underBackdrop.ui.open} extra flasks=${underBackdrop.extra}`,
  )

  await tapAt(await rectOf('.ps-level'))
  await tapAt(await rectOf('.ps-levels-tab', 'L36–60'))
  await tapAt(await tileRect(40))
  const lockedTap = { ui: await levelsUi(), game: await state(page) }
  check(
    'tapping a locked level does nothing',
    lockedTap.ui.open && lockedTap.ui.tab === 'L36–60' && lockedTap.game.level === 20,
  )

  await tapAt(await rectOf('.ps-levels-tab', 'L1–15'))
  await tapAt(await tileRect(3))
  const jumped = { ui: await levelsUi(), game: await state(page) }
  check(
    'tapping an unlocked level closes the dialog and starts that level',
    !jumped.ui.open && jumped.game.level === 2 && jumped.game.moves === 0,
    `level ${jumped.game.level + 1} (${jumped.game.name})`,
  )

  // By keyboard: L opens on the current tile, arrows move, Enter jumps.
  await page.keyboard.press('KeyL')
  const keyOpened = await levelsUi()
  await page.keyboard.press('ArrowRight')
  const keyRight = await levelsUi()
  await page.keyboard.press('ArrowUp')
  const keyUp = await levelsUi()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('KeyH')
  await page.keyboard.press('KeyZ')
  const keysBehind = await page.evaluate(() => ({
    hint: window.__game.activeHint(),
    open: !document.querySelector('.ps-levels').hidden,
  }))
  check(
    'L opens Level Select with focus on the current level, and arrow keys move through tiles and tabs',
    keyOpened.open &&
      keyOpened.focusedTile === 3 &&
      keyRight.focusedTile === 4 &&
      keyUp.focusedTab === 'L1–15',
    `focus ${keyOpened.focusedTile} -> ${keyRight.focusedTile} -> tab ${keyUp.focusedTab}`,
  )
  check(
    'and game keys do nothing behind it',
    keysBehind.open && keysBehind.hint === null,
  )
  await page.keyboard.press('Enter')
  const keyJumped = { ui: await levelsUi(), game: await state(page) }
  await page.keyboard.press('Space')
  const afterSpace = await levelsUi()
  check(
    'Enter on a tile starts that level, and lets go of focus so Space plays the board',
    !keyJumped.ui.open &&
      keyJumped.game.level === 3 &&
      keyJumped.ui.focusReleased &&
      !afterSpace.open,
    `level ${keyJumped.game.level + 1}, focus released ${keyJumped.ui.focusReleased}`,
  )

  await page.keyboard.press('Escape')
  await page.keyboard.press('KeyL')
  await page.keyboard.press('Escape')
  const escaped = await levelsUi()
  check(
    'Escape closes Level Select and releases focus',
    !escaped.open && escaped.expanded === 'false' && escaped.focusReleased,
  )

  // From the Daily Puzzle: a jump keeps the daily board for the way back.
  await page.evaluate(async () => {
    const g = window.__game
    g.enterDaily()
    const { solvePuzzle } = await import('/games/potion-sort/puzzle.ts')
    const [move] = solvePuzzle(g.state().flasks).moves
    g.selectOrPour(move.from)
    g.selectOrPour(move.to)
    const deadline = performance.now() + 4000
    while (g.isAnimating() && performance.now() < deadline) {
      await new Promise((r) => requestAnimationFrame(r))
    }
  })
  await tapAt(await rectOf('.ps-level'))
  await tapAt(await tileRect(2))
  const fromDaily = await page.evaluate(() => {
    const g = window.__game
    const there = { mode: g.mode(), level: g.level() }
    g.enterDaily()
    return { there, dailyMoves: g.state().moves }
  })
  check(
    'choosing a level from the Daily Puzzle goes to the campaign and keeps the daily board',
    fromDaily.there.mode === 'campaign' && fromDaily.there.level === 1 && fromDaily.dailyMoves === 1,
    `${fromDaily.there.mode} level ${fromDaily.there.level + 1}; daily moves ${fromDaily.dailyMoves}`,
  )
  await page.evaluate(() => window.__game.enterCampaign())

  // Landscape: the card fits the height and its grid scrolls.
  await page.setViewportSize({ width: 844, height: 390 })
  await page.waitForTimeout(400)
  await page.keyboard.press('KeyL')
  await tapAt(await rectOf('.ps-levels-tab', 'L36–60'))
  const landscape = await page.evaluate(() => {
    const c = document.querySelector('.ps-levels-card').getBoundingClientRect()
    const close = document.querySelector('.ps-levels-close').getBoundingClientRect()
    const g = document.querySelector('.ps-levels-grid')
    const tabs = [...document.querySelectorAll('.ps-levels-tab')].map((t) => t.getBoundingClientRect())
    return {
      inView: c.top >= 0 && c.bottom <= innerHeight && close.top >= 0,
      scrolls: g.scrollHeight > g.clientHeight + 4,
      tabHeight: Math.min(...tabs.map((t) => t.height)),
      tileHeight: Math.min(...[...g.children].map((t) => t.getBoundingClientRect().height)),
    }
  })
  check(
    'landscape (844x390): the dialog fits, its grid scrolls, and tabs and tiles are 44px or more',
    landscape.inView && landscape.scrolls && landscape.tabHeight >= 44 && landscape.tileHeight >= 44,
    `tabs ${landscape.tabHeight.toFixed(0)}px, tiles ${landscape.tileHeight.toFixed(0)}px, scrolls ${landscape.scrolls}`,
  )
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)

  // ------------------------------------------------- chapter benches (#201)
  //
  // Each chapter is played on a bench of its own. `bench_test.ts` holds the
  // colours as written; this reads the desk as drawn, under the game's lights,
  // in the strip in front of the rack where nothing else stands.

  const deskTone = () =>
    page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              const { data, width, height } = window.__game.stage.readPixels()
              // Rows are bottom-up: the bottom twentieth of the picture.
              const rows = Math.max(1, Math.floor(height / 20))
              const sum = [0, 0, 0]
              for (let i = 0; i < width * rows * 4; i += 4) {
                sum[0] += data[i]
                sum[1] += data[i + 1]
                sum[2] += data[i + 2]
              }
              resolve(sum.map((v) => v / (width * rows)))
            }),
          ),
        ),
    )
  const firstOfChapter = [0, 15, 35, 60, 85]
  const benches = []
  for (const level of firstOfChapter) {
    await page.evaluate((l) => window.__game.goTo(l), level)
    benches.push({
      level,
      name: await page.evaluate(() => window.__game.benchName()),
      tone: await deskTone(),
    })
  }
  let nearest = { d: Infinity, pair: '' }
  for (let i = 0; i < benches.length; i++) {
    for (let j = i + 1; j < benches.length; j++) {
      const d = Math.hypot(...benches[i].tone.map((v, k) => v - benches[j].tone[k]))
      if (d < nearest.d) nearest = { d, pair: `${benches[i].name} / ${benches[j].name}` }
    }
  }
  check(
    'each chapter is drawn on a bench of its own',
    new Set(benches.map((b) => b.name)).size === 5 && nearest.d >= 12,
    `closest drawn desks ${nearest.pair}, ${nearest.d.toFixed(1)} apart in RGB`,
  )

  // The bench's textures are made per chapter, so turning chapters must give
  // the old ones back. Counted after one tour of all five, then after two more.
  const memory = () => page.evaluate(() => ({ ...window.__game.stage.renderer.info.memory }))
  const tour = async () => {
    for (const level of firstOfChapter) {
      await page.evaluate((l) => window.__game.goTo(l), level)
      await deskTone()
    }
  }
  await tour()
  const before = await memory()
  await tour()
  await tour()
  const after = await memory()
  check(
    'turning chapters leaks no textures or geometry',
    after.textures === before.textures && after.geometries === before.geometries,
    `textures ${before.textures} → ${after.textures}, geometries ${before.geometries} → ${after.geometries}`,
  )
  await page.evaluate(() => window.__game.goTo(0))

  // ------------------------------------------------- Esc is never cancelled (#239)

  // YouTube Playables forbids cancelling Esc, and the game still uses it: it
  // puts a lifted flask down, and closes How to play and Level Select. Each
  // press is a cancelable keydown from the focused element, read back.
  const pressEsc = () =>
    page.evaluate(() => {
      const ev = new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        bubbles: true,
        cancelable: true,
      })
      ;(document.activeElement ?? document.body).dispatchEvent(ev)
      return ev.defaultPrevented
    })
  await page.evaluate(() => {
    const g = window.__game
    g.goTo(0)
    const from = g.state().flasks.findIndex((f) => f.length > 0)
    g.selectOrPour(from)
  })
  const liftedBefore = (await state(page)).selected
  const escInPlay = await pressEsc()
  const liftedAfter = (await state(page)).selected
  await page.keyboard.press('Shift+Slash')
  const escInHelp = await pressEsc()
  const helpAfterEsc = await page.evaluate(() => document.querySelector('.ps-help').hidden)
  await page.keyboard.press('KeyL')
  const levelsBeforeEsc = await page.evaluate(() => !document.querySelector('.ps-levels').hidden)
  const escInLevels = await pressEsc()
  const levelsAfterEsc = await page.evaluate(() => document.querySelector('.ps-levels').hidden)
  check(
    'Esc is never cancelled: in play, in How to play, in Level Select',
    !escInPlay && !escInHelp && !escInLevels,
    `defaultPrevented: play ${escInPlay}, help ${escInHelp}, levels ${escInLevels}`,
  )
  check(
    'and each Esc still does its job',
    liftedBefore !== null &&
      liftedAfter === null &&
      helpAfterEsc &&
      levelsBeforeEsc &&
      levelsAfterEsc,
    `flask ${liftedBefore} -> ${liftedAfter}, help closed ${helpAfterEsc}, levels ${levelsBeforeEsc} -> closed ${levelsAfterEsc}`,
  )

  // ---------------------------------------- the top bar at every shape (#239)

  // YouTube's examples run from 9:32 to 32:9, and the overlap followed the
  // width: at 225 the label covered the way back and the actions ran off the
  // left edge into How to play. At each shape, with the widest label any
  // level has, three-digit moves and "Sound: Off", no two controls overlap,
  // each is on the screen, and every level's lifted flask is under the bar.
  const topBar = () =>
    page.evaluate(() => {
      const g = window.__game
      const names = {
        '.stage3d-back': 'way back',
        '.ps-help-btn': 'How to play',
        '.ps-status': 'label',
        '.ps-actions': 'actions',
        '.ps-mode-toggle': 'mode toggle',
      }
      g.goTo(g.levelCount() - 1)
      document.querySelector('.ps-moves').textContent = 'Moves 135'
      const sound = document.querySelector('.ps-sound-btn')
      const soundWas = sound.textContent
      sound.textContent = 'Sound: Off'
      const boxes = Object.entries(names).map(([sel, name]) => {
        const r = document.querySelector(sel).getBoundingClientRect()
        return { name, l: r.left, t: r.top, r: r.right, b: r.bottom }
      })
      sound.textContent = soundWas
      const problems = []
      for (const b of boxes) {
        if (b.l < 0 || b.t < 0 || b.r > innerWidth || b.b > innerHeight) {
          problems.push(`${b.name} off screen`)
        }
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i]
          const c = boxes[j]
          if (a.l < c.r && c.l < a.r && a.t < c.b && c.t < a.b) {
            problems.push(`${a.name} over ${c.name}`)
          }
        }
      }
      const hudBottom = Math.max(...boxes.map((b) => b.b))
      const under = []
      for (let i = 0; i < g.levelCount(); i++) {
        g.goTo(i)
        if (g.flaskTopOnScreen() < hudBottom) under.push(g.levelName())
      }
      g.goTo(0)
      return { problems, under, hudBottom }
    })
  for (const [w, h] of [[225, 800], [390, 844], [844, 390], [700, 700], [1600, 450]]) {
    await page.setViewportSize({ width: w, height: h })
    await page.waitForTimeout(400)
    const bar = await topBar()
    check(
      `${w}x${h}: the top bar's controls neither overlap nor leave the screen`,
      bar.problems.length === 0,
      bar.problems.length ? bar.problems.join(', ') : `bar ends at ${bar.hudBottom.toFixed(0)}px`,
    )
    check(
      `${w}x${h}: and every level's flasks stay under it`,
      bar.under.length === 0,
      bar.under.length ? `under the bar: ${bar.under.slice(0, 5).join(', ')}` : 'all levels',
    )
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400)

  // ---------------------------------------- end-of-campaign & reload (#255)

  const checkCardFits = (panelSel, cardSel) =>
    page.evaluate(
      ([pSel, cSel]) => {
        const panel = document.querySelector(pSel)
        const card = document.querySelector(cSel)
        if (!panel || panel.hidden || !card) return { problems: ['panel hidden'] }
        const cr = card.getBoundingClientRect()
        const btns = [...card.querySelectorAll('button')].filter((b) => !b.hidden)
        const rects = btns.map((b) => {
          const r = b.getBoundingClientRect()
          return { text: b.textContent.trim(), l: r.left, t: r.top, r: r.right, b: r.bottom }
        })
        const problems = []
        if (cr.left < -1 || cr.top < -1 || cr.right > innerWidth + 1 || cr.bottom > innerHeight + 1) {
          problems.push(`card ${cr.width.toFixed(0)}x${cr.height.toFixed(0)} out of ${innerWidth}x${innerHeight}`)
        }
        for (const b of rects) {
          if (b.l < cr.left - 1 || b.r > cr.right + 1 || b.t < 0 || b.b > innerHeight + 1) {
            problems.push(`"${b.text}" clipped`)
          }
        }
        for (let i = 0; i < rects.length; i++) {
          for (let j = i + 1; j < rects.length; j++) {
            const a = rects[i]
            const c = rects[j]
            if (a.l < c.r - 0.5 && c.l < a.r - 0.5 && a.t < c.b - 0.5 && c.t < a.b - 0.5) {
              problems.push(`"${a.text}" over "${c.text}"`)
            }
          }
        }
        return { problems, buttons: rects.map((b) => b.text) }
      },
      [panelSel, cardSel],
    )

  const readSavedCampaign = () =>
    page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem('potion_sort_save') || 'null')
      const d = raw?.d
      return {
        completed: d?.completed === true,
        reached: d?.reached ?? -1,
        bestCount: d?.bestMoves ? Object.keys(d.bestMoves).length : 0,
      }
    })

  // Seed levels 1–99 cleared so clearing level 100 completes the campaign.
  await page.evaluate(async () => {
    const { LEVELS_KEY } = await import('/games/potion-sort/levels.ts')
    const bestMoves = {}
    for (let i = 0; i < 99; i++) bestMoves[String(i)] = 20 + (i % 10)
    const raw = JSON.parse(localStorage.getItem('potion_sort_save') || '{"v":1,"d":{}}')
    raw.d = { ...raw.d, reached: 99, completed: false, bestMoves, levelsKey: LEVELS_KEY }
    localStorage.setItem('potion_sort_save', JSON.stringify(raw))
  })
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(900)

  // Clear level 100 using real moves (adding the allowed helper flask keeps solver instant).
  await page.evaluate(async () => {
    const g = window.__game
    g.addExtraFlask()
    const { solvePuzzle } = await import('/games/potion-sort/puzzle.ts')
    const solution = solvePuzzle(g.state().flasks)
    for (const move of solution.moves) {
      g.selectOrPour(move.from)
      g.selectOrPour(move.to)
      const deadline = performance.now() + 4000
      while (g.isAnimating() && performance.now() < deadline) {
        await new Promise((r) => requestAnimationFrame(r))
      }
    }
  })
  await page.waitForTimeout(250)

  const l100Panel = await page.evaluate(() => {
    const p = document.querySelector('.ps-panel')
    const body = document.querySelector('.ps-panel .ps-panel-body')?.textContent ?? ''
    const buttons = [...document.querySelectorAll('.ps-panel .ps-panel-actions button')]
      .filter((b) => !b.hidden)
      .map((b) => b.textContent.trim())
    return {
      visible: !!p && !p.hidden && getComputedStyle(p).display !== 'none',
      body,
      buttons,
    }
  })
  check(
    'clearing level 100 says there are no more campaign levels and offers Play Daily, Levels and Play again',
    l100Panel.visible &&
      /no more campaign levels/i.test(l100Panel.body) &&
      l100Panel.buttons.join('|') === 'Play Daily|Levels|Play again',
    `${l100Panel.buttons.join(' / ')} — "${l100Panel.body.slice(0, 72)}"`,
  )

  // Fit check on Level 100 clear panel across all 5 Playables shapes.
  const l100FitProblems = []
  for (const [w, h] of [[225, 800], [390, 844], [844, 390], [700, 700], [1600, 450]]) {
    await page.setViewportSize({ width: w, height: h })
    await page.waitForTimeout(250)
    const fit = await checkCardFits('.ps-panel', '.ps-panel-card')
    if (fit.problems.length) l100FitProblems.push(`${w}x${h}: ${fit.problems.join(', ')}`)
  }
  check(
    'level 100 clear panel fits 225x800, 390x844, 844x390, 700x700 and 1600x450 with no overlap',
    l100FitProblems.length === 0,
    l100FitProblems.join('; ') || 'all 5 shapes',
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(250)

  const gameMode = () => page.evaluate(() => window.__game.mode())

  // Tap Levels from Level 100 clear panel -> opens Level Select with completed header.
  await tapAt(await rectOf('.ps-panel .ps-panel-actions button', 'Levels'))
  const l100LevelsHeader = await page.evaluate(() => ({
    open: !document.querySelector('.ps-levels').hidden,
    summary: document.querySelector('.ps-levels-summary')?.textContent?.trim() ?? '',
  }))
  check(
    'Levels button on level 100 clear panel opens Level Select marking the completed campaign',
    l100LevelsHeader.open &&
      l100LevelsHeader.summary === '100 of 100 cleared · Campaign complete',
    l100LevelsHeader.summary,
  )
  await page.keyboard.press('Escape')

  // Keyboard Space on Level 100 clear panel triggers Play Daily.
  await page.evaluate(() => document.querySelector('.ps-panel .ps-panel-actions .ps-btn-primary')?.focus())
  await page.keyboard.press('Space')
  await page.waitForTimeout(200)
  const l100DailyMode = await gameMode()
  check(
    'Space on level 100 clear panel hands off to Play Daily',
    l100DailyMode === 'daily',
    `mode=${l100DailyMode}`,
  )

  // Return to solved level 100 and click Play again -> restarts at level 1 keeping completed save.
  await page.evaluate(() => window.__game.enterCampaign())
  await page.waitForTimeout(200)
  await page.locator('.ps-panel .ps-panel-actions button', { hasText: 'Play again' }).click()
  await page.waitForTimeout(200)
  const afterPlayAgain = { mode: await gameMode(), game: await state(page), save: await readSavedCampaign() }
  check(
    'Play again on level 100 clear panel restarts from level 1 without wiping completed save or bests',
    afterPlayAgain.mode === 'campaign' &&
      afterPlayAgain.game.level === 0 &&
      afterPlayAgain.save.completed &&
      afterPlayAgain.save.bestCount === 100,
    `mode=${afterPlayAgain.mode}, level=${afterPlayAgain.game.level + 1}, completed=${afterPlayAgain.save.completed}, bests=${afterPlayAgain.save.bestCount}`,
  )

  // Reloading with save.completed === true shows the completed-campaign dialog.
  const reloadCompleted = async () => {
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('#stage canvas')
    await page.waitForTimeout(900)
  }
  await reloadCompleted()
  const reopenUi = await page.evaluate(() => {
    const d = document.querySelector('.ps-complete')
    const body = document.querySelector('.ps-complete-body')?.textContent ?? ''
    const buttons = [...document.querySelectorAll('.ps-complete button')].map((b) =>
      b.textContent.trim(),
    )
    return {
      visible: !!d && !d.hidden && getComputedStyle(d).display !== 'none',
      body,
      buttons,
    }
  })
  check(
    'reloading with a completed save shows the completed-campaign panel instead of silently dropping onto level 1',
    reopenUi.visible &&
      /no more campaign levels/i.test(reopenUi.body) &&
      reopenUi.buttons.join('|') === 'Play Daily|Choose a level|Replay from level 1',
    reopenUi.buttons.join(' / '),
  )

  // Fit check on completed-campaign panel across all 5 Playables shapes.
  const completeFitProblems = []
  for (const [w, h] of [[225, 800], [390, 844], [844, 390], [700, 700], [1600, 450]]) {
    await page.setViewportSize({ width: w, height: h })
    await page.waitForTimeout(250)
    const fit = await checkCardFits('.ps-complete', '.ps-complete-card')
    if (fit.problems.length) completeFitProblems.push(`${w}x${h}: ${fit.problems.join(', ')}`)
  }
  check(
    'completed-campaign panel fits 225x800, 390x844, 844x390, 700x700 and 1600x450 with no overlap',
    completeFitProblems.length === 0,
    completeFitProblems.join('; ') || 'all 5 shapes',
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(250)

  // Esc dismisses the completed-campaign panel without calling preventDefault().
  const completeBeforeEsc = await page.evaluate(
    () => !document.querySelector('.ps-complete').hidden,
  )
  const escOnComplete = await pressEsc()
  const completeHiddenAfterEsc = await page.evaluate(
    () => document.querySelector('.ps-complete').hidden,
  )
  check(
    'Esc on the completed-campaign panel closes it and never calls preventDefault()',
    completeBeforeEsc && !escOnComplete && completeHiddenAfterEsc,
    `wasOpen=${completeBeforeEsc}, defaultPrevented=${escOnComplete}, closed=${completeHiddenAfterEsc}`,
  )

  // Action 1 (tap): Play Daily
  await reloadCompleted()
  await tapAt(await rectOf('.ps-complete button', 'Play Daily'))
  const tapDaily = {
    closed: await page.evaluate(() => document.querySelector('.ps-complete').hidden),
    mode: await gameMode(),
    save: await readSavedCampaign(),
  }
  check(
    'completed-campaign panel: tapping Play Daily opens Daily and preserves completed save',
    tapDaily.closed &&
      tapDaily.mode === 'daily' &&
      tapDaily.save.completed &&
      tapDaily.save.bestCount === 100,
    `mode=${tapDaily.mode}, bests=${tapDaily.save.bestCount}`,
  )

  // Action 2 (keyboard): ArrowRight + Enter on Choose a level -> opens Level Select
  await reloadCompleted()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(200)
  const keyChoose = {
    completeClosed: await page.evaluate(() => document.querySelector('.ps-complete').hidden),
    levelsOpen: await page.evaluate(() => !document.querySelector('.ps-levels').hidden),
    summary: await page.evaluate(
      () => document.querySelector('.ps-levels-summary')?.textContent?.trim() ?? '',
    ),
    save: await readSavedCampaign(),
  }
  check(
    'completed-campaign panel: ArrowRight + Enter on Choose a level opens Level Select with complete header',
    keyChoose.completeClosed &&
      keyChoose.levelsOpen &&
      keyChoose.summary === '100 of 100 cleared · Campaign complete' &&
      keyChoose.save.completed &&
      keyChoose.save.bestCount === 100,
    keyChoose.summary,
  )

  // Action 3 (click): Replay from level 1
  await reloadCompleted()
  await page.locator('.ps-complete button', { hasText: 'Replay from level 1' }).click()
  await page.waitForTimeout(200)
  const clickReplay = {
    closed: await page.evaluate(() => document.querySelector('.ps-complete').hidden),
    mode: await gameMode(),
    game: await state(page),
    save: await readSavedCampaign(),
  }
  check(
    'completed-campaign panel: clicking Replay from level 1 starts level 1 while keeping completed & bestMoves',
    clickReplay.closed &&
      clickReplay.mode === 'campaign' &&
      clickReplay.game.level === 0 &&
      clickReplay.game.moves === 0 &&
      clickReplay.save.completed &&
      clickReplay.save.bestCount === 100,
    `mode=${clickReplay.mode}, level=${clickReplay.game.level + 1}, completed=${clickReplay.save.completed}, bests=${clickReplay.save.bestCount}`,
  )

  // Action 4 (keyboard Space on default primary Play Daily)
  await reloadCompleted()
  await page.keyboard.press('Space')
  await page.waitForTimeout(200)
  const keyDaily = {
    closed: await page.evaluate(() => document.querySelector('.ps-complete').hidden),
    mode: await gameMode(),
  }
  check(
    'completed-campaign panel: pressing Space launches Play Daily',
    keyDaily.closed && keyDaily.mode === 'daily',
    `mode=${keyDaily.mode}`,
  )
  await page.evaluate(() => window.__game.goTo(0))

  // -------------------------------------------------- hub link & hidden panel

  check(
    'there is a way back to the hub',
    await page.evaluate(() => {
      const a = document.querySelector('.stage3d-back')
      return !!a && a.getAttribute('href').includes('/games/')
    }),
  )
  check(
    'the clear panel is genuinely hidden during play',
    await page.evaluate(() => {
      const p = document.querySelector('.ps-panel')
      return p.hidden && getComputedStyle(p).display === 'none'
    }),
  )

  ok = finish(t.log) && ok
  await t.browser.close()
}

await run()
process.exit(ok ? 0 : 1)
