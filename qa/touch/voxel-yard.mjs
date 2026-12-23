// Deep Signal's backyard as it is drawn (#216): one ground with no seams, a
// fence, a shed and a tree that never stand between the player and the
// digger, and a survey cut open so every reading shows on its stake.
//
//   npm run qa:touch -- voxel-yard
//   QA_SHOTS=some/folder npm run qa:touch -- voxel-yard   # and the pictures
//
// The colours, where the digger is stopped, which ground the cutaway takes
// and that it tells nothing are held headless, in `palette_test.ts`,
// `yard_test.ts`, `walk_test.ts` and `cutaway_test.ts`. This is what only the
// page can show. How the game plays in the yard is `voxel-digger.mjs`.
import { checker, gameUrl, launchTouch } from './driver.mjs'

const { check, finish } = checker()
const SHOTS = process.env.QA_SHOTS
/** Seed 7: a gem under column 7,5, a coin, a chest, and rows of granite on the top. */
const SEED = 7

/** Seed 7 with single holes, a shaft to the gem, and a pit two cubes square and three deep. */
const STAGE = (seed) => {
  const g = window.__game
  g.restart(seed)
  const { size: N, height: H } = g.world()
  const K = (x, y, z) => (x * H + y) * N + z
  const down = (x, z) => {
    const dug = new Set(g.dugCells())
    let y = H - 1
    while (y >= 0 && dug.has(K(x, y, z))) y--
    g.setDigger({ x, y: y + 0.5, z, yaw: 0, pitch: -1.4 })
    const a = g.aim()
    if (!a || a.cell !== K(x, y, z) || !g.dig()) throw new Error(`cannot dig ${x},${y},${z}`)
    g.finishDig()
  }
  down(9, 4)
  down(8, 5)
  for (let i = 0; i < 3; i++) down(7, 5)
  for (let i = 0; i < 3; i++) for (const [x, z] of [[3, 9], [4, 9], [3, 10], [4, 10]]) down(x, z)
  down(11, 11)
  g.setDigger({ x: 6, y: H - 0.5, z: 7, yaw: 0.35, pitch: -0.6 })
}

const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
const orbitTo = (page, yaw, pitch) =>
  page.evaluate(([y, p]) => {
    const g = window.__game
    g.orbit(y - g.view().yaw, p - g.view().pitch)
  }, [yaw, pitch])

async function open(options) {
  const t = await launchTouch(gameUrl('voxel-digger'), options)
  await t.page.waitForSelector('#stage > canvas')
  await t.page.waitForTimeout(600)
  await t.page.evaluate(STAGE, SEED)
  await frames(t.page)
  return t
}

/**
 * How much darker the ground is on the line between two cubes than in the
 * middle of them, as a share, over every pair side by side on the plot's top
 * that is turf, and every pair that is granite. The stones are the control:
 * each has an edge, so the measure sees one where there is one.
 */
const seams = (page) =>
  page.evaluate(() => {
    const g = window.__game
    const { size: N, height: H } = g.world()
    const K = (x, z) => (x * H + H - 1) * N + z
    const { data, width, height } = g.stage.readPixels()
    const dug = new Set(g.dugCells())
    const light = (nx, ny) => {
      let sum = 0
      const x = Math.round(nx * width)
      const y = Math.round((1 - ny) * height)
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const k = ((y + j) * width + x + i) * 4
        sum += data[k] + data[k + 1] + data[k + 2]
      }
      return sum / 9
    }
    const rock = g.layout().rock
    const pairs = { turf: [], granite: [] }
    for (let x = 0; x < N; x++) for (let z = 0; z < N; z++) for (const [dx, dz] of [[1, 0], [0, 1]]) {
      if (x + dx >= N || z + dz >= N) continue
      const [a, b] = [K(x, z), K(x + dx, z + dz)]
      if (dug.has(a) || dug.has(b) || rock[a] !== rock[b] || rock[a] > 1) continue
      const p = g.pointOf(a, 1, -1)
      const q = g.pointOf(b, 1, -1)
      const middles = (light(p.nx, p.ny) + light(q.nx, q.ny)) / 2
      const line = light((p.nx + q.nx) / 2, (p.ny + q.ny) / 2)
      pairs[rock[a] ? 'granite' : 'turf'].push((middles - line) / middles)
    }
    const mean = (xs) => xs.reduce((s, v) => s + v, 0) / xs.length
    return { turf: mean(pairs.turf), granite: mean(pairs.granite), of: pairs.turf.length, stones: pairs.granite.length }
  })

/** The digger's own pixels as the yard is drawn, and as it would be with the whole yard left standing. */
const diggerSeen = (page) =>
  page.evaluate(async () => {
    const g = window.__game
    const render = g.stage.render
    let scene = null
    g.stage.render = (s, c) => {
      scene = s
      render(s, c)
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    g.stage.render = render
    const digger = scene.getObjectByName('digger')
    const world = scene.getObjectByName('world')
    const count = () => {
      const on = g.stage.readPixels().data.slice()
      digger.visible = false
      const off = g.stage.readPixels().data
      digger.visible = true
      let n = 0
      for (let i = 0; i < on.length; i += 4) if (Math.abs(on[i] - off[i]) + Math.abs(on[i + 1] - off[i + 1]) + Math.abs(on[i + 2] - off[i + 2]) > 20) n++
      return n
    }
    const drawn = count()
    const was = world.children.map((o) => o.visible)
    const hidden = was.filter((v) => !v).length
    world.children.forEach((o) => (o.visible = true))
    const standing = count()
    world.children.forEach((o, i) => (o.visible = was[i]))
    return { drawn, standing, hidden }
  })

/** Each reading as drawn: its label's box, where its spot is on the page, and whether it is a stake. */
const stakes = (page) =>
  page.evaluate(() => {
    const g = window.__game
    const { size: N, height: H } = g.world()
    const box = document.querySelector('#stage > canvas').getBoundingClientRect()
    return [...document.querySelectorAll('.vd-marker')].map((el, i) => {
      const { at, value } = g.readings()[i]
      // The spot is the dug cube's middle: half way between two of its faces.
      const a = g.pointOf(at, 1, -1)
      const b = g.pointOf(at, 1, 1)
      const r = el.getBoundingClientRect()
      const pole = getComputedStyle(el, '::after')
      return {
        text: el.textContent,
        value,
        shown: getComputedStyle(el).visibility === 'visible',
        far: el.classList.contains('vd-marker-far'),
        staked: !!el.closest('.vd-staked'),
        x: r.left,
        foot: r.top + parseFloat(pole.top) + parseFloat(pole.height),
        spot: { x: box.left + ((a.nx + b.nx) / 2) * box.width, y: box.top + ((a.ny + b.ny) / 2) * box.height },
        cells: N * H,
      }
    })
  })

const TURNS = [0.35, 1.2, 1.9, 2.8, 3.5, 4.4, 5.1, 6]

console.log('\n### voxel-yard ###\n')
{
  const { browser, page, log } = await open()

  // ------------------------------------------------- one ground

  await page.evaluate(() => window.__game.setMode('survey'))
  await page.evaluate(() => window.__game.setCutaway(false))
  await orbitTo(page, 0, 1.45)
  await page.evaluate(() => window.__game.zoom(0.7))
  await frames(page)
  const s = await seams(page)
  check('no seam is drawn round a cube of the lawn', s.of > 100 && Math.abs(s.turf) < 0.03, `${(s.turf * 100).toFixed(1)}% darker on the line, over ${s.of} pairs`)
  check('the control: between two stones there is an edge, and the measure sees it', s.stones > 3 && s.granite > 0.1, `${(s.granite * 100).toFixed(1)}% darker, over ${s.stones} pairs`)
  await page.evaluate(() => window.__game.zoom(1 / 0.7))
  await page.evaluate(() => window.__game.setCutaway(true))

  // ------------------------------------------------- the cutaway, and the stakes in it

  // The digger stands clear of the plot: the ground under it is kept, which
  // is checked on its own below.
  const stand = (x, z) =>
    page.evaluate(([x, z]) => {
      const g = window.__game
      g.setDigger({ x, y: g.world().height - 0.5, z, yaw: 0.35, pitch: -0.6 })
      g.setMode('survey')
    }, [x, z])
  await stand(-1, 15)
  let hidden = 0
  let shut = 0
  let far = 0
  let of = 0
  let off = 0
  let wrong = 0
  for (const pitch of [0.62, 0.15]) {
    for (const yaw of TURNS) {
      await orbitTo(page, yaw, pitch)
      await frames(page)
      const seen = await page.evaluate(() => window.__game.readingsSeen())
      of += seen.of
      hidden += seen.of - seen.seen
      for (const m of await stakes(page)) {
        if (!m.shown || !m.staked || m.text !== (m.value === null ? '—' : String(m.value))) wrong++
        if (m.far) far++
        off = Math.max(off, Math.hypot(m.x - m.spot.x, m.foot - m.spot.y))
      }
      await page.evaluate(() => window.__game.setCutaway(false))
      const whole = await page.evaluate(() => window.__game.readingsSeen())
      shut += whole.of - whole.seen
      await page.evaluate(() => window.__game.setCutaway(true))
    }
  }
  check('turned right round the survey, from above and from low down, no ground is left in front of a reading', of > 200 && hidden === 0 && far === 0, `${hidden} of ${of} hidden`)
  check('the control: with the ground left whole, many are', shut > of / 4, `${shut} of ${of}`)
  check('and each is a garden stake with its number on the flag', wrong === 0, `${wrong} of ${of} not`)
  check('its foot standing where the cube was dug', off < 5, `at most ${off.toFixed(1)} px from it`)

  // Stood in front of the pit, the digger keeps the ground under its feet.
  // Beside it the control: the same cube is cut with the digger elsewhere.
  const under = async (x, z) => {
    await stand(x, z)
    await orbitTo(page, 0, 0.15)
    await frames(page)
    return page.evaluate(() => {
      const g = window.__game
      const p = g.pointOf((3 * 7 + 6) * 13 + 11, 1, -1)
      return g.probe(p.nx, p.ny + 0.004)?.cell ?? null
    })
  }
  const kept = await under(3, 11)
  const gone = await under(-1, 15)
  const cell = (3 * 7 + 6) * 13 + 11
  check('the digger keeps the ground it stands on, which is cut away without it', kept === cell && gone !== cell, `cube ${cell}: ${kept} with it there, ${gone} without`)

  // Looking up, the yard's camera is down by the grass, nearly level with
  // what the survey looks at. It opens from over the lawn all the same.
  await page.evaluate(() => window.__game.setDigger({ x: 6, y: window.__game.world().height - 0.5, z: 12, yaw: 0, pitch: 0.45 }))
  await page.waitForTimeout(300)
  const level = await page.evaluate(() => {
    const c = window.__game.camera()
    return Math.atan2(c.y - (window.__game.world().height - 2), Math.hypot(c.x - 6, c.z - 6))
  })
  await page.evaluate(() => window.__game.setMode('survey'))
  const pitch = await page.evaluate(() => window.__game.view().pitch)
  check('however low the camera was, the survey opens looking down into the pits', level < 0.35 && pitch >= 0.44, `${level.toFixed(2)} in the yard, ${pitch.toFixed(2)} in the survey`)

  // ------------------------------------------------- the yard keeps out of the way

  await page.evaluate(() => window.__game.setMode('yard'))
  await page.waitForFunction(() => [...document.querySelectorAll('.vd-marker')].every((el) => getComputedStyle(el).visibility === 'hidden'), null, { timeout: 5000 }).catch(() => {})
  const pins = await stakes(page)
  check('back in the yard there are no stakes: the holes keep the colours', pins.every((m) => !m.staked && !m.shown), `${pins.filter((m) => m.shown).length} shown`)

  const lawn = await page.evaluate(() => window.__game.world().height - 0.5)
  const places = [
    ['backed up to the fence', { x: 6, y: lawn, z: 16, yaw: 0, pitch: 0.35 }],
    ['with the shed behind', { x: -1, y: lawn, z: -3, yaw: -Math.PI / 2, pitch: 0 }],
    ['with the tree behind', { x: 12.7, y: lawn, z: -1.7, yaw: (3 * Math.PI) / 4, pitch: -0.5 }],
  ]
  for (const [name, at] of places) {
    await page.evaluate((at) => window.__game.setDigger(at), at)
    await page.waitForTimeout(250)
    const seen = await diggerSeen(page)
    check(
      `${name}, the digger is in full view, and with nothing hidden would not be`,
      seen.hidden > 0 && seen.drawn > 1500 && seen.standing < seen.drawn * 0.8,
      `${seen.drawn} pixels of the digger, ${seen.standing} with the whole yard standing`,
    )
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-${name.replaceAll(' ', '-')}.png` })
  }

  check('no page or console error', log.length === 0, log.map((l) => l.text).join('; '))
  await browser.close()
}

if (SHOTS) {
  for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 800 }]]) {
    const { browser, page } = await open({ viewport })
    for (const [view, at] of [
      ['yard', { x: 6, y: 6.5, z: 12.4, yaw: 0, pitch: -0.35 }],
      ['holes', { x: 6, y: 6.5, z: 6.6, yaw: 0.35, pitch: -0.95 }],
      ['pit', { x: 3.5, y: 3.5, z: 10.3, yaw: -0.5, pitch: -0.2 }],
    ]) {
      await page.evaluate((at) => window.__game.setDigger(at), at)
      await page.waitForTimeout(3000)
      await page.screenshot({ path: `${SHOTS}/${name}-${view}.png` })
    }
    await page.evaluate(() => window.__game.setMode('survey'))
    await orbitTo(page, 0.5, 0.5)
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${SHOTS}/${name}-cutaway.png` })
    await browser.close()
  }
}

process.exit(finish() ? 0 : 1)
