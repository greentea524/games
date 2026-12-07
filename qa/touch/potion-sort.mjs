// Touch, framing, keyboard, audio, and persistence QA for Potion Sort (#192).
import {
  launchTouch,
  gameUrl,
  checker,
  checkSound,
  centreOf,
  PAD,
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
  for (const [w, h] of [[390, 844], [470, 600]]) {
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

  // Wait past noZoom's 300ms double-tap window so synthetic button click fires.
  await page.waitForTimeout(350)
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
