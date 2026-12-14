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
// switch by touch and by V, where the head enters, a tap drilling at the
// crosshair, a drag looking and WASD flying, the turn back to the survey, and
// a round that ends in descend ending in the survey with its card clear.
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
  check(`${shape}: and it covers none of the block`, covered === 0, `${covered} block pixels under it`)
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
    check(`${shape}: control: ${name}, the block is under it`, without > 500, `${without} block pixels under it`)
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

/**
 * Where the head is, worked out from the round and not by the game: its cell,
 * whether that cell is open, and how far its middle is from the nearest rock.
 * Rock is every cube not dug out, a cache included.
 */
const headRoom = (page) =>
  page.evaluate((n) => {
    const g = window.__game
    const h = g.head()
    if (!h) return null
    const dug = new Set(g.dugCells())
    const open = (x, y, z) => x < 0 || y < 0 || z < 0 || x >= n || y >= n || z >= n || dug.has((x * n + y) * n + z)
    const cell = [Math.round(h.x), Math.round(h.y), Math.round(h.z)]
    let clear = Infinity
    for (let x = cell[0] - 1; x <= cell[0] + 1; x++) {
      for (let y = cell[1] - 1; y <= cell[1] + 1; y++) {
        for (let z = cell[2] - 1; z <= cell[2] + 1; z++) {
          if (open(x, y, z)) continue
          const d = Math.hypot(
            Math.max(x - 0.5 - h.x, 0, h.x - x - 0.5),
            Math.max(y - 0.5 - h.y, 0, h.y - y - 0.5),
            Math.max(z - 0.5 - h.z, 0, h.z - z - 0.5),
          )
          clear = Math.min(clear, d)
        }
      }
    }
    return { head: h, cell, open: open(...cell), clear }
  }, N)

const cellOf = (k) => [Math.floor(k / (N * N)), Math.floor(k / N) % N, k % N]

/**
 * Whether the head is where descend puts it in front of a face: at the middle
 * of an open cube one or two out from the face's cube along its axis, clear of
 * rock by its body's radius.
 */
function placedBefore(room, face) {
  if (!room || !face) return { ok: false, why: 'no head or no face' }
  const f = cellOf(face.cell)
  const out = room.cell.map((v, i) => v - f[i])
  const along = -face.dir * out[face.axis]
  const aside = out.every((v, i) => i === face.axis || v === 0)
  const centred = ['x', 'y', 'z'].every((a, i) => Math.abs(room.head[a] - room.cell[i]) < 1e-9)
  const ok = room.open && room.clear >= 0.3 - 1e-6 && aside && centred && (along === 1 || along === 2)
  return { ok, why: `cell ${room.cell} ${room.open ? 'open' : 'rock'}, ${along} out, ${room.clear.toFixed(2)} from rock` }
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

/** Holds a key until the head stops moving, or six seconds: no frame rate assumed. */
async function holdUntilStill(page, code) {
  await page.keyboard.down(code)
  let last = null
  let still = 0
  for (let i = 0; i < 60 && still < 3; i++) {
    await page.waitForTimeout(100)
    const h = await page.evaluate(() => window.__game.head())
    still = last && Math.hypot(h.x - last.x, h.y - last.y, h.z - last.z) < 1e-4 ? still + 1 : 0
    last = h
  }
  await page.keyboard.up(code)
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
  const btn = await centreOf(page, '.vd-view-btn')
  await hand.tap(PAD, btn.x, btn.y)
  const mode = await waitMode(page, 'descend')
  await frames(page)
  const inside = await roundState(page)
  const ui = await page.evaluate(() => ({
    label: document.querySelector('.vd-view-btn').textContent,
    cross: !document.querySelector('.vd-crosshair').hidden,
    focused: document.activeElement?.className ?? '',
  }))
  check(
    'tapping Descend shows the round from inside, with the crosshair and a way back to the survey',
    mode === 'descend' && ui.cross && ui.label === 'Survey',
    `${mode}, button "${ui.label}", crosshair ${ui.cross ? 'shown' : 'hidden'}`,
  )
  check('and the same charges, readings and caches', inside === before, inside === before ? '' : `${before} -> ${inside}`)
  check("and the button lets go of focus, so Space drills rather than pressing it", !ui.focused.includes('vd-view-btn'), ui.focused)

  // Where it went in: in front of the face that was under the middle of the
  // screen, looking into it.
  const room = await headRoom(page)
  const placed = placedBefore(room, face)
  const ahead = await page.evaluate(() => window.__game.probe(0.5, 0.5))
  check(
    "the head enters in an open cube in front of the face that was under the middle of the screen",
    placed.ok,
    placed.why,
  )
  check('and looking into that face: it is under the crosshair', sameFace(ahead, face), `${JSON.stringify(ahead)} for ${JSON.stringify(face)}`)
  // The control: the same test, of a head put inside the face's own cube.
  const [fx, fy, fz] = cellOf(face.cell)
  await setHead(page, { ...room.head, x: fx, y: fy, z: fz })
  const buried = placedBefore(await headRoom(page), face)
  await setHead(page, room.head)
  check('control: a head put inside the rock fails that test', !buried.ok, buried.why)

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

  // ------------------------------------------------ looking and flying

  // A drag turns the head, and neither turns the block behind it nor drills.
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
    'a drag to the right turns the head right, and neither turns the block nor drills',
    h1.head.yaw < h0.head.yaw - 0.3 && h1.view.yaw === h0.view.yaw && h1.charges === h0.charges,
    `yaw ${h0.head.yaw.toFixed(2)} -> ${h1.head.yaw.toFixed(2)}, orbit ${h0.view.yaw.toFixed(2)} -> ${h1.view.yaw.toFixed(2)}`,
  )

  // W flies the way the head looks until something stops it, and what stops
  // it is never entered.
  const start = await headRoom(page)
  const sight = await page.evaluate(() => {
    const h = window.__game.head()
    const c = Math.cos(h.pitch)
    return { x: -Math.sin(h.yaw) * c, y: Math.sin(h.pitch), z: -Math.cos(h.yaw) * c }
  })
  await holdUntilStill(page, 'KeyW')
  const flown = await headRoom(page)
  const along =
    (flown.head.x - start.head.x) * sight.x + (flown.head.y - start.head.y) * sight.y + (flown.head.z - start.head.z) * sight.z
  check(
    'W flies the head the way it looks, until rock stops it, and it never goes into the rock',
    along > 0.5 && flown.clear >= 0.3 - 1e-6 && flown.clear < 0.31,
    `${along.toFixed(2)} cubes ahead; ${flown.clear.toFixed(3)} from rock where it stopped`,
  )
  const turned = await page.evaluate(() => window.__game.head().yaw)
  await page.keyboard.down('ArrowLeft')
  await page.waitForTimeout(300)
  await page.keyboard.up('ArrowLeft')
  const left = await page.evaluate(() => ({ yaw: window.__game.head().yaw, view: window.__game.view().yaw }))
  check(
    'the left arrow turns the head left, not the block',
    left.yaw > turned + 0.05 && left.view === h1.view.yaw,
    `yaw ${turned.toFixed(2)} -> ${left.yaw.toFixed(2)}`,
  )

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
  }))
  const d = [last.x - 6, last.y - 6, last.z - 6]
  const wantYaw = Math.atan2(d[0], d[2])
  const wantPitch = Math.max(-1.5, Math.min(1.5, Math.atan2(d[1], Math.hypot(d[0], d[2]))))
  check(
    'V goes back to the survey, turned to look at the block from where the head was',
    out.mode === 'survey' &&
      !out.cross &&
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
  const underSight = await page.evaluate(() => window.__game.probe(0.5, 0.5))
  const sightRoom = placedBefore(await headRoom(page), s.hit)
  check(
    'with the sight shown, V goes in at the face under the sight, not the middle of the screen',
    !!s.hit && !sameFace(s.hit, middle) && sameFace(underSight, s.hit) && sightRoom.ok,
    `${sightRoom.why}; sight on ${s.hit?.cell}, middle on ${middle?.cell}`,
  )
  check('and the sight is not shown in descend', !(await sightAt(page)).shown)
  await page.keyboard.press('KeyV')

  // With nothing under the point, over the middle of the top face, looking
  // down at it.
  const empty = await page.evaluate(() => {
    const g = window.__game
    const nothing = g.probe(0.03, 0.97) === null
    g.setMode('descend', { nx: 0.03, ny: 0.97 })
    const h = g.head()
    const top = g.probe(0.5, 0.5)
    g.setMode('survey')
    return { nothing, h, top }
  })
  check(
    'with nothing under it, the head enters over the middle of the top face, looking down',
    empty.nothing &&
      empty.h.x === 6 &&
      empty.h.z === 6 &&
      empty.h.y === N + 1 &&
      empty.h.pitch < -1.5 &&
      empty.top?.axis === 1 &&
      empty.top.dir === -1,
    JSON.stringify(empty.h),
  )

  // ------------------------------------------------ a round that ends inside

  // Played to its end in descend on the keys: Space drills at the crosshair,
  // and where it has nothing to drill the player goes out, turns the block a
  // little and comes back in.
  await page.keyboard.press('KeyV')
  let ends = null
  for (let i = 0; i < 60; i++) {
    const s0 = await page.evaluate(() => ({ phase: window.__game.phase(), charges: window.__game.charges(), mode: window.__game.mode() }))
    if (s0.phase !== 'hunting') break
    if (s0.mode !== 'descend') await page.keyboard.press('KeyV')
    const head = await page.evaluate(() => window.__game.head())
    await page.keyboard.press('Space')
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
  await page.evaluate((key) => localStorage.removeItem(key), SAVE_KEY)
  // A fresh round, so the hint it opens with is on screen.
  await deal(page)
  await checkCrossClear(page, 'phone')
  await checkDescend(page, hand)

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
