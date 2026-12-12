// Touch coverage for Voxel Digger (#115), on the standalone stage (#118), as
// a detector hunt (#203).
//
// The rules, the solver, the deals, the colours, the cache models and the
// instance bookkeeping are all checked headless under `npm run qa:units`, in
// `voxel-digger/*_test.ts`.
//
// This file covers what only the page can show. That a tap drills the cube
// under the finger and spends a charge, a drag turns the block and two
// fingers zoom it. That a reading's number is on screen at its hole, from the
// angle the game opens at (#152) and from the side. That a cache nobody has
// found never glows, one that has been found does, and the ones missed glow
// once the round is over. And that the three kinds of rock are still one draw
// call.
//
// Rounds are dealt from fixed seeds through `restart(seed)`: which caches are
// where is random, and a check that passes on most deals is a flake waiting
// to happen (#153).
import { launchTouch, canvasPoint, gameUrl, checker, PAD, ACT } from './driver.mjs'

const { check, finish } = checker()

/** A round whose caches are dealt where the checks below can reach them. */
const SEED = 7
/** The block's size, which the cell keys below are packed by. */
const N = 13

const state = (page) =>
  page.evaluate(() => ({
    charges: window.__game.charges(),
    digs: window.__game.digs(),
    dug: window.__game.dug(),
    phase: window.__game.phase(),
    found: window.__game.found(),
    view: window.__game.view(),
  }))

const canvasMetrics = (page) =>
  page.evaluate(() => {
    const c = document.querySelector('#stage > canvas')
    return {
      cssWidth: c.clientWidth,
      cssHeight: c.clientHeight,
      bufferWidth: c.width,
      dpr: window.devicePixelRatio,
      viewport: { width: window.innerWidth, height: window.innerHeight },
    }
  })

const look = (page, yaw, pitch) =>
  page.evaluate(
    ([y, p]) => {
      const g = window.__game
      const v = g.view()
      g.orbit(y - v.yaw, p - v.pitch)
    },
    [yaw, pitch],
  )

const OPENING = [0.7, 0.62]
const ANGLES = [
  ['the opening angle', 0.7, 0.62],
  ['a low angle', 0.7, 0.2],
  ['the side', 2.2, 0],
  ['below', -1, -1.2],
]

/**
 * Pixels the glow changes: the frame drawn with it and without it, compared.
 * Whatever colour the glow is, and whatever it is over, this counts it.
 */
const glowPixels = (page) =>
  page.evaluate(async () => {
    const g = window.__game
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    g.setGlow(true)
    await frame()
    const on = g.stage.readPixels().data.slice()
    g.setGlow(false)
    await frame()
    const off = g.stage.readPixels().data
    g.setGlow(true)
    let n = 0
    for (let i = 0; i < on.length; i += 4) {
      const d = Math.abs(on[i] - off[i]) + Math.abs(on[i + 1] - off[i + 1]) + Math.abs(on[i + 2] - off[i + 2])
      if (d > 30) n++
    }
    return n
  })

/** The markers on the page, as drawn. */
const markers = (page) =>
  page.evaluate(() => {
    // `elementFromPoint` passes over anything with `pointer-events: none`,
    // which is the whole overlay, HUD included. So for the reading only, it
    // is all made hit-testable: what is on top is then what is drawn on top.
    const probe = document.createElement('style')
    probe.textContent = '.stage3d-overlay, .stage3d-overlay * { pointer-events: auto !important; }'
    document.head.append(probe)
    const found = [...document.querySelectorAll('.vd-marker')].map((el) => {
      const r = el.getBoundingClientRect()
      const x = r.left + r.width / 2
      const y = r.top + r.height / 2
      const top = document.elementFromPoint(x, y)
      return {
        text: el.textContent,
        band: el.dataset.band,
        far: el.classList.contains('vd-marker-far'),
        inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
        onTop: !!top && el.contains(top),
      }
    })
    probe.remove()
    return found
  })

async function run() {
  console.log('\n### voxel-digger ###\n')
  const t = await launchTouch(gameUrl('voxel-digger'))
  const { page, hand } = t
  await page.waitForSelector('#stage > canvas')
  await page.waitForTimeout(1200)
  await page.evaluate((seed) => window.__game.restart(seed), SEED)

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

  // Soil, granite and bedrock are one mesh with a tint and a tile each
  // (#203), not a mesh per kind: before anything is found, the block is the
  // only thing drawn.
  const calls = await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => resolve(window.__game.stage.renderer.info.render.calls)),
        ),
      ),
  )
  check('three kinds of rock are drawn in one draw call', calls === 1, `${calls} draw call(s)`)

  // ------------------------------------------------- nothing found, nothing glows

  for (const [name, yaw, pitch] of ANGLES) {
    await look(page, yaw, pitch)
    const n = await glowPixels(page)
    check(`a buried cache does not glow, seen from ${name}`, n === 0, `${n} pixels change with the glow`)
  }
  await look(page, ...OPENING)

  // ------------------------------------------------- a tap drills (#152)

  const opening = await state(page)
  const centre = await canvasPoint(page, 0.5, 0.5, '#stage > canvas')
  const aimed = await page.evaluate(() => window.__game.probe(0.5, 0.5))
  await hand.tap(PAD, centre.x, centre.y)
  await page.waitForTimeout(250)
  const afterTap = await state(page)
  // More than the nine cubes of one layer: the drill carries on in.
  check(
    'a tap spends one charge and drills a core into the block',
    afterTap.charges === opening.charges - 1 && afterTap.dug > 9,
    `${opening.charges} -> ${afterTap.charges} charges, ${afterTap.dug} cubes`,
  )
  check(
    'and it digs the cube that was under the finger',
    aimed?.kind === 'rock' &&
      (await page.evaluate((cell) => window.__game.probe(0.5, 0.5)?.cell !== cell, aimed.cell)) === true,
    'the cube that was there is gone',
  )

  // ------------------------------------------------- its reading, on screen

  const reading = await page.evaluate(() => window.__game.readings()[0])
  const expected = reading.value === null ? '—' : String(reading.value)
  let [marker] = await markers(page)
  check(
    'the reading is on screen, as its number, from the opening angle',
    !!marker && marker.text === expected && marker.inView && marker.onTop,
    marker ? `"${marker.text}" (read ${expected}), ${marker.inView ? 'in view' : 'off screen'}` : 'no marker',
  )
  // Where it points: the pin's point must be on the bottom of its own hole,
  // which is where the reading was taken. The game is asked where that
  // cube's two opposite faces are drawn, and the middle of them is the
  // middle of the cube to well under a pixel at this distance.
  const off = await page.evaluate(() => {
    const g = window.__game
    const c = document.querySelector('#stage > canvas').getBoundingClientRect()
    const r = document.querySelector('.vd-marker').getBoundingClientRect()
    const at = g.readings()[0].at
    const p = g.pointOf(at, 0, 1)
    const q = g.pointOf(at, 0, -1)
    const x = c.left + ((p.nx + q.nx) / 2) * c.width
    const y = c.top + ((p.ny + q.ny) / 2) * c.height
    // The pin's point is 4 pixels below the label's box (style.css).
    return Math.hypot(r.left + r.width / 2 - x, r.bottom + 4 - y)
  })
  check('and its pin points at the bottom of its own hole', off < 3, `${off.toFixed(1)} px away`)

  for (const [name, yaw, pitch] of ANGLES.slice(2)) {
    await look(page, yaw, pitch)
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    ;[marker] = await markers(page)
    check(
      `and it is still on screen, as its number, from ${name}`,
      !!marker && marker.text === expected && marker.inView,
      marker ? `"${marker.text}"${marker.far ? ', faded: seen through the block' : ''}` : 'no marker',
    )
  }
  await look(page, ...OPENING)

  // ------------------------------------------------------- a drag is not a tap

  const beforeDrag = await state(page)
  await hand.down(PAD, centre.x, centre.y)
  await hand.move(PAD, centre.x - 50, centre.y)
  await hand.move(PAD, centre.x - 120, centre.y)
  await hand.settle()
  const dragging = await state(page)
  await hand.up(PAD)
  await page.waitForTimeout(200)
  const afterDrag = await state(page)
  check(
    'dragging turns the block',
    Math.abs(dragging.view.yaw - beforeDrag.view.yaw) > 0.5,
    `yaw ${beforeDrag.view.yaw.toFixed(2)} -> ${dragging.view.yaw.toFixed(2)}`,
  )
  check('and turning it spends nothing', afterDrag.charges === beforeDrag.charges, `${afterDrag.charges} charges after a full drag`)

  // -------------------------------------------------------- two fingers zoom

  const before = await state(page)
  const a = await canvasPoint(page, 0.38, 0.5, '#stage > canvas')
  const b = await canvasPoint(page, 0.62, 0.5, '#stage > canvas')
  await hand.down(PAD, a.x, a.y)
  await hand.down(ACT, b.x, b.y)
  await hand.move(PAD, a.x - 70, a.y)
  await hand.move(ACT, b.x + 70, b.y)
  await hand.settle()
  const pinched = await state(page)
  await hand.up(ACT)
  await hand.up(PAD)
  await page.waitForTimeout(200)
  check(
    'spreading two fingers zooms in',
    pinched.view.distance < before.view.distance - 1,
    `${before.view.distance.toFixed(1)} -> ${pinched.view.distance.toFixed(1)}`,
  )
  check(
    'and a pinch does not spin the block while it zooms',
    Math.abs(pinched.view.yaw - before.view.yaw) < 0.25,
    `yaw moved ${Math.abs(pinched.view.yaw - before.view.yaw).toFixed(3)}`,
  )
  check('nor does it drill', (await state(page)).charges === before.charges, 'two fingers are a camera, not a tool')
  // Back to where it was, so the checks below frame the block as it opens.
  await page.evaluate((d) => window.__game.zoom(d / window.__game.view().distance), before.view.distance)

  // ------------------------------------------------- finding a cache

  // Straight down the column over each cache in turn, through the finger,
  // until one is found. A player drilling straight down looks straight down.
  await page.evaluate((seed) => window.__game.restart(seed), SEED)
  await look(page, 0, 1.45)
  const box = await page.evaluate(() => {
    const r = document.querySelector('#stage > canvas').getBoundingClientRect()
    return { left: r.left, top: r.top, width: r.width, height: r.height }
  })
  let foundIndex = -1
  /** Where the found cache's top is drawn, down its hole. */
  let onCache = null
  const caches = await page.evaluate(() => window.__game.layout().caches.map((c) => c.cells))
  for (const [i, cells] of caches.entries()) {
    const topY = Math.max(...cells.map((k) => Math.floor(k / N) % N))
    const cell = cells.find((k) => Math.floor(k / N) % N === topY)
    // Drill the column over it until its top shows. A patch passes through
    // the open cubes of the one before, so the columns beside the middle go
    // deeper than it, and a cache can be found by its side first.
    for (let tries = 0; tries < 6 && !onCache; tries++) {
      const next = await page.evaluate(
        ([cell, topY, n]) => {
          const g = window.__game
          const top = g.pointOf(cell, 1, -1)
          if (g.probe(top.nx, top.ny)?.kind === 'cache') return { top }
          const x = Math.floor(cell / (n * n))
          const z = cell % n
          for (let y = n - 1; y > topY; y--) {
            const k = (x * n + y) * n + z
            const p = g.pointOf(k, 1, -1)
            if (g.probe(p.nx, p.ny)?.cell === k) return { tap: p }
          }
          return {}
        },
        [cell, topY, N],
      )
      if (next.top) onCache = next.top
      else if (next.tap) {
        await hand.tap(PAD, box.left + next.tap.nx * box.width, box.top + next.tap.ny * box.height)
        await page.waitForTimeout(150)
      } else break
    }
    if (onCache && (await state(page)).found[i]) {
      foundIndex = i
      break
    }
    onCache = null
  }
  const afterFind = await state(page)
  check(
    'drilling straight down over a cache finds it, and shows it',
    foundIndex >= 0 && onCache !== null,
    `found ${afterFind.found.filter(Boolean).length} after ${afterFind.digs} charge(s)`,
  )

  // Every marker against its own reading. Drilling toward a cache reads
  // numbers, where the first tap above read nothing in range.
  const record = await page.evaluate(() => {
    const band = (v) => (v === null ? 'none' : v <= 2 ? 'hot' : v <= 4 ? 'warm' : 'cool')
    const els = [...document.querySelectorAll('.vd-marker')]
    return window.__game.readings().map((r, i) => ({
      want: r.value === null ? '—' : String(r.value),
      wantBand: band(r.value),
      text: els[i]?.textContent,
      band: els[i]?.dataset.band,
    }))
  })
  check(
    'every reading has its marker, with its number and its band',
    record.some((r) => r.want !== '—') && record.every((r) => r.text === r.want && r.band === r.wantBand),
    record.map((r) => `${r.text}/${r.band}`).join(', '),
  )

  if (foundIndex >= 0) {
    const charges = afterFind.charges
    await hand.tap(PAD, box.left + onCache.nx * box.width, box.top + onCache.ny * box.height)
    await page.waitForTimeout(200)
    check('and tapping a found cache spends nothing', (await state(page)).charges === charges, 'the thing you found is not a tax')

    // From a low angle the hole's own walls are in the way, and the cache has
    // to show through the rock (#152).
    await look(page, 0.7, 0.2)
    const glowing = await glowPixels(page)
    check('and a found cache glows through the rock', glowing > 100, `${glowing} pixels change with the glow`)
  }

  // ------------------------------------------------- the round's end

  // The rest of the charges, from the opening angle, on fresh rock too far
  // from every cache for a drill to reach one: a round that runs out with a
  // cache missed, whatever this seed's luck would have been.
  await look(page, ...OPENING)
  for (let i = 0; i < 20 && (await state(page)).phase === 'hunting'; i++) {
    const spot = await page.evaluate((n) => {
      const g = window.__game
      const caches = g.layout().caches.flatMap((c) => c.cells)
      const at = (k) => [Math.floor(k / (n * n)), Math.floor(k / n) % n, k % n]
      const far = (k) => {
        const [x, y, z] = at(k)
        return caches.every((c) => {
          const [cx, cy, cz] = at(c)
          return Math.abs(x - cx) + Math.abs(y - cy) + Math.abs(z - cz) >= 9
        })
      }
      // The three faces turned toward the opening angle: top, +x and +z.
      for (let a = 0; a < n; a++) {
        for (let b = 0; b < n; b++) {
          for (const [k, axis] of [
            [(a * n + (n - 1)) * n + b, 1],
            [((n - 1) * n + a) * n + b, 0],
            [(a * n + b) * n + (n - 1), 2],
          ]) {
            if (!far(k)) continue
            const p = g.pointOf(k, axis, -1)
            const hit = g.probe(p.nx, p.ny)
            if (hit?.cell === k && hit.axis === axis) return p
          }
        }
      }
      return null
    }, N)
    if (!spot) break
    await hand.tap(PAD, box.left + spot.nx * box.width, box.top + spot.ny * box.height)
    await page.waitForTimeout(120)
  }
  const end = await state(page)
  check(
    'the round ends when the charges run out',
    end.phase === 'over' && end.charges === 0,
    `${end.phase}, ${end.charges} charges, ${end.found.filter(Boolean).length} of 3 found`,
  )
  check('with a cache still missed, for the check below', end.found.some((f) => !f))
  let missedGlow = 0
  for (const [, yaw, pitch] of ANGLES) {
    await look(page, yaw, pitch)
    missedGlow = Math.max(missedGlow, await glowPixels(page))
  }
  // The same glow the buried caches were checked for above, which is what
  // makes their zero mean something: the check can see a glow when there is one.
  check('and the caches missed are shown glowing where they were', missedGlow > 100, `${missedGlow} pixels at the most`)
  const panel = await page.evaluate(() => {
    const p = document.querySelector('.vd-panel')
    return { shown: !!p && !p.hidden, missed: p?.querySelectorAll('.vd-missed-item').length ?? 0 }
  })
  check(
    'and the end of the round says which were missed',
    panel.shown && panel.missed === end.found.filter((f) => !f).length,
    `${panel.missed} listed as missed`,
  )
  const tapsAfter = await page.evaluate(() => window.__game.dig(0.5, 0.5))
  check('and no more can be drilled', tapsAfter === null)

  // -------------------------------------------------------------- the save

  // `save.ts` is the guessing round's until #204 gives the hunt its score.
  // Nothing in the hunt writes to it yet, and these hold its envelope and
  // its migration until then.
  const saved = await page.evaluate(async () => {
    localStorage.removeItem('voxel_digger_save')
    const { recordFind } = await import('/games/voxel-digger/save.ts')
    recordFind(11)
    try {
      const raw = JSON.parse(localStorage.getItem('voxel_digger_save'))
      return { v: raw?.v, best: raw?.d?.best, finds: raw?.d?.finds }
    } catch {
      return null
    }
  })
  check(
    'a find is stored through shared/storage, envelope and all',
    saved?.v === 1 && saved.best === 11 && saved.finds >= 1,
    saved ? `v${saved.v} best ${saved.best} finds ${saved.finds}` : 'unreadable',
  )
  // #151: a best counted one cube a tap is not a best in taps of a patch.
  const migrated = await page.evaluate(async () => {
    localStorage.setItem('voxel_digger_save', JSON.stringify({ v: 1, d: { best: 3, finds: 7 } }))
    const { loadDiggerSave } = await import('/games/voxel-digger/save.ts')
    return loadDiggerSave()
  })
  check(
    'a best from one-cube digs is set aside, and the finds are kept',
    migrated.best === 0 && migrated.finds === 7,
    `best ${migrated.best}, finds ${migrated.finds}`,
  )
  await page.evaluate(() => localStorage.removeItem('voxel_digger_save'))

  check(
    'there is a way back to the hub',
    await page.evaluate(() => {
      const el = document.querySelector('.stage3d-back')
      return Boolean(el && el.getAttribute('href'))
    }),
  )

  const passed = finish(t.log)
  await t.browser.close()
  return passed
}

process.exit((await run()) ? 0 : 1)
