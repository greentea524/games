// Potion Sort game-specific YouTube Playables QA checks (#241).
//
// Invoked automatically by `npm run qa:playables -- potion-sort` after the
// generic #235 checks pass. Runs inside the cross-origin YouTube Playables
// iframe harness under YouTube's CSP and mocked `ytgame` SDK.
import {
  PLAYABLES_VIEWPORTS,
  countShaders,
  launchPlayables,
  startPlayablesServers,
} from './harness.mjs'

const FLASK_CAPACITY = 4

// ------------------------------------------------ minimal pure-JS board solver

function topRun(flask) {
  if (flask.length === 0) return 0
  const top = flask[flask.length - 1]
  let n = 0
  for (let i = flask.length - 1; i >= 0; i--) {
    if (flask[i] !== top) break
    n++
  }
  return n
}

function isMonochrome(flask) {
  return flask.length > 0 && topRun(flask) === flask.length
}

function isComplete(flask) {
  return flask.length === FLASK_CAPACITY && topRun(flask) === FLASK_CAPACITY
}

function isBoardSolved(flasks) {
  return flasks.every((f) => f.length === 0 || isComplete(f))
}

function boardScore(flasks) {
  let score = 0
  for (const f of flasks) {
    if (f.length === 0) continue
    let transitions = 0
    for (let i = 1; i < f.length; i++) {
      if (f[i] !== f[i - 1]) transitions++
    }
    score += transitions * 2 + (isComplete(f) ? 0 : 1)
  }
  return score
}

function canonicalKey(flasks) {
  return flasks
    .map((f) => f.join(','))
    .sort()
    .join('|')
}

/**
 * Weighted A* solver matching `potion-sort/puzzle.ts` pour rules so the
 * Playables suite can solve any campaign board with real pointer/touch clicks
 * against the compiled bundle (without importing TypeScript sources).
 */
function solveFlasks(initialFlasks, maxStates = 60000) {
  const start = initialFlasks.map((f) => [...f])
  if (isBoardSolved(start)) return []

  const visited = new Set([canonicalKey(start)])
  // Simple min-heap on priority `g + 2.5 * h`.
  const heap = [{ flasks: start, moves: [], g: 0, f: 2.5 * boardScore(start) }]
  const push = (node) => {
    heap.push(node)
    let i = heap.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (heap[p].f <= heap[i].f) break
      ;[heap[p], heap[i]] = [heap[i], heap[p]]
      i = p
    }
  }
  const pop = () => {
    const top = heap[0]
    const last = heap.pop()
    if (heap.length > 0) {
      heap[0] = last
      let i = 0
      for (;;) {
        const l = i * 2 + 1
        const r = l + 1
        let smallest = i
        if (l < heap.length && heap[l].f < heap[smallest].f) smallest = l
        if (r < heap.length && heap[r].f < heap[smallest].f) smallest = r
        if (smallest === i) break
        ;[heap[i], heap[smallest]] = [heap[smallest], heap[i]]
        i = smallest
      }
    }
    return top
  }

  let explored = 0
  while (heap.length > 0 && explored < maxStates) {
    const cur = pop()
    explored++
    const { flasks } = cur
    let emptyTargetUsed = false

    for (let from = 0; from < flasks.length; from++) {
      const src = flasks[from]
      if (src.length === 0 || isComplete(src)) continue
      const srcMono = isMonochrome(src)
      const color = src[src.length - 1]
      const run = topRun(src)

      for (let to = 0; to < flasks.length; to++) {
        if (from === to) continue
        const dst = flasks[to]
        if (dst.length >= FLASK_CAPACITY) continue
        if (dst.length === 0) {
          if (srcMono || emptyTargetUsed) continue
        } else if (dst[dst.length - 1] !== color) {
          continue
        }
        const count = Math.min(run, FLASK_CAPACITY - dst.length)
        if (count <= 0) continue

        if (dst.length === 0) emptyTargetUsed = true
        const next = flasks.map((f) => [...f])
        for (let k = 0; k < count; k++) next[to].push(next[from].pop())

        const moves = [...cur.moves, { from, to, color, count }]
        if (isBoardSolved(next)) return moves

        const key = canonicalKey(next)
        if (visited.has(key)) continue
        visited.add(key)
        const g = cur.g + 1
        push({ flasks: next, moves, g, f: g + 2.5 * boardScore(next) })
      }
    }
  }
  return null
}

// ------------------------------------------------ frame interaction helpers

async function waitIdle(frame, timeoutMs = 6000) {
  await frame.evaluate(async (limit) => {
    const deadline = performance.now() + limit
    while (window.__game?.isAnimating() && performance.now() < deadline) {
      await new Promise((r) => requestAnimationFrame(r))
    }
  }, timeoutMs)
}

async function waitForSaveData(session, prevCount, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const snap = await session.sdk.snapshot()
    if ((snap?.saveDataCalls.length ?? 0) > prevCount) return snap
    await session.page.waitForTimeout(80)
  }
  return session.sdk.snapshot()
}

function parsePotionCloudSave(rawBlob) {
  if (typeof rawBlob !== 'string' || !rawBlob) return null
  try {
    const blob = JSON.parse(rawBlob)
    if (blob?.v !== 1 || typeof blob.keys !== 'object' || !blob.keys) return null
    const rawEntry = blob.keys.potion_sort_save
    if (typeof rawEntry !== 'string') return null
    const env = JSON.parse(rawEntry)
    if (env?.v !== 1 || typeof env.d !== 'object' || !env.d) return null
    return { blob, envelope: env, data: env.d }
  } catch {
    return null
  }
}

async function clickOrTapSelector(session, selector, mode) {
  const box = await session.frame.evaluate((sel) => {
    const el = document.querySelector(sel)
    if (!el) return null
    el.scrollIntoView({ block: 'center', inline: 'center' })
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height }
  }, selector)
  if (!box || box.width <= 0 || box.height <= 0) {
    throw new Error(`element not clickable/visible: ${selector}`)
  }
  if (mode === 'touch') {
    await session.touch.tap(box.x, box.y)
    await session.touch.settle()
  } else {
    await session.mouse.click(box.x, box.y)
    await session.page.waitForTimeout(80)
  }
}

async function pressEscapeChecked(session) {
  await session.frame.evaluate(() => {
    window.__psEscSeen = false
    window.__psEscPrevented = false
    window.__psEscListener = (e) => {
      if (e.key === 'Escape') {
        window.__psEscSeen = true
        if (e.defaultPrevented) window.__psEscPrevented = true
      }
    }
    window.addEventListener('keydown', window.__psEscListener)
  })
  await session.page.keyboard.press('Escape')
  await session.page.waitForTimeout(100)
  return session.frame.evaluate(() => {
    window.removeEventListener('keydown', window.__psEscListener)
    return { seen: window.__psEscSeen, prevented: window.__psEscPrevented }
  })
}

async function inspectDialogLayout(frame, dialogSel, cardSel, requiredBtns = []) {
  return frame.evaluate(
    ([dSel, cSel, btnSels]) => {
      const dialog = document.querySelector(dSel)
      const card = document.querySelector(cSel)
      if (!dialog || dialog.hidden || !card) {
        return { open: false, problems: [`${dSel} not open`] }
      }
      const cr = card.getBoundingClientRect()
      const problems = []
      if (cr.left < -1 || cr.right > innerWidth + 1) {
        problems.push(`card x [${cr.left.toFixed(0)}, ${cr.right.toFixed(0)}] exceeds 0..${innerWidth}`)
      }
      if (card.scrollWidth > card.clientWidth + 2) {
        problems.push(`card overflows horizontally (${card.scrollWidth} > ${card.clientWidth})`)
      }
      // For flex-column fixed-height dialogs (Level Select), the card itself must also fit vertically.
      if (dSel === '.ps-levels' && (cr.top < -1 || cr.bottom > innerHeight + 1)) {
        problems.push(`levels card y [${cr.top.toFixed(0)}, ${cr.bottom.toFixed(0)}] exceeds 0..${innerHeight}`)
      }
      const rects = []
      for (const sel of btnSels) {
        for (const el of card.querySelectorAll(sel)) {
          if (el.hidden) continue
          const r = el.getBoundingClientRect()
          const label = (el.textContent ?? '').trim().replace(/\s+/g, ' ')
          if (r.width <= 0 || r.height <= 0) {
            problems.push(`"${label}" has zero size`)
            continue
          }
          if (r.left < -1 || r.right > innerWidth + 1 || r.left < cr.left - 1 || r.right > cr.right + 1) {
            problems.push(`"${label}" clipped horizontally (${r.left.toFixed(0)}..${r.right.toFixed(0)})`)
          }
          if (dSel === '.ps-levels' && (r.top < cr.top - 1 || r.bottom > cr.bottom + 1)) {
            problems.push(`"${label}" clipped vertically`)
          }
          rects.push({ label, l: r.left, t: r.top, r: r.right, b: r.bottom })
        }
      }
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i]
          const b = rects[j]
          if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) {
            problems.push(`"${a.label}" overlaps "${b.label}"`)
          }
        }
      }
      return { open: true, problems }
    },
    [dialogSel, cardSel, requiredBtns],
  )
}

/**
 * Classifies flasks into rows using their rendered screen Y positions so tests
 * can assert that a board truly spans two rows and that back-row flasks were
 * interacted with by real pointer/touch coordinates.
 */
async function flaskRowInfo(frame) {
  return frame.evaluate(() => {
    const count = window.__game.state().flasks.length
    const positions = []
    for (let i = 0; i < count; i++) {
      positions.push(window.__game.flaskScreenPos(i))
    }
    const ys = positions.map((p) => p?.y ?? 0)
    const minY = Math.min(...ys)
    const maxY = Math.max(...ys)
    const midY = (minY + maxY) / 2
    const twoRows = maxY - minY > 25
    const backIndices = []
    const frontIndices = []
    positions.forEach((p, i) => {
      if (!p) return
      if (twoRows && p.y < midY) backIndices.push(i)
      else frontIndices.push(i)
    })
    return { count, positions, twoRows, backIndices, frontIndices, rowSpreadPx: maxY - minY }
  })
}

async function solveCurrentLevelByInput(session, mode) {
  const initial = await session.frame.evaluate(() => window.__game.state().flasks)
  const moves = solveFlasks(initial)
  if (!moves || moves.length === 0) {
    throw new Error('failed to compute solution for current level')
  }

  const rows = await flaskRowInfo(session.frame)
  const backSet = new Set(rows.backIndices)
  const frontSet = new Set(rows.frontIndices)
  let backHits = 0
  let frontHits = 0

  const hitFlask = async (index) => {
    const pos = await session.frame.evaluate((i) => window.__game.flaskScreenPos(i), index)
    if (!pos) throw new Error(`no screen position for flask ${index}`)
    if (backSet.has(index)) backHits++
    if (frontSet.has(index)) frontHits++
    if (mode === 'touch') {
      await session.touch.tap(pos.x, pos.y, 70)
      await session.touch.settle()
    } else {
      await session.mouse.click(pos.x, pos.y)
      await session.frame.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
      )
    }
  }

  let expectedMoves = await session.frame.evaluate(() => window.__game.state().moves)
  for (const move of moves) {
    await waitIdle(session.frame)
    await hitFlask(move.from)
    const selectedOk = await session.frame.evaluate(async (idx) => {
      const deadline = performance.now() + 1000
      while (window.__game.selected() !== idx && performance.now() < deadline) {
        await new Promise((r) => requestAnimationFrame(r))
      }
      return window.__game.selected() === idx
    }, move.from)
    if (!selectedOk) break
    await hitFlask(move.to)
    expectedMoves++
    const movedOk = await session.frame.evaluate(async (wantMoves) => {
      const deadline = performance.now() + 5000
      while (
        (window.__game.isAnimating() || window.__game.state().moves < wantMoves) &&
        performance.now() < deadline
      ) {
        await new Promise((r) => requestAnimationFrame(r))
      }
      return window.__game.state().moves >= wantMoves
    }, expectedMoves)
    if (!movedOk) break
  }

  const endState = await session.frame.evaluate(() => ({
    solved: window.__game.isSolved(),
    moves: window.__game.state().moves,
    level: window.__game.level(),
    panelVisible: !document.querySelector('.ps-panel')?.hidden,
  }))

  return {
    ...endState,
    expectedMoves: moves.length,
    twoRows: rows.twoRows,
    rowSpreadPx: rows.rowSpreadPx,
    backHits,
    frontHits,
  }
}

async function verifyDialogsAcrossViewports(session, mode, viewports = PLAYABLES_VIEWPORTS) {
  const failures = []
  const escPrevented = []

  for (const vp of viewports) {
    await session.resizeFrame(vp.width, vp.height)

    // --- How to play ---
    await clickOrTapSelector(session, '.ps-help-btn', mode)
    const helpLayout = await inspectDialogLayout(session.frame, '.ps-help', '.ps-help-card', [
      '.ps-help-close',
    ])
    if (!helpLayout.open || helpLayout.problems.length) {
      failures.push(`${vp.label} How to play: ${helpLayout.problems.join(', ')}`)
    }
    if (mode === 'mouse') {
      const esc = await pressEscapeChecked(session)
      const closedByEsc = await session.frame.evaluate(
        () => Boolean(document.querySelector('.ps-help')?.hidden),
      )
      if (!closedByEsc) failures.push(`${vp.label} How to play did not close on Esc`)
      if (esc.prevented) escPrevented.push(`${vp.label} How to play`)
      await clickOrTapSelector(session, '.ps-help-btn', mode)
    }
    await clickOrTapSelector(session, '.ps-help-close', mode)
    const helpClosed = await session.frame.evaluate(
      () => Boolean(document.querySelector('.ps-help')?.hidden),
    )
    if (!helpClosed) failures.push(`${vp.label} How to play did not close on ${mode}`)

    // --- Level Select ---
    await clickOrTapSelector(session, '.ps-status', mode)
    const levelsLayout = await inspectDialogLayout(session.frame, '.ps-levels', '.ps-levels-card', [
      '.ps-levels-close',
      '.ps-levels-tab',
    ])
    if (!levelsLayout.open || levelsLayout.problems.length) {
      failures.push(`${vp.label} Level Select: ${levelsLayout.problems.join(', ')}`)
    }
    if (mode === 'mouse') {
      const esc = await pressEscapeChecked(session)
      const closedByEsc = await session.frame.evaluate(
        () => Boolean(document.querySelector('.ps-levels')?.hidden),
      )
      if (!closedByEsc) failures.push(`${vp.label} Level Select did not close on Esc`)
      if (esc.prevented) escPrevented.push(`${vp.label} Level Select`)
      await clickOrTapSelector(session, '.ps-status', mode)
    }
    await clickOrTapSelector(session, '.ps-levels-close', mode)
    const levelsClosed = await session.frame.evaluate(
      () => Boolean(document.querySelector('.ps-levels')?.hidden),
    )
    if (!levelsClosed) failures.push(`${vp.label} Level Select did not close on ${mode}`)
  }

  return { failures, escPrevented }
}

// ------------------------------------------------ main game-specific suite

export async function runGamePlayablesChecks({ dir, quiet = false }) {
  const checks = []
  const check = (label, pass, note) => {
    checks.push({ label, pass: Boolean(pass), note })
    if (!quiet) {
      console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${label}${note ? ' — ' + note : ''}`)
    }
  }

  if (!quiet) console.log('\n### qa:playables: potion-sort (game-specific) ###\n')

  const servers = await startPlayablesServers({ dir })
  let capturedLevelsKey = null
  const allErrors = []
  let totalStorageOps = 0

  const collectHealth = async (label, session) => {
    const probes = await session.probes.snapshot()
    totalStorageOps += probes?.storageOps.length ?? 0
    if (session.log.pageErrors.length) allErrors.push(`${label} pageErrors: ${session.log.pageErrors.join('; ')}`)
    if (session.log.consoleErrors.length) allErrors.push(`${label} consoleErrors: ${session.log.consoleErrors.join('; ')}`)
    if (session.log.badStatuses.length) allErrors.push(`${label} badStatuses: ${session.log.badStatuses.join('; ')}`)
    if (session.log.requestFailures.length) allErrors.push(`${label} requestFailures: ${session.log.requestFailures.join('; ')}`)
    if ((probes?.cspViolations.length ?? 0) > 0) allErrors.push(`${label} cspViolations: ${probes.cspViolations.length}`)
  }

  try {
    // ------------------------------------------------------------------
    // Session A: Mouse alone (hasTouch: false) — solve L1, inspect saveData,
    //            solve two-row L4 (including back-row flasks), dialogs by
    //            click + Esc across all 5 Playables shapes.
    // ------------------------------------------------------------------
    const mouseSession = await launchPlayables({
      servers,
      frameSize: { width: 700, height: 700 },
      hasTouch: false,
      isMobile: false,
      sdkOptions: { initialAudioEnabled: true, loadDataMode: 'resolve', initialData: '' },
      gameQuery: 'qa=1',
    })

    try {
      await mouseSession.waitForGameReady(5000)
      await mouseSession.page.waitForTimeout(250)

      const beforeL1Saves = (await mouseSession.sdk.snapshot())?.saveDataCalls.length ?? 0
      const l1Mouse = await solveCurrentLevelByInput(mouseSession, 'mouse')
      check(
        'mouse alone solves level 1 inside the Playables iframe',
        l1Mouse.solved && l1Mouse.panelVisible && l1Mouse.moves === l1Mouse.expectedMoves,
        `moves=${l1Mouse.moves}, panel=${l1Mouse.panelVisible}`,
      )

      await waitForSaveData(mouseSession, beforeL1Saves, 3000)
      const l1Saved = await mouseSession.savedData()
      const parsedL1 = parsePotionCloudSave(l1Saved.last)
      capturedLevelsKey = parsedL1?.data.levelsKey ?? null
      check(
        'saveData receives updated Potion Sort progress after clearing level 1',
        Boolean(parsedL1) &&
          parsedL1.data.reached >= 1 &&
          parsedL1.data.bestMoves?.['0'] === l1Mouse.moves &&
          parsedL1.data.completed === false,
        parsedL1
          ? `reached=${parsedL1.data.reached}, bestMoves[0]=${parsedL1.data.bestMoves?.['0']}, bytes=${l1Saved.last?.length ?? 0}`
          : `raw=${String(l1Saved.last).slice(0, 120)}`,
      )

      // Dismiss clear panel, jump to Level 4 (Distill — 7 flasks, always 2 rows)
      // and solve it by mouse alone, proving back-row flask picking works.
      await mouseSession.frame.evaluate(() => {
        window.__game.goTo(3)
      })
      await waitIdle(mouseSession.frame)
      await mouseSession.page.waitForTimeout(150)

      const beforeL4Saves = (await mouseSession.sdk.snapshot())?.saveDataCalls.length ?? 0
      const l4Mouse = await solveCurrentLevelByInput(mouseSession, 'mouse')
      await waitForSaveData(mouseSession, beforeL4Saves, 3000)
      const l4Saved = parsePotionCloudSave((await mouseSession.savedData()).last)
      check(
        'mouse alone solves a two-row board (level 4) including back-row flasks and saves progress',
        l4Mouse.solved &&
          l4Mouse.twoRows &&
          l4Mouse.backHits > 0 &&
          l4Mouse.frontHits > 0 &&
          l4Saved?.data.reached >= 4 &&
          l4Saved?.data.bestMoves?.['3'] === l4Mouse.moves,
        `moves=${l4Mouse.moves}, twoRows=${l4Mouse.twoRows} (${l4Mouse.rowSpreadPx.toFixed(0)}px), backClicks=${l4Mouse.backHits}, frontClicks=${l4Mouse.frontHits}, savedBest3=${l4Saved?.data.bestMoves?.['3']}`,
      )

      // The score is the number of levels cleared: 1, then 2, though the
      // second was level 4. Level 1 again, cleared again, sends nothing.
      const scoresSent = async () => (await mouseSession.sdk.snapshot()).sendScoreCalls.map((c) => c.value)
      const twoCleared = await scoresSent()
      await mouseSession.frame.evaluate(() => {
        window.__game.goTo(0)
      })
      await waitIdle(mouseSession.frame)
      await mouseSession.page.waitForTimeout(150)
      const replay = await solveCurrentLevelByInput(mouseSession, 'mouse')
      await mouseSession.page.waitForTimeout(300)
      const afterReplay = await scoresSent()
      check(
        'sendScore sends the number of levels cleared, once for each new one and never for a replay',
        twoCleared.join() === '1,2' && replay.solved && replay.level === 0 && afterReplay.join() === '1,2',
        `sent ${twoCleared.join(', ') || 'nothing'}; after a replay ${afterReplay.join(', ') || 'nothing'}`,
      )

      // Advance back off the clear panel so HUD buttons are unobstructed for dialog checks.
      await mouseSession.frame.evaluate(() => {
        window.__game.goTo(0)
      })
      await mouseSession.page.waitForTimeout(150)

      const mouseDialogs = await verifyDialogsAcrossViewports(mouseSession, 'mouse')
      check(
        'How to play and Level Select open/close by click and uncancelled Esc at all 5 shapes',
        mouseDialogs.failures.length === 0 && mouseDialogs.escPrevented.length === 0,
        mouseDialogs.failures.length
          ? mouseDialogs.failures.slice(0, 4).join('; ')
          : mouseDialogs.escPrevented.length
            ? `Esc prevented: ${mouseDialogs.escPrevented.join(', ')}`
            : 'all 5 shapes clean (click + Esc)',
      )

      await collectHealth('mouse', mouseSession)
    } finally {
      await mouseSession.close()
    }

    // ------------------------------------------------------------------
    // Session B: Touch alone (hasTouch: true, isMobile: true) — mid-pour
    //            resize upright -> wide, solve two-row board by touch alone,
    //            and open/close dialogs by tap across all 5 shapes.
    // ------------------------------------------------------------------
    const touchSession = await launchPlayables({
      servers,
      frameSize: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      sdkOptions: { initialAudioEnabled: true, loadDataMode: 'resolve', initialData: '' },
      gameQuery: 'qa=1',
    })

    try {
      await touchSession.waitForGameReady(5000)
      await touchSession.page.waitForTimeout(250)

      // Mid-pour resize: start a real touch pour on upright 390x844, resize
      // to wide 844x390 while animating, verify pour lands cleanly and board stays framed.
      const beforePour = await touchSession.frame.evaluate(() => ({
        flasks: window.__game.state().flasks.map((f) => [...f]),
        moves: window.__game.state().moves,
      }))
      const firstMove = solveFlasks(beforePour.flasks)?.[0]
      if (!firstMove) throw new Error('no opening pour found for mid-pour resize test')

      const srcPos = await touchSession.frame.evaluate(
        (i) => window.__game.flaskScreenPos(i),
        firstMove.from,
      )
      const dstPos = await touchSession.frame.evaluate(
        (i) => window.__game.flaskScreenPos(i),
        firstMove.to,
      )
      await touchSession.touch.tap(srcPos.x, srcPos.y, 70)
      await touchSession.touch.settle()
      await touchSession.touch.tap(dstPos.x, dstPos.y, 70)

      // Confirm the pour is genuinely in flight before resizing.
      const animatingDuringPour = await touchSession.frame.evaluate(async () => {
        const deadline = performance.now() + 600
        while (!window.__game.isAnimating() && performance.now() < deadline) {
          await new Promise((r) => requestAnimationFrame(r))
        }
        return window.__game.isAnimating()
      })
      await touchSession.resizeFrame(844, 390)
      await waitIdle(touchSession.frame)

      const afterPour = await touchSession.frame.evaluate(() => ({
        flasks: window.__game.state().flasks.map((f) => [...f]),
        moves: window.__game.state().moves,
        level: window.__game.level(),
        framed: window.__game.flaskBoundsOnScreen(),
        animating: window.__game.isAnimating(),
      }))

      const expectedSrcLen = beforePour.flasks[firstMove.from].length - firstMove.count
      const expectedDstLen = beforePour.flasks[firstMove.to].length + firstMove.count
      const pourPreserved =
        afterPour.level === 0 &&
        afterPour.moves === beforePour.moves + 1 &&
        afterPour.flasks[firstMove.from].length === expectedSrcLen &&
        afterPour.flasks[firstMove.to].length === expectedDstLen &&
        afterPour.flasks[firstMove.to][expectedDstLen - 1] === firstMove.color
      check(
        'resizing upright (390x844) to wide (844x390) mid-pour preserves the pour, board, and framing',
        animatingDuringPour && pourPreserved && afterPour.framed && !afterPour.animating,
        `animatingAtResize=${animatingDuringPour}, moves=${beforePour.moves}->${afterPour.moves}, dstLen=${afterPour.flasks[firstMove.to].length}/${expectedDstLen}, framed=${afterPour.framed}`,
      )

      // Return to portrait phone and solve a two-row board (Level 4 · Distill) by touch alone.
      await touchSession.resizeFrame(390, 844)
      await touchSession.frame.evaluate(() => {
        window.__game.goTo(3)
      })
      await waitIdle(touchSession.frame)
      await touchSession.page.waitForTimeout(150)

      const beforeTouchL4Saves = (await touchSession.sdk.snapshot())?.saveDataCalls.length ?? 0
      const l4Touch = await solveCurrentLevelByInput(touchSession, 'touch')
      await waitForSaveData(touchSession, beforeTouchL4Saves, 3000)
      const touchSaved = parsePotionCloudSave((await touchSession.savedData()).last)
      check(
        'touch alone solves a two-row board (level 4) including back-row flasks and saves progress',
        l4Touch.solved &&
          l4Touch.twoRows &&
          l4Touch.backHits > 0 &&
          l4Touch.frontHits > 0 &&
          touchSaved?.data.bestMoves?.['3'] === l4Touch.moves,
        `moves=${l4Touch.moves}, twoRows=${l4Touch.twoRows} (${l4Touch.rowSpreadPx.toFixed(0)}px), backTaps=${l4Touch.backHits}, frontTaps=${l4Touch.frontHits}, savedBest3=${touchSaved?.data.bestMoves?.['3']}`,
      )

      // Return to Level 1 to keep the clear panel closed while checking dialogs by tap. The
      // layout was measured at all 5 shapes by the mouse run; a tap is asked at the narrowest.
      await touchSession.frame.evaluate(() => {
        window.__game.goTo(0)
      })
      await touchSession.page.waitForTimeout(150)

      const touchDialogs = await verifyDialogsAcrossViewports(
        touchSession,
        'touch',
        PLAYABLES_VIEWPORTS.filter((vp) => vp.width === 225),
      )
      check(
        'How to play and Level Select open and close by tap at the narrowest shape',
        touchDialogs.failures.length === 0,
        touchDialogs.failures.length
          ? touchDialogs.failures.slice(0, 4).join('; ')
          : 'clean (tap)',
      )

      await collectHealth('touch', touchSession)
    } finally {
      await touchSession.close()
    }

    // ------------------------------------------------------------------
    // Session C: Reloading a completed cloud save shows end-of-campaign
    //            state (#255) and hands off cleanly to Daily without
    //            wiping `completed` or `bestMoves`.
    // ------------------------------------------------------------------
    const bestMoves = {}
    for (let i = 0; i < 100; i++) bestMoves[String(i)] = 10 + (i % 15)
    const completedPayload = {
      v: 1,
      d: {
        reached: 99,
        completed: true,
        bestMoves,
        levelsKey: capturedLevelsKey ?? '',
        daily: {
          lastCompletedDate: '',
          streak: 0,
          bestStreak: 0,
          bestMovesForDate: 0,
          dailyKey: '',
        },
      },
    }
    const completedCloudBlob = JSON.stringify({
      v: 1,
      keys: { potion_sort_save: JSON.stringify(completedPayload) },
    })

    const completeSession = await launchPlayables({
      servers,
      frameSize: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      sdkOptions: {
        initialAudioEnabled: true,
        loadDataMode: 'resolve',
        initialData: completedCloudBlob,
      },
      gameQuery: 'qa=1',
    })

    try {
      await completeSession.waitForGameReady(5000)
      await completeSession.page.waitForTimeout(200)

      const completeState = await completeSession.frame.evaluate(() => {
        const dlg = document.querySelector('.ps-complete')
        const body = dlg?.querySelector('.ps-complete-body')?.textContent?.trim() ?? ''
        const buttons = [...(dlg?.querySelectorAll('.ps-panel-actions button') ?? [])]
          .filter((b) => !b.hidden)
          .map((b) => (b.textContent ?? '').trim())
        return {
          open: Boolean(dlg && !dlg.hidden),
          level: window.__game.level(),
          body,
          buttons,
        }
      })

      check(
        'reloading a completed cloud save shows the end-of-campaign state instead of level 1',
        completeState.open &&
          completeState.level === 99 &&
          /no more campaign levels/i.test(completeState.body) &&
          completeState.buttons.join(' / ') === 'Play Daily / Choose a level / Replay from level 1',
        `open=${completeState.open}, level=${completeState.level + 1}, buttons="${completeState.buttons.join(' / ')}"`,
      )

      const completeNarrowFits = []
      for (const vp of PLAYABLES_VIEWPORTS) {
        await completeSession.resizeFrame(vp.width, vp.height)
        const layout = await inspectDialogLayout(
          completeSession.frame,
          '.ps-complete',
          '.ps-complete-card',
          ['.ps-panel-actions button'],
        )
        if (!layout.open || layout.problems.length) {
          completeNarrowFits.push(`${vp.label}: ${layout.problems.join(', ')}`)
        }
      }
      check(
        'completed-campaign dialog fits all 5 Playables shapes with no overflow or overlap',
        completeNarrowFits.length === 0,
        completeNarrowFits.length ? completeNarrowFits.slice(0, 3).join('; ') : 'all 5 shapes clean',
      )

      await completeSession.resizeFrame(390, 844)
      let afterDaily = { mode: 'unknown', completeClosed: false }
      let summaryText = ''
      if (completeState.open) {
        await clickOrTapSelector(completeSession, '.ps-complete .ps-btn-primary', 'touch')
        afterDaily = await completeSession.frame.evaluate(() => ({
          mode: window.__game.mode(),
          completeClosed: Boolean(document.querySelector('.ps-complete')?.hidden),
        }))
        // Open Level Select from Daily to confirm completed campaign summary is preserved.
        await clickOrTapSelector(completeSession, '.ps-status', 'touch')
        summaryText = await completeSession.frame.evaluate(
          () => document.querySelector('.ps-levels-summary')?.textContent?.trim() ?? '',
        )
      }
      check(
        'Play Daily on completed cloud save enters Daily mode while preserving completed progress',
        completeState.open &&
          afterDaily.mode === 'daily' &&
          afterDaily.completeClosed &&
          /100 of 100 cleared.*Campaign complete/i.test(summaryText),
        completeState.open
          ? `mode=${afterDaily.mode}, summary="${summaryText}"`
          : 'completed-campaign dialog never opened',
      )

      await collectHealth('completed-save', completeSession)
    } finally {
      await completeSession.close()
    }

    // ------------------------------------------------------------------
    // Session D: The start-up. Opened on a saved level, because that builds
    //            the flasks a second time before anything is drawn, and a
    //            shader started for the first set would be made again.
    // ------------------------------------------------------------------
    const savedLevel = 40
    const startSession = await launchPlayables({
      servers,
      frameSize: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      sdkOptions: {
        initialAudioEnabled: true,
        loadDataMode: 'resolve',
        initialData: JSON.stringify({
          v: 1,
          keys: {
            potion_sort_save: JSON.stringify({
              v: 1,
              d: { reached: savedLevel, completed: false, bestMoves: {}, levelsKey: capturedLevelsKey ?? '' },
            }),
          },
        }),
      },
      gameQuery: 'qa=1',
    })
    try {
      const shaders = await countShaders(startSession)
      const start = await shaders()
      const board = await startSession.frame.evaluate(() => ({
        level: window.__game.level(),
        flasks: window.__game.state().flasks.map((f) => [...f]),
      }))
      check(
        'every shader is started before the first thing is drawn, on a saved level',
        board.level === savedLevel && start.linked > 5 && start.beforeDraw === start.linked,
        `${start.beforeDraw} of ${start.linked} before the first draw, on level ${board.level + 1}`,
      )
      const from = board.flasks.findIndex((f) => f.length > 0)
      const to = board.flasks.findIndex((f) => f.length === 0)
      await startSession.frame.evaluate(
        ([a, b]) => {
          window.__game.selectOrPour(a)
          window.__game.selectOrPour(b)
        },
        [from, to],
      )
      await waitIdle(startSession.frame)
      const moves = await startSession.frame.evaluate(() => window.__game.state().moves)
      const poured = await shaders()
      check(
        'and the first pour is not held up by one',
        moves === 1 && poured.linked === start.linked,
        `${poured.linked - start.linked} made during ${moves} pour`,
      )
      await collectHealth('start-up', startSession)
    } finally {
      await startSession.close()
    }

    check(
      'all Potion Sort Playables sessions ran cleanly with zero errors, CSP violations, or Storage ops',
      allErrors.length === 0 && totalStorageOps === 0,
      allErrors.length
        ? allErrors.join(' | ')
        : totalStorageOps
          ? `${totalStorageOps} Storage ops`
          : '0 errors, 0 Storage ops',
    )
  } finally {
    await servers.stop()
  }

  const passed = checks.filter((c) => c.pass).length
  const total = checks.length
  const ok = passed === total && total > 0
  if (!quiet) {
    console.log(`\n${passed} of ${total} Potion Sort Playables checks passed`)
  }
  return { ok, passed, total, checks }
}
