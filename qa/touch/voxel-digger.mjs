// Touch coverage for Deep Signal (#115), on the standalone stage (#118), as
// a detector hunt (#203 to #205). It was Voxel Digger, and the folder and URL
// still are.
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
// once the round is over. That the three kinds of rock are still one draw
// call. And the round around the hunt (#204): the chips that light as caches
// are found, the end card's tally and best, the save it writes, Space and
// Enter on the card, and a card that covers none of the block at three
// shapes of screen. And #205's: How to play, by tap and by key, with nothing
// played behind it, and a round played to its end on the keyboard alone,
// through the sight WASD moves and Space drills under. And #206's camera
// inside the block: a wall it is pressed against is not cut open, and pins
// behind it are hidden and through rock faded. And #208's descend view: the
// switch by touch and by V, a tap drilling at the crosshair, a drag looking,
// the turn back to the survey, and a round that ends in descend ending in the
// survey with its card clear. And #210's rock, drawn as the faces in view:
// the same picture as whole cubes, and a tap on it picks the cube a walk
// through the grid finds. And #212's miner, played from where a player
// plays: where it goes in, standing or clinging, walking into a tunnel and
// drilling with F, climbing out of a shaft, never inside rock, seen in the
// survey and landing there from a jump; and the survey framing the ground
// and stilts with the block at every angle.
//
// Rounds are dealt from fixed seeds through `restart(seed)`: which caches are
// where is random, and a check that passes on most deals is a flake waiting
// to happen (#153).
import { launchTouch, canvasPoint, gameUrl, checker, PAD, ACT } from './driver.mjs'

const SAVE_KEY = 'voxel_digger_save'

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

/** The keyboard's sight as drawn: where its middle is, and what is under it. */
const sightAt = (page) =>
  page.evaluate(() => {
    const el = document.querySelector('.vd-sight')
    const c = document.querySelector('#stage > canvas').getBoundingClientRect()
    const r = el.getBoundingClientRect()
    const shown = !el.hidden && r.width > 0
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    const nx = (x - c.left) / c.width
    const ny = (y - c.top) / c.height
    return {
      shown,
      idle: el.classList.contains('is-idle'),
      x,
      y,
      nx,
      ny,
      hit: shown ? window.__game.probe(nx, ny) : null,
    }
  })

/** How to play as a player meets it. */
const helpState = (page) =>
  page.evaluate(() => {
    const panel = document.querySelector('.vd-help')
    const title = panel.querySelector('.vd-help-title').getBoundingClientRect()
    const active = document.activeElement
    return {
      open: !panel.hidden,
      titleTop: title.top,
      scrolls: panel.scrollHeight > panel.clientHeight + 1,
      text: panel.textContent,
      focus: !active || active === document.body ? null : active.className || active.tagName,
      expanded: document.querySelector('.vd-help-btn').getAttribute('aria-expanded'),
    }
  })

/** Where an element's middle is, in CSS pixels. */
const centreOf = (page, sel) =>
  page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }, sel)

/** A frame or two, for the sight's dimming, which is checked once a frame. */
const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))

/**
 * Installs two ways to play a round in the page, for the checks that need
 * one played to its end and have already seen a finger drill. Both use the
 * game's own `pointOf` and `probe`, so each drill is one a tap could make.
 *
 *   clear()  drills straight down over each cache until all three are found.
 *   spend()  spends what is left on rock too far from every cache to find one.
 */
const installPlayer = (page) =>
  page.evaluate((n) => {
    const g = window.__game
    const turn = (yaw, pitch) => {
      const v = g.view()
      g.orbit(yaw - v.yaw, pitch - v.pitch)
    }
    const at = (k) => [Math.floor(k / (n * n)), Math.floor(k / n) % n, k % n]
    window.__qaPlay = {
      clear() {
        turn(0, 1.45)
        for (const [i, c] of g.layout().caches.entries()) {
          const topY = Math.max(...c.cells.map((k) => at(k)[1]))
          const cell = c.cells.find((k) => at(k)[1] === topY)
          const [x, , z] = at(cell)
          for (let t = 0; t < 8 && !g.found()[i] && g.phase() === 'hunting'; t++) {
            for (let y = n - 1; y > topY; y--) {
              const k = (x * n + y) * n + z
              const p = g.pointOf(k, 1, -1)
              if (g.probe(p.nx, p.ny)?.cell === k) {
                g.dig(p.nx, p.ny)
                break
              }
            }
          }
        }
        turn(0.7, 0.62)
      },
      spend() {
        turn(0.7, 0.62)
        const caches = g.layout().caches.flatMap((c) => c.cells)
        const far = (k) => {
          const [x, y, z] = at(k)
          return caches.every((c) => {
            const [cx, cy, cz] = at(c)
            return Math.abs(x - cx) + Math.abs(y - cy) + Math.abs(z - cz) >= 9
          })
        }
        const next = () => {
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
        }
        for (let i = 0; i < 20 && g.phase() === 'hunting'; i++) {
          const p = next()
          if (!p) break
          g.dig(p.nx, p.ny)
        }
      },
    }
  }, N)

/**
 * Counts every new round dealt from here on, by Space, Enter or the button:
 * each calls the game's `restart`, which is wrapped to count.
 */
const countRestarts = (page) =>
  page.evaluate(() => {
    const g = window.__game
    if (!g.__realRestart) g.__realRestart = g.restart
    window.__restarts = 0
    g.restart = (seed) => {
      window.__restarts++
      return g.__realRestart.call(g, seed)
    }
  })
const restarts = (page) => page.evaluate(() => window.__restarts)
/** A round dealt from `SEED` without counting it. */
const deal = (page) => page.evaluate((seed) => window.__game.__realRestart.call(window.__game, seed), SEED)

/** The end card as a player reads it. */
const endCard = (page) =>
  page.evaluate(() => {
    const p = document.querySelector('.vd-panel')
    const text = (sel) => p.querySelector(sel)?.textContent ?? null
    const [score, best] = [...p.querySelectorAll('.vd-stat')].map((s) => ({
      value: s.querySelector('.vd-stat-value').textContent,
      tag: s.querySelector('.vd-stat-tag').textContent,
    }))
    return {
      shown: !p.hidden,
      title: text('.vd-panel-title'),
      missed: p.querySelectorAll('.vd-row-missed').length,
      found: p.querySelectorAll('.vd-row-found').length,
      bonus: text('.vd-row-bonus .vd-row-value'),
      score,
      best,
    }
  })

const storedSave = (page) =>
  page.evaluate((key) => {
    try {
      return JSON.parse(localStorage.getItem(key))
    } catch {
      return null
    }
  }, SAVE_KEY)

/**
 * Canvas pixels under the end card that are not the background: the block
 * drawn where the card covers it. Read from the frame itself, so whatever
 * the camera did, this is what a player would not see.
 */
const pixelsUnderCard = (page) =>
  page.evaluate(async () => {
    const g = window.__game
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const canvas = document.querySelector('#stage > canvas').getBoundingClientRect()
    const card = document.querySelector('.vd-panel').getBoundingClientRect()
    const { data, width, height } = g.stage.readPixels()
    const scale = width / canvas.width
    // The stage's background, 0x0d1016 (palette.ts).
    const bg = [0x0d, 0x10, 0x16]
    let n = 0
    for (let y = Math.floor(card.top * scale); y < Math.ceil(card.bottom * scale); y++) {
      // WebGL reads rows from the bottom up.
      const row = height - 1 - y
      if (row < 0 || row >= height) continue
      for (let x = Math.floor(card.left * scale); x < Math.ceil(card.right * scale); x++) {
        if (x < 0 || x >= width) continue
        const i = (row * width + x) * 4
        if (Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) > 24) n++
      }
    }
    return n
  })

/** The HUD's boxes, for the checks that none runs into another or off the screen. */
const hudBoxes = (page) =>
  page.evaluate(() => {
    const box = (sel) => {
      const el = document.querySelector(sel)
      if (!el || el.hidden) return null
      const r = el.getBoundingClientRect()
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
    }
    const chips = [...document.querySelectorAll('.vd-chip')].map((el) => {
      const r = el.getBoundingClientRect()
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
    })
    const panel = document.querySelector('.vd-panel')
    return {
      back: box('.stage3d-back'),
      help: box('.vd-help-btn'),
      view: box('.vd-view-btn'),
      cross: box('.vd-crosshair'),
      hint: box('.vd-hint'),
      status: box('.vd-status'),
      panel: box('.vd-panel'),
      chips,
      panelScrolls: panel.scrollHeight > panel.clientHeight + 1,
      screen: { width: innerWidth, height: innerHeight },
    }
  })

const overlaps = (a, b) => !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
const inside = (a, b) => a.left >= b.left - 0.5 && a.top >= b.top - 0.5 && a.right <= b.right + 0.5 && a.bottom <= b.bottom + 0.5
const onScreen = (a, screen) => inside(a, { left: 0, top: 0, right: screen.width, bottom: screen.height })

/**
 * The controls for the card's layout, each of which must put the block under
 * the card, or the zero above means nothing.
 *
 *   foot      the card where #203 stood it, at the foot whatever the screen,
 *             and the block framed as if it were not there
 *   unframed  the card where it stands now, the block framed as if it were
 *             not there
 *
 * The ground and stilts are framed with the block since #212, so the block is
 * drawn smaller, and on a phone on its side only an edge of it reaches under
 * the card once its clearance is taken away. So the bar is 50 pixels, not
 * the 500 it was: nothing drawn under the card is exactly 0, as the check
 * shows.
 */
const CONTROLS = {
  foot: {
    name: 'the card at the foot, as it stood before',
    css: `.vd-panel { inset: auto auto 16px 50% !important; transform: translateX(-50%) !important;
      width: min(92vw, 380px) !important; height: auto !important; max-height: none !important;
      margin: 0 !important; }`,
  },
  unframed: { name: 'the block framed as if the card were not there', css: '' },
}

/** The end card at a screen shape: on it, clear of the rest of the HUD, and over none of the block. */
async function checkEndLayout(page, shape, controls = []) {
  const boxes = await hudBoxes(page)
  check(
    `${shape}: the end card is on the screen, clear of the status and the way back`,
    onScreen(boxes.panel, boxes.screen) &&
      !boxes.panelScrolls &&
      !overlaps(boxes.panel, boxes.status) &&
      !overlaps(boxes.panel, boxes.back) &&
      !overlaps(boxes.panel, boxes.help),
    JSON.stringify(boxes.panel),
  )
  const covered = await pixelsUnderCard(page)
  check(`${shape}: and it covers none of the block, the ground or the stilts`, covered === 0, `${covered} pixels under it`)
  for (const control of controls) {
    const { name, css } = CONTROLS[control]
    await page.evaluate((css) => {
      const style = document.createElement('style')
      style.id = 'qa-control'
      style.textContent = css
      document.head.append(style)
      window.__game.setClearance({ right: 0, bottom: 0 })
    }, css)
    const without = await pixelsUnderCard(page)
    // Back as the HUD had it.
    await page.evaluate(() => {
      document.getElementById('qa-control').remove()
      window.dispatchEvent(new Event('resize'))
    })
    check(`${shape}: control: ${name}, the block is under it`, without > 50, `${without} block pixels under it`)
  }
}

/** The HUD's top: the status pill, its chips, the way back and How to play. */
async function checkStatusLayout(page, shape) {
  const boxes = await hudBoxes(page)
  check(
    `${shape}: the status is on the screen, clear of the way back, with every chip inside it`,
    onScreen(boxes.status, boxes.screen) &&
      !overlaps(boxes.status, boxes.back) &&
      boxes.chips.length === 3 &&
      boxes.chips.every((c) => inside(c, boxes.status)),
    `status ${Math.round(boxes.status.left)}–${Math.round(boxes.status.right)}, back ends ${Math.round(boxes.back.right)}`,
  )
  check(
    `${shape}: How to play is on the screen, clear of the way back and the status`,
    !!boxes.help &&
      onScreen(boxes.help, boxes.screen) &&
      !overlaps(boxes.help, boxes.back) &&
      !overlaps(boxes.help, boxes.status),
    boxes.help ? `at ${Math.round(boxes.help.left)},${Math.round(boxes.help.top)}` : 'no button',
  )
  check(
    `${shape}: the view switch is on the screen, clear of the way back, the status and How to play`,
    !!boxes.view &&
      onScreen(boxes.view, boxes.screen) &&
      !overlaps(boxes.view, boxes.back) &&
      !overlaps(boxes.view, boxes.status) &&
      !overlaps(boxes.view, boxes.help),
    boxes.view ? `at ${Math.round(boxes.view.left)},${Math.round(boxes.view.top)}` : 'no button',
  )
}

/**
 * In descend, the crosshair at the middle of the screen, with nothing of the
 * HUD over it: the status, the buttons, and the hint a round opens with.
 */
async function checkCrossClear(page, shape) {
  await page.evaluate(() => window.__game.setMode('descend'))
  await frames(page)
  const boxes = await hudBoxes(page)
  await page.evaluate(() => window.__game.setMode('survey'))
  const over = ['back', 'help', 'view', 'status', 'hint'].filter((k) => overlaps(boxes.cross, boxes[k]))
  const c = boxes.cross
  check(
    `${shape}: in descend the crosshair is at the middle of the screen, and nothing of the HUD is over it`,
    !!c &&
      Math.abs((c.left + c.right) / 2 - boxes.screen.width / 2) < 1 &&
      Math.abs((c.top + c.bottom) / 2 - boxes.screen.height / 2) < 1 &&
      over.length === 0 &&
      !!boxes.hint,
    c ? (over.length ? `under ${over.join(', ')}` : 'clear, with the hint shown') : 'no crosshair',
  )
}

/**
 * How many angles of an orbit round the block leave something drawn on the
 * screen's outermost rows and columns: the block, the ground or a stilt cut
 * off by the screen's edge (#212). Twelve turns round it at four heights,
 * from under the ground to over the top.
 */
const cutAtEdges = (page) =>
  page.evaluate(async () => {
    const g = window.__game
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const start = g.view()
    let cut = 0
    let worst = null
    let of = 0
    for (let yaw = 0; yaw < 2 * Math.PI - 1e-9; yaw += Math.PI / 6) {
      for (const pitch of [-1.4, -0.45, 0.62, 1.4]) {
        const v = g.view()
        g.orbit(yaw - v.yaw, pitch - v.pitch)
        await frame()
        const { data, width, height } = g.stage.readPixels()
        const drawn = (x, y) => {
          const i = (y * width + x) * 4
          return Math.abs(data[i] - 0x0d) + Math.abs(data[i + 1] - 0x10) + Math.abs(data[i + 2] - 0x16) > 24 ? 1 : 0
        }
        let n = 0
        for (let x = 0; x < width; x++) n += drawn(x, 0) + drawn(x, height - 1)
        for (let y = 0; y < height; y++) n += drawn(0, y) + drawn(width - 1, y)
        of++
        if (n > 0) cut++
        if (n > (worst?.n ?? 0)) worst = { n, yaw: +yaw.toFixed(2), pitch }
      }
    }
    const v = g.view()
    g.orbit(start.yaw - v.yaw, start.pitch - v.pitch)
    return { cut, of, worst }
  })

/**
 * The survey frames the block, the ground and the stilts (#212): turned to
 * any of the sweep's angles, nothing drawn reaches the screen's edge. The
 * control frames the block alone, as before #212, and on an upright phone
 * the ground's corners are cut off at a third of the angles.
 */
async function checkFraming(page, shape, control = false) {
  const framed = await cutAtEdges(page)
  check(
    `${shape}: turned any way round, the block, the ground and the stilts are all on the screen`,
    framed.cut === 0,
    `cut at ${framed.cut} of ${framed.of} angles${framed.worst ? `, ${framed.worst.n} pixels at ${framed.worst.yaw},${framed.worst.pitch}` : ''}`,
  )
  if (!control) return
  await page.evaluate(() => window.__game.setFraming(false))
  const alone = await cutAtEdges(page)
  await page.evaluate(() => window.__game.setFraming(true))
  check(
    `${shape}: control: framed round the block alone, the ground is cut off at the edges`,
    alone.cut > 0,
    `cut at ${alone.cut} of ${alone.of} angles`,
  )
}

/** A round played to its end at another shape of screen, for its layout. */
async function layoutAt(viewport, shape, controls) {
  const t = await launchTouch(gameUrl('voxel-digger'), { viewport })
  const { page } = t
  await page.waitForSelector('#stage > canvas')
  await page.waitForTimeout(800)
  await page.evaluate((seed) => window.__game.restart(seed), SEED)
  await installPlayer(page)
  await checkStatusLayout(page, shape)
  await checkCrossClear(page, shape)
  await checkFraming(page, shape)
  await page.evaluate(() => {
    window.__qaPlay.clear()
  })
  await checkEndLayout(page, shape, controls)
  await page.evaluate((key) => localStorage.removeItem(key), SAVE_KEY)
  const passed = finish(t.log)
  await t.browser.close()
  return passed
}

// ------------------------------------------------- from inside (#206)
//
// The descend view's camera, placed by `setHead` as #206 has no controls for
// it yet. Seed 7, with a shaft drilled down from the top at (3, 12, 5) and a
// tunnel three drills long into the +z face at (7, 10, 12). The tunnel's
// middle row is open to z = 1, its full 3×3 to z = 8, and the top layer over
// it is one cube thick with the sky above. Positions are cube coordinates: a
// cell's middle is its own x, y and z.

/** Drills the shaft and the tunnel through `pointOf` and `dig`, as taps would. */
const digTunnel = (page) =>
  page.evaluate(() => {
    const g = window.__game
    const K = (x, y, z) => (x * 13 + y) * 13 + z
    const look = (yaw, pitch) => {
      const v = g.view()
      g.orbit(yaw - v.yaw, pitch - v.pitch)
    }
    const drill = (cell, axis, dir) => {
      const p = g.pointOf(cell, axis, dir)
      const hit = g.probe(p.nx, p.ny)
      if (!hit || hit.cell !== cell) throw new Error(`cannot drill ${cell}: ${JSON.stringify(hit)}`)
      g.dig(p.nx, p.ny)
    }
    look(0.7, 0.62)
    drill(K(3, 12, 5), 1, -1)
    // Straight at the +z face, so the bottom of the hole is in sight.
    look(0, 0)
    let next = K(7, 10, 12)
    for (let i = 0; i < 3; i++) {
      drill(next, 2, -1)
      next = g.readings().at(-1).at - 1
    }
    look(0.7, 0.62)
    return g.readings().map((r) => r.at)
  })

/** Pixels within a hair of the background's colour: the sky, seen through a wall. */
const skyPixels = (page) =>
  page.evaluate(async () => {
    const g = window.__game
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const { data } = g.stage.readPixels()
    let n = 0
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i] - 13) + Math.abs(data[i + 1] - 16) + Math.abs(data[i + 2] - 22) < 14) n++
    }
    return { n, of: data.length / 4 }
  })

/** Each pin's state, in the order the readings were taken. */
const pins = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.vd-marker')].map((el) => {
      const r = el.getBoundingClientRect()
      return {
        text: el.textContent,
        hidden: getComputedStyle(el).display === 'none',
        faded: el.classList.contains('vd-marker-far'),
        inView: r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      }
    }),
  )

/** What is drawn on top at a pin's middle, as `markers` reads it. */
const onTopAt = (page, index) =>
  page.evaluate((index) => {
    const probe = document.createElement('style')
    probe.textContent = '.stage3d-overlay, .stage3d-overlay * { pointer-events: auto !important; }'
    document.head.append(probe)
    const el = document.querySelectorAll('.vd-marker')[index]
    const r = el.getBoundingClientRect()
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    probe.remove()
    const all = [...document.querySelectorAll('.vd-marker')]
    return {
      pin: all.findIndex((m) => m.contains(top)),
      help: !!top?.closest('.vd-help'),
    }
  }, index)

const setHead = async (page, pose) => {
  await page.evaluate((pose) => window.__game.setHead(pose), pose)
  await frames(page)
}

async function checkInside(page) {
  await deal(page)
  const cells = await digTunnel(page)
  // The shaft's reading first, then the tunnel's from the mouth inwards.
  const [shaft, ...tunnel] = cells.map((_, i) => i)

  // A wall the head is pressed against is never cut open. The ceiling over
  // the tunnel is one cube thick, so a near plane that reached into it would
  // show the sky through it; the control stages exactly that.
  await setHead(page, { x: 7, y: 11.2, z: 11, yaw: 0, pitch: Math.PI / 2 })
  const pressed = await skyPixels(page)
  const near = await page.evaluate(() => {
    const c = window.__game.headCamera
    const was = c.near
    c.near = 0.5
    c.updateProjectionMatrix()
    return was
  })
  const cut = await skyPixels(page)
  await page.evaluate((was) => {
    const c = window.__game.headCamera
    c.near = was
    c.updateProjectionMatrix()
  }, near)
  check(
    'pressed 0.3 under a ceiling one cube thick, the head sees rock and no sky through it',
    pressed.n === 0,
    `${pressed.n} sky pixels of ${pressed.of}, near plane ${near}`,
  )
  check(
    'and with the near plane at 0.5, the control, the sky shows through the ceiling',
    cut.n > cut.of * 0.05,
    `${cut.n} of ${cut.of}`,
  )

  // Down the tunnel every pin is ahead; turned round, every one is behind.
  await setHead(page, { x: 7, y: 10, z: 11.5, yaw: 0, pitch: 0 })
  const ahead = await pins(page)
  await setHead(page, { x: 7, y: 10, z: 11.5, yaw: Math.PI, pitch: 0 })
  const turned = await pins(page)
  check(
    "looking into the tunnel, its pins are shown",
    tunnel.every((i) => !ahead[i].hidden && ahead[i].inView),
    tunnel.map((i) => `${ahead[i].text}${ahead[i].hidden ? ' hidden' : ''}`).join(', '),
  )
  check(
    'and turned round, every pin behind the head is hidden, not drawn at its mirror in front',
    tunnel.every((i) => turned[i].hidden),
    tunnel.map((i) => `${turned[i].text}${turned[i].hidden ? ' hidden' : ' shown'}`).join(', '),
  )

  // Down the tunnel its pins are in plain sight and the shaft's is through
  // rock; from above the shaft it is the other way round. The same two pins
  // change places, so neither answer can be a constant.
  check(
    "from inside the tunnel its pins are clear, and the shaft's is faded through rock",
    tunnel.every((i) => !ahead[i].faded) && ahead[shaft].faded,
    `tunnel ${tunnel.map((i) => (ahead[i].faded ? 'faded' : 'clear')).join(', ')}; shaft ${ahead[shaft].faded ? 'faded' : 'clear'}`,
  )
  await setHead(page, { x: 5, y: 18, z: 5, yaw: Math.PI / 2, pitch: -Math.PI / 2 })
  const above = await pins(page)
  const middle = tunnel[1]
  check(
    "and from above the shaft, the shaft's pin is clear and the tunnel's is faded, both on screen",
    !above[shaft].faded && above[middle].faded && above[shaft].inView && above[middle].inView,
    `shaft ${above[shaft].text} ${above[shaft].faded ? 'faded' : 'clear'}, tunnel ${above[middle].text} ${above[middle].faded ? 'faded' : 'clear'}`,
  )

  // Down a straight tunnel the pins are drawn at one point, and the nearest
  // is the one on top. In the order they were added, the furthest would be.
  await setHead(page, { x: 7, y: 10, z: 11.5, yaw: 0, pitch: 0 })
  const top = await onTopAt(page, tunnel[0])
  check(
    'pins on one line of sight are stacked nearest on top',
    top.pin === tunnel[0],
    `on top: pin ${top.pin} (${ahead[top.pin]?.text}), nearest is ${tunnel[0]}`,
  )
  // And stacking them does not lift them over the rest of the HUD.
  await page.keyboard.press('KeyH')
  await page.waitForTimeout(100)
  const underHelp = await onTopAt(page, tunnel[0])
  await page.keyboard.press('Escape')
  await page.waitForTimeout(100)
  check('and How to play is still drawn over them', underHelp.help, JSON.stringify(underHelp))

  await setHead(page, null)
  const back = await page.evaluate(() => ({
    head: window.__game.head(),
    hidden: [...document.querySelectorAll('.vd-marker')].filter((el) => getComputedStyle(el).display === 'none').length,
    stacked: [...document.querySelectorAll('.vd-marker')].filter((el) => el.style.zIndex !== '').length,
  }))
  check(
    'back in the survey, no pin is hidden or stacked',
    back.head === null && back.hidden === 0 && back.stacked === 0,
    JSON.stringify(back),
  )
}

// ------------------------------------------------- the descend view (#208)
//
// Switched to by the HUD's button and by V, played from inside, and left by
// either, or by the end of the round. Seed 7 again, from the opening angle.

/** What a round holds, which no change of view may change. */
const roundState = (page) =>
  page.evaluate(() => {
    const g = window.__game
    return JSON.stringify({
      charges: g.charges(),
      found: g.found(),
      readings: g.readings(),
      dug: g.dugCells().length,
      phase: g.phase(),
    })
  })

const cellOf = (k) => [Math.floor(k / (N * N)), Math.floor(k / N) % N, k % N]

/**
 * Where the miner is, judged from the round and the world's plan rather than
 * by `walk.ts` (#212): whether its body is in rock or a stilt, whether it
 * stands on something, and whether there is rock straight out from one of
 * its sides within reach, which is what it clings to. Rock is every cube not
 * dug out, a cache included, the ground under the stilts, and the cavern's
 * walls and ceiling. The sizes are the game's, from `world()`.
 */
const minerRoom = (page) =>
  page.evaluate(() => {
    const g = window.__game
    const m = g.miner()
    if (!m) return null
    const w = g.world()
    const n = w.size
    const dug = new Set(g.dugCells())
    const lo = [-w.shell, -w.under, -w.shell]
    const hi = [n - 1 + w.shell, n - 1 + w.shell, n - 1 + w.shell]
    const solid = (c) => {
      if (c.some((v, i) => v < lo[i] || v > hi[i])) return true
      return c.every((v) => v >= 0 && v < n) && !dug.has((c[0] * n + c[1]) * n + c[2])
    }
    const stilts = []
    for (const sx of [-0.5, n - 0.5]) {
      for (const sz of [-0.5, n - 0.5]) {
        stilts.push({ min: [sx - w.stiltHalf, -w.under - 0.5, sz - w.stiltHalf], max: [sx + w.stiltHalf, -0.5, sz + w.stiltHalf] })
      }
    }
    const EPS = 1e-6
    const inRock = (box) => {
      const r = [0, 1, 2].map((i) => [Math.round(box.min[i] + EPS), Math.round(box.max[i] - EPS)])
      for (let x = r[0][0]; x <= r[0][1]; x++) {
        for (let y = r[1][0]; y <= r[1][1]; y++) {
          for (let z = r[2][0]; z <= r[2][1]; z++) if (solid([x, y, z])) return true
        }
      }
      return stilts.some((s) => [0, 1, 2].every((i) => s.min[i] < box.max[i] - EPS && s.max[i] > box.min[i] + EPS))
    }
    const hw = w.halfWidth
    const tall = m.ducked ? w.duckHeight : w.standHeight
    const body = { min: [m.x - hw, m.y, m.z - hw], max: [m.x + hw, m.y + tall, m.z + hw] }
    const below = { min: [m.x - hw, m.y - 0.01, m.z - hw], max: [m.x + hw, m.y, m.z + hw] }
    const reach = w.clingReach
    const beside = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ].some(([dx, dz]) =>
      inRock({
        min: [body.min[0] + Math.min(0, dx * reach), body.min[1], body.min[2] + Math.min(0, dz * reach)],
        max: [body.max[0] + Math.max(0, dx * reach), body.max[1], body.max[2] + Math.max(0, dz * reach)],
      }),
    )
    return { m, inRock: inRock(body), standing: inRock(below), beside }
  })

/**
 * Whether the miner is where descend puts it in front of a face: clear of
 * rock, standing on something or clinging beside rock, with that face first
 * under the crosshair.
 */
async function placedBefore(page, face) {
  const room = await minerRoom(page)
  const ahead = await page.evaluate(() => window.__game.probe(0.5, 0.5))
  if (!room || !face) return { ok: false, why: 'no miner or no face' }
  const held = room.standing || (room.m.clinging && room.beside)
  const ok = !room.inRock && held && sameFace(ahead, face)
  const how = room.standing ? 'standing' : room.m.clinging ? (room.beside ? 'clinging' : 'clinging to nothing') : 'on nothing'
  return {
    ok,
    why: `feet ${['x', 'y', 'z'].map((a) => room.m[a].toFixed(2)).join(',')}, ${room.inRock ? 'in rock' : 'clear'}, ${how}, crosshair ${sameFace(ahead, face) ? 'on the face' : `on ${JSON.stringify(ahead)}`}`,
  }
}

const sameFace = (a, b) => !!a && !!b && a.cell === b.cell && a.axis === b.axis && a.dir === b.dir

/** Waits on frames until the game is in a mode, or a couple of seconds pass: a tap's click comes late. */
const waitMode = (page, mode) =>
  page.evaluate(async (mode) => {
    for (let i = 0; i < 120 && window.__game.mode() !== mode; i++) {
      await new Promise((r) => requestAnimationFrame(r))
    }
    return window.__game.mode()
  }, mode)

/**
 * Holds a key until the miner stops moving, or twenty seconds: no frame rate
 * assumed. Says how many of its looks found the miner in rock.
 */
async function holdUntilStill(page, code, stop = () => false) {
  await page.keyboard.down(code)
  let last = null
  let still = 0
  let inRock = 0
  let polls = 0
  let lowest = Infinity
  const path = []
  for (let i = 0; i < 200 && still < 3; i++) {
    await page.waitForTimeout(100)
    const room = await minerRoom(page)
    path.push(room.m)
    polls++
    if (room.inRock) inRock++
    lowest = Math.min(lowest, room.m.y)
    if (stop(room)) break
    const m = room.m
    still = last && Math.hypot(m.x - last.x, m.y - last.y, m.z - last.z) < 1e-4 ? still + 1 : 0
    last = m
  }
  await page.keyboard.up(code)
  return { inRock, polls, lowest, path }
}

async function checkDescend(page, hand) {
  await deal(page)
  await look(page, ...OPENING)
  // A drill by a finger in the middle, which also hides the keyboard's sight
  // that the rounds before left showing: with it shown, descend would go in
  // under it, as checked below.
  const canvas = await page.evaluate(() => {
    const r = document.querySelector('#stage > canvas').getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })
  await hand.tap(PAD, canvas.x, canvas.y)
  await page.waitForTimeout(150)

  // ------------------------------------------------ the switch, by touch

  const before = await roundState(page)
  const face = await page.evaluate(() => window.__game.probe(0.5, 0.5))
  const surveyStick = await page.evaluate(() => {
    const s = document.querySelector('.vd-stick')
    return s ? !s.hidden : false
  })
  check('the walking stick is hidden in the survey', !surveyStick)
  const btn = await centreOf(page, '.vd-view-btn')
  await hand.tap(PAD, btn.x, btn.y)
  const mode = await waitMode(page, 'descend')
  await frames(page)
  const inside = await roundState(page)
  const ui = await page.evaluate(() => ({
    label: document.querySelector('.vd-view-btn').textContent,
    cross: !document.querySelector('.vd-crosshair').hidden,
    stick: !document.querySelector('.vd-stick').hidden,
    focused: document.activeElement?.className ?? '',
  }))
  check(
    'tapping Descend shows the round from inside, with the crosshair, the walking stick and a way back to the survey',
    mode === 'descend' && ui.cross && ui.stick && ui.label === 'Survey',
    `${mode}, button "${ui.label}", crosshair ${ui.cross ? 'shown' : 'hidden'}, stick ${ui.stick ? 'shown' : 'hidden'}`,
  )
  check('and the same charges, readings and caches', inside === before, inside === before ? '' : `${before} -> ${inside}`)
  check("and the button lets go of focus, so Space jumps rather than pressing it", !ui.focused.includes('vd-view-btn'), ui.focused)

  // Where it went in: standing or clinging in front of the face that was
  // under the middle of the screen, with that face under the crosshair.
  const placed = await placedBefore(page, face)
  check(
    'the miner goes in standing or clinging, clear of rock, with the face that was under the middle of the screen under its crosshair',
    placed.ok,
    placed.why,
  )
  // The control: the same test, of a miner put inside the face's own cube.
  const entered = (await minerRoom(page)).m
  const [fx, fy, fz] = cellOf(face.cell)
  await page.evaluate(([x, y, z, m]) => window.__game.setMiner({ ...m, x, y, z }), [fx, fy - 0.5, fz, entered])
  await frames(page)
  const buried = await placedBefore(page, face)
  await page.evaluate((m) => window.__game.setMiner(m), entered)
  await frames(page)
  check('control: a miner put inside the rock fails that test', !buried.ok, buried.why)

  // ------------------------------------------------ drilling at the crosshair

  // A tap well away from the middle drills at the crosshair, not under the
  // finger: the head is aimed, not the finger. Somewhere a tap there would
  // have drilled other rock, so the two cannot be confused.
  const aim = await page.evaluate(() => {
    const g = window.__game
    const cross = g.probe(0.5, 0.5)
    for (const [nx, ny] of [
      [0.5, 0.85],
      [0.5, 0.15],
      [0.2, 0.5],
      [0.8, 0.5],
      [0.2, 0.8],
      [0.8, 0.2],
    ]) {
      const there = g.probe(nx, ny)
      if (there && there.kind === 'rock' && there.cell !== cross?.cell) return { cross, nx, ny, there }
    }
    return { cross, nx: 0.5, ny: 0.85, there: null }
  })
  const box = await page.evaluate(() => {
    const r = document.querySelector('#stage > canvas').getBoundingClientRect()
    return { left: r.left, top: r.top, width: r.width, height: r.height }
  })
  const was = await page.evaluate(() => ({ dug: window.__game.dugCells().length, charges: window.__game.charges(), readings: window.__game.readings().length }))
  await hand.tap(PAD, box.left + aim.nx * box.width, box.top + aim.ny * box.height)
  await page.waitForTimeout(150)
  const drilled = await page.evaluate((from) => {
    const g = window.__game
    return { first: g.dugCells()[from] ?? null, charges: g.charges(), readings: g.readings().length }
  }, was.dug)
  check(
    'a tap off the middle drills the cube under the crosshair, and spends one charge for one reading',
    aim.cross?.kind === 'rock' &&
      !!aim.there &&
      drilled.first === aim.cross.cell &&
      drilled.charges === was.charges - 1 &&
      drilled.readings === was.readings + 1,
    `first cube dug ${drilled.first}, crosshair ${aim.cross?.cell}, under the finger ${aim.there?.cell}; ${was.charges} -> ${drilled.charges} charges`,
  )

  // ------------------------------------------------ looking and walking

  // A drag turns the miner's head, and neither turns the block behind it nor drills.
  const h0 = await page.evaluate(() => ({ head: window.__game.head(), view: window.__game.view(), charges: window.__game.charges() }))
  const mid = { x: box.left + box.width / 2, y: box.top + box.height / 2 }
  await hand.down(PAD, mid.x, mid.y)
  await hand.move(PAD, mid.x + 40, mid.y)
  await hand.move(PAD, mid.x + 100, mid.y)
  await hand.settle()
  await hand.up(PAD)
  await page.waitForTimeout(150)
  const h1 = await page.evaluate(() => ({ head: window.__game.head(), view: window.__game.view(), charges: window.__game.charges() }))
  check(
    'a drag to the right turns the miner right, and neither turns the block nor drills',
    h1.head.yaw < h0.head.yaw - 0.3 && h1.view.yaw === h0.view.yaw && h1.charges === h0.charges,
    `yaw ${h0.head.yaw.toFixed(2)} -> ${h1.head.yaw.toFixed(2)}, orbit ${h0.view.yaw.toFixed(2)} -> ${h1.view.yaw.toFixed(2)}`,
  )

  // W walks the way the miner looks, level, until something stops it, and
  // what stops it is never entered. Where it went in it may be clinging: W
  // lets go, and it falls to whatever is under it first.
  // The first half cube of the walk is along the sight: past that it may
  // meet rock at an angle and slide along it.
  const start = (await minerRoom(page)).m
  const level = { x: -Math.sin(start.yaw), z: -Math.cos(start.yaw) }
  const walked = await holdUntilStill(page, 'KeyW')
  // Stopped by a wall it was walked at squarely, it climbs it until the
  // ceiling stops it, and let go of, it falls: the turn back to the survey
  // below must read it standing.
  await settle(page)
  const end = await minerRoom(page)
  const first = walked.path.find((m) => Math.hypot(m.x - start.x, m.z - start.z) >= 0.5)
  const along = first ? (first.x - start.x) * level.x + (first.z - start.z) * level.z : 0
  const aside = first ? Math.abs((first.x - start.x) * level.z - (first.z - start.z) * level.x) : Infinity
  const moved = Math.hypot(end.m.x - start.x, end.m.z - start.z)
  check(
    'W walks the miner the way it looks, level, until something stops it, and it is never in rock or a stilt',
    !!first && aside < 0.05 * along && moved > 1 && walked.inRock === 0 && !end.inRock,
    `first ${along.toFixed(2)} ahead and ${Number.isFinite(aside) ? aside.toFixed(3) : '-'} aside; ${moved.toFixed(2)} in all; in rock at ${walked.inRock} of ${walked.polls} looks`,
  )
  const turned = await page.evaluate(() => window.__game.head().yaw)
  // The arrow is pressed with the miner standing still: a key held through
  // the walk would have turned it as it went.
  await page.keyboard.down('ArrowLeft')
  await page.waitForTimeout(300)
  await page.keyboard.up('ArrowLeft')
  const left = await page.evaluate(() => ({ yaw: window.__game.head().yaw, view: window.__game.view().yaw }))
  check(
    'the left arrow turns the head left, not the block',
    left.yaw > turned + 0.05 && left.view === h1.view.yaw,
    `yaw ${turned.toFixed(2)} -> ${left.yaw.toFixed(2)}`,
  )

  // ------------------------------------------------ the touch stick walks

  // The bottom-left stick walks the miner with the left thumb while the right
  // thumb drags on the block to look, as in the Anomaly Room.
  const stick = await page.evaluate(() => {
    const s = document.querySelector('.vd-stick')
    if (!s || s.hidden) return null
    const r = s.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, inScreen: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }
  })
  check('the walking stick is on the screen while inside', !!stick && stick.inScreen, stick ? `centre ${Math.round(stick.x)},${Math.round(stick.y)}` : 'no stick')
  if (stick) {
    const s0 = await page.evaluate(() => ({ head: window.__game.head(), m: window.__game.miner() }))
    await hand.down(ACT, stick.x, stick.y)
    await hand.move(ACT, stick.x, stick.y - 30)
    await hand.down(PAD, mid.x, mid.y)
    await hand.move(PAD, mid.x - 70, mid.y)
    await page.waitForTimeout(550)
    await hand.up(PAD)
    await hand.up(ACT)
    await settle(page)
    const s1 = await page.evaluate(() => ({ head: window.__game.head(), m: window.__game.miner() }))
    const stepped = Math.hypot(s1.m.x - s0.m.x, s1.m.y - s0.m.y, s1.m.z - s0.m.z)
    check(
      'multi-touch: the stick walks the miner while the other hand drags to look',
      stepped > 0.15 && Math.abs(s1.head.yaw - s0.head.yaw) > 0.2,
      `moved ${stepped.toFixed(2)} cubes, yaw ${s0.head.yaw.toFixed(2)} -> ${s1.head.yaw.toFixed(2)}`,
    )
  }

  // ------------------------------------------------ back to the survey, by V

  const last = await page.evaluate(() => window.__game.head())
  const kept = await roundState(page)
  await page.keyboard.press('KeyV')
  await frames(page)
  const out = await page.evaluate(() => ({
    mode: window.__game.mode(),
    view: window.__game.view(),
    label: document.querySelector('.vd-view-btn').textContent,
    cross: !document.querySelector('.vd-crosshair').hidden,
    stickHidden: document.querySelector('.vd-stick').hidden,
  }))
  const d = [last.x - 6, last.y - 6, last.z - 6]
  const wantYaw = Math.atan2(d[0], d[2])
  const wantPitch = Math.max(-1.5, Math.min(1.5, Math.atan2(d[1], Math.hypot(d[0], d[2]))))
  check(
    'V goes back to the survey, turned to look at the block from where the head was',
    out.mode === 'survey' &&
      !out.cross &&
      out.stickHidden &&
      out.label === 'Descend' &&
      Math.abs(out.view.yaw - wantYaw) < 1e-6 &&
      Math.abs(out.view.pitch - wantPitch) < 1e-6,
    `yaw ${out.view.yaw.toFixed(3)} for ${wantYaw.toFixed(3)}, pitch ${out.view.pitch.toFixed(3)} for ${wantPitch.toFixed(3)}`,
  )
  check('and the round is as it was inside', (await roundState(page)) === kept)

  // ------------------------------------------------ into descend under the sight

  // With the keyboard's sight shown, V goes in at the face under the sight
  // rather than the middle of the screen.
  await look(page, ...OPENING)
  await page.keyboard.press('KeyD')
  for (const code of ['KeyD', 'KeyD', 'KeyD', 'KeyS', 'KeyS']) await page.keyboard.press(code)
  await frames(page)
  const s = await sightAt(page)
  const middle = await page.evaluate(() => window.__game.probe(0.5, 0.5))
  await page.keyboard.press('KeyV')
  await frames(page)
  const sightRoom = await placedBefore(page, s.hit)
  check(
    'with the sight shown, V goes in at the face under the sight, not the middle of the screen',
    !!s.hit && !sameFace(s.hit, middle) && sightRoom.ok,
    `${sightRoom.why}; sight on ${s.hit?.cell}, middle on ${middle?.cell}`,
  )
  check('and the sight is not shown in descend', !(await sightAt(page)).shown)
  await page.keyboard.press('KeyV')

  // With nothing under the point, standing on the middle of the top,
  // looking down at it.
  const empty = await page.evaluate(() => {
    const g = window.__game
    const nothing = g.probe(0.03, 0.97) === null
    g.setMode('descend', { nx: 0.03, ny: 0.97 })
    const m = g.miner()
    const top = g.probe(0.5, 0.5)
    g.setMode('survey')
    return { nothing, m, top }
  })
  check(
    'with nothing under it, the miner goes in standing on the middle of the top, looking down',
    empty.nothing &&
      empty.m.x === 6 &&
      empty.m.z === 6 &&
      empty.m.y === N - 0.5 &&
      !empty.m.clinging &&
      empty.m.pitch < -1.5 &&
      empty.top?.axis === 1 &&
      empty.top.dir === -1,
    JSON.stringify(empty.m),
  )

  // ------------------------------------------------ a round that ends inside

  // Played to its end in descend on the keys: F drills at the crosshair, and
  // where it has nothing to drill the player goes out, turns the block a
  // little and comes back in.
  await page.keyboard.press('KeyV')
  let ends = null
  for (let i = 0; i < 60; i++) {
    const s0 = await page.evaluate(() => ({ phase: window.__game.phase(), charges: window.__game.charges(), mode: window.__game.mode() }))
    if (s0.phase !== 'hunting') break
    if (s0.mode !== 'descend') await page.keyboard.press('KeyV')
    const head = await page.evaluate(() => window.__game.head())
    await page.keyboard.press('KeyF')
    await page.waitForTimeout(60)
    const s1 = await page.evaluate(() => ({ phase: window.__game.phase(), charges: window.__game.charges() }))
    if (s1.phase === 'over') {
      ends = { from: s0.mode, head }
      break
    }
    if (s1.charges === s0.charges) {
      await page.keyboard.press('KeyV')
      await page.evaluate(() => window.__game.orbit(0.9, 0))
      await page.keyboard.press('KeyV')
    }
  }
  const after = await page.evaluate(() => ({ phase: window.__game.phase(), mode: window.__game.mode(), view: document.querySelector('.vd-view-btn').hidden }))
  check(
    'a round whose last drill is made in descend ends in the survey, with no way into descend',
    !!ends && ends.from === 'descend' && after.phase === 'over' && after.mode === 'survey' && after.view,
    JSON.stringify({ ends: ends?.from, ...after }),
  )
  await checkEndLayout(page, 'phone, ended in descend')
  // The control: the same card over the head's view, had the round stayed
  // inside. From in the block there is rock behind the card.
  await setHead(page, ends.head)
  const covered = await pixelsUnderCard(page)
  await setHead(page, null)
  check('control: had it stayed in descend, rock would be under the card', covered > 500, `${covered} pixels`)
  await page.keyboard.press('KeyV')
  await frames(page)
  check('and V on the end card does nothing', (await page.evaluate(() => window.__game.mode())) === 'survey')
  await page.evaluate((key) => localStorage.removeItem(key), SAVE_KEY)
}

// ------------------------------------------------- walking (#212)
//
// Played from where a player plays (#152): in through the view switch, then
// on the keys. Seed 7 with #206's shaft and tunnel drilled. Into the tunnel
// from the cavern, up the block's side and in at its mouth, to drill at its
// end; and out of the shaft, from the middle of the top.

/** Turns the miner to a yaw and pitch, as a drag would. */
const face = (page, yaw, pitch) =>
  page.evaluate(([yaw, pitch]) => {
    const g = window.__game
    const m = g.miner()
    g.look(yaw - m.yaw, pitch - m.pitch)
  }, [yaw, pitch])

/** Waits on frames until the miner stands or clings, still. */
const settle = (page) =>
  page.evaluate(async () => {
    let last = null
    for (let i = 0; i < 240; i++) {
      await new Promise((r) => requestAnimationFrame(r))
      const m = window.__game.miner()
      if (last && (m.grounded || m.clinging) && m.x === last.x && m.y === last.y && m.z === last.z) return m
      last = m
    }
    return window.__game.miner()
  })

/**
 * The miner's figure in the survey, as a pair: the frame drawn with it and
 * without it. How many pixels change, and where their middle is against
 * where the camera puts the middle of the miner's body (#212).
 */
const minerFigure = (page) =>
  page.evaluate(async () => {
    const g = window.__game
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    let scene = null
    let camera = null
    const render = g.stage.render
    g.stage.render = (s, c) => {
      scene = s
      camera = c
      render(s, c)
    }
    await frame()
    const figure = scene.getObjectByName('miner')
    const shown = g.stage.readPixels()
    const was = figure.visible
    figure.visible = false
    await frame()
    const hidden = g.stage.readPixels()
    figure.visible = was
    await frame()
    g.stage.render = render
    const { width, height } = shown
    let n = 0
    let sx = 0
    let sy = 0
    for (let i = 0; i < shown.data.length; i += 4) {
      const d =
        Math.abs(shown.data[i] - hidden.data[i]) +
        Math.abs(shown.data[i + 1] - hidden.data[i + 1]) +
        Math.abs(shown.data[i + 2] - hidden.data[i + 2])
      if (d <= 24) continue
      n++
      sx += (i / 4) % width
      sy += height - 1 - Math.floor(i / 4 / width)
    }
    // The middle of the body, in the world: cubes less half the block.
    const m = g.miner()
    const half = (g.world().size - 1) / 2
    const p = [m.x - half, m.y + (m.ducked ? g.world().duckHeight : g.world().standHeight) / 2 - half, m.z - half, 1]
    camera.updateMatrixWorld()
    const mul = (e, v) => [0, 1, 2, 3].map((r) => e[r] * v[0] + e[4 + r] * v[1] + e[8 + r] * v[2] + e[12 + r] * v[3])
    const clip = mul(camera.projectionMatrix.elements, mul(camera.matrixWorldInverse.elements, p))
    const at = { x: ((clip[0] / clip[3] + 1) / 2) * width, y: ((1 - clip[1] / clip[3]) / 2) * height }
    return {
      n,
      off: n ? Math.hypot(sx / n - at.x, sy / n - at.y) : null,
      cube: g.cubeOnScreen().ny * height,
    }
  })

async function checkWalk(page) {
  await deal(page)
  await digTunnel(page)
  const size = (await page.evaluate(() => window.__game.world())).size

  // In at the lowest cube of the +z side under the tunnel's mouth: clinging
  // to the cavern's wall across from it, a cube over the ground.
  await page.evaluate(() => {
    const g = window.__game
    const v = g.view()
    g.orbit(0 - v.yaw, 0 - v.pitch)
  })
  const low = await page.evaluate(() => {
    const g = window.__game
    const cell = (7 * 13 + 0) * 13 + 12
    return g.pointOf(cell, 2, -1)
  })
  await page.evaluate((at) => window.__game.setMode('descend', at), low)
  await frames(page)
  const went = await minerRoom(page)
  // A tap to the side lets go, and it drops to the ground.
  await page.keyboard.down('KeyA')
  await page.waitForTimeout(60)
  await page.keyboard.up('KeyA')
  await settle(page)
  await face(page, 0, 0)

  // Up the side and into the mouth: walk at it, jump as it nears the side,
  // and hold on into the climb; up to three goes, walking back to try again
  // if it ran in under the block.
  let climbed = false
  let inRock = 0
  let polls = 0
  for (let go = 0; go < 3 && !climbed; go++) {
    await page.keyboard.down('KeyW')
    await page.waitForTimeout(40)
    await page.keyboard.down('Space')
    for (let i = 0; i < 60; i++) {
      await page.waitForTimeout(50)
      const room = await minerRoom(page)
      polls++
      if (room.inRock) inRock++
      if (room.m.climbing || room.m.y > 0) {
        climbed = true
        break
      }
      if (room.m.z < size - 2) break
    }
    await page.keyboard.up('Space')
    if (!climbed) {
      await page.keyboard.up('KeyW')
      await holdUntilStill(page, 'KeyS', (room) => room.m.z > size + 1.1)
    }
  }
  const inTunnel = await holdUntilStill(page, 'KeyW')
  const there = await settle(page)
  const tunnelRoom = await minerRoom(page)
  check(
    'the miner goes in clinging to the cavern across from the block, lets go, and walks, jumps and climbs up its side into the tunnel',
    went.m.clinging &&
      climbed &&
      there.z < size - 1 &&
      there.y >= 8.5 - 1e-9 &&
      there.x > 5.5 &&
      there.x < 8.5 &&
      !tunnelRoom.inRock &&
      inRock + inTunnel.inRock === 0,
    `went in ${went.m.clinging ? 'clinging' : 'not clinging'}; stopped at ${['x', 'y', 'z'].map((a) => there[a].toFixed(2)).join(',')}; in rock at ${inRock + inTunnel.inRock} of ${polls + inTunnel.polls} looks`,
  )

  // At the tunnel's end, F drills at the crosshair, and the pin is read in
  // the hole down the tunnel.
  const aim = await page.evaluate(() => window.__game.probe(0.5, 0.5))
  const was = await page.evaluate(() => window.__game.readings().length)
  await page.keyboard.press('KeyF')
  await frames(page)
  const read = await page.evaluate(() => {
    const g = window.__game
    const r = g.readings()
    return { count: r.length, last: r.at(-1) }
  })
  const all = await pins(page)
  const pin = all.at(-1)
  const want = read.last && (read.last.value === null ? '—' : String(read.last.value))
  check(
    'and F drills at the crosshair there, and the pin is read down the tunnel, clear',
    aim?.kind === 'rock' && read.count === was + 1 && !!pin && pin.text === want && !pin.hidden && !pin.faded && pin.inView,
    `crosshair on ${aim?.cell}; ${was} -> ${read.count} readings; pin "${pin?.text}" for ${want}, ${pin?.hidden ? 'hidden' : pin?.faded ? 'faded' : 'clear'}, ${pin?.inView ? 'in view' : 'out of view'}`,
  )
  await page.keyboard.press('KeyV')
  await frames(page)

  // Out of the shaft: in on the middle of the top, then walking at the
  // shaft, into it and up its far side, out over the rim.
  await page.evaluate(() => window.__game.setMode('descend', { nx: 0.02, ny: 0.98 }))
  await frames(page)
  const top = (await minerRoom(page)).m
  await face(page, Math.PI / 2, 0)
  const out = await holdUntilStill(page, 'KeyW', (room) => room.m.x < 1.4 && room.m.grounded && room.m.y >= size - 0.5 - 1e-9)
  const after = await settle(page)
  const outRoom = await minerRoom(page)
  check(
    'it walks into the shaft from the top, falls in, and climbs out over the far rim',
    top.y === size - 0.5 &&
      out.lowest < size - 1.5 &&
      after.y === size - 0.5 &&
      after.x < 1.5 &&
      !outRoom.inRock &&
      out.inRock === 0,
    `from ${top.x},${top.y}; lowest ${out.lowest.toFixed(2)}; ended at ${['x', 'y', 'z'].map((a) => after[a].toFixed(2)).join(',')}; in rock at ${out.inRock} of ${out.polls} looks`,
  )

  // Back in the survey, the miner is seen standing where it was: the frame
  // differs with its figure shown and hidden, about where the camera puts
  // the middle of its body. In descend there is no figure to see.
  const inside = await minerFigure(page)
  await page.keyboard.press('KeyV')
  await frames(page)
  const seen = await minerFigure(page)
  check(
    'back in the survey, the miner is seen where it stood, and in descend its figure is not drawn',
    seen.n > 50 && seen.off < seen.cube && inside.n === 0,
    `${seen.n} pixels, their middle ${seen.off?.toFixed(1)} from the body's, a cube being ${seen.cube.toFixed(1)}; ${inside.n} in descend`,
  )

  // Left in mid-air, the miner comes down in the survey: it is stepped
  // there with nothing asked, so it lands, or falls if a drill takes its
  // floor. Going in puts it at the face in the middle of the screen, and a
  // jump there, held until it rises, lets go of any rock it clings to. On
  // the top it has 0.3 under the cavern's ceiling, so a rise is 0.15.
  await page.keyboard.press('KeyV')
  await frames(page)
  const before = (await minerRoom(page)).m
  await page.keyboard.down('Space')
  const rose = await page
    .waitForFunction((y) => window.__game.miner().y > y + 0.15, before.y, { timeout: 5000, polling: 'raf' })
    .then(
      () => true,
      () => false,
    )
  await page.keyboard.up('Space')
  await page.keyboard.press('KeyV')
  const aloft = await minerRoom(page)
  await page.waitForTimeout(2500)
  const landed = await minerRoom(page)
  check(
    'switched to the survey in mid-jump, the miner comes down and stands there',
    rose && !aloft.standing && landed.standing && landed.m.grounded && !landed.inRock && !landed.m.clinging,
    `rose ${rose}; at the switch y ${aloft.m.y.toFixed(2)}, standing ${aloft.standing}; after, y ${landed.m.y.toFixed(2)}, standing ${landed.standing}, in rock ${landed.inRock}`,
  )
}

// ------------------------------------------------- the faces in view (#210)
//
// The rock is drawn as the faces with no rock across them, where it was whole
// cubes. Seed 7 with the shaft and tunnel, from the four views frames.mjs
// times: the survey, into the tunnel, out of it and down the shaft.

const FACE_VIEWS = [
  ['the survey', null],
  ['into the tunnel', { x: 7, y: 10, z: 11.5, yaw: 0, pitch: 0 }],
  ['out of the tunnel', { x: 7, y: 10, z: 10, yaw: Math.PI, pitch: 0 }],
  ['down the shaft', { x: 5, y: 18, z: 5, yaw: Math.PI / 2, pitch: -Math.PI / 2 }],
]

/**
 * The frame drawn as faces against the same frame as whole cubes: pixels
 * that differ at all, and by more than a shade. The faces are drawn as play
 * left them, before anything rebuilds them, so what is held is the set each
 * drill kept up to date. With `holes`, the faces that drilling uncovered are
 * left undrawn, as a face set that forgot them would leave them, for the
 * control.
 */
const facesAgainstCubes = (page, holes = false) =>
  page.evaluate(async ({ holes, n }) => {
    const g = window.__game
    const frame = () => new Promise((r) => requestAnimationFrame(r))
    const shot = async (whole) => {
      if (whole) g.setWholeCubes(true)
      await frame()
      await frame()
      let mesh = null
      let kept = null
      if (!whole && holes) {
        const render = g.stage.render
        let scene = null
        g.stage.render = (s, c) => {
          scene = s
          render(s, c)
        }
        await frame()
        g.stage.render = render
        scene.traverse((o) => {
          if (o.isInstancedMesh && o.geometry.getAttribute('rockKind')) mesh = o
        })
        // A face's middle has one coordinate on a cube's boundary; the cubes
        // either side of it are a half step each way. Where one was drilled,
        // the face was uncovered by drilling, and is put out of sight.
        const half = (n - 1) / 2
        const dug = new Set(g.dugCells())
        const m = mesh.instanceMatrix.array
        kept = m.slice()
        for (let slot = 0; slot < mesh.count; slot++) {
          const c = [12, 13, 14].map((k) => m[slot * 16 + k] + half)
          const axis = c.findIndex((v) => Math.abs(v - Math.round(v)) > 0.25)
          const either = [-0.5, 0.5].map((h) => {
            const p = c.map((v, k) => Math.round(k === axis ? v + h : v))
            return (p[0] * n + p[1]) * n + p[2]
          })
          if (either.some((cell) => dug.has(cell))) for (let k = 0; k < 16; k++) m[slot * 16 + k] = 0
        }
        mesh.instanceMatrix.needsUpdate = true
      }
      const data = g.stage.readPixels().data.slice()
      if (kept) {
        mesh.instanceMatrix.array.set(kept)
        mesh.instanceMatrix.needsUpdate = true
      }
      return { data, faces: g.rockFaces() }
    }
    const faces = await shot(false)
    const cubes = await shot(true)
    g.setWholeCubes(false)
    await frame()
    let differ = 0
    let much = 0
    const a = faces.data
    const b = cubes.data
    for (let i = 0; i < a.length; i += 4) {
      const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
      if (d > 0) differ++
      if (d > 24) much++
    }
    return { differ, much, of: a.length / 4, faces: faces.faces, cubes: cubes.faces }
  }, { holes, n: N })

/**
 * `probe` at a grid of points, against a walk through the grid from the
 * camera that the game's drawing has no part in. Points whose line meets a
 * cache, or crosses within a hair of a cube's edge, are left out.
 */
const probeAgainstWalk = (page) =>
  page.evaluate(async (n) => {
    const g = window.__game
    const frame = () => new Promise((r) => requestAnimationFrame(r))
    const render = g.stage.render
    let cam = null
    g.stage.render = (s, c) => {
      cam = c
      render(s, c)
    }
    await frame()
    await frame()
    g.stage.render = render
    const half = (n - 1) / 2
    const layout = g.layout()
    const cache = new Set(layout.caches.flatMap((c) => c.cells))
    const dug = new Set(g.dugCells())
    const K = (p) => (p[0] * n + p[1]) * n + p[2]
    const inside = (p) => p.every((v) => v >= 0 && v < n)
    const mul = (m, v) => [0, 1, 2, 3].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r] * v[3])
    const e = cam.matrixWorld.elements
    const pi = cam.projectionMatrixInverse.elements
    let points = 0
    let compared = 0
    const wrong = []
    for (let i = 0; i < 31; i++) {
      for (let j = 0; j < 31; j++) {
        const nx = (i + 0.5) / 31
        const ny = (j + 0.5) / 31
        points++
        const far = mul(e, mul(pi, [nx * 2 - 1, -(ny * 2 - 1), 0.5, 1]))
        const o = [e[12] + half, e[13] + half, e[14] + half]
        const p = far.slice(0, 3).map((v) => v / far[3] + half)
        let d = p.map((v, k) => v - o[k])
        const len = Math.hypot(...d)
        d = d.map((v) => v / len)
        const at = o.map((v) => Math.round(v))
        const step = d.map((v) => (v > 0 ? 1 : -1))
        const next = o.map((v, k) => (d[k] === 0 ? Infinity : (at[k] + step[k] * 0.5 - v) / d[k]))
        const delta = d.map((v) => (v === 0 ? Infinity : Math.abs(1 / v)))
        let want = null
        let skip = false
        // From the survey the camera is some forty cubes out.
        for (let s = 0; s < 60 * n; s++) {
          const axis = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2
          const t = next[axis]
          at[axis] += step[axis]
          next[axis] += delta[axis]
          if (!inside(at) || dug.has(K(at))) continue
          const cell = K(at)
          const hit = o.map((v, k) => v + d[k] * t)
          if ([0, 1, 2].some((k) => k !== axis && 0.5 - Math.abs(hit[k] - at[k]) < 0.01)) skip = true
          if (cache.has(cell)) skip = true
          want = layout.rock[cell] === 2 ? null : { cell, kind: 'rock', axis, dir: step[axis] }
          break
        }
        if (skip) continue
        compared++
        const got = g.probe(nx, ny)
        const same = want === null ? got === null : !!got && got.cell === want.cell && got.kind === 'rock' && got.axis === want.axis && got.dir === want.dir
        if (!same) wrong.push(`${nx.toFixed(2)},${ny.toFixed(2)}: ${JSON.stringify(got)} for ${JSON.stringify(want)}`)
      }
    }
    return { points, compared, wrong }
  }, N)

async function checkFaces(page) {
  for (const [name, pose] of FACE_VIEWS) {
    // Dealt and drilled afresh for each view: putting whole cubes back
    // rebuilds the faces from scratch.
    await deal(page)
    await digTunnel(page)
    await setHead(page, pose)
    const f = await facesAgainstCubes(page)
    check(
      `from ${name}, the rock drawn as the faces in view is the picture whole cubes drew`,
      f.much <= f.of * 0.0005 && f.faces * 5 < f.cubes,
      `${f.much} pixels differ by more than a shade, ${f.differ} at all, of ${f.of}; ${f.faces} faces where whole cubes are ${f.cubes}`,
    )
    const w = await probeAgainstWalk(page)
    check(
      `and from ${name}, a tap picks the cube and face a walk through the grid meets first`,
      w.compared > w.points / 3 && w.wrong.length === 0,
      `${w.compared} of ${w.points} points compared${w.wrong.length ? '; ' + w.wrong.slice(0, 2).join('; ') : ''}`,
    )
  }
  // The control: the picture without the faces drilling uncovered, as a
  // face set that forgot them would draw it, is not whole cubes' picture.
  await deal(page)
  await digTunnel(page)
  await setHead(page, FACE_VIEWS[1][1])
  const holed = await facesAgainstCubes(page, true)
  await setHead(page, null)
  check(
    'control: from into the tunnel, without the faces drilling uncovered, the picture differs',
    holed.much > 1000,
    `${holed.much} pixels differ by more than a shade`,
  )
}

async function run() {
  console.log('\n### voxel-digger ###\n')
  const t = await launchTouch(gameUrl('voxel-digger'))
  const { page, hand } = t
  await page.waitForSelector('#stage > canvas')
  await page.waitForTimeout(1200)
  // A first round with no best before it, so the one it sets is new.
  await page.evaluate((key) => localStorage.removeItem(key), SAVE_KEY)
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

  const title = await page.title()
  check('the page carries the game\'s new name', title.startsWith('Deep Signal'), `"${title}"`)

  // Soil, granite and bedrock are one mesh with a tint and a tile each
  // (#203), not a mesh per kind: before anything is found, the block is the
  // only thing drawn but the world round it (#212), which is taken out of
  // the scene for a frame to count the rock alone.
  const calls = await page.evaluate(async () => {
    const g = window.__game
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    let scene = null
    const render = g.stage.render
    g.stage.render = (s, c) => {
      scene = s
      render(s, c)
    }
    await frame()
    const all = g.stage.renderer.info.render.calls
    const world = scene.getObjectByName('world')
    world.visible = false
    await frame()
    const rock = g.stage.renderer.info.render.calls
    world.visible = true
    g.stage.render = render
    return { all, rock }
  })
  check('three kinds of rock are drawn in one draw call', calls.rock === 1, `${calls.rock} for the rock, ${calls.all} in all`)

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

  // The status: the charges left, a chip lit for the cache found and the
  // others not, and the score its value.
  const status = await page.evaluate(() => ({
    charges: document.querySelector('.vd-charges b')?.textContent,
    lit: [...document.querySelectorAll('.vd-chip')].map((c) => c.classList.contains('is-found')),
    score: document.querySelector('.vd-score')?.textContent,
    treasure: window.__game.tally().treasure,
  }))
  check(
    'the status counts the charges left, and lights the chip of the cache found',
    status.charges === String(afterFind.charges) &&
      status.lit.length === 3 &&
      status.lit.every((lit, i) => lit === afterFind.found[i]) &&
      status.score === `Score ${status.treasure}` &&
      status.treasure > 0,
    `${status.charges} charges, lit ${status.lit.map(Number).join('')}, "${status.score}"`,
  )
  await checkStatusLayout(page, 'phone')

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
  const card = await endCard(page)
  check(
    'and the end of the round says which were missed',
    card.shown && card.missed === end.found.filter((f) => !f).length && card.title === 'Out of charges',
    `"${card.title}", ${card.missed} listed as missed`,
  )
  const tapsAfter = await page.evaluate(() => window.__game.dig(0.5, 0.5))
  check('and no more can be drilled', tapsAfter === null)

  // ------------------------------------------------- the score and the save

  const tally = await page.evaluate(() => window.__game.tally())
  check(
    'the card scores what was found, with no bonus when one was missed',
    card.score?.value === String(tally.total) && tally.total > 0 && tally.bonus === 0 && card.bonus === null,
    `score "${card.score?.value}", tally ${JSON.stringify(tally)}`,
  )
  check(
    'and, with no best before it, the score is a new best',
    card.best?.value === String(tally.total) && card.best.tag === 'New best',
    `best "${card.best?.value}" ${card.best?.tag}`,
  )
  let saved = await storedSave(page)
  check(
    'the round is stored through shared/storage, best and all',
    saved?.v === 1 &&
      saved.d.best === tally.total &&
      saved.d.rounds === 1 &&
      saved.d.cleared === 0 &&
      saved.d.unit?.startsWith('treasure:'),
    JSON.stringify(saved),
  )
  // No control here: on an upright phone the card at the foot only ever
  // reached the block's lowest corner, so a control could not fail reliably.
  await checkEndLayout(page, 'phone')

  // ----------------------------------------------- Space and Enter (#204)

  await installPlayer(page)
  await countRestarts(page)
  await page.keyboard.press('Space')
  await page.waitForTimeout(150)
  check(
    'Space on the end card deals another round',
    (await restarts(page)) === 1 && (await state(page)).phase === 'hunting',
    `${await restarts(page)} round(s) dealt`,
  )

  // A save from before the hunt, with a best no round can reach in today's
  // unit. If the game read it as a best it would show it, and this round's
  // score would not be new.
  await page.evaluate(
    (key) => localStorage.setItem(key, JSON.stringify({ v: 1, d: { best: 999, finds: 3, unit: 'drills of 3x3' } })),
    SAVE_KEY,
  )
  // A round cleared, with that save stored. (A held Space through the last
  // drill is played on the keyboard below, where Space drills.)
  await deal(page)
  await page.evaluate(() => window.__qaPlay.clear())
  const held = await state(page)

  const cleared = await endCard(page)
  const clearedTally = await page.evaluate(() => window.__game.tally())
  check(
    'finding all three scores their value and a bonus for each charge left',
    cleared.title === 'All three found' &&
      cleared.found === 3 &&
      clearedTally.bonus === 10 * held.charges &&
      held.charges > 0 &&
      cleared.bonus === `+${clearedTally.bonus}` &&
      cleared.score?.value === String(clearedTally.total),
    `"${cleared.title}", ${held.charges} left, bonus ${cleared.bonus}, score ${cleared.score?.value}`,
  )
  check(
    "a best from before the hunt is not shown: this round's score is the best, and new",
    cleared.best?.value === String(clearedTally.total) && cleared.best.tag === 'New best',
    `best "${cleared.best?.value}" ${cleared.best?.tag}`,
  )
  saved = await storedSave(page)
  check(
    'and the save keeps nothing of it: one round, cleared, in the new unit',
    saved?.d.best === clearedTally.total && saved.d.rounds === 1 && saved.d.cleared === 1 && saved.d.finds === undefined,
    JSON.stringify(saved?.d),
  )

  // A focused button or link takes Space and Enter for itself (Anomaly Room,
  // #185). On the card's own button both come to the same round.
  for (const key of ['Enter', 'Space']) {
    await deal(page)
    await page.evaluate(() => window.__qaPlay.spend())
    await countRestarts(page)
    await page.evaluate(() => document.querySelector('.vd-panel .vd-btn').focus())
    await page.keyboard.press(key)
    await page.waitForTimeout(200)
    check(
      `${key} on the focused button deals one round, not two`,
      (await restarts(page)) === 1 && (await state(page)).phase === 'hunting',
      `${await restarts(page)} round(s) dealt`,
    )
  }
  // On the way back they do not, and the link is what was asked for. The
  // handler cancels the keys it acts on, so without the guard Enter on the
  // link would deal a round and the link would never be followed.
  await deal(page)
  await page.evaluate(() => window.__qaPlay.spend())
  await countRestarts(page)
  await page.evaluate(() => {
    const back = document.querySelector('.stage3d-back')
    window.__followed = 0
    back.addEventListener('click', (e) => {
      e.preventDefault()
      window.__followed++
    })
    back.focus()
  })
  await page.keyboard.press('Enter')
  await page.waitForTimeout(200)
  const followed = await page.evaluate(() => window.__followed)
  check(
    'Enter on the focused way back follows it, and deals nothing',
    followed === 1 && (await restarts(page)) === 0 && (await state(page)).phase === 'over',
    `followed ${followed}, ${await restarts(page)} round(s) dealt`,
  )
  await page.evaluate((key) => localStorage.removeItem(key), SAVE_KEY)
  // The link kept its focus, since nothing was followed: let it go, or it
  // would keep Space and Enter from everything below.
  await page.evaluate(() => document.activeElement?.blur())

  // ------------------------------------------------- How to play (#205)

  await deal(page)
  await look(page, ...OPENING)
  const helpBtn = await centreOf(page, '.vd-help-btn')
  await hand.tap(PAD, helpBtn.x, helpBtn.y)
  // A tap's click comes after the touch is settled (Potion Sort, #200).
  await page.waitForFunction(() => !document.querySelector('.vd-help').hidden, null, { timeout: 2000 }).catch(() => {})
  let help = await helpState(page)
  check(
    'How to play opens from its button, its title on the screen',
    help.open && help.expanded === 'true' && help.titleTop >= 0,
    help.open ? `title at ${Math.round(help.titleTop)}${help.scrolls ? ', scrolls' : ''}` : 'not open',
  )
  // What it must cover, by the game's own numbers where it has them.
  const facts = await page.evaluate(() => ({ caches: window.__game.caches(), charges: window.__game.charges() }))
  const wanted = [
    ...facts.caches.map((c) => `${c.name.toLowerCase()} worth ${c.value}`),
    `${facts.charges} drill charges`,
    'red 1–2',
    'amber 3–4',
    'blue 5–6',
    'nothing within 6',
    'soil',
    'granite',
    'bedrock',
    'every charge left adds 10',
    'WASD',
    'Space',
  ]
  const missing = wanted.filter((w) => !help.text.toLowerCase().includes(w.toLowerCase()))
  check(
    'and it explains the caches, the charges, the readings, the rock, the score and the keys',
    missing.length === 0,
    missing.length ? `missing: ${missing.join('; ')}` : `${wanted.length} things named`,
  )
  check('and it fits a phone without scrolling', !help.scrolls)

  // Nothing is played behind it. Its own button has the focus, and takes
  // Space for itself; the arrows and WASD reach the game's handler, which
  // must leave them alone.
  const shut = await state(page)
  await page.keyboard.down('ArrowLeft')
  await page.waitForTimeout(300)
  await page.keyboard.up('ArrowLeft')
  await page.keyboard.press('KeyD')
  await page.keyboard.press('KeyD')
  const behind = await state(page)
  const hiddenSight = await sightAt(page)
  check(
    'and nothing is turned or aimed behind it',
    (await helpState(page)).open &&
      Math.abs(behind.view.yaw - shut.view.yaw) < 1e-9 &&
      !hiddenSight.shown,
    `yaw ${shut.view.yaw.toFixed(3)} -> ${behind.view.yaw.toFixed(3)}, sight ${hiddenSight.shown ? 'shown' : 'hidden'}`,
  )
  await page.keyboard.press('Space')
  await page.waitForTimeout(150)
  help = await helpState(page)
  const afterSpace = await state(page)
  check(
    'Space on its Got it closes it, drills nothing, and lets go of the focus',
    !help.open && afterSpace.charges === shut.charges && help.focus === null,
    `${help.open ? 'open' : 'closed'}, ${shut.charges} -> ${afterSpace.charges} charges, focus on ${help.focus}`,
  )

  // By key: H opens it, Escape closes it.
  await page.keyboard.press('KeyH')
  await page.waitForTimeout(100)
  const byKey = (await helpState(page)).open
  await page.keyboard.press('Escape')
  await page.waitForTimeout(100)
  check('H opens it and Escape closes it', byKey && !(await helpState(page)).open)

  // A tap on the dimmed screen round the card closes it, and spends nothing.
  await page.keyboard.press('KeyH')
  await page.waitForTimeout(100)
  const margin = await page.evaluate(() => {
    const r = document.querySelector('.vd-help-card').getBoundingClientRect()
    return { x: r.left / 2, y: r.top + r.height / 2 }
  })
  const beforeOut = await state(page)
  await hand.tap(PAD, margin.x, margin.y)
  await page.waitForFunction(() => document.querySelector('.vd-help').hidden, null, { timeout: 2000 }).catch(() => {})
  await page.waitForTimeout(150)
  check(
    'a tap beside the card closes it, and drills nothing',
    !(await helpState(page)).open && (await state(page)).charges === beforeOut.charges,
    `${beforeOut.charges} -> ${(await state(page)).charges} charges`,
  )

  // ------------------------------------------------- the keyboard (#205)

  // The arrows turn the block; WASD moves a sight over it, and Space drills
  // under the sight, as a tap there would.
  await deal(page)
  await look(page, ...OPENING)
  const k0 = await state(page)
  await page.keyboard.press('Space')
  await frames(page)
  let sight = await sightAt(page)
  check(
    'the first Space shows the sight, and spends nothing',
    sight.shown && (await state(page)).charges === k0.charges,
    `${sight.shown ? 'shown' : 'hidden'}, ${(await state(page)).charges} charges`,
  )
  check(
    'and it starts on rock a drill can take',
    sight.hit?.kind === 'rock' && !sight.idle,
    sight.hit ? `${sight.hit.kind}${sight.idle ? ', dimmed' : ''}` : 'nothing under it',
  )
  const canvasBox = await page.evaluate(() => {
    const r = document.querySelector('#stage > canvas').getBoundingClientRect()
    return { width: r.width, height: r.height }
  })
  const cube = await page.evaluate(() => window.__game.cubeOnScreen())
  await page.keyboard.press('KeyD')
  const right = await sightAt(page)
  await page.keyboard.press('KeyW')
  const up = await sightAt(page)
  check(
    'D moves it a cube to the right and W a cube up',
    Math.abs(right.x - sight.x - cube.nx * canvasBox.width) < 1 &&
      Math.abs(right.y - sight.y) < 0.5 &&
      Math.abs(sight.y - cube.ny * canvasBox.height - up.y) < 1,
    `${(right.x - sight.x).toFixed(1)} px right, ${(right.y - up.y).toFixed(1)} px up, a cube is ${(cube.nx * canvasBox.width).toFixed(1)}`,
  )
  const aimedKey = up.hit
  await page.keyboard.press('Space')
  await page.waitForTimeout(100)
  const k1 = await state(page)
  const after = await sightAt(page)
  check(
    'Space drills the cube under the sight, and spends a charge',
    aimedKey?.kind === 'rock' && k1.charges === k0.charges - 1 && after.hit?.cell !== aimedKey.cell,
    `${k0.charges} -> ${k1.charges} charges, the cube that was there ${after.hit?.cell === aimedKey?.cell ? 'is still there' : 'is gone'}`,
  )
  // Somewhere fresh, then Space held: the repeats must not each drill.
  for (let i = 0; i < 4; i++) await page.keyboard.press('KeyA')
  await frames(page)
  const k2 = await state(page)
  await page.keyboard.down('Space')
  await page.keyboard.down('Space')
  await page.keyboard.down('Space')
  await page.waitForTimeout(100)
  await page.keyboard.up('Space')
  const k3 = await state(page)
  check('a held Space drills once, not once a repeat', k3.charges === k2.charges - 1, `${k2.charges} -> ${k3.charges} charges`)
  // A pointer on the block is aiming for itself.
  await hand.down(PAD, centre.x, centre.y)
  await hand.move(PAD, centre.x + 30, centre.y)
  await hand.settle()
  await hand.up(PAD)
  await page.waitForTimeout(100)
  check('a finger on the block hides the sight', !(await sightAt(page)).shown)

  // A whole round on the keyboard alone, to its end card. The sight moves a
  // couple of cubes between drills, and on anything Space cannot drill it
  // moves on; the last charge is spent with Space held, and its repeats
  // reach the card.
  await deal(page)
  await look(page, ...OPENING)
  await countRestarts(page)
  await page.keyboard.press('Space')
  const MOVES = ['KeyD', 'KeyD', 'KeyS', 'KeyS', 'KeyA', 'KeyA', 'KeyA', 'KeyA', 'KeyW', 'KeyW', 'KeyD', 'KeyD']
  let move = 0
  let keyDrills = 0
  let heldDealt = null
  for (let i = 0; i < 120; i++) {
    const was = await state(page)
    if (was.phase !== 'hunting') break
    if (was.charges === 1) {
      await page.keyboard.down('Space')
      await page.waitForTimeout(60)
      if ((await state(page)).phase === 'over') {
        await page.keyboard.down('Space')
        await page.keyboard.down('Space')
        await page.waitForTimeout(150)
        heldDealt = await restarts(page)
      }
      await page.keyboard.up('Space')
    } else {
      await page.keyboard.press('Space')
    }
    const now = await state(page)
    if (now.charges < was.charges) keyDrills++
    if (now.phase !== 'hunting') break
    await page.keyboard.press(MOVES[move++ % MOVES.length])
    await page.keyboard.press(MOVES[move++ % MOVES.length])
  }
  const kEnd = await state(page)
  const kCard = await endCard(page)
  check(
    'a round played on the keyboard alone reaches the end card',
    kEnd.phase === 'over' && kCard.shown && keyDrills === k0.charges && kEnd.charges === 0,
    `${kEnd.phase}, ${keyDrills} drills by Space, "${kCard.title}"`,
  )
  check(
    'and Space held through its last drill does not deal past the card',
    heldDealt === 0 && (await state(page)).phase === 'over',
    `${heldDealt} round(s) dealt while it was held`,
  )
  check('the sight is not shown over the end card', !(await sightAt(page)).shown)
  await page.keyboard.press('Space')
  await page.waitForTimeout(150)
  await frames(page)
  check(
    'Space then deals the next round, with the sight back where it was',
    (await restarts(page)) === 1 && (await state(page)).phase === 'hunting' && (await sightAt(page)).shown,
    `${await restarts(page)} round(s) dealt`,
  )
  await page.evaluate((key) => localStorage.removeItem(key), SAVE_KEY)

  await checkInside(page)
  await checkFaces(page)
  await page.evaluate((key) => localStorage.removeItem(key), SAVE_KEY)
  // A fresh round, so the hint it opens with is on screen.
  await deal(page)
  await checkCrossClear(page, 'phone')
  await checkFraming(page, 'phone', true)
  await checkDescend(page, hand)
  await checkWalk(page)

  check(
    'there is a way back to the hub',
    await page.evaluate(() => {
      const el = document.querySelector('.stage3d-back')
      return Boolean(el && el.getAttribute('href'))
    }),
  )

  const passed = finish(t.log)
  await t.browser.close()
  // The end card stands at the right of a wide screen, and the block moves
  // over for it.
  const wide = await layoutAt({ width: 1280, height: 800 }, 'desktop', ['foot'])
  const flat = await layoutAt({ width: 844, height: 390 }, 'phone on its side', ['foot', 'unframed'])
  return passed && wide && flat
}

process.exit((await run()) ? 0 : 1)
