// Touch coverage for Deep Signal (#115), on the standalone stage (#118), as
// a detector hunt (#203 to #205), played since #215 by a digger in a
// backyard plot. It was Voxel Digger, and the folder and URL still are.
//
// The rules, the solver, the deals, the colours, the models, the camera's
// arithmetic and the walk are all checked headless under `npm run qa:units`,
// in `voxel-digger/*_test.ts`.
//
// This file covers what only the page can show, played from where a player
// plays (#151): the yard, with the digger seen from behind. That the round
// opens there, the digger on the lawn in the middle of the plot and the
// camera behind and above it. That the face the spade reaches is marked, and
// nothing is when nothing is in reach. That a tap on it digs and counts one
// dig, a tap out of reach counts none, and the Dig button digs what is
// marked. That a round goes on past forty digs, and ends when all three are
// found or the player gives up. That the stick walks, the right thumb turns the way it moves, a
// drag is not a tap, and the digger drops into its own pit, climbs out and
// jumps. That the camera is never in soil, with the camera left at its full
// distance as the control. That a reading's number is on screen at its
// hole, and a cache nobody has found never glows, one found does, and the
// ones missed glow once the round is over. That the three kinds of rock are
// still one draw call. The survey, by V and by its button: it digs nothing,
// it turns and zooms, and the digger is drawn in it. And the round round the
// hunt (#204): the chips, the end card's tally and best, the save, Space and
// Enter on the card, How to play, and the HUD clear of itself at three
// shapes of screen. A second browser, with a mouse and no touch, holds
// pointer lock and the keyboard (`desktop`).
//
// Between shafts, the rounds played to their end place the digger with
// `setDigger` over the next column to dig, standing where a player could
// stand. The walk there is the stick's and WASD's, which are checked here on
// their own, and the walk to every dig the solver makes is proved headless in
// `walk_test.ts` (#214).
//
// Rounds are dealt from fixed seeds through `restart(seed)`: which caches are
// where is random, and a check that passes on most deals is a flake waiting
// to happen (#153).
import {
  ACT,
  AUDIBLE,
  MUTE_SETTLE_MS,
  PAD,
  audioPeak,
  checkSound,
  checker,
  gameUrl,
  launchTouch,
  resetAudio,
} from './driver.mjs'
import { chromium } from 'playwright-core'
import { browserLaunchOptions } from '../harness.mjs'

const SAVE_KEY = 'voxel_digger_save'

const { check, finish } = checker()

/**
 * A round whose caches can each be reached by digging straight down, with no
 * bedrock over any of them: 17 digs find all three.
 */
const SEED = 7

const state = (page) =>
  page.evaluate(() => {
    const g = window.__game
    return {
      digs: g.digs(),
      dug: g.dug(),
      phase: g.phase(),
      found: g.found(),
      view: g.view(),
      mode: g.mode(),
      digger: g.digger(),
      digging: g.digging(),
    }
  })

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

/** Turns the survey's orbit to an angle. */
const orbitTo = (page, yaw, pitch) =>
  page.evaluate(
    ([y, p]) => {
      const g = window.__game
      const v = g.view()
      g.orbit(y - v.yaw, p - v.pitch)
    },
    [yaw, pitch],
  )

const ANGLES = [
  ['above', 0.7, 0.62],
  ['a low angle', 0.7, 0.2],
  ['the side', 2.2, 0],
  ['below', -1, -1.2],
]

/** A frame or two. */
const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))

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

/**
 * Pixels a named object of the scene changes: the last frame drawn again with
 * it as the game left it and with it hidden, in the same task, so nothing the
 * game does between frames comes in between.
 */
const objectPixels = (page, name) =>
  page.evaluate(async (name) => {
    const g = window.__game
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    let scene = null
    const render = g.stage.render
    g.stage.render = (s, c) => {
      scene = s
      render(s, c)
    }
    await frame()
    g.stage.render = render
    const obj = scene.getObjectByName(name)
    const shown = obj.visible
    const on = g.stage.readPixels().data.slice()
    obj.visible = false
    const off = g.stage.readPixels().data
    obj.visible = shown
    let n = 0
    for (let i = 0; i < on.length; i += 4) {
      const d = Math.abs(on[i] - off[i]) + Math.abs(on[i + 1] - off[i + 1]) + Math.abs(on[i + 2] - off[i + 2])
      if (d > 20) n++
    }
    return { n, shown }
  }, name)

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

/**
 * The face the spade reaches, and where on the page its middle is drawn: the
 * place a finger taps to dig it. `probed` is what the game finds under that
 * point, which must be the same face.
 */
const aimPoint = (page) =>
  page.evaluate(() => {
    const g = window.__game
    const a = g.aim()
    if (!a) return null
    const p = g.pointOf(a.cell, a.axis, a.dir)
    const c = document.querySelector('#stage > canvas').getBoundingClientRect()
    return { ...a, nx: p.nx, ny: p.ny, x: c.left + p.nx * c.width, y: c.top + p.ny * c.height, probed: g.probe(p.nx, p.ny) }
  })

/** Where a cell's top face is drawn, as a share of the canvas: for a turn's direction. */
const screenOf = (page, cell) => page.evaluate((cell) => window.__game.pointOf(cell, 1, -1), cell)

/**
 * A cell of the plot drawn a little above the middle of the screen, some way
 * ahead: the camera turns about the digger, and a cell beside it hardly
 * moves on the screen however far it turns.
 */
const aheadCell = (page) => page.evaluate(() => window.__game.probe(0.5, 0.32)?.cell ?? null)

/** Until the dig under way is over, and the count of digs has moved from `digs`. */
const dug = (page, digs) =>
  page
    .waitForFunction((n) => !window.__game.digging() && window.__game.digs() !== n, digs, { timeout: 4000 })
    .then(() => true)
    .catch(() => false)

/** Long enough for a dig that was going to happen to have started and finished. */
const noDig = async (page) => {
  await page.waitForTimeout(250)
  await page.waitForFunction(() => !window.__game.digging(), null, { timeout: 4000 }).catch(() => {})
}

/**
 * Installs the ways to play in the page, for the checks that need a round
 * played on or to its end and have already seen a finger dig. Each places
 * the digger where it could stand and digs what its spade then reaches,
 * through the game's own `aim` and `dig`: a dig a player could make.
 *
 *   over(x, z)  stands on the floor of column x,z, looking down at it; the
 *               cell the spade reaches, or null
 *   down(x, z)  one dig there: the floor's cube out, or a crack in granite
 *   next()      stands over the next column well clear of every cache, for
 *               a dig a finger or a key then makes; false when none is left
 *   shaft(n)    digs a clear column n deep and stands at its foot
 *   toward(i)   stands over cache i's column, for a dig a finger or a key
 *               then makes; false once it is found
 *   find(i)     digs straight down over cache i until it shows
 *   clear()     finds all three
 *   last()      finds two, digs down to one cube over the third, and stands
 *               there: the next dig ends the round; false if it cannot
 *   endsIt()    whether the dig now marked finds the last cache; asked once
 *               before each dig
 *   quit()      finds the first and gives up: a round over with caches missed
 */
const installPlayer = (page) =>
  page.evaluate(() => {
    const g = window.__game
    const { size: N, height: H } = g.world()
    const K = (x, y, z) => (x * H + y) * N + z
    const at = (k) => ({ x: Math.floor(k / (N * H)), y: Math.floor(k / N) % H, z: k % N })
    const topOf = (x, z) => {
      const dug = new Set(g.dugCells())
      for (let y = H - 1; y >= 0; y--) if (!dug.has(K(x, y, z))) return y
      return -1
    }
    const over = (x, z) => {
      const y = topOf(x, z)
      if (y < 0) return null
      g.setDigger({ x, y: y + 0.5, z, yaw: g.digger().yaw, pitch: -1.4 })
      const a = g.aim()
      // Bedrock is aimed at like any rock, and refuses the spade.
      const diggable = a && a.kind === 'rock' && g.layout().rock[a.cell] !== 2
      return diggable && a.inReach && a.cell === K(x, y, z) ? a.cell : null
    }
    const down = (x, z) => {
      if (over(x, z) === null || !g.dig()) return false
      g.finishDig()
      return true
    }
    // A shaft shows the columns beside it, so a clear column is two clear of
    // every cache's cells, sideways.
    const clear = []
    const caches = g.layout().caches.flatMap((c) => c.cells.map(at))
    for (let x = 0; x < N; x++) {
      for (let z = 0; z < N; z++) {
        if (caches.every((c) => Math.abs(c.x - x) + Math.abs(c.z - z) >= 2)) clear.push([x, z])
      }
    }
    // Far from the middle first, where the gem is: the shafts the checks dig
    // by finger near the start stay clear of these.
    clear.sort((a, b) => Math.hypot(b[0] - 6, b[1] - 6) - Math.hypot(a[0] - 6, a[1] - 6))
    const play = {
      over,
      down,
      next() {
        for (const [x, z] of clear) if (over(x, z) !== null) return true
        return false
      },
      toward(i) {
        const c = g.layout().caches[i]
        const top = Math.max(...c.cells.map((k) => at(k).y))
        const { x, z } = at(c.cells.find((k) => at(k).y === top))
        return !g.found()[i] && over(x, z) !== null
      },
      shaft(n) {
        for (const [x, z] of clear) {
          while (topOf(x, z) > H - 1 - n && down(x, z));
          if (topOf(x, z) <= H - 1 - n && over(x, z) !== null) return [x, z]
        }
        return null
      },
      find(i) {
        const c = g.layout().caches[i]
        const top = Math.max(...c.cells.map((k) => at(k).y))
        const { x, z } = at(c.cells.find((k) => at(k).y === top))
        for (let t = 0; t < 2 * H && !g.found()[i] && g.phase() === 'hunting'; t++) {
          if (!down(x, z)) break
        }
        return g.found()[i]
      },
      clear() {
        for (let i = 0; i < 3; i++) play.find(i)
      },
      last() {
        play.find(0)
        play.find(1)
        const c = g.layout().caches[2]
        const top = Math.max(...c.cells.map((k) => at(k).y))
        const { x, z } = at(c.cells.find((k) => at(k).y === top))
        while (topOf(x, z) > top + 1 && down(x, z));
        // Granite over it takes two: the crack is made here.
        if (g.layout().rock[K(x, top + 1, z)] === 1) down(x, z)
        return g.found().filter(Boolean).length === 2 && over(x, z) === K(x, top + 1, z)
      },
      endsIt() {
        const a = g.aim()
        const left = g.layout().caches.filter((_, i) => !g.found()[i])
        // Whole granite only cracks, so the dig after that is the one.
        const again = a?.cell === play.was
        play.was = a?.cell
        if (!a || left.length !== 1 || !left[0].cells.includes(a.cell - N)) return false
        return g.layout().rock[a.cell] !== 1 || again
      },
      quit() {
        play.find(0)
        g.giveUp()
      },
    }
    window.__qaPlay = play
  })

/** Counts, every frame the digger is in the yard, the frames its camera was in soil. */
const watchCamera = (page) =>
  page.evaluate(() => {
    const w = { frames: 0, soil: 0, worst: null }
    window.__camWatch = w
    if (window.__camWatching) return
    window.__camWatching = true
    const tick = () => {
      const g = window.__game
      const w = window.__camWatch
      if (g.mode() === 'yard' && g.phase() === 'hunting') {
        w.frames++
        const c = g.camera()
        if (c.inSoil) {
          w.soil++
          if (!w.worst) w.worst = { ...c, digger: g.digger() }
        }
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
const cameraWatch = (page) => page.evaluate(() => ({ ...window.__camWatch }))

/** The highest the digger's feet reach over the next `ms`, sampled each frame. */
const highest = (page, ms) =>
  page.evaluate(
    (ms) =>
      new Promise((resolve) => {
        const end = performance.now() + ms
        let top = -Infinity
        const tick = () => {
          top = Math.max(top, window.__game.digger().y)
          if (performance.now() < end) requestAnimationFrame(tick)
          else resolve(top)
        }
        requestAnimationFrame(tick)
      }),
    ms,
  )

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
/**
 * A round dealt from `SEED` without counting it, with the player and camera
 * watch made afresh: a clear column depends on where the caches are.
 */
const deal = async (page, seed = SEED) => {
  await page.evaluate((seed) => {
    const g = window.__game
    ;(g.__realRestart ?? g.restart).call(g, seed)
  }, seed)
  await installPlayer(page)
  await frames(page)
}

/**
 * What the holes' tint changes in the frame as it stands: the pixels a frame
 * drawn with every hole plain differs in, and the mean colour of those pixels
 * both ways (#215).
 */
const tintChange = (page) =>
  page.evaluate(() => {
    const g = window.__game
    const a = g.stage.readPixels().data.slice()
    g.setHoleTint(false)
    const b = g.stage.readPixels().data.slice()
    g.setHoleTint(true)
    let n = 0
    const tinted = [0, 0, 0]
    const plain = [0, 0, 0]
    for (let i = 0; i < a.length; i += 4) {
      if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2]) continue
      n++
      for (let k = 0; k < 3; k++) {
        tinted[k] += a[i + k]
        plain[k] += b[i + k]
      }
    }
    const mean = (sum) => sum.map((v) => (n ? v / n : 0))
    return { n, tinted: mean(tinted), plain: mean(plain) }
  })

/** A CSS `rgb(...)` as three numbers. */
const rgbOf = (cssColour) => cssColour.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number)
const rgbApart = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])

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

/** What one dig left over adds to a cleared round's score, read off the save's unit. */
const bonusPerDig = (unit) => Number(/; (\d+) a charge left of/.exec(unit ?? '')?.[1])

/**
 * Canvas pixels under the end card that are not the background: the plot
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
      if (!el || el.hidden || el.closest('[hidden]')) return null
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
      eyes: box('.vd-eyes-btn'),
      sound: box('.vd-sound-btn'),
      hint: box('.vd-hint'),
      giveUp: box('.vd-give-up'),
      jump: box('.vd-hand-jump'),
      dig: box('.vd-hand-dig'),
      rest: box('.vd-stick-rest'),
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
 * The controls for the card's layout, each of which must put the plot under
 * the card, or the zero above means nothing.
 *
 *   foot      the card where #203 stood it, at the foot whatever the screen,
 *             and the plot framed as if it were not there
 *   unframed  the card where it stands now, the plot framed as if it were
 *             not there
 *
 * On a phone on its side only an edge of the lawn reaches under the card once
 * its clearance is taken away, so the bar is 50 pixels: nothing drawn under
 * the card is exactly 0, as the check shows.
 */
const CONTROLS = {
  foot: {
    name: 'the card at the foot, as it stood before',
    css: `.vd-panel { inset: auto auto 16px 50% !important; transform: translateX(-50%) !important;
      width: min(92vw, 380px) !important; height: auto !important; max-height: none !important;
      margin: 0 !important; }`,
  },
  unframed: { name: 'the plot framed as if the card were not there', css: '' },
}

/** The end card at a screen shape: on it, clear of the rest of the HUD, and over none of the plot. */
async function checkEndLayout(page, shape, controls = []) {
  const boxes = await hudBoxes(page)
  check(
    `${shape}: the end card is on the screen, clear of the status and the way back`,
    !!boxes.panel &&
      onScreen(boxes.panel, boxes.screen) &&
      !boxes.panelScrolls &&
      !overlaps(boxes.panel, boxes.status) &&
      !overlaps(boxes.panel, boxes.back) &&
      !overlaps(boxes.panel, boxes.help) &&
      !overlaps(boxes.panel, boxes.sound),
    JSON.stringify(boxes.panel),
  )
  check(
    `${shape}: and the Jump and Dig buttons are gone with the yard`,
    !boxes.jump && !boxes.dig,
  )
  const covered = await pixelsUnderCard(page)
  check(`${shape}: and it covers none of the plot or the lawn`, covered === 0, `${covered} pixels under it`)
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
    check(`${shape}: control: ${name}, the plot is under it`, without > 50, `${without} pixels of it under the card`)
  }
}

/** The HUD's top: the status pill, its chips, the way back, How to play and the view switch. */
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
  check(
    `${shape}: the sound button is on the screen, clear of the way back, status, How to play and view switch`,
    !!boxes.sound &&
      onScreen(boxes.sound, boxes.screen) &&
      !overlaps(boxes.sound, boxes.back) &&
      !overlaps(boxes.sound, boxes.status) &&
      !overlaps(boxes.sound, boxes.help) &&
      !overlaps(boxes.sound, boxes.view),
    boxes.sound ? `at ${Math.round(boxes.sound.left)},${Math.round(boxes.sound.top)}` : 'no button',
  )
}

/** The way the Jump and Dig buttons were placed before they joined the foot: over its hint. */
const HANDS_AT_FOOT = `.vd-hands { position: absolute !important; right: 16px; bottom: 24px; }`

/**
 * The stick's rest, Jump and Dig on a touch screen in the yard: on the
 * screen, apart, and clear of the hint and everything at the top, with the
 * rest under the left thumb and the buttons under the right. The control
 * puts Jump and Dig back where they first stood, at the foot over the hint's
 * last lines.
 */
async function checkHandsLayout(page, shape, control = false) {
  const clearOf = (b) =>
    ['hint', 'status', 'back', 'help', 'view', 'eyes', 'sound'].filter((k) => overlaps(b.jump, b[k]) || overlaps(b.dig, b[k]) || overlaps(b.rest, b[k]))
  const boxes = await hudBoxes(page)
  const over = clearOf(boxes)
  const half = boxes.screen.width / 2
  check(
    `${shape}: the stick's rest, Jump and Dig are on the screen, apart, and clear of the hint and the top of the HUD`,
    !!boxes.jump &&
      !!boxes.dig &&
      !!boxes.rest &&
      [boxes.jump, boxes.dig, boxes.rest].every((b) => onScreen(b, boxes.screen)) &&
      !overlaps(boxes.jump, boxes.dig) &&
      !overlaps(boxes.rest, boxes.jump) &&
      !overlaps(boxes.rest, boxes.dig) &&
      boxes.rest.right <= half &&
      boxes.jump.left >= half &&
      over.length === 0,
    boxes.dig && boxes.rest
      ? over.length
        ? `over ${over.join(', ')}`
        : `rest at ${Math.round(boxes.rest.left)},${Math.round(boxes.rest.top)}, Dig at ${Math.round(boxes.dig.left)},${Math.round(boxes.dig.top)}`
      : 'not shown',
  )
  if (!control) return
  await page.evaluate((css) => {
    const style = document.createElement('style')
    style.id = 'qa-control'
    style.textContent = css
    document.head.append(style)
  }, HANDS_AT_FOOT)
  const old = clearOf(await hudBoxes(page))
  await page.evaluate(() => document.getElementById('qa-control').remove())
  check(`${shape}: control: placed at the foot as they were, they are over the hint`, old.includes('hint'), `over ${old.join(', ') || 'nothing'}`)
}

/**
 * How many angles of an orbit round the plot leave something drawn on the
 * screen's outermost rows and columns: the plot or the lawn cut off by the
 * screen's edge (#212). Twelve turns round it at four heights, from under
 * the lawn to over the top.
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
 * The survey frames the plot and the lawn round it: turned to any of the
 * sweep's angles, nothing drawn reaches the screen's edge. The control frames
 * the plot alone, and the lawn's corners are cut off.
 */
async function checkFraming(page, shape, control = false) {
  await page.evaluate(() => window.__game.setMode('survey'))
  const framed = await cutAtEdges(page)
  check(
    `${shape}: turned any way round in the survey, the plot and its lawn are all on the screen`,
    framed.cut === 0,
    `cut at ${framed.cut} of ${framed.of} angles${framed.worst ? `, ${framed.worst.n} pixels at ${framed.worst.yaw},${framed.worst.pitch}` : ''}`,
  )
  if (control) {
    await page.evaluate(() => window.__game.setFraming(false))
    const alone = await cutAtEdges(page)
    await page.evaluate(() => window.__game.setFraming(true))
    check(
      `${shape}: control: framed round the plot alone, the lawn is cut off at the edges`,
      alone.cut > 0,
      `cut at ${alone.cut} of ${alone.of} angles`,
    )
  }
  await page.evaluate(() => window.__game.setMode('yard'))
}

/** Give up, in the survey once something is dug: on the screen, and clear of the rest of the HUD. */
async function checkGiveUpLayout(page, shape) {
  await page.evaluate(() => {
    const g = window.__game
    if (g.digs() === 0 && window.__qaPlay.next() && g.dig()) g.finishDig()
    g.setMode('survey')
  })
  const boxes = await hudBoxes(page)
  const over = ['status', 'back', 'help', 'view', 'sound', 'hint'].filter((k) => overlaps(boxes.giveUp, boxes[k]))
  check(
    `${shape}: Give up is on the screen in the survey, clear of the rest of the HUD`,
    !!boxes.giveUp && onScreen(boxes.giveUp, boxes.screen) && over.length === 0,
    boxes.giveUp ? `at ${Math.round(boxes.giveUp.left)},${Math.round(boxes.giveUp.top)}${over.length ? `, over ${over.join(', ')}` : ''}` : 'not shown',
  )
  await page.evaluate(() => window.__game.setMode('yard'))
}

/** A round played to its end at another shape of screen, for its layout. */
async function layoutAt(viewport, shape, controls) {
  const t = await launchTouch(gameUrl('voxel-digger'), { viewport })
  const { page } = t
  await page.waitForSelector('#stage > canvas')
  await page.waitForTimeout(800)
  await deal(page)
  await checkStatusLayout(page, shape)
  await checkHandsLayout(page, shape)
  await checkFraming(page, shape)
  await checkGiveUpLayout(page, shape)
  await page.evaluate(() => window.__qaPlay.clear())
  await checkEndLayout(page, shape, controls)
  await page.evaluate((key) => localStorage.removeItem(key), SAVE_KEY)
  const passed = finish(t.log)
  await t.browser.close()
  return passed
}

// ------------------------------------------------------------- the phone

async function phone() {
  console.log('\n### voxel-digger ###\n')
  const t = await launchTouch(gameUrl('voxel-digger'))
  const { page, hand } = t
  await page.waitForSelector('#stage > canvas')
  await page.waitForTimeout(1200)
  // A first round with no best before it, so the one it sets is new.
  await page.evaluate((key) => localStorage.removeItem(key), SAVE_KEY)
  await countRestarts(page)
  await deal(page)
  await watchCamera(page)
  const world = await page.evaluate(() => window.__game.world())
  const LAWN = world.height - 0.5
  const box = await page.evaluate(() => {
    const r = document.querySelector('#stage > canvas').getBoundingClientRect()
    return { left: r.left, top: r.top, width: r.width, height: r.height }
  })
  const at = (nx, ny) => ({ x: box.left + nx * box.width, y: box.top + ny * box.height })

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
  check("the page carries the game's name", title.startsWith('Deep Signal'), `"${title}"`)

  // Soil, granite and bedrock are one mesh with a tint and a tile each
  // (#203), not a mesh per kind: the frame is drawn with the yard, the
  // digger, the aim's patch and the clods taken out, inside the render call,
  // since the game shows the patch again each frame.
  const calls = await page.evaluate(async () => {
    const g = window.__game
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const render = g.stage.render
    await frame()
    const all = g.stage.renderer.info.render.calls
    g.stage.render = (s, c) => {
      const hide = ['world', 'digger', 'aim-patch', 'clods'].map((n) => s.getObjectByName(n)).filter(Boolean)
      const was = hide.map((o) => o.visible)
      hide.forEach((o) => (o.visible = false))
      render(s, c)
      hide.forEach((o, i) => (o.visible = was[i]))
    }
    await frame()
    const rock = g.stage.renderer.info.render.calls
    g.stage.render = render
    return { all, rock }
  })
  check('three kinds of rock are drawn in one draw call', calls.rock === 1, `${calls.rock} for the rock, ${calls.all} in all`)

  // ------------------------------------------------- the round opens in the yard

  const opening = await page.evaluate(() => {
    const g = window.__game
    const a = g.aim()
    const { size: N, height: H } = g.world()
    const cell = a && { x: Math.floor(a.cell / (N * H)), y: Math.floor(a.cell / N) % H, z: a.cell % N }
    return { mode: g.mode(), d: g.digger(), c: g.camera(), a, cell, button: document.querySelector('.vd-view-btn').textContent }
  })
  const middle = (world.size - 1) / 2
  check(
    'the round opens in the yard, the digger standing on the lawn in the middle of the plot',
    opening.mode === 'yard' &&
      opening.button === 'Survey' &&
      Math.abs(opening.d.x - middle) < 0.01 &&
      Math.abs(opening.d.z - middle) < 0.01 &&
      Math.abs(opening.d.y - LAWN) < 0.01 &&
      opening.d.grounded,
    `${opening.mode}, at ${opening.d.x.toFixed(2)},${opening.d.y.toFixed(2)},${opening.d.z.toFixed(2)}`,
  )
  // Behind: the way from the camera to the digger is the way the digger
  // faces, which is toward the face its spade reaches.
  const toDigger = [opening.d.x - opening.c.x, opening.d.z - opening.c.z]
  const ahead = opening.cell ? [opening.cell.x - opening.d.x, opening.cell.z - opening.d.z] : [0, 0]
  check(
    'with the camera behind it and above, at its full distance',
    toDigger[0] * ahead[0] + toDigger[1] * ahead[1] > 0 &&
      opening.c.y > opening.d.y + 1 &&
      Math.abs(opening.c.boom - world.boom) < 0.01 &&
      !opening.c.inSoil,
    `camera ${opening.c.y.toFixed(2)} high, boom ${opening.c.boom.toFixed(2)}`,
  )

  // ------------------------------------------------- what the spade reaches is marked

  const patch = await objectPixels(page, 'aim-patch')
  check(
    'the face the spade reaches is marked with a dark patch',
    opening.a?.kind === 'rock' && opening.a.inReach && patch.shown && patch.n > 50,
    `${opening.a ? (opening.a.inReach ? 'in reach' : 'out of reach') : 'nothing aimed at'}, ${patch.n} pixels of patch`,
  )

  // Nothing is glowing: a buried cache is not drawn, from the yard or the survey.
  let glowing = await glowPixels(page)
  check('a buried cache does not glow, seen from the yard', glowing === 0, `${glowing} pixels change with the glow`)
  await page.evaluate(() => window.__game.setMode('survey'))
  for (const [name, yaw, pitch] of ANGLES) {
    await orbitTo(page, yaw, pitch)
    glowing = await glowPixels(page)
    check(`nor seen in the survey from ${name}`, glowing === 0, `${glowing} pixels change with the glow`)
  }
  await page.evaluate(() => window.__game.setMode('yard'))
  await frames(page)

  // ------------------------------------------------- a tap digs it (#152)

  const before = await state(page)
  const digAtStart = (await hudBoxes(page)).dig
  const aimed = await aimPoint(page)
  check(
    'a tap at the patch lands on the face it marks',
    !!aimed && aimed.probed?.cell === aimed.cell && aimed.probed.axis === aimed.axis && aimed.probed.inReach,
    aimed ? `${aimed.cell} marked, ${aimed.probed?.cell} under the finger` : 'nothing marked',
  )
  await hand.tap(PAD, aimed.x, aimed.y)
  await dug(page, before.digs)
  let after = await state(page)
  const gone = await page.evaluate((cell) => window.__game.dugCells().includes(cell), aimed.cell)
  check(
    'and the tap spends one dig and takes out that one cube',
    after.digs === before.digs + 1 && after.dug === before.dug + 1 && gone,
    `${before.digs} -> ${after.digs} digs, ${after.dug} cubes out`,
  )
  // The hint goes once a dig is made, and Jump and Dig stand on it: a thumb
  // resting on Dig must find it where it was. The control takes the spent
  // hint's room away, as it first was.
  const digAfterFirst = (await hudBoxes(page)).dig
  const spent = await page.evaluate(() => getComputedStyle(document.querySelector('.vd-hint')).visibility === 'hidden')
  check(
    'the hint goes after the first dig, and the Dig button stays where it was',
    spent && !!digAtStart && !!digAfterFirst && Math.abs(digAfterFirst.top - digAtStart.top) < 0.5,
    digAfterFirst ? `moved ${(digAfterFirst.top - digAtStart.top).toFixed(1)} px` : 'not shown',
  )
  await page.evaluate(() => {
    const style = document.createElement('style')
    style.id = 'qa-control'
    style.textContent = '.vd-hint.is-spent { display: none !important; }'
    document.head.append(style)
  })
  const digDropped = (await hudBoxes(page)).dig
  await page.evaluate(() => document.getElementById('qa-control').remove())
  check(
    'control: with the spent hint taking no room, Dig drops down the screen',
    digDropped.top - digAtStart.top > 20,
    `moved ${(digDropped.top - digAtStart.top).toFixed(1)} px`,
  )

  // ------------------------------------------------- its reading, on screen

  const reading = await page.evaluate(() => window.__game.readings()[0])
  const expected = reading.value === null ? '—' : String(reading.value)
  let [marker] = await markers(page)
  check(
    'the reading is on screen, as its number, from where the digger stands',
    !!marker && marker.text === expected && marker.inView && marker.onTop,
    marker ? `"${marker.text}" (read ${expected}), ${marker.inView ? 'in view' : 'off screen'}${marker.onTop ? '' : ', under something'}` : 'no marker',
  )
  // Where it points: the pin's point must be on the middle of the cube dug,
  // which is where the reading was taken. The game is asked where that cube's
  // two opposite faces are drawn, and the middle of them is the middle of the
  // cube to well under a pixel at this distance.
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
  check('and its pin points at the cube it was read from', off < 3, `${off.toFixed(1)} px away`)

  // ------------------------------------------------- the hole keeps it (#215)

  // In the yard a reading's number stands for a moment. Then the hole's
  // colour and the status bar keep it: a pin left over every hole was a
  // field of little circles round the digger. The check above is the other
  // half of this pair: the number was there first.
  const pinWent = await page
    .waitForFunction(() => document.querySelector('.vd-marker').classList.contains('vd-marker-gone'), null, { timeout: 20_000 })
    .then(
      () => true,
      () => false,
    )
  await page.waitForTimeout(600)
  ;[marker] = await markers(page)
  const pinVisibility = await page.evaluate(() => getComputedStyle(document.querySelector('.vd-marker')).visibility)
  check(
    'after a moment the number goes from the yard',
    pinWent && pinVisibility === 'hidden' && !marker.onTop,
    pinWent ? pinVisibility : 'still up after 20 s',
  )
  const lastReading = await page.evaluate(() => {
    const label = document.querySelector('.vd-last')
    const b = label.querySelector('b')
    return {
      hidden: label.hidden || getComputedStyle(label).display === 'none',
      text: b.textContent,
      colour: getComputedStyle(b).backgroundColor,
      marker: getComputedStyle(document.querySelector('.vd-marker')).backgroundColor,
    }
  })
  check(
    'and the status bar keeps it, in its marker’s colour',
    !lastReading.hidden && lastReading.text === expected && lastReading.colour === lastReading.marker,
    `"${lastReading.text}" on ${lastReading.colour}${lastReading.hidden ? ', hidden' : ''}`,
  )
  // The hole: the frame drawn with every hole plain is the control, and the
  // pixels the tint changes must have moved toward the band's colour.
  const holeTint = await tintChange(page)
  const bandColour = rgbOf(lastReading.marker)
  check(
    'and the hole is drawn in its band’s colour',
    reading.value !== null &&
      holeTint.n > 500 &&
      rgbApart(holeTint.tinted, bandColour) < rgbApart(holeTint.plain, bandColour) - 40,
    `${holeTint.n} pixels, ${rgbApart(holeTint.plain, bandColour).toFixed(0)} from the band plain and ` +
      `${rgbApart(holeTint.tinted, bandColour).toFixed(0)} tinted (read ${expected})`,
  )

  // ------------------------------------------------- out of reach, nothing is spent

  // A point on soil the spade does not reach, away from the HUD: the far side
  // of the plot, up the screen.
  const far = await page.evaluate(() => {
    const g = window.__game
    for (let ny = 0.2; ny <= 0.55; ny += 0.025) {
      for (let nx = 0.25; nx <= 0.75; nx += 0.025) {
        const t = g.probe(nx, ny)
        if (t?.kind === 'rock' && !t.inReach) return { nx, ny, cell: t.cell }
      }
    }
    return null
  })
  const beforeFar = await state(page)
  if (far) {
    const p = at(far.nx, far.ny)
    await hand.tap(PAD, p.x, p.y)
    await noDig(page)
  }
  const afterFar = await state(page)
  check(
    'a tap on soil the spade does not reach spends nothing, and digs nothing',
    !!far && afterFar.digs === beforeFar.digs && afterFar.dug === beforeFar.dug,
    far ? `${beforeFar.digs} -> ${afterFar.digs} digs` : 'no soil out of reach on screen',
  )

  // Looking out over the plot, the spade reaches nothing: nothing is marked,
  // and the Dig button spends nothing.
  await page.evaluate((LAWN) => window.__game.setDigger({ x: 6, y: LAWN, z: 6, yaw: 0.35, pitch: -0.25 }), LAWN)
  await frames(page)
  const level = await page.evaluate(() => window.__game.aim())
  const noPatch = await objectPixels(page, 'aim-patch')
  const digBtn = await centreOf(page, '.vd-hand-dig')
  const beforeNothing = await state(page)
  await hand.tap(PAD, digBtn.x, digBtn.y)
  await noDig(page)
  const afterNothing = await state(page)
  check(
    'with nothing in reach nothing is marked, and Dig spends nothing',
    (!level || !level.inReach) && !noPatch.shown && noPatch.n === 0 && afterNothing.digs === beforeNothing.digs,
    `${level ? `${level.kind} out of reach` : 'nothing aimed at'}, patch ${noPatch.shown ? 'shown' : 'hidden'}, ${afterNothing.digs} digs`,
  )

  // ------------------------------------------------- the Dig button

  await page.evaluate((LAWN) => window.__game.setDigger({ x: 9, y: LAWN, z: 9, yaw: 0.35, pitch: -0.95 }), LAWN)
  await frames(page)
  const buttonAim = await page.evaluate(() => window.__game.aim())
  const beforeButton = await state(page)
  await hand.tap(PAD, digBtn.x, digBtn.y)
  await dug(page, beforeButton.digs)
  const afterButton = await state(page)
  const buttonGone = await page.evaluate((cell) => window.__game.dugCells().includes(cell), buttonAim?.cell)
  check(
    'Dig digs the face that is marked, and spends one dig',
    !!buttonAim?.inReach && afterButton.digs === beforeButton.digs + 1 && buttonGone,
    `${beforeButton.digs} -> ${afterButton.digs} digs, ${buttonAim?.cell} ${buttonGone ? 'gone' : 'still there'}`,
  )

  // ------------------------------------------------- walking and turning (#213)

  // The left thumb walks on a stick. It rests at the bottom left, and a
  // thumb anywhere on the left half takes it: it is drawn under the thumb and
  // the rest stands empty. Pushed up, the digger walks the way it faces:
  // away from the camera behind it.
  const stickNow = () =>
    page.evaluate(() => {
      const stickEl = document.querySelector('.vd-stick')
      const rest = document.querySelector('.vd-stick-rest')
      const r = stickEl.getBoundingClientRect()
      const q = rest.getBoundingClientRect()
      return {
        shown: !stickEl.hidden,
        x: r.left + r.width / 2,
        y: r.top + r.height / 2,
        rest: { x: q.left + q.width / 2, y: q.top + q.height / 2, seen: getComputedStyle(rest).visibility === 'visible' && !rest.closest('[hidden]') },
      }
    })
  await page.evaluate((LAWN) => window.__game.setDigger({ x: 6, y: LAWN, z: 9, yaw: 0, pitch: -0.95 }), LAWN)
  await page.waitForTimeout(300)
  const resting = await stickNow()
  check('a stick rests at the bottom left, under the left thumb', !resting.shown && resting.rest.seen, `rest at ${Math.round(resting.rest.x)},${Math.round(resting.rest.y)}`)
  const w0 = await page.evaluate(() => ({ d: window.__game.digger(), c: window.__game.camera() }))
  const thumb = at(0.25, 0.7)
  await hand.down(PAD, thumb.x, thumb.y)
  await hand.settle()
  const taken = await stickNow()
  check(
    'a thumb on the left half away from it takes the stick: drawn under the thumb, and the rest empty',
    taken.shown && Math.hypot(taken.x - thumb.x, taken.y - thumb.y) < 2 && !taken.rest.seen,
    `stick at ${Math.round(taken.x)},${Math.round(taken.y)} for a thumb at ${Math.round(thumb.x)},${Math.round(thumb.y)}, rest ${taken.rest.seen ? 'still shown' : 'empty'}`,
  )
  await hand.move(PAD, thumb.x, thumb.y - 20)
  await hand.move(PAD, thumb.x, thumb.y - 40)
  await hand.settle()
  const stickShown = await page.evaluate(() => !document.querySelector('.vd-stick').hidden)
  await page.waitForTimeout(600)
  await hand.up(PAD)
  await hand.settle()
  const w1 = await page.evaluate(() => window.__game.digger())
  const away = [w0.d.x - w0.c.x, w0.d.z - w0.c.z]
  const len = Math.hypot(...away)
  const fwd = [away[0] / len, away[1] / len]
  const step = [w1.x - w0.d.x, w1.z - w0.d.z]
  const along = step[0] * fwd[0] + step[1] * fwd[1]
  const across = step[0] * -fwd[1] + step[1] * fwd[0]
  check(
    'the stick is drawn where the left thumb lands, and pushed up it walks the digger the way it faces',
    stickShown && along > 0.5 && Math.abs(across) < along * 0.35,
    `${along.toFixed(2)} ahead, ${across.toFixed(2)} aside`,
  )
  const lifted = await stickNow()
  check('and the stick goes back to its rest when the thumb lifts', !lifted.shown && lifted.rest.seen)
  // A thumb on the rest itself takes it too, and walks. From where the first
  // walk began, clear of the hole dug above.
  await page.evaluate((LAWN) => window.__game.setDigger({ x: 6, y: LAWN, z: 9, yaw: 0, pitch: -0.95 }), LAWN)
  await page.waitForTimeout(300)
  const r0 = await page.evaluate(() => window.__game.digger())
  await hand.down(PAD, resting.rest.x, resting.rest.y)
  await hand.move(PAD, resting.rest.x, resting.rest.y - 20)
  await hand.move(PAD, resting.rest.x, resting.rest.y - 40)
  await hand.settle()
  await page.waitForTimeout(500)
  await hand.up(PAD)
  await hand.settle()
  const r1 = await page.evaluate(() => window.__game.digger())
  const fromRest = Math.hypot(r1.x - r0.x, r1.z - r0.z)
  check('and a thumb on the rest itself walks the digger', fromRest > 0.4, `${fromRest.toFixed(2)} cubes`)
  // Pushed right, it steps to the right as the camera sees it.
  const s0 = await page.evaluate(() => window.__game.digger())
  await hand.down(PAD, thumb.x, thumb.y)
  await hand.move(PAD, thumb.x + 20, thumb.y)
  await hand.move(PAD, thumb.x + 40, thumb.y)
  await hand.settle()
  await page.waitForTimeout(500)
  await hand.up(PAD)
  await hand.settle()
  const s1 = await page.evaluate(() => window.__game.digger())
  const side = [s1.x - s0.x, s1.z - s0.z]
  // The camera's right, with y up, is the way it faces turned a quarter clockwise from above.
  const right = side[0] * -fwd[1] + side[1] * fwd[0]
  check('pushed right, it steps to the right', right > 0.4, `${right.toFixed(2)} to the right`)

  // The right thumb turns. Dragged right, the digger turns right, and what
  // was ahead goes left on the screen.
  await page.evaluate((LAWN) => window.__game.setDigger({ x: 6, y: LAWN, z: 9, yaw: 0, pitch: -0.95 }), LAWN)
  await page.waitForTimeout(400)
  const turnCell = await aheadCell(page)
  const t0 = await screenOf(page, turnCell)
  const beforeTurn = await state(page)
  const look = at(0.72, 0.45)
  await hand.down(ACT, look.x, look.y)
  await hand.move(ACT, look.x + 30, look.y)
  await hand.move(ACT, look.x + 60, look.y)
  await hand.settle()
  await hand.up(ACT)
  await page.waitForTimeout(500)
  const t1 = await screenOf(page, turnCell)
  const afterTurn = await state(page)
  check(
    'the right thumb dragged right turns the digger, and what was ahead goes left on the screen',
    Math.abs(afterTurn.digger.yaw - beforeTurn.digger.yaw) > 0.2 && t1.nx < t0.nx - 0.05,
    `yaw ${beforeTurn.digger.yaw.toFixed(2)} -> ${afterTurn.digger.yaw.toFixed(2)}, x ${t0.nx.toFixed(2)} -> ${t1.nx.toFixed(2)}`,
  )
  check('and a drag digs nothing', afterTurn.digs === beforeTurn.digs, `${afterTurn.digs} digs`)

  // ------------------------------------------------- its own pit

  // Dragged down, the digger looks at its feet, and Dig takes out the floor
  // under it: it drops into the hole, and again. On a fresh round, so the
  // pit has no hole dug beside it to climb out by.
  const early = await cameraWatch(page)

  // A hole with nothing in range first, on a deal of its own: it stays plain,
  // and the tint changes nothing on screen. The hole above is the pair.
  await deal(page)
  const nothing = await page.evaluate(async () => {
    const g = window.__game
    const dug = window.__qaPlay.down(10, 10)
    const frame = () => new Promise((r) => requestAnimationFrame(r))
    // Looking into it from beside it, as a player would.
    g.setDigger({ x: 10, y: g.world().height - 0.5, z: 8.6, yaw: 0, pitch: -1 })
    for (let i = 0; i < 4; i++) await frame()
    return { dug, value: g.readings().at(-1)?.value }
  })
  const plainTint = await tintChange(page)
  check(
    'a hole with nothing in range stays plain',
    nothing.dug && nothing.value === null && plainTint.n === 0,
    `read ${nothing.value === null ? 'nothing' : nothing.value}, ${plainTint.n} pixels change with the tint`,
  )

  await deal(page)
  await page.evaluate((LAWN) => window.__game.setDigger({ x: 6, y: LAWN, z: 6, yaw: 0.35, pitch: -0.95 }), LAWN)
  await page.waitForTimeout(300)
  await hand.down(ACT, look.x, look.y - 100)
  await hand.move(ACT, look.x, look.y)
  await hand.move(ACT, look.x, look.y + 100)
  await hand.settle()
  await hand.up(ACT)
  await page.waitForTimeout(200)
  const drops = []
  for (let i = 0; i < 2; i++) {
    const from = (await state(page)).digger.y
    // Granite cracks on the first dig and comes out on the next.
    for (let tries = 0; tries < 2; tries++) {
      const c = (await state(page)).digs
      await hand.tap(PAD, digBtn.x, digBtn.y)
      await dug(page, c)
      await page.waitForFunction((y) => window.__game.digger().y < y - 0.5 && window.__game.digger().grounded, from, { timeout: 1500 }).catch(() => {})
      if ((await state(page)).digger.y < from - 0.5) break
    }
    drops.push(+(await state(page)).digger.y.toFixed(2))
  }
  check(
    'looking down, Dig takes out the floor under the digger, and it drops into its own pit, twice',
    Math.abs(drops[0] - (LAWN - 1)) < 0.02 && Math.abs(drops[1] - (LAWN - 2)) < 0.02,
    `feet at ${drops.join(' then ')}, the lawn at ${LAWN}, looking ${(await state(page)).digger.pitch.toFixed(2)}`,
  )

  // Out again, on the stick and Jump: push toward a wall, jump and climb.
  await hand.down(PAD, thumb.x, thumb.y)
  await hand.move(PAD, thumb.x, thumb.y - 20)
  await hand.move(PAD, thumb.x, thumb.y - 40)
  const jumpBtn = await centreOf(page, '.vd-hand-jump')
  await hand.down(ACT, jumpBtn.x, jumpBtn.y)
  await hand.settle()
  const climbed = await page
    .waitForFunction(
      (LAWN) => {
        const d = window.__game.digger()
        return d.y > LAWN - 0.05 && (Math.abs(d.x - 6) > 0.6 || Math.abs(d.z - 6) > 0.6)
      },
      LAWN,
      { timeout: 6000 },
    )
    .then(() => true)
    .catch(() => false)
  await hand.up(ACT)
  await hand.up(PAD)
  await hand.settle()
  await page.waitForFunction(() => window.__game.digger().grounded, null, { timeout: 3000 }).catch(() => {})
  const outside = await state(page)
  check(
    'with the stick pushed and Jump held, it climbs out of a pit two deep onto the lawn',
    Math.abs(drops[1] - (LAWN - 2)) < 0.02 && climbed && outside.digger.grounded,
    `feet at ${outside.digger.y.toFixed(2)}, ${outside.digger.x.toFixed(2)},${outside.digger.z.toFixed(2)}`,
  )

  // And Jump on the lawn jumps, and lands.
  await page.evaluate((LAWN) => window.__game.setDigger({ x: 10, y: LAWN, z: 10, yaw: 0.35, pitch: -0.95 }), LAWN)
  await page.waitForTimeout(300)
  const rising = highest(page, 1000)
  await hand.tap(ACT, jumpBtn.x, jumpBtn.y, 150)
  const top = await rising
  await page.waitForFunction(() => window.__game.digger().grounded, null, { timeout: 3000 }).catch(() => {})
  const landed = await state(page)
  check(
    'Jump on the lawn jumps the digger, and it lands again',
    top > LAWN + 0.4 && landed.digger.grounded && Math.abs(landed.digger.y - LAWN) < 0.01,
    `up to ${top.toFixed(2)}, back at ${landed.digger.y.toFixed(2)}`,
  )

  // ------------------------------------------------- the camera and the soil

  const climbWatch = await cameraWatch(page)
  check(
    'walking, digging, dropping into the pit and climbing out, the camera was never in the soil',
    early.frames + climbWatch.frames > 50 && early.soil + climbWatch.soil === 0,
    `${early.soil + climbWatch.soil} of ${early.frames + climbWatch.frames} frames${(early.worst ?? climbWatch.worst) ? `, first at ${JSON.stringify(early.worst ?? climbWatch.worst)}` : ''}`,
  )

  // Down a shaft five deep, turning a full circle. The camera at its full
  // distance, the control, is in the soil; as it is, it never is.
  await deal(page)
  const shaft = await page.evaluate(() => {
    const at = window.__qaPlay.shaft(5)
    window.__game.look(0, 1.2)
    return at
  })
  await page.waitForFunction(() => window.__game.digger().grounded, null, { timeout: 3000 }).catch(() => {})
  const pit = await state(page)
  const turnRound = async (full) => {
    await page.evaluate((full) => window.__game.setFullBoom(full), full)
    await watchCamera(page)
    await page.keyboard.down('ArrowLeft')
    await page.waitForTimeout(3600)
    await page.keyboard.up('ArrowLeft')
    const w = await cameraWatch(page)
    await page.evaluate(() => window.__game.setFullBoom(false))
    return w
  }
  const kept = await turnRound(false)
  const fullBoom = await turnRound(true)
  check(
    `at the foot of a shaft ${(LAWN - pit.digger.y).toFixed(0)} deep, turning round, the camera is never in the soil`,
    !!shaft && LAWN - pit.digger.y >= 4 && kept.frames > 10 && kept.soil === 0,
    `${kept.soil} of ${kept.frames} frames, in column ${shaft}`,
  )
  check(
    'control: left at its full distance, it is',
    fullBoom.frames > 10 && fullBoom.soil > 0,
    `${fullBoom.soil} of ${fullBoom.frames} frames`,
  )
  await watchCamera(page)

  // ------------------------------------------------- the survey (#215)

  await deal(page)
  const fresh = (await state(page)).digs
  await hand.tap(PAD, aimed.x, aimed.y)
  await dug(page, fresh)
  const yardSpot = await state(page)
  await page.keyboard.press('KeyV')
  await page.waitForTimeout(150)
  const survey = await page.evaluate(() => ({ mode: window.__game.mode(), button: document.querySelector('.vd-view-btn').textContent }))
  check('V goes to the survey, and the switch offers the yard', survey.mode === 'survey' && survey.button === 'Yard', `${survey.mode}, "${survey.button}"`)
  const seen = await objectPixels(page, 'digger')
  check('the digger is drawn in the survey, where it stands', seen.shown && seen.n > 20, `${seen.n} pixels of digger`)
  ;[marker] = await markers(page)
  check('and the reading is on screen there', !!marker && marker.inView, marker ? `"${marker.text}"` : 'no marker')
  const jumpHidden = await page.evaluate(
    () => !!document.querySelector('.vd-hand-dig').closest('[hidden]') && !!document.querySelector('.vd-stick-rest').closest('[hidden]'),
  )
  check('and the stick, Jump and Dig are put away', jumpHidden)

  const centre = at(0.5, 0.5)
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
    'a drag in the survey turns the plot',
    Math.abs(dragging.view.yaw - beforeDrag.view.yaw) > 0.5,
    `yaw ${beforeDrag.view.yaw.toFixed(2)} -> ${dragging.view.yaw.toFixed(2)}`,
  )
  check('and turning it spends nothing', afterDrag.digs === beforeDrag.digs, `${afterDrag.digs} digs after a full drag`)

  const beforeSurveyTap = await state(page)
  for (const [nx, ny] of [
    [0.5, 0.5],
    [0.4, 0.55],
    [0.6, 0.45],
  ]) {
    const p = at(nx, ny)
    await hand.tap(PAD, p.x, p.y)
  }
  await noDig(page)
  const afterSurveyTap = await state(page)
  check(
    'and a tap on the plot in the survey digs nothing',
    afterSurveyTap.digs === beforeSurveyTap.digs && afterSurveyTap.dug === beforeSurveyTap.dug,
    `${afterSurveyTap.digs} digs, ${afterSurveyTap.dug} cubes out`,
  )

  const beforePinch = await state(page)
  const a = at(0.38, 0.5)
  const b = at(0.62, 0.5)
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
    pinched.view.distance < beforePinch.view.distance - 1,
    `${beforePinch.view.distance.toFixed(1)} -> ${pinched.view.distance.toFixed(1)}`,
  )
  check(
    'and a pinch does not spin the plot while it zooms',
    Math.abs(pinched.view.yaw - beforePinch.view.yaw) < 0.25,
    `yaw moved ${Math.abs(pinched.view.yaw - beforePinch.view.yaw).toFixed(3)}`,
  )
  await page.evaluate((d) => window.__game.zoom(d / window.__game.view().distance), beforePinch.view.distance)

  const viewBtn = await centreOf(page, '.vd-view-btn')
  await hand.tap(PAD, viewBtn.x, viewBtn.y)
  await page.waitForFunction(() => window.__game.mode() === 'yard', null, { timeout: 2000 }).catch(() => {})
  const back = await state(page)
  check(
    'the switch goes back to the yard, with the digger where it was left',
    back.mode === 'yard' && Math.hypot(back.digger.x - yardSpot.digger.x, back.digger.z - yardSpot.digger.z) < 0.05,
    `${back.mode}, moved ${Math.hypot(back.digger.x - yardSpot.digger.x, back.digger.z - yardSpot.digger.z).toFixed(2)}`,
  )
  await page.evaluate(() => document.activeElement?.blur())

  // ------------------------------------------------- finding a cache

  await deal(page)
  const caches = await page.evaluate(() => window.__game.layout().caches.length)
  let foundIndex = -1
  for (let i = 0; i < caches && foundIndex < 0; i++) {
    if (await page.evaluate((i) => window.__qaPlay.find(i), i)) foundIndex = i
  }
  const afterFind = await state(page)
  check(
    'digging straight down over a cache finds it',
    foundIndex >= 0 && afterFind.phase === 'hunting',
    `found ${afterFind.found.filter(Boolean).length} after ${afterFind.digs} dig(s)`,
  )

  // Every marker against its own reading. Digging toward a cache reads numbers.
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
  // The digs above were made outside a frame; in play a pin is made and
  // placed in the same one, before anything is painted.
  await frames(page)
  const upInYard = await page.evaluate(() => ({
    mode: window.__game.mode(),
    up: [...document.querySelectorAll('.vd-marker')].filter((el) => !el.classList.contains('vd-marker-gone')).length,
    of: document.querySelectorAll('.vd-marker').length,
  }))
  check(
    'and in the yard no more than the newest number is up (#215)',
    upInYard.mode === 'yard' && upInYard.up <= 1 && upInYard.of > 1,
    `${upInYard.up} of ${upInYard.of} up, in the ${upInYard.mode}`,
  )

  // The status: the digs made, a chip lit for the cache found and the others
  // not, and the score its value.
  const status = await page.evaluate(() => ({
    digs: document.querySelector('.vd-digs')?.textContent,
    lit: [...document.querySelectorAll('.vd-chip')].map((c) => c.classList.contains('is-found')),
    score: document.querySelector('.vd-score')?.textContent,
    treasure: window.__game.tally().treasure,
  }))
  check(
    'the status counts the digs made, and lights the chip of the cache found',
    status.digs === `${afterFind.digs} digs` &&
      afterFind.digs > 1 &&
      status.lit.length === 3 &&
      status.lit.every((lit, i) => lit === afterFind.found[i]) &&
      status.score === `Score ${status.treasure}` &&
      status.treasure > 0,
    `"${status.digs}", lit ${status.lit.map(Number).join('')}, "${status.score}"`,
  )
  await checkStatusLayout(page, 'phone')
  await checkGiveUpLayout(page, 'phone')

  if (foundIndex >= 0) {
    // Standing on it, looking down at it: the spade does not take a cache.
    await page.waitForFunction(() => window.__game.digger().grounded, null, { timeout: 3000 }).catch(() => {})
    const onIt = await page.evaluate(() => {
      const g = window.__game
      const d = g.digger()
      g.setDigger({ ...d, pitch: -1.4 })
      return g.aim()
    })
    const beforeOn = await state(page)
    await hand.tap(PAD, digBtn.x, digBtn.y)
    await noDig(page)
    check(
      'and Dig on a found cache spends nothing',
      onIt?.kind === 'cache' && (await state(page)).digs === beforeOn.digs,
      `${onIt?.kind ?? 'nothing'} under the spade`,
    )
    // Seen down its hole or not, the cache shows through the rock (#152).
    // At the most of the four angles: from low down the lawn's edge stands in
    // front of the plot, and hides what is in it.
    await page.evaluate(() => window.__game.setMode('survey'))
    glowing = 0
    for (const [, yaw, pitch] of ANGLES) {
      await orbitTo(page, yaw, pitch)
      glowing = Math.max(glowing, await glowPixels(page))
    }
    check('and a found cache glows through the rock in the survey', glowing > 100, `${glowing} pixels at the most`)
    await page.evaluate(() => window.__game.setMode('yard'))
  }

  // ------------------------------------------------- a round to its end, by touch

  // Each dig is a tap on Dig: down over the first cache until it is found,
  // so the round scores, then over columns too far from every cache for a
  // shaft down them to find one, on past the forty that were once all a round
  // had. Nothing ends it but giving up, in the survey, asked twice.
  await deal(page)
  let touchDigs = 0
  for (let i = 0; i < 80 && touchDigs < 45; i++) {
    const was = await state(page)
    if (was.phase !== 'hunting') break
    if (!(await page.evaluate(() => window.__qaPlay.toward(0) || window.__qaPlay.next()))) break
    await hand.tap(PAD, digBtn.x, digBtn.y)
    await page.waitForFunction(() => window.__game.digging(), null, { timeout: 2000 }).catch(() => {})
    await page.evaluate(() => window.__game.finishDig())
    if ((await state(page)).digs > was.digs) touchDigs++
  }
  const goingOn = await state(page)
  check(
    'a round played by touch has no limit on its digs: it goes on past forty',
    touchDigs === 45 && goingOn.digs === 45 && goingOn.phase === 'hunting' && goingOn.mode === 'yard',
    `${goingOn.phase} after ${touchDigs} taps on Dig, ${goingOn.digs} counted`,
  )
  const giveUp = () =>
    page.evaluate(() => {
      const el = document.querySelector('.vd-give-up')
      return { shown: !el.hidden && !el.closest('[hidden]'), text: el.textContent, phase: window.__game.phase() }
    })
  /** Taps a button, and waits for the click the browser makes of it. */
  const tapOn = async (sel) => {
    await page.evaluate((sel) => {
      window.__clicked = false
      document.querySelector(sel).addEventListener('click', () => (window.__clicked = true), { once: true })
    }, sel)
    const b = await centreOf(page, sel)
    await hand.tap(PAD, b.x, b.y)
    await page.waitForFunction(() => window.__clicked, null, { timeout: 2000 }).catch(() => {})
    await frames(page)
  }
  const inTheYard = await giveUp()
  await tapOn('.vd-view-btn')
  const offered = await giveUp()
  await tapOn('.vd-give-up')
  const askedOnce = await giveUp()
  // Away and back, and it must ask again.
  await tapOn('.vd-view-btn')
  await tapOn('.vd-view-btn')
  const forgotten = await giveUp()
  check(
    'Give up is offered in the survey and not in the yard, and one tap on it only asks',
    !inTheYard.shown && offered.shown && offered.text === 'Give up' && askedOnce.phase === 'hunting' && askedOnce.text === 'End the round?',
    `in the yard ${inTheYard.shown ? 'shown' : 'hidden'}, "${offered.text}" then "${askedOnce.text}", ${askedOnce.phase}`,
  )
  check('and leaving the survey takes the question back', forgotten.shown && forgotten.text === 'Give up' && forgotten.phase === 'hunting', `"${forgotten.text}"`)
  await tapOn('.vd-give-up')
  await tapOn('.vd-give-up')
  const end = await state(page)
  check(
    'a second tap ends the round, in the survey',
    end.phase === 'over' && end.mode === 'survey' && end.digs === 45 && !(await giveUp()).shown,
    `${end.phase} in the ${end.mode}, ${end.found.filter(Boolean).length} of 3 found`,
  )
  check('with a cache still missed, for the check below', end.found.some((f) => !f))
  let missedGlow = 0
  for (const [, yaw, pitch] of ANGLES) {
    await orbitTo(page, yaw, pitch)
    missedGlow = Math.max(missedGlow, await glowPixels(page))
  }
  // The same glow the buried caches were checked for above, which is what
  // makes their zero mean something: the check can see a glow when there is one.
  check('and the caches missed are shown glowing where they were', missedGlow > 100, `${missedGlow} pixels at the most`)
  const card = await endCard(page)
  check(
    'and the end of the round says which were missed',
    card.shown && card.missed === end.found.filter((f) => !f).length && card.title === 'Round ended',
    `"${card.title}", ${card.missed} listed as missed`,
  )
  const afterEnd = await page.evaluate(() => {
    const g = window.__game
    g.setMode('yard')
    return { dig: g.dig(), mode: g.mode() }
  })
  check('and no more can be dug, nor the yard gone back to', afterEnd.dig === null && afterEnd.mode === 'survey')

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
  const perDig = bonusPerDig(saved?.d.unit)
  await checkEndLayout(page, 'phone')

  // ----------------------------------------------- Space and Enter (#204)

  await countRestarts(page)
  await page.keyboard.press('Space')
  await page.waitForTimeout(150)
  check(
    'Space on the end card deals another round, in the yard',
    (await restarts(page)) === 1 && (await state(page)).phase === 'hunting' && (await state(page)).mode === 'yard',
    `${await restarts(page)} round(s) dealt`,
  )

  // A save from before the hunt, with a best no round can reach in today's
  // unit. If the game read it as a best it would show it, and this round's
  // score would not be new.
  await page.evaluate(
    (key) => localStorage.setItem(key, JSON.stringify({ v: 1, d: { best: 999, finds: 3, unit: 'drills of 3x3' } })),
    SAVE_KEY,
  )
  await deal(page)
  await page.evaluate(() => window.__qaPlay.clear())
  const held = await state(page)

  const cleared = await endCard(page)
  const clearedTally = await page.evaluate(() => window.__game.tally())
  check(
    'finding all three scores their value and a bonus for each dig under forty',
    cleared.title === 'All three found' &&
      cleared.found === 3 &&
      perDig > 0 &&
      clearedTally.bonus === perDig * (40 - held.digs) &&
      held.digs < 40 &&
      cleared.bonus === `+${clearedTally.bonus}` &&
      cleared.score?.value === String(clearedTally.total),
    `"${cleared.title}" in ${held.digs} digs at ${perDig} each, bonus ${cleared.bonus}, score ${cleared.score?.value}`,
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
    await page.evaluate(() => window.__qaPlay.quit())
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
  await page.evaluate(() => window.__qaPlay.quit())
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
  const facts = await page.evaluate(() => ({ caches: window.__game.caches() }))
  const wanted = [
    ...facts.caches.map((c) => `${c.name.toLowerCase()} worth ${c.value}`),
    'as much as you like',
    'in under 40 digs',
    'Give up',
    'its hole takes the colour',
    'red 1–2',
    'orange 3–4',
    'blue 5–6',
    'nothing within 6',
    'stays at the top',
    'soil',
    'granite',
    'bedrock',
    `each one under adds ${perDig}`,
    'left thumb walks',
    'Dig digs',
    'click to look',
    'Esc lets go',
    'WASD',
    'Space jumps',
    'F digs',
    'V shows the plot',
  ]
  const missing = wanted.filter((w) => !help.text.toLowerCase().includes(w.toLowerCase()))
  check(
    'and it explains the caches, the digs, the readings, the rock, the score and every control',
    missing.length === 0,
    missing.length ? `missing: ${missing.join('; ')}` : `${wanted.length} things named`,
  )
  check('and it fits a phone without scrolling', !help.scrolls)

  // Nothing is played behind it. Its own button has the focus, and takes
  // Space for itself; the arrows, WASD and F reach the game's handler, which
  // must leave them alone.
  const shut = await state(page)
  await page.keyboard.down('ArrowLeft')
  await page.keyboard.down('KeyW')
  await page.waitForTimeout(400)
  await page.keyboard.up('KeyW')
  await page.keyboard.up('ArrowLeft')
  await page.keyboard.press('KeyF')
  await noDig(page)
  const behind = await state(page)
  check(
    'and nothing is walked, turned or dug behind it',
    (await helpState(page)).open &&
      Math.abs(behind.digger.yaw - shut.digger.yaw) < 1e-9 &&
      Math.hypot(behind.digger.x - shut.digger.x, behind.digger.z - shut.digger.z) < 1e-6 &&
      behind.digs === shut.digs,
    `yaw ${shut.digger.yaw.toFixed(3)} -> ${behind.digger.yaw.toFixed(3)}, ${behind.digs} digs`,
  )
  const jumpRise = highest(page, 600)
  await page.keyboard.press('Space')
  const risen = await jumpRise
  help = await helpState(page)
  const afterSpace = await state(page)
  check(
    'Space on its Got it closes it, jumps and digs nothing, and lets go of the focus',
    !help.open && afterSpace.digs === shut.digs && help.focus === null && risen < shut.digger.y + 0.05,
    `${help.open ? 'open' : 'closed'}, ${shut.digs} -> ${afterSpace.digs} digs, feet up to ${risen.toFixed(2)}, focus on ${help.focus}`,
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
  await noDig(page)
  check(
    'a tap beside the card closes it, and digs nothing',
    !(await helpState(page)).open && (await state(page)).digs === beforeOut.digs,
    `${beforeOut.digs} -> ${(await state(page)).digs} digs`,
  )

  // ------------------------------------------------- the layout

  await deal(page)
  await checkHandsLayout(page, 'phone', true)
  await checkFraming(page, 'phone', true)

  // Every frame this run spent in the yard, from the first, the deep shaft's
  // control aside: the shafts dug for the caches and the round played out.
  const watched = await cameraWatch(page)
  check(
    'and in every frame played in the yard since the control, the camera was out of the soil',
    watched.frames > 100 && watched.soil === 0,
    `${watched.soil} of ${watched.frames} frames${watched.worst ? `, first at ${JSON.stringify(watched.worst)}` : ''}`,
  )

  // ------------------------------------------------------------- the sound

  await checkSound({
    page,
    check,
    selector: '.vd-sound-btn',
    play: async () => {
      await page.evaluate(() => window.__sound.effect())
      await page.waitForTimeout(350)
    },
  })

  await page.waitForTimeout(350)
  await resetAudio(page)
  await page.waitForTimeout(950)
  const music = await audioPeak(page)
  check(
    'subterranean ambient music is audible on its own',
    !music.missing && music.peak >= AUDIBLE,
    `peak ${music.peak?.toFixed(4)} against floor ${AUDIBLE}`,
  )
  await page.evaluate(() => window.__sound.silence())
  await page.waitForTimeout(MUTE_SETTLE_MS)
  await resetAudio(page)
  await page.waitForTimeout(450)
  const silenced = await audioPeak(page)
  check(
    'silencing the music leaves the room quiet',
    silenced.peak < AUDIBLE,
    `peak ${silenced.peak?.toExponential(2)} against floor ${AUDIBLE}`,
  )
  await resetAudio(page)
  await page.evaluate(() => window.__sound.effect())
  await page.waitForTimeout(300)
  const effectOnly = await audioPeak(page)
  check(
    'and detector effects remain audible on their own',
    effectOnly.peak >= AUDIBLE,
    `peak ${effectOnly.peak?.toFixed(4)} against floor ${AUDIBLE}`,
  )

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

// The end card stands at the right of a wide screen, and the plot moves over
// for it.
async function shapes() {
  const wide = await layoutAt({ width: 1280, height: 800 }, 'desktop', ['foot'])
  const flat = await layoutAt({ width: 844, height: 390 }, 'phone on its side', ['foot', 'unframed'])
  return wide && flat
}

// ------------------------------------------------------------- a mouse and keys

/**
 * A desktop with a mouse and no touch: pointer lock (#213, #215) after
 * Anomaly Room's (#185), and the keyboard. This headless browser grants the
 * lock, so the checks click under a real one.
 */
async function desktop() {
  console.log('\n### voxel-digger, mouse look and the keyboard ###\n')
  const log = []
  const browser = await chromium.launch(browserLaunchOptions())
  const open = async (init) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
    if (init) await context.addInitScript(init)
    const page = await context.newPage()
    page.on('pageerror', (e) => log.push({ kind: 'pageerror', text: e.message }))
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) log.push({ kind: 'console.error', text: m.text() })
    })
    // The game publishes window.__game only when asked (#98), as launchTouch does.
    const u = new URL(gameUrl('voxel-digger'))
    u.searchParams.set('qa', '1')
    await page.goto(u.toString())
    await page.waitForSelector('#stage > canvas')
    await page.waitForTimeout(1000)
    await page.evaluate((key) => localStorage.removeItem(key), SAVE_KEY)
    await countRestarts(page)
    await deal(page)
    return page
  }
  const locked = (page) => page.evaluate(() => document.pointerLockElement?.tagName ?? null)
  const page = await open()
  const world = await page.evaluate(() => window.__game.world())
  const LAWN = world.height - 0.5

  const hints = await page.evaluate(() => ({
    look: !document.querySelector('.vd-look-hint').hidden,
    hands: !document.querySelector('.vd-hands').closest('[hidden]') && !document.querySelector('.vd-hands').hidden,
  }))
  check('with a mouse, the yard says a click looks round, and shows no stick, Jump or Dig', hints.look && !hints.hands)

  // The click that takes the lock digs nothing, even with a face marked
  // under the cursor. It is held until the lock comes, as a hand holds it: a
  // press let go at once is over before the lock, and passed with the guard
  // taken out.
  const c0 = await state(page)
  await page.mouse.move(640, 400)
  await page.mouse.down()
  await page.waitForFunction(() => document.pointerLockElement, null, { timeout: 4000 }).catch(() => {})
  await page.mouse.up()
  await noDig(page)
  const c1 = await state(page)
  check(
    'a click on the yard takes the pointer, and digs nothing',
    (await locked(page)) === 'CANVAS' && c1.digs === c0.digs && !c1.digging,
    `locked ${await locked(page)}, ${c0.digs} -> ${c1.digs} digs`,
  )
  check('and the look hint goes', await page.evaluate(() => document.querySelector('.vd-look-hint').hidden))

  // The mouse turns the camera the way it moves: right turns right, so what
  // was ahead goes left; forward looks up.
  const turnCell = await aheadCell(page)
  const p0 = await screenOf(page, turnCell)
  const y0 = await state(page)
  await page.mouse.move(720, 400, { steps: 4 })
  await page.waitForTimeout(400)
  const p1 = await screenOf(page, turnCell)
  const y1 = await state(page)
  check(
    'moving the mouse right turns the digger right, and what was ahead goes left on the screen',
    Math.abs(y1.digger.yaw - y0.digger.yaw) > 0.1 && p1.nx < p0.nx - 0.03,
    `yaw ${y0.digger.yaw.toFixed(2)} -> ${y1.digger.yaw.toFixed(2)}, x ${p0.nx.toFixed(2)} -> ${p1.nx.toFixed(2)}`,
  )
  await page.mouse.move(720, 340, { steps: 4 })
  await page.waitForTimeout(150)
  const y2 = await state(page)
  check('and moving it forward looks up', y2.digger.pitch > y1.digger.pitch + 0.05, `pitch ${y1.digger.pitch.toFixed(2)} -> ${y2.digger.pitch.toFixed(2)}`)
  check('and turning spends nothing', y2.digs === c0.digs)

  // One click digs the face marked, and only it. A click where the mouse
  // already is: moving it first is a movement under the lock. The digger
  // stands where the place the cursor froze at, the middle of the screen, is
  // over another cube the spade reaches: over the marked one, a dig at the
  // cursor passed for a dig at the mark.
  await page.evaluate((LAWN) => window.__game.setDigger({ x: 9, y: LAWN, z: 9, yaw: 0.8, pitch: -1.2 }), LAWN)
  await frames(page)
  const [marked, frozen] = await page.evaluate(() => [window.__game.aim(), window.__game.probe(0.5, 0.5)])
  const k0 = await state(page)
  await page.mouse.down()
  await page.mouse.up()
  await dug(page, k0.digs)
  const k1 = await state(page)
  const lastDug = await page.evaluate(() => window.__game.dugCells().at(-1))
  check(
    'one click under the lock digs exactly the face marked, and not where the cursor froze',
    !!marked?.inReach && !!frozen?.inReach && frozen.cell !== marked.cell && k1.digs === k0.digs + 1 && k1.dug === k0.dug + 1 && lastDug === marked.cell,
    `${marked?.cell} marked, ${frozen?.cell} under the cursor, ${lastDug} dug, ${k0.digs} -> ${k1.digs} digs`,
  )

  // H, V and the round's end each let the pointer go.
  await page.keyboard.press('KeyH')
  await page.waitForTimeout(200)
  const helpLet = await locked(page)
  const helpOpen = (await helpState(page)).open
  await page.keyboard.press('Escape')
  await page.waitForTimeout(150)
  check('H opens How to play and lets the pointer go', helpOpen && helpLet === null, `locked ${helpLet}`)
  const h0 = await state(page)
  await page.mouse.click(640, 400)
  await page.waitForTimeout(250)
  check(
    'a click takes it again, and digs nothing',
    (await locked(page)) === 'CANVAS' && (await state(page)).digs === h0.digs,
    `locked ${await locked(page)}`,
  )
  await page.keyboard.press('KeyV')
  await page.waitForTimeout(200)
  check('V goes to the survey and lets the pointer go', (await state(page)).mode === 'survey' && (await locked(page)) === null, `locked ${await locked(page)}`)
  const s0 = await state(page)
  await page.mouse.move(640, 400)
  await page.mouse.down()
  await page.mouse.move(700, 400, { steps: 4 })
  await page.mouse.up()
  await page.waitForTimeout(150)
  const s1 = await state(page)
  check(
    'in the survey a press takes no lock, and a drag turns the plot',
    (await locked(page)) === null && Math.abs(s1.view.yaw - s0.view.yaw) > 0.2 && s1.digs === s0.digs,
    `yaw ${s0.view.yaw.toFixed(2)} -> ${s1.view.yaw.toFixed(2)}`,
  )
  const z0 = (await state(page)).view.distance
  await page.mouse.wheel(0, -300)
  await page.waitForTimeout(150)
  check('and the wheel zooms it', (await state(page)).view.distance < z0 - 0.5, `${z0.toFixed(1)} -> ${(await state(page)).view.distance.toFixed(1)}`)
  await page.keyboard.press('KeyV')
  await page.waitForTimeout(150)
  await page.mouse.click(640, 400)
  await page.waitForTimeout(250)
  // The last dig, by a click under the lock: the round ends, in the survey,
  // and the pointer is let go for the card.
  const overLast = await page.evaluate(() => window.__qaPlay.last())
  const e0 = await state(page)
  const lockedForLast = await locked(page)
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForFunction(() => window.__game.phase() === 'over', null, { timeout: 4000 }).catch(() => {})
  await page.waitForTimeout(200)
  const e1 = await state(page)
  check(
    "a click on the round's last dig ends it, in the survey, and lets the pointer go",
    lockedForLast === 'CANVAS' && overLast && e0.phase === 'hunting' && e1.digs === e0.digs + 1 && e1.phase === 'over' && e1.mode === 'survey' && (await locked(page)) === null,
    `locked ${lockedForLast} -> ${await locked(page)}, ${e1.phase} in the ${e1.mode}`,
  )
  const e2 = await state(page)
  await page.mouse.click(640, 400)
  await page.waitForTimeout(250)
  check('and a click on the card\'s plot takes no lock and deals nothing', (await locked(page)) === null && (await restarts(page)) === 0 && (await state(page)).phase === e2.phase)

  // ------------------------------------------------- the keyboard

  await deal(page)
  await page.evaluate((LAWN) => window.__game.setDigger({ x: 6, y: LAWN, z: 9, yaw: 0, pitch: -0.95 }), LAWN)
  await page.waitForTimeout(300)
  const w0 = await page.evaluate(() => ({ d: window.__game.digger(), c: window.__game.camera() }))
  await page.keyboard.down('KeyW')
  await page.waitForTimeout(500)
  await page.keyboard.up('KeyW')
  await page.waitForTimeout(150)
  const w1 = await page.evaluate(() => window.__game.digger())
  const away = [w0.d.x - w0.c.x, w0.d.z - w0.c.z]
  const len = Math.hypot(...away)
  const along = ((w1.x - w0.d.x) * away[0] + (w1.z - w0.d.z) * away[1]) / len
  check('W walks the digger the way it faces', along > 0.5, `${along.toFixed(2)} ahead`)
  const d0 = await page.evaluate(() => window.__game.digger())
  await page.keyboard.down('KeyD')
  await page.waitForTimeout(400)
  await page.keyboard.up('KeyD')
  await page.waitForTimeout(150)
  const d1 = await page.evaluate(() => window.__game.digger())
  const toRight = ((d1.x - d0.x) * -away[1] + (d1.z - d0.z) * away[0]) / len
  check('and D steps it to the right', toRight > 0.3, `${toRight.toFixed(2)} to the right`)

  await page.evaluate((LAWN) => window.__game.setDigger({ x: 6, y: LAWN, z: 9, yaw: 0, pitch: -0.95 }), LAWN)
  await page.waitForTimeout(400)
  const keyCell = await aheadCell(page)
  const q0 = await screenOf(page, keyCell)
  const r0 = await state(page)
  await page.keyboard.down('ArrowRight')
  await page.waitForTimeout(300)
  await page.keyboard.up('ArrowRight')
  await page.waitForTimeout(400)
  const q1 = await screenOf(page, keyCell)
  const r1 = await state(page)
  check(
    'the right arrow turns the digger right, and what was ahead goes left on the screen',
    Math.abs(r1.digger.yaw - r0.digger.yaw) > 0.2 && q1.nx < q0.nx - 0.05,
    `yaw ${r0.digger.yaw.toFixed(2)} -> ${r1.digger.yaw.toFixed(2)}, x ${q0.nx.toFixed(2)} -> ${q1.nx.toFixed(2)}`,
  )
  await page.keyboard.down('ArrowUp')
  await page.waitForTimeout(200)
  await page.keyboard.up('ArrowUp')
  const r2 = await state(page)
  check('and the up arrow looks up', r2.digger.pitch > r1.digger.pitch + 0.1, `pitch ${r1.digger.pitch.toFixed(2)} -> ${r2.digger.pitch.toFixed(2)}`)

  await page.evaluate((LAWN) => window.__game.setDigger({ x: 10, y: LAWN, z: 10, yaw: 0.35, pitch: -0.95 }), LAWN)
  await page.waitForTimeout(300)
  const rising = highest(page, 1000)
  await page.keyboard.down('Space')
  await page.waitForTimeout(120)
  await page.keyboard.up('Space')
  const top = await rising
  check('Space jumps', top > LAWN + 0.4, `feet up to ${top.toFixed(2)}`)
  await page.waitForFunction(() => window.__game.digger().grounded, null, { timeout: 3000 }).catch(() => {})

  // F digs the face marked; held, it digs once, not once a repeat. The
  // repeats that matter come after the dig, with another face in reach: during
  // it nothing can dig, and repeats sent only then passed with the guard gone.
  await page.evaluate((LAWN) => window.__game.setDigger({ x: 9, y: LAWN, z: 9, yaw: 0.35, pitch: -1.4 }), LAWN)
  await frames(page)
  const fAim = await page.evaluate(() => window.__game.aim())
  const f0 = await state(page)
  await page.keyboard.down('KeyF')
  await page.keyboard.down('KeyF')
  await dug(page, f0.digs)
  await frames(page)
  const fNext = await page.evaluate(() => window.__game.aim())
  await page.keyboard.down('KeyF')
  await page.keyboard.down('KeyF')
  await noDig(page)
  await page.keyboard.up('KeyF')
  const f1 = await state(page)
  const fDug = await page.evaluate(() => window.__game.dugCells().at(-1))
  check(
    'F digs the face marked, and held it digs once',
    !!fNext?.inReach && f1.digs === f0.digs + 1 && fDug === fAim?.cell,
    `${f0.digs} -> ${f1.digs} digs, ${fDug} dug where ${fAim?.cell} was marked, ${fNext?.cell} in reach after it`,
  )

  // A whole round on the keys to its end card: F digs straight down over each
  // cache in turn, and the dig that finds the last is Enter, held through to
  // the card, whose repeats must not deal past it.
  await deal(page)
  await countRestarts(page)
  let keyDigs = 0
  let heldDealt = null
  for (let i = 0; i < 80; i++) {
    const was = await state(page)
    if (was.phase !== 'hunting') break
    if (!(await page.evaluate(() => [0, 1, 2].some((i) => window.__qaPlay.toward(i))))) break
    if (await page.evaluate(() => window.__qaPlay.endsIt())) {
      await page.keyboard.down('Enter')
      await page.waitForFunction(() => window.__game.phase() === 'over', null, { timeout: 4000 }).catch(() => {})
      await page.keyboard.down('Enter')
      await page.keyboard.down('Enter')
      await page.waitForTimeout(150)
      heldDealt = await restarts(page)
      await page.keyboard.up('Enter')
    } else {
      await page.keyboard.press('KeyF')
      await page.waitForFunction(() => window.__game.digging(), null, { timeout: 2000 }).catch(() => {})
      await page.evaluate(() => window.__game.finishDig())
    }
    if ((await state(page)).digs > was.digs) keyDigs++
  }
  const kEnd = await state(page)
  const kCard = await endCard(page)
  check(
    'a round played on the keys alone reaches the end card',
    kEnd.phase === 'over' && kCard.shown && kCard.title === 'All three found' && keyDigs === kEnd.digs,
    `${kEnd.phase}, ${keyDigs} digs by key, "${kCard.title}"`,
  )
  check(
    'and Enter held through its last dig does not deal past the card',
    heldDealt === 0 && (await state(page)).phase === 'over',
    `${heldDealt} round(s) dealt while it was held`,
  )
  await page.keyboard.press('Enter')
  await page.waitForTimeout(150)
  check(
    'Enter then deals the next round, in the yard',
    (await restarts(page)) === 1 && (await state(page)).phase === 'hunting' && (await state(page)).mode === 'yard',
    `${await restarts(page)} round(s) dealt`,
  )
  await page.evaluate((key) => localStorage.removeItem(key), SAVE_KEY)
  await page.context().close()

  // ------------------------------------------------- a refused lock

  // A browser that says no: the press that asked turns the camera as a drag,
  // and from then a click digs the face under the cursor.
  const refused = await open(() => {
    Element.prototype.requestPointerLock = function () {
      setTimeout(() => document.dispatchEvent(new Event('pointerlockerror')))
      return Promise.reject(new DOMException('The lock was refused.', 'NotAllowedError'))
    }
  })
  await refused.evaluate((LAWN) => window.__game.setDigger({ x: 6, y: LAWN, z: 9, yaw: 0, pitch: -0.95 }), LAWN)
  await refused.waitForTimeout(400)
  const g0 = await state(refused)
  await refused.mouse.move(640, 400)
  await refused.mouse.down()
  await refused.mouse.move(700, 400, { steps: 4 })
  await refused.mouse.up()
  await refused.waitForTimeout(300)
  const g1 = await state(refused)
  check(
    'with the lock refused, a drag turns the digger and digs nothing',
    (await locked(refused)) === null && Math.abs(g1.digger.yaw - g0.digger.yaw) > 0.1 && g1.digs === g0.digs,
    `yaw ${g0.digger.yaw.toFixed(2)} -> ${g1.digger.yaw.toFixed(2)}, ${g1.digs} digs`,
  )
  await refused.evaluate((LAWN) => window.__game.setDigger({ x: 9, y: LAWN, z: 9, yaw: 0.35, pitch: -0.95 }), LAWN)
  await refused.waitForTimeout(400)
  const under = await aimPoint(refused)
  const g2 = await state(refused)
  await refused.mouse.click(under.x, under.y)
  await dug(refused, g2.digs)
  const g3 = await state(refused)
  const refusedDug = await refused.evaluate(() => window.__game.dugCells().at(-1))
  check(
    'and a click digs the face under the cursor',
    g3.digs === g2.digs + 1 && refusedDug === under.cell,
    `${under.cell} under the cursor, ${refusedDug} dug`,
  )
  await refused.evaluate((key) => localStorage.removeItem(key), SAVE_KEY)

  await browser.close()
  return finish(log)
}

// One part by its name, for running them side by side; all of them without.
const PARTS = { phone, shapes, desktop }
const named = process.env.QA_PART
if (named && !PARTS[named]) throw new Error(`no part called ${named}`)
const results = []
for (const part of named ? [PARTS[named]] : Object.values(PARTS)) results.push(await part())
process.exit(results.every(Boolean) ? 0 : 1)
