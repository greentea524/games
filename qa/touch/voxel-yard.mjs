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
// page can show. So is the soil drawn under the digger's feet (#217), which
// is rounded where the cubes it walks on are square. How the game plays in the yard is `voxel-digger.mjs`.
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

/**
 * Walks the digger over the lawn's edge into the pit, across it, and up the
 * far side onto the lawn, and digs there, reading the soil that is drawn at
 * its feet and in front of it on every frame. The soil is read off the mesh
 * the renderer has, in the plot's cells, which are the digger's too.
 *
 * `air` is how far the nearest soil is from the digger's soles, `sunk` how far
 * the soil under its boots comes up past them, and `wall` how far the nearest
 * is from its front as it climbs, each at worst. The soles are the square the
 * rules stand on, so at a hole's rim only their edge may be on anything.
 */
async function underfoot(page) {
  await page.evaluate(() => {
    const g = window.__game
    const { height: H, size: N } = g.world()
    let mesh = null
    const seen = { stood: 0, climbed: 0, air: 0, sunk: 0, wall: 0, low: Infinity, digs: 0 }
    window.__underfoot = seen
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    /** From a point to a triangle: to its plane if it is over it, or to the nearest of its sides. */
    const toTriangle = (p, t) => {
      const [ab, ac, ap] = [sub(t[1], t[0]), sub(t[2], t[0]), sub(p, t[0])]
      const [d00, d01, d11, d20, d21] = [dot(ab, ab), dot(ab, ac), dot(ac, ac), dot(ap, ab), dot(ap, ac)]
      const m = d00 * d11 - d01 * d01
      const v = (d11 * d20 - d01 * d21) / m
      const w = (d00 * d21 - d01 * d20) / m
      if (m > 1e-12 && v >= 0 && w >= 0 && v + w <= 1) return Math.hypot(...ap.map((x, i) => x - v * ab[i] - w * ac[i]))
      return Math.min(...[0, 1, 2].map((i) => {
        const e = sub(t[(i + 1) % 3], t[i])
        const q = sub(p, t[i])
        const k = Math.max(0, Math.min(1, dot(q, e) / (dot(e, e) || 1)))
        return Math.hypot(...q.map((x, a) => x - k * e[a]))
      }))
    }
    /** The triangles drawn near a point, in the plot's cells. */
    const about = (x, y, z) => {
      const p = mesh.geometry.getAttribute('position').array
      const index = mesh.geometry.getIndex().array
      const out = []
      for (let i = 0; i < mesh.geometry.drawRange.count; i += 3) {
        const k = index[i] * 3
        if (Math.abs(p[k] - x) > 1.6 || Math.abs(p[k + 1] - y) > 2 || Math.abs(p[k + 2] - z) > 1.6) continue
        out.push([0, 1, 2].map((j) => [0, 1, 2].map((a) => p[index[i + j] * 3 + a])))
      }
      return out
    }
    const outside = (x, z) => x < -0.5 || z < -0.5 || x > N - 0.5 || z > N - 0.5
    const nearest = (points, soil) => {
      // The lawn round the plot is level, and the digger is on it.
      if (points.some(([x, y, z]) => outside(x, z) && Math.abs(y - H + 0.5) < 0.01)) return 0
      return Math.min(...points.flatMap((p) => soil.map((t) => toTriangle(p, t))))
    }
    /** How high the soil is under a point, no higher than the digger's knees. */
    const heightAt = (x, y, z, soil) => {
      let top = -Infinity
      for (const [a, b, c] of soil) {
        const s = [(b[0] - x) * (c[2] - z) - (b[2] - z) * (c[0] - x), (c[0] - x) * (a[2] - z) - (c[2] - z) * (a[0] - x), (a[0] - x) * (b[2] - z) - (a[2] - z) * (b[0] - x)]
        const all = s[0] + s[1] + s[2]
        if (Math.abs(all) < 1e-9 || s.some((w) => w * all < 0)) continue
        const h = (s[0] * a[1] + s[1] * b[1] + s[2] * c[1]) / all
        if (h < y + 0.45) top = Math.max(top, h)
      }
      return top
    }
    const square = (by) => [-by, 0, by].flatMap((i) => [-by, 0, by].map((j) => [i, j]))
    const render = g.stage.render
    g.stage.render = (scene, camera) => {
      mesh = scene.getObjectByName('soil')
      render(scene, camera)
      const d = g.digger()
      if (!window.__underfoot) {
        g.stage.render = render
        return
      }
      const soil = about(d.x, d.y, d.z)
      if (d.grounded) {
        seen.stood++
        seen.low = Math.min(seen.low, d.y)
        seen.air = Math.max(seen.air, nearest(square(0.3).map(([i, j]) => [d.x + i, d.y, d.z + j]), soil))
        seen.sunk = Math.max(seen.sunk, ...square(0.12).filter(([i, j]) => !outside(d.x + i, d.z + j)).map(([i, j]) => heightAt(d.x + i + 1e-4, d.y, d.z + j + 1e-4, soil) - d.y))
      } else if (d.climbing) {
        // It faces along z, so its front is at a lower z.
        seen.climbed++
        seen.wall = Math.max(seen.wall, nearest([0, 0.4, 0.8, 1.2, 1.6].flatMap((up) => [-0.3, 0, 0.3].map((i) => [d.x + i, d.y + up, d.z - 0.3])), soil))
      }
    }
    g.setDigger({ x: 3.5, y: H - 0.5, z: 12, yaw: 0, pitch: -1.1 })
  })
  const until = (fn) => page.waitForFunction(fn, null, { timeout: 8000 }).then(() => true, () => false)
  // Let go over the pit, or it catches the far side and climbs straight out.
  await page.keyboard.down('KeyW')
  await until(() => window.__game.digger().z < 9.9)
  await page.keyboard.up('KeyW')
  const fell = await until(() => window.__game.digger().grounded && window.__game.digger().y < 4)
  await page.keyboard.down('KeyW')
  await page.keyboard.down('Space')
  await until(() => window.__game.digger().y > 6.4 && window.__game.digger().z < 8.2)
  await page.keyboard.up('Space')
  await page.keyboard.up('KeyW')
  const out = await until(() => window.__game.digger().grounded && window.__game.digger().y > 6.4)
  await until(() => !!window.__game.aim()?.inReach)
  const before = await page.evaluate(() => window.__game.digs())
  await page.keyboard.press('KeyF', { delay: 80 })
  await until(() => window.__game.digging())
  await until(() => !window.__game.digging())
  await frames(page)
  return page.evaluate(([fell, out, before]) => {
    const seen = window.__underfoot
    window.__underfoot = null
    return { ...seen, fell, out, dug: window.__game.digs() - before }
  }, [fell, out, before])
}

/**
 * The soil as the mesh has it, and as it is when every shape is worked out
 * again, as one text each whichever slots the faces are in.
 */
const soilKept = (page) =>
  page.evaluate(async () => {
    const g = window.__game
    const render = g.stage.render
    let mesh = null
    g.stage.render = (scene, camera) => {
      mesh = scene.getObjectByName('soil')
      render(scene, camera)
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    g.stage.render = render
    const text = () => {
      const p = mesh.geometry.getAttribute('position').array
      const index = mesh.geometry.getIndex().array
      const out = []
      for (let i = 0; i < mesh.geometry.drawRange.count; i += 3) {
        out.push([0, 1, 2].flatMap((j) => [0, 1, 2].map((a) => p[index[i + j] * 3 + a].toFixed(4))).join())
      }
      return out.sort()
    }
    const kept = text()
    g.setFullSmoothing(false)
    const afresh = text()
    const has = new Set(afresh)
    return { same: kept.length === afresh.length && kept.every((t) => has.has(t)), of: kept.length, stale: kept.filter((t) => !has.has(t)).length }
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

  // ------------------------------------------------- the soil underfoot

  const near = 0.14
  const told = (u) => `${u.stood} frames stood and ${u.climbed} climbing: ${u.air.toFixed(3)} over it, ${u.sunk.toFixed(3)} into it, ${u.wall.toFixed(3)} from the wall`
  await page.evaluate(STAGE, SEED)
  const soil = await underfoot(page)
  check(
    'walking to the pit, down into it, up the far side and digging there, the digger is in all of it',
    soil.fell && soil.out && soil.dug === 1 && soil.stood > 10 && soil.climbed > 2,
    `as low as ${soil.low}, ${soil.dug} dug, ${told(soil)}`,
  )
  check(`and the soil drawn at its feet, and at its front as it climbs, is within ${near} of a cube of it`, Math.max(soil.air, soil.sunk, soil.wall) <= near + 0.02, told(soil))
  // Every scoop so far was drawn by the faces round it alone.
  const upkeep = await soilKept(page)
  check('kept up a scoop at a time, the soil is what would be drawn afresh', upkeep.same && upkeep.of > 5000, `${upkeep.stale} of ${upkeep.of} triangles out of date`)
  await page.evaluate(STAGE, SEED)
  await page.evaluate(() => window.__game.setFullSmoothing(true))
  const smooth = await underfoot(page)
  await page.evaluate(() => window.__game.setFullSmoothing(false))
  check('the control: smoothed all the way, the soil leaves it', Math.max(smooth.air, smooth.sunk, smooth.wall) > near * 1.5, told(smooth))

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
