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

  const checkAllLevelsFit = async () =>
    page.evaluate(() => {
      const g = window.__game
      const bad = []
      for (let i = 0; i < 15; i++) {
        g.goTo(i)
        if (!g.flaskBoundsOnScreen()) bad.push(g.levelName())
      }
      return bad
    })

  const badUpright = await checkAllLevelsFit()
  check(
    'upright (390x844): every level frames all flasks on screen',
    badUpright.length === 0,
    badUpright.length ? `cropped: ${badUpright.join(', ')}` : '15 levels',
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
    'landscape (844x390): board reframes on resize and all 15 levels fit',
    badLandscape.length === 0 &&
      (Math.abs(posBefore.x - posAfter.x) > 1 ||
        Math.abs(posBefore.y - posAfter.y) > 1),
    badLandscape.length ? `cropped: ${badLandscape.join(', ')}` : '15 levels',
  )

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

  await page.evaluate(() => window.__game.goTo(14))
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
    '+ Flask expands Level 15 to 11 flasks, fits on 390x844, and caps at +1',
    afterAddFlask.count === 11 &&
      afterAddFlask.used === 1 &&
      !afterAddFlask.canAdd &&
      afterAddFlask.btnDisabled &&
      afterAddFlask.btnText.includes('(0)') &&
      afterAddFlask.fits,
    `count=${afterAddFlask.count}, btn=${afterAddFlask.btnText}`,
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
    afterExtraRestart.count === 10 &&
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
    const backRect = document.querySelector('.stage3d-back').getBoundingClientRect()
    const statusRect = document.querySelector('.ps-status').getBoundingClientRect()
    return {
      l1,
      l6,
      l15,
      clearOfBack: statusRect.left > backRect.right,
    }
  })
  check(
    'HUD difficulty pill updates across wave tiers and stays clear of Back on 390x844',
    !diffUi.l1.hidden &&
      diffUi.l1.text === 'Easy' &&
      diffUi.l1.tier === 'easy' &&
      !diffUi.l6.hidden &&
      diffUi.l6.text === 'Hard' &&
      diffUi.l6.tier === 'hard' &&
      diffUi.l6.count === 6 &&
      !diffUi.l15.hidden &&
      diffUi.l15.text === 'Hard' &&
      diffUi.clearOfBack,
    `L1=${diffUi.l1.text}, L6=${diffUi.l6.text}(${diffUi.l6.count}), L15=${diffUi.l15.text}`,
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
