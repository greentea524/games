// Touch coverage for the first standalone 3D game (#112), and the first
// exercise of the stage it runs on (#118).
//
// Everything else in this directory drives the GameBoy shell: a 160x144 canvas
// at an integer zoom, a `.d-pad`, `.a-btn` elements, system buttons. This game
// has none of that. Its canvas is whatever size the viewport gives it and its
// only control is the canvas itself, so the suite works in normalised
// coordinates through `canvasPoint` rather than game-space through
// `canvasSpace`.
//
// The rules — the tunnelling defence, the level geometry, whether each board
// can be finished at all — are in `tilt-maze/tilt_test.ts` under
// `npm run qa:units`, where they run headless in milliseconds. This file
// covers the seam: that the stage sizes itself and keeps up, that a drag
// leans the board, and that a level can be won with a thumb.
import {
  AUDIBLE,
  MUTE_SETTLE_MS,
  PAD,
  audioPeak,
  canvasPoint,
  checkSound,
  checker,
  gameUrl,
  launchTouch,
  resetAudio,
} from './driver.mjs'

const { check, finish } = checker()
let ok = true

const state = (page) =>
  page.evaluate(() => ({
    level: window.__game.level(),
    name: window.__game.levelName(),
    phase: window.__game.phase(),
    tilt: window.__game.tilt(),
    ball: window.__game.ball(),
    velocity: window.__game.velocity(),
    drops: window.__game.drops(),
  }))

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

/** Where the goal of the current level sits, in board coordinates. */
const goalOf = (page) =>
  page.evaluate(async () => {
    const { LEVELS } = await import('/games/tilt-maze/levels.ts')
    const grid = LEVELS[window.__game.level()].grid
    for (let row = 0; row < grid.length; row++) {
      const col = grid[row].indexOf('G')
      if (col >= 0) {
        return { x: col - (grid[0].length - 1) / 2, z: row - (grid.length - 1) / 2 }
      }
    }
    return null
  })

/**
 * Holds a drag that encodes a lean.
 *
 * The game maps a drag vector to a tilt, scaled by a radius derived from the
 * viewport — so moving the held contact *is* steering, and this drives the
 * game the way a thumb does rather than reaching past the input layer to
 * `steer()`.
 */
async function dragTo(page, hand, origin, sx, sz, radius) {
  radius ??= await dragRadius(page)
  await hand.move(PAD, origin.x + sx * radius, origin.y + sz * radius)
}

/** The drag length the game reads as full lean, in CSS pixels. */
function dragRadius(page) {
  return page.evaluate(() => {
    const c = document.querySelector('#stage canvas')
    return Math.max(40, Math.min(c.clientWidth, c.clientHeight) * 0.22)
  })
}

/**
 * Plays board `index` to its end through the game's own `steer()`, the same
 * careful controller `tilt-maze/levels_test.ts` plays every board with
 * headless (#198). Here it plays the real page, for what only the page has:
 * the panels the HUD puts up when a board is won.
 *
 * Steering past the drag is deliberate. The drag is checked above; holding a
 * thumb to a route for twenty seconds through CDP round trips would test the
 * round trips.
 */
function playBoard(page, index, limitMs = 120000) {
  return page.evaluate(
    async ({ index, limitMs }) => {
      const g = window.__game
      const { LEVELS, findCell } = await import('/games/tilt-maze/levels.ts')
      const { cellCentre, GRAVITY, MAX_TILT, TILT_RATE } = await import('/games/tilt-maze/physics.ts')
      g.goTo(index)
      const grid = LEVELS[index].grid
      const start = findCell(grid, 'S')
      const goal = findCell(grid, 'G')
      const open = (c, r) => grid[r]?.[c] !== undefined && grid[r][c] !== '#' && grid[r][c] !== 'o'
      const steps = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      const dist = new Map([[`${goal.col},${goal.row}`, 0]])
      const queue = [goal]
      while (queue.length) {
        const { col, row } = queue.shift()
        const d = dist.get(`${col},${row}`)
        for (const [dc, dr] of steps) {
          const c = col + dc
          const r = row + dr
          if (!open(c, r) || dist.has(`${c},${r}`)) continue
          dist.set(`${c},${r}`, d + 1)
          queue.push({ col: c, row: r })
        }
      }
      const cells = [start]
      for (let cur = start; dist.get(`${cur.col},${cur.row}`) > 0; ) {
        const d = dist.get(`${cur.col},${cur.row}`)
        const [dc, dr] = steps.find(([dc, dr]) => dist.get(`${cur.col + dc},${cur.row + dr}`) === d - 1)
        cur = { col: cur.col + dc, row: cur.row + dr }
        cells.push(cur)
      }
      const pts = cells.map((c) => cellCentre(c.col, c.row, grid))
      const seg = pts.slice(1).map((b, i) => ({ a: pts[i], b, len: Math.hypot(b.x - pts[i].x, b.z - pts[i].z) }))
      const along = [0]
      for (const sg of seg) along.push(along[along.length - 1] + sg.len)
      const total = along[along.length - 1]
      const turns = pts
        .slice(1, -1)
        .map((_, k) => k + 1)
        .filter((i) => pts[i].x - pts[i - 1].x !== pts[i + 1].x - pts[i].x || pts[i].z - pts[i - 1].z !== pts[i + 1].z - pts[i].z)
        .map((i) => along[i])
      const at = (d) => {
        d = Math.max(0, Math.min(total, d))
        let i = 0
        while (i < seg.length - 1 && along[i + 1] < d) i++
        const u = (d - along[i]) / seg[i].len
        return { x: seg[i].a.x + (seg[i].b.x - seg[i].a.x) * u, z: seg[i].a.z + (seg[i].b.z - seg[i].a.z) * u }
      }
      const accel = (GRAVITY * Math.sin(MAX_TILT) * 5) / 7
      const lead = 1 / (TILT_RATE * 0.08)
      const clamp = (n) => Math.max(-1, Math.min(1, n))
      let segment = 0
      let drops = 0
      const t0 = performance.now()
      while (performance.now() - t0 < limitMs) {
        await new Promise((r) => requestAnimationFrame(r))
        if (g.phase() !== 'playing') {
          g.steer(0, 0)
          return { won: true, phase: g.phase(), drops: g.drops(), seconds: (performance.now() - t0) / 1000 }
        }
        if (g.drops() !== drops) {
          drops = g.drops()
          segment = 0
        }
        const p = g.ball()
        const v = g.velocity()
        const tilt = g.tilt()
        let best = Infinity
        let s = along[segment]
        for (let i = Math.max(0, segment - 2); i < Math.min(seg.length, segment + 4); i++) {
          const { a, b, len } = seg[i]
          const u = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (len * len)))
          const d = Math.hypot(p.x - (a.x + (b.x - a.x) * u), p.z - (a.z + (b.z - a.z) * u))
          if (d < best) {
            best = d
            s = along[i] + u * len
            segment = i
          }
        }
        const near = at(s)
        const ahead = at(s + 0.45)
        const left = total - s
        let target = Math.min(2.2, Math.sqrt(3 * left))
        const turn = turns.find((d) => d > s + 0.05)
        if (turn !== undefined) target = Math.min(target, Math.sqrt(0.36 + 3 * (turn - s)))
        const dl = Math.hypot(ahead.x - near.x, ahead.z - near.z) || 1
        const want =
          left < 0.05
            ? { x: (near.x - p.x) * 2, z: (near.z - p.z) * 2 }
            : {
                x: ((ahead.x - near.x) / dl) * target + (near.x - p.x) * 2.5,
                z: ((ahead.z - near.z) / dl) * target + (near.z - p.z) * 2.5,
              }
        const lx = clamp((3 * (want.x - v.x)) / accel) * MAX_TILT
        const lz = clamp((3 * (want.z - v.z)) / accel) * MAX_TILT
        g.steer(clamp((tilt.x + (lx - tilt.x) * lead) / MAX_TILT), clamp((tilt.z + (lz - tilt.z) * lead) / MAX_TILT))
      }
      g.steer(0, 0)
      return { won: false, phase: g.phase(), drops: g.drops(), seconds: limitMs / 1000 }
    },
    { index, limitMs },
  )
}

/**
 * How bright the frame is where cell (col, row) is drawn: the mean of a 5x5
 * patch, 0 to 255. Two frames on, so the board has been drawn as loaded.
 */
function brightnessAt(page, col, row) {
  return page.evaluate(
    ({ col, row }) =>
      new Promise((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const g = window.__game
            const { data, width, height } = g.stage.readPixels()
            const at = g.cellOnScreen(col, row)
            const px = Math.round(((at.x + 1) / 2) * width)
            const py = Math.round(((at.y + 1) / 2) * height)
            let sum = 0
            let n = 0
            for (let dy = -2; dy <= 2; dy++) {
              for (let dx = -2; dx <= 2; dx++) {
                const i = ((py + dy) * width + (px + dx)) * 4
                sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
                n++
              }
            }
            resolve(sum / n)
          }),
        ),
      ),
    { col, row },
  )
}

async function run() {
  console.log('\n### tilt-maze ###\n')
  const t = await launchTouch(gameUrl('tilt-maze'))
  const { page, hand } = t
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(1500)

  // ------------------------------------------------- the stage's contract

  const m = await canvasMetrics(page)
  check(
    'the canvas fills the viewport rather than a fixed box',
    m.cssWidth === m.viewport.width && m.cssHeight === m.viewport.height,
    `canvas ${m.cssWidth}x${m.cssHeight}, viewport ${m.viewport.width}x${m.viewport.height}`,
  )
  check(
    'and its drawing buffer is scaled by the device pixel ratio',
    m.bufferWidth === Math.round(m.cssWidth * Math.min(m.dpr, 2)),
    `buffer ${m.bufferWidth}x${m.bufferHeight} at dpr ${m.dpr}`,
  )
  // The ceiling exists because a phone at DPR 3 asks for nine times the
  // fragments for a difference nobody sees on a moving scene.
  check(
    'with the ratio capped at 2',
    m.bufferWidth <= m.cssWidth * 2,
    `${(m.bufferWidth / m.cssWidth).toFixed(2)}x`,
  )

  // The claim nothing else in this repo tests. The stage watches its parent
  // with a ResizeObserver rather than listening for a window `resize`, because
  // the parent can change size without the window doing so.
  await page.setViewportSize({ width: 500, height: 700 })
  await page.waitForTimeout(400)
  const resized = await canvasMetrics(page)
  check(
    'the canvas follows a resize',
    resized.cssWidth === 500 && resized.cssHeight === 700,
    `${resized.cssWidth}x${resized.cssHeight} after resizing to 500x700`,
  )
  check(
    'and its drawing buffer is rebuilt to match',
    resized.bufferWidth === Math.round(500 * Math.min(resized.dpr, 2)),
    `buffer ${resized.bufferWidth}x${resized.bufferHeight}`,
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400)

  // ------------------------------------------------------- the game opens

  const opening = await state(page)
  check('and it is playable', opening.phase === 'playing')
  check(
    'the board starts level',
    Math.abs(opening.tilt.x) < 0.02 && Math.abs(opening.tilt.z) < 0.02,
    `tilt ${opening.tilt.x.toFixed(3)}, ${opening.tilt.z.toFixed(3)}`,
  )

  // ------------------------------------------------------------ the drag

  const centre = await canvasPoint(page, 0.5, 0.5, '#stage canvas')
  await hand.down(PAD, centre.x, centre.y)
  await dragTo(page, hand, centre, 1, 0)
  await page.waitForTimeout(500)
  const leaned = await state(page)
  check(
    'dragging right leans the board right',
    leaned.tilt.x > 0.1,
    `tilt.x ${leaned.tilt.x.toFixed(3)}`,
  )
  check(
    'and the marble rolls that way',
    leaned.ball.x > opening.ball.x,
    `x ${opening.ball.x.toFixed(2)} -> ${leaned.ball.x.toFixed(2)}`,
  )

  await dragTo(page, hand, centre, 0, 1)
  await page.waitForTimeout(500)
  const leanedZ = await state(page)
  check(
    'dragging down leans the board toward the viewer',
    leanedZ.tilt.z > 0.1,
    `tilt.z ${leanedZ.tilt.z.toFixed(3)}`,
  )

  await hand.up(PAD)
  await page.waitForTimeout(700)
  const released = await state(page)
  check(
    'releasing returns the board to level',
    Math.abs(released.tilt.x) < 0.06 && Math.abs(released.tilt.z) < 0.06,
    `tilt ${released.tilt.x.toFixed(3)}, ${released.tilt.z.toFixed(3)}`,
  )

  // ----------------------------------------------------- winning a level

  // Driven entirely through a held drag. The controller damps by velocity as
  // well as pulling toward the goal — steering only by position can only ever
  // be full lean one way or the other, and rolls the marble wall to wall for
  // ever without ever coming to rest on the goal.
  //
  // The gains are for a slow machine as much as a fast one. Each pass is a CDP
  // round trip or two, and on a container rendering WebGL in software (10-14
  // frames a second under SwiftShader) a pass spans two frames, so the
  // controller steers on a marble that has already moved. At 0.55 / 0.45 it
  // overshot the goal both ways — 3.25, then 2.12 against a goal at 2 — and
  // won in 8 to 12 s or not within 25 s, three runs out of three on one
  // machine. At 0.35 / 0.6, more damped, it settles in 3 to 5 s there, and
  // more damping only makes a fast machine's tighter loop steadier. The radius
  // is read once, rather than on every pass, for the same reason: it was a
  // third round trip in a loop whose problem was round trips.
  await page.evaluate(() => window.__game.restart())
  await page.waitForTimeout(300)
  const goal = await goalOf(page)

  await hand.down(PAD, centre.x, centre.y)
  const radius = await dragRadius(page)
  const deadline = Date.now() + 25_000
  let won = false
  while (Date.now() < deadline) {
    const s = await state(page)
    if (s.phase !== 'playing') {
      won = true
      break
    }
    const clamp = (n) => Math.max(-1, Math.min(1, n))
    await dragTo(
      page,
      hand,
      centre,
      clamp((goal.x - s.ball.x) * 0.35 - s.velocity.x * 0.6),
      clamp((goal.z - s.ball.z) * 0.35 - s.velocity.z * 0.6),
      radius,
    )
  }
  await hand.up(PAD)
  const after = await state(page)
  check(
    'a level can be won with a thumb on the board',
    won && after.phase !== 'playing',
    `phase=${after.phase} after ${after.drops} drop(s)`,
  )

  // ------------------------------------------- the hole, and the restart

  // Level 2 puts a hole directly on the line between start and goal, so
  // steering straight at it is the way to fall in — which is what makes it a
  // level rather than a corridor.
  await page.evaluate(() => window.__game.goTo(1))
  await page.waitForTimeout(300)
  const holeGoal = await goalOf(page)
  await hand.down(PAD, centre.x, centre.y)
  await dragTo(page, hand, centre, holeGoal.x > 0 ? 1 : -1, 0)
  const dropDeadline = Date.now() + 12_000
  let dropped = false
  while (Date.now() < dropDeadline && !dropped) {
    dropped = (await state(page)).drops > 0
  }
  await hand.up(PAD)
  const fell = await state(page)
  check('driving straight into a hole drops the marble', dropped, `${fell.drops} drop(s)`)
  check(
    'and it is put back rather than the run ending',
    fell.phase === 'playing',
    'a hole costs position, not the level',
  )

  await page.waitForTimeout(600)
  await page.evaluate(() => document.querySelector('.tm-btn').click())
  await page.waitForTimeout(400)
  const restarted = await state(page)
  check('the restart button resets the level', restarted.drops === 0 && restarted.phase === 'playing')

  // ------------------------------------------------------------ the save

  await page.evaluate(() => window.__game.goTo(2))
  await page.waitForTimeout(200)
  // The HUD records progress when a level is advanced through, so write it the
  // way the game does rather than reaching into storage.
  await page.evaluate(async () => {
    const { recordProgress } = await import('/games/tilt-maze/save.ts')
    recordProgress(2, false)
  })
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(1200)
  check(
    'progress survives a reload',
    (await state(page)).level === 2,
    `resumed on level ${(await state(page)).level + 1}`,
  )
  check(
    'and is stored through shared/storage, envelope and all',
    await page.evaluate(() => {
      try {
        const raw = JSON.parse(localStorage.getItem('tilt_maze_save'))
        return raw && raw.v === 1 && typeof raw.d?.reached === 'number'
      } catch {
        return false
      }
    }),
    'the hub reads this key through shared/completion',
  )

  // ------------------------------------------------------- back to the hub

  check(
    'there is a way back to the hub',
    await page.evaluate(() => {
      const a = document.querySelector('.stage3d-back')
      return !!a && a.getAttribute('href').includes('/games/')
    }),
    'the standalone counterpart to the shell\'s "< Games" link',
  )

  // The win panel is styled `display: flex`, which beats the `hidden`
  // attribute's own default — so it needs the rule in shared/stage3d.css to
  // actually disappear. It shipped visible once, its "Next level" button
  // floating over the board during play.
  check(
    'the win panel is really hidden during play',
    await page.evaluate(() => {
      const p = document.querySelector('.tm-panel')
      return p.hidden && getComputedStyle(p).display === 'none'
    }),
  )

  // ------------------------------------------------------- chapters (#198)

  const boards = await page.evaluate(async () => {
    const { LEVELS, CHAPTERS, chapterOf } = await import('/games/tilt-maze/levels.ts')
    return LEVELS.map((l, i) => ({ name: l.name, grid: l.grid, theme: CHAPTERS[chapterOf(i)].theme }))
  })
  check('there are sixteen boards', boards.length === 16, `${boards.length}`)

  // Every board is drawn as its chapter, with snow over the Alpine bench and
  // dust over the Desert's, and nothing over the Workshop's.
  const drawn = []
  for (let i = 0; i < boards.length; i++) {
    drawn.push(await page.evaluate((i) => {
      window.__game.goTo(i)
      return { theme: window.__game.theme(), motes: window.__game.motes().count }
    }, i))
  }
  const misdrawn = boards.filter((b, i) => drawn[i].theme !== b.theme || (b.theme === 'workshop') !== (drawn[i].motes === 0))
  check('each board is drawn as its chapter, motes and all', misdrawn.length === 0, misdrawn.map((b) => b.name).join(', ') || 'Workshop 1-8, Alpine 9-12, Desert 13-16')

  // A hole reads as a hole: the farthest one on each board, looked down into
  // through the real camera, is dark, and the floor beside it is not. The far
  // rows are where it failed: the view through them runs past the well's
  // floor onto the housing's inside, and a pale birch housing showed there.
  const holes = []
  for (let i = 0; i < boards.length; i++) {
    const grid = boards[i].grid
    const row = grid.findIndex((r) => r.includes('o'))
    if (row < 0) continue
    const col = grid[row].indexOf('o')
    const beside = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      .map(([dc, dr]) => [col + dc, row + dr])
      .find(([c, r]) => '.SGis'.includes(grid[r]?.[c] ?? '#'))
    await page.evaluate((i) => window.__game.goTo(i), i)
    const hole = await brightnessAt(page, col, row)
    const floor = beside ? await brightnessAt(page, beside[0], beside[1]) : null
    holes.push({ name: boards[i].name, hole, floor })
  }
  const lit = holes.filter((h) => h.hole > 40 || (h.floor !== null && h.floor < h.hole + 40))
  check(
    'the farthest hole on every board reads as a hole, against the floor beside it',
    lit.length === 0,
    lit.map((h) => `${h.name} ${h.hole.toFixed(0)} by ${h.floor?.toFixed(0)}`).join(', ') ||
      `${holes.length} boards, holes at most ${Math.max(...holes.map((h) => h.hole)).toFixed(0)} of 255`,
  )

  // The ice is ice in the page, not only in the sim: Black Ice's marble,
  // leaned right off its start, is on ice and says so.
  await page.evaluate(() => window.__game.goTo(8))
  const onIce = await page.evaluate(async () => {
    const g = window.__game
    const seen = new Set([g.surface()])
    g.steer(1, 0)
    const t0 = performance.now()
    while (performance.now() - t0 < 2500 && !seen.has('ice')) {
      await new Promise((r) => requestAnimationFrame(r))
      seen.add(g.surface())
    }
    g.steer(0, 0)
    return [...seen]
  })
  check('a marble rolled off Black Ice\'s start is on ice', onIce.includes('floor') && onIce.includes('ice'), onIce.join(' -> '))

  // A chapter's first board says what its surfaces do.
  const intro = await page.evaluate(() => {
    const h = document.querySelector('.tm-hint')
    return { hidden: h.hidden, text: h.textContent }
  })
  check('and its hint says what ice and snow do', !intro.hidden && /ice/i.test(intro.text) && /snow/i.test(intro.text), intro.text)
  await page.evaluate(() => window.__game.goTo(9))
  check('the next board has no hint', await page.evaluate(() => document.querySelector('.tm-hint').hidden))

  // Played to the end of the Workshop, the panel says where the next board is.
  const needle = await playBoard(page, 7)
  const boundary = await page.evaluate(() => document.querySelector('.tm-panel .tm-btn-primary').textContent)
  check(
    'winning the last Workshop board offers the Alpine chapter',
    needle.won && needle.phase === 'won' && /Alpine/.test(boundary),
    `${needle.won ? `won in ${needle.seconds.toFixed(1)} s` : 'not won'}, button "${boundary}"`,
  )
  await page.evaluate(() => document.querySelector('.tm-panel .tm-btn-primary').click())
  check('and it goes there', (await state(page)).name === 'Black Ice', (await state(page)).name)

  // Played to the end of the last board, every chapter can be played again.
  const last = await playBoard(page, 15)
  const finale = await page.evaluate(() => [...document.querySelectorAll('.tm-chapters .tm-btn')].map((b) => ({ text: b.textContent, shown: b.offsetParent !== null })))
  check(
    'winning the last board finishes the game and offers each chapter again',
    last.won && last.phase === 'complete' && finale.length === 3 && finale.every((b) => b.shown),
    `${last.won ? `won in ${last.seconds.toFixed(1)} s` : 'not won'}; ${finale.map((b) => b.text).join(', ')}`,
  )
  await page.evaluate(() => [...document.querySelectorAll('.tm-chapters .tm-btn')].find((b) => b.textContent === 'Desert').click())
  const replay = await state(page)
  check('and a chapter button starts that chapter', replay.name === 'Dune' && replay.phase === 'playing', replay.name)
  check(
    'the chapter buttons are gone again in play',
    await page.evaluate(() => document.querySelector('.tm-chapters').offsetParent === null),
  )

  // A save from before the campaign grew: the player who finished the eighth
  // board resumes on the ninth.
  await page.evaluate(() => localStorage.setItem('tilt_maze_save', JSON.stringify({ v: 1, d: { reached: 7, completed: true } })))
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(1200)
  const resumed = await state(page)
  check('a save that finished the old eight boards resumes on the ninth', resumed.name === 'Black Ice', resumed.name)

  // ------------------------------------------------------------ framing (#186)
  //
  // Every board's every reachable corner, through the real camera's
  // projection, on this phone held upright; then on its side, without a
  // reload. The board was framed by its longest side alone, cropped on every
  // upright phone, and never reframed.
  const framing = async () => {
    const out = []
    const count = await page.evaluate(async () => (await import('/games/tilt-maze/levels.ts')).LEVELS.length)
    for (let i = 0; i < count; i++) {
      out.push(await page.evaluate((i) => {
        const g = window.__game
        g.goTo(i)
        const c = document.querySelector('#stage canvas')
        // The top's 60 CSS pixels are the HUD's, as framing.ts keeps them.
        const top = 1 - (2 * 60) / c.clientHeight
        const pts = g.cornersOnScreen()
        const worst = Math.max(...pts.map((p) => Math.max(Math.abs(p.x), -p.y, p.y > top ? p.y - top + 1 : 0)))
        return { name: g.levelName(), inside: pts.every((p) => Math.abs(p.x) <= 1 && p.y >= -1 && p.y <= top + 1e-6), worst }
      }, i))
    }
    return out
  }
  const upright = await framing()
  const outU = upright.filter((b) => !b.inside)
  check('upright, every board is whole on screen at every lean, under the HUD',
    outU.length === 0, outU.map((b) => `${b.name} ${b.worst.toFixed(2)}`).join(', ') || `${upright.length} boards`)
  const framedBefore = await page.evaluate(() => { window.__game.goTo(5); return window.__game.cornersOnScreen() })
  await page.setViewportSize({ width: 844, height: 390 })
  await page.waitForTimeout(600)
  const framedAfter = await page.evaluate(() => window.__game.cornersOnScreen())
  const turned = await framing()
  const outT = turned.filter((b) => !b.inside)
  check('turned on its side, the board in play is reframed at once, and every board fits',
    JSON.stringify(framedBefore) !== JSON.stringify(framedAfter) && outT.length === 0,
    outT.map((b) => `${b.name} ${b.worst.toFixed(2)}`).join(', ') || `${turned.length} boards`)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(400)

  // ------------------------------------------------------------- the sound

  await checkSound({
    page,
    check,
    selector: '.tm-sound-btn',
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
    'chapter music is audible on its own',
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
    'and marble effects remain audible on their own',
    effectOnly.peak >= AUDIBLE,
    `peak ${effectOnly.peak?.toFixed(4)} against floor ${AUDIBLE}`,
  )

  ok = finish(t.log) && ok
  await t.browser.close()
}

/**
 * The same game with reduced motion asked for.
 *
 * There is nothing decorative to strip here — the board's lean and the
 * marble's roll are the game — so what is checked is that the reduced path
 * still plays, and that the lean is *not* gated, which would leave a player
 * who asked for less motion holding a board that never tips.
 */
async function reducedMotion() {
  console.log('\n### tilt-maze, reduced motion ###\n')
  const t = await launchTouch(gameUrl('tilt-maze'))
  const { page, hand } = t
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload({ waitUntil: 'load' })
  await page.waitForSelector('#stage canvas')
  await page.waitForTimeout(1200)

  check(
    'the page reports the preference',
    await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches),
  )

  const before = await state(page)
  const centre = await canvasPoint(page, 0.5, 0.5, '#stage canvas')
  await hand.down(PAD, centre.x, centre.y)
  await dragTo(page, hand, centre, 1, 0)
  await page.waitForTimeout(700)
  const during = await state(page)
  await hand.up(PAD)

  check(
    'the board still leans with reduced motion',
    during.tilt.x > 0.1,
    `tilt.x ${during.tilt.x.toFixed(3)} — the lean is the game, not a flourish`,
  )
  check(
    'and the marble still rolls',
    during.ball.x > before.ball.x,
    `x ${before.ball.x.toFixed(2)} -> ${during.ball.x.toFixed(2)}`,
  )

  // ------------------------------------------------------------- the sound

  await checkSound({
    page,
    check,
    selector: '.tm-sound-btn',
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
    'chapter music is audible on its own',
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
    'and marble effects remain audible on their own',
    effectOnly.peak >= AUDIBLE,
    `peak ${effectOnly.peak?.toFixed(4)} against floor ${AUDIBLE}`,
  )

  ok = finish(t.log) && ok
  await t.browser.close()
}

await run()
await reducedMotion()
process.exit(ok ? 0 : 1)
