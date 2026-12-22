// Deck Runner's crashes (#259): a tumble for each thing hit, and coins that fly
// out of the backpack and are gone before the run goes on.
//
//   npm run qa:touch -- tube-crash
//   QA_SHOTS=some/folder npm run qa:touch -- tube-crash   # and a picture of each
//
// The game's frames are taken from the browser and handed out one at a time, so
// a run is played at exactly 60 or 20 frames a second however fast this machine
// is, and every frame of a crash is seen. Nothing is drawn on the way there.
import { checker, gameUrl, launchTouch } from './driver.mjs'

const { check, finish } = checker()
const SHOTS = process.env.QA_SHOTS

/** What a player sees named on the notice, for each thing there is to hit. */
const KINDS = ['hurdle', 'gate', 'arch', 'barrel', 'fork', 'pit', 'gap']
const HOLES = ['pit', 'gap']

/** Puts the driver on the page. Everything after it runs a frame at a time. */
const install = (page) =>
  page.evaluate(async (path) => {
    const m = await import(path)
    const g = window.__game
    let queue = []
    window.requestAnimationFrame = (fn) => queue.push(fn)
    // The frame already asked for is the browser's, and asks for its next here.
    while (queue.length === 0) await new Promise((r) => setTimeout(r, 20))
    let now = performance.now()
    const renderer = g.stage.renderer
    const draw = renderer.render.bind(renderer)
    const blind = (on) => {
      renderer.render = on ? () => {} : draw
    }
    const step = (dt) => {
      now += dt * 1000
      const due = queue
      queue = []
      for (const fn of due) fn(now)
    }

    let lost = null
    g.onLifeLost((why) => {
      lost = why
    })

    /** Every demand on the road to `far`, in order, with what it asks. */
    const plan = (course, far) => {
      const events = []
      for (let i = 0; ; i++) {
        const o = course.obstacleAt(i)
        if (o.s > far) break
        events.push({ s: o.s, kind: o.kind, lane: o.lane ?? 0, face: o.s - (o.kind === 'barrel' ? m.BARREL_RADIUS : 0) })
      }
      for (let i = 0; course.chunkFrom(i).start < far; i++) {
        const ref = course.chunkFrom(i)
        const fork = course.forkAt(ref)
        const gate = course.gateAt(ref)
        if (fork) events.push({ s: fork.entry, kind: 'fork', lane: fork.open, shut: fork.closed, face: fork.wall - m.FORK_WALL_DEPTH / 2 })
        else if (gate) events.push({ s: ref.start, kind: 'gate', lane: ref.spec.outside, face: ref.start })
      }
      return events.sort((a, b) => a.s - b.s)
    }

    /**
     * Plays Endless, answering everything, until the first `kind` past `from`
     * metres, and gets that one wrong. Reads every frame from the hit until the
     * runner is running again.
     */
    window.__crash = ({ kind, from = 0, fps = 60, stopAt = null }) => {
      const dt = 1 / fps
      blind(true)
      // Run the last run out first: nothing resets one that is still going.
      while (g.screen() === 'run') step(0.05)
      g.toTitle()
      g.setStage(null)
      g.press()
      lost = null
      const course = m.createCourse(m.OPENING)
      const events = plan(course, 1200)
      const wrong = kind === 'gap' ? 'fork' : kind
      const target = events.findIndex((e) => e.kind === wrong && e.s > from)
      let next = 0
      // The lane asked for, not `g.lane()`: that one changes part way across.
      let asked = 0
      const go = (lane) => {
        for (; asked !== lane; asked += Math.sign(lane - asked)) g.move(Math.sign(lane - asked))
      }
      let guard = 0
      let held = 0
      while (lost === null && g.screen() === 'run' && guard++ < 200 * fps) {
        const e = events[next]
        const lead = { arch: g.speed() * 0.3, fork: 10, gate: 6, barrel: 6 }[e.kind] ?? 2.2
        if (g.position() >= e.s - lead) {
          if (next === target) {
            if (kind === 'gate') go(e.lane)
            else if (kind === 'barrel') go(e.lane)
            else if (kind === 'fork') go(e.shut)
            else if (kind === 'gap') go(0)
          } else if (e.kind === 'arch') g.slide()
          else if (e.kind === 'fork') go(e.lane)
          else if (e.kind === 'gate') go(0)
          else if (e.kind === 'barrel') go(e.lane === 0 ? -1 : 0)
          else g.jump()
          next++
        } else if (next !== target + 1 && next > 0 && asked !== 0 && g.position() > events[next - 1].s + 6) {
          go(0)
        }
        held = g.coins()
        step(dt)
      }
      const at = { held, lost, s: g.position(), coins: g.coins(), lives: g.lives(), planned: events[target]?.s }
      const frames = []
      // How far past the face of what was hit the body is drawn, along the road.
      const face = course.poseAt(events[target].face)
      const past = ({ x, z }) => -Math.sin(face.heading) * (x - face.x) - Math.cos(face.heading) * (z - face.z)
      const pill = document.querySelector('.tr-coin-count')
      let age = 0
      // On their feet again is the first frame the road moves after it stopped.
      let stopped = false
      let up = null
      while (age < 1.6) {
        if (stopAt !== null && age >= stopAt) break
        frames.push({
          age,
          coins: g.coins(),
          pill: pill?.textContent ?? '',
          at: g.drawn(),
          past: past(g.drawn()),
          ...g.spill(),
        })
        if (g.speed() === 0) stopped = true
        else if (stopped) {
          up = age
          break
        }
        step(dt)
        age += dt
      }
      blind(false)
      return { ...at, frames, up }
    }

    /** On by `seconds` from where a crash was stopped, and draws the frame. */
    window.__on = (seconds) => {
      for (let i = Math.round(seconds * 60); i > 0; i--) step(1 / 60)
    }

    /** How many pixels the flying coins are, in the frame as it stands. */
    window.__coinPixels = () => {
      const [a, b] = [true, false].map((on) => {
        g.spillVisible(on)
        return g.stage.readPixels().data
      })
      g.spillVisible(true)
      let n = 0
      for (let i = 0; i < a.length; i += 4) {
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) n++
      }
      return n
    }
  }, '/games/tube-runner/course.ts')

const open = async (options) => {
  const run = await launchTouch(gameUrl('tube-runner'), options)
  await run.page.waitForSelector('#stage canvas')
  await run.page.waitForFunction(() => window.__game?.screen)
  await install(run.page)
  return run
}
const crash = (page, options) => page.evaluate((o) => window.__crash(o), options)

// The time from a hit to running again, as it was before any of this.
const DOWN = 0.38
const TIMES = { hit: 0.62 + DOWN, hole: 0.5 + DOWN }

{
  const { browser, page, log } = await open()
  const seen = {}
  for (const kind of KINDS) seen[kind] = await crash(page, { kind, from: 45 })

  const missed = KINDS.filter((k) => seen[k].lost !== k)
  check('every kind of thing there is to hit is hit', missed.length === 0,
    missed.map((k) => `${k} came out as ${seen[k].lost}`).join('; ') ||
      KINDS.map((k) => `${k} at ${seen[k].s.toFixed(0)} m`).join(', '))

  const threw = KINDS.map((k) => {
    const most = Math.max(...seen[k].frames.map((f) => f.live))
    return { k, coins: seen[k].coins, most, right: most === Math.min(10, seen[k].coins) }
  })
  check('each one throws coins from the backpack, up to ten and never more than the run holds',
    threw.every((t) => t.right && t.most > 0), threw.map((t) => `${t.k} ${t.most} of ${t.coins}`).join(', '))

  const changed = KINDS.filter((k) => seen[k].coins < seen[k].held || seen[k].frames.some((f) => f.coins !== seen[k].coins || f.pill !== String(seen[k].coins)))
  check('and the run still holds every coin it did, on every frame, in the count on screen too',
    changed.length === 0, changed.join(', '))

  const left = KINDS.map((k) => {
    const gone = seen[k].frames.find((f) => f.age > 0.1 && f.live === 0)?.age ?? Infinity
    return { k, gone, up: seen[k].up ?? -1 }
  })
  check('all of them are gone before the runner is running again',
    left.every((l) => l.gone < l.up), left.map((l) => `${l.k} ${l.gone.toFixed(2)} of ${l.up.toFixed(2)} s`).join(', '))
  check('and none was ever ahead of where the runner fell',
    KINDS.every((k) => seen[k].frames.every((f) => f.ahead < 0)))

  // Each hit is placed from what was hit and each get-up walks from where the
  // body lay, so nothing between the two may cut. The first frame may: a slow
  // one is past the face it is put back to.
  const cuts = KINDS.filter((k) => k !== 'gap').map((k) => {
    const [first, ...rest] = seen[k].frames.slice(1)
    let was = first.at
    let most = 0
    for (const { at } of rest) {
      most = Math.max(most, Math.hypot(at.x - was.x, at.y - was.y, at.z - was.z))
      was = at
    }
    return { k, most }
  })
  check('the body moves from the hit to its feet without a cut', cuts.every((c) => c.most < 0.6),
    cuts.map((c) => `${c.k} ${c.most.toFixed(2)}`).join(', ') + ' u in the largest frame')

  const slow = {}
  for (const kind of ['hurdle', 'barrel', 'pit']) slow[kind] = await crash(page, { kind, from: 45, fps: 20 })
  // The frame a pose ends on is the first at or after its time, twice over.
  const wrong = [...KINDS.map((k) => [k, seen[k], 60]), ...Object.entries(slow).map(([k, v]) => [k, v, 20])]
    .map(([k, run, fps]) => ({ k, fps, up: run.up ?? -1, want: HOLES.includes(k) ? TIMES.hole : TIMES.hit }))
    .filter((r) => r.up < r.want - 1e-6 || r.up > r.want + 3 / r.fps + 1e-6)
  check('a crash takes as long as it always did, at 60 and at 20 frames a second', wrong.length === 0,
    wrong.map((r) => `${r.k} at ${r.fps}: ${r.up.toFixed(3)} for ${r.want}`).join('; ') ||
      `${seen.hurdle.up.toFixed(2)} and ${slow.hurdle.up.toFixed(2)} s for a hurdle, ${seen.pit.up.toFixed(2)} and ${slow.pit.up.toFixed(2)} for a pit`)

  const inside = [...['gate', 'barrel', 'fork'].map((k) => [k, seen[k]]), ['barrel at 20', slow.barrel]].map(
    ([k, run]) => ({ k, past: Math.max(...run.frames.filter((f) => f.age > 0.001 && f.age < 0.4).map((f) => f.past)) }),
  )
  check('a runner flat against a wall is on the near side of it, where they can be seen',
    inside.every((i) => i.past < 0), inside.map((i) => `${i.k} ${i.past.toFixed(2)}`).join(', ') + ' u past it')

  const none = await crash(page, { kind: 'hurdle', from: 0 })
  check('a crash with no coins held throws none',
    none.coins === 0 && none.lost === 'hurdle' && none.frames.every((f) => f.live === 0),
    `${none.coins} held at ${none.s.toFixed(1)} m`)

  await crash(page, { kind: 'arch', from: 45, stopAt: 0.25 })
  const drawn = await page.evaluate(() => window.__coinPixels())
  await page.evaluate(() => window.__on(0.6))
  const after = await page.evaluate(() => window.__coinPixels())
  check('the coins are there to be seen as they fly, and nothing of them is left after',
    drawn > 400 && after === 0, `${drawn} pixels, then ${after}`)

  check('no page or console error', log.length === 0, log.map((l) => l.text).join('; '))
  await browser.close()
}

{
  const { browser, page, log } = await open({ reducedMotion: 'reduce' })
  const still = await crash(page, { kind: 'arch', from: 45 })
  check('under reduced motion no coin flies, and a crash takes the same time',
    still.lost === 'arch' && still.coins > 0 && still.frames.every((f) => f.live === 0) &&
      still.up >= TIMES.hit - 1e-6 && still.up < TIMES.hit + 0.06,
    `${still.coins} held, ${still.up?.toFixed(2)} s`)
  check('no page or console error under it', log.length === 0, log.map((l) => l.text).join('; '))
  await browser.close()
}

if (SHOTS) {
  for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 720 }]]) {
    const { browser, page } = await open({ viewport })
    for (const kind of KINDS) {
      await crash(page, { kind, from: 45, stopAt: 0 })
      let was = 0
      for (const at of [0.1, 0.22, 0.38, 0.52, 0.7]) {
        await page.evaluate((s) => window.__on(s), at - was)
        was = at
        await page.screenshot({ path: `${SHOTS}/${name}-${kind}-${at}.png`, scale: 'css' })
      }
    }
    await browser.close()
  }
}

process.exit(finish() ? 0 : 1)
