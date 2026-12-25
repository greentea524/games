// How long Deep Signal takes to draw a frame, from the survey and from the
// yard (#206, #212, #215, #216).
//
//   QA_URL=http://localhost:5173/games/ node voxel-digger/frames.mjs
//
// #215 put the camera behind the digger, over the plot, where #212's miner
// had an eye inside the block. This plays seed 7 with the gem's shaft and a
// pit two cubes wide and three deep dug, and times eleven views of it: the
// survey, the yard as the round opens, across the plot from its far edge,
// from the lawn beside it, and from the bottom of the pit, looking down and
// looking out. Each is somewhere the digger can stand. The last four are the
// same places through the digger's own eyes.
//
// Each is timed twice, in two ways, at phone size and on a desktop, with the
// GPU and on SwiftShader, which is what a container with no GPU draws with.
//
//   draw    one frame drawn and waited for: the render, then a read of one
//           pixel, which does not return until the GPU has finished. The
//           cost of the frame, whatever the refresh rate.
//   gap     the time between the game's frames with nothing waiting on them:
//           what a player gets, capped by the refresh rate.
//
// Medians and the 90th percentile of 60 frames, after 20 to settle.
import { chromium } from 'playwright-core'
import { browserLaunchOptions, startDevServer } from '../qa/harness.mjs'

const RENDERERS = [
  ['gpu', []],
  // Chrome falls back to SwiftShader for WebGL only when told it may.
  ['swiftshader', ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']],
]
const SCREENS = [
  ['phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }],
  ['desktop', { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }],
]
/** Where the digger stands, in the plot's cells; the lawn's top is 6.5 up. */
const VIEWS = [
  ['survey', null],
  ['as it opens', { x: 6, y: 6.5, z: 6, yaw: 0.35, pitch: -0.95 }],
  ['across the plot', { x: 6, y: 6.5, z: 12.4, yaw: 0, pitch: -0.45 }],
  ['from the lawn', { x: -2.5, y: 6.5, z: 6, yaw: -Math.PI / 2, pitch: -0.5 }],
  ['down the shaft', { x: 6.2, y: 6.5, z: 5, yaw: -Math.PI / 2, pitch: -1.3 }],
  ['in the pit, down', { x: 3.5, y: 3.5, z: 9.5, yaw: 0.35, pitch: -1.2 }],
  ['in the pit, out', { x: 3.5, y: 3.5, z: 9.5, yaw: 0, pitch: 0.2 }],
  ['eyes, as it opens', { x: 6, y: 6.5, z: 6, yaw: 0.35, pitch: -0.95 }, true],
  ['eyes, across', { x: 6, y: 6.5, z: 12.4, yaw: 0, pitch: -0.3 }, true],
  ['eyes, pit, down', { x: 3.5, y: 3.5, z: 9.5, yaw: 0.35, pitch: -1.2 }, true],
  ['eyes, pit, out', { x: 3.5, y: 3.5, z: 9.5, yaw: 0, pitch: 0.6 }, true],
]

/** Seed 7, with the gem's shaft and a pit two wide and three deep dug from the lawn. */
const STAGE = () => {
  const g = window.__game
  g.restart(7)
  const { size: N, height: H } = g.world()
  const K = (x, y, z) => (x * H + y) * N + z
  const topOf = (x, z) => {
    const dug = new Set(g.dugCells())
    for (let y = H - 1; y >= 0; y--) if (!dug.has(K(x, y, z))) return y
    return -1
  }
  const down = (x, z) => {
    const y = topOf(x, z)
    g.setDigger({ x, y: y + 0.5, z, yaw: 0, pitch: -1.4 })
    const a = g.aim()
    if (!a || a.cell !== K(x, y, z) || !g.dig()) throw new Error(`cannot dig ${x},${y},${z}`)
    g.finishDig()
  }
  for (let i = 0; i < 3; i++) down(7, 5)
  for (let i = 0; i < 3; i++) for (const [x, z] of [[3, 9], [4, 9], [3, 10], [4, 10]]) down(x, z)
}

async function time(page, pose, eyes) {
  return page.evaluate(async ([pose, eyes]) => {
    const g = window.__game
    g.setEyes(eyes)
    if (pose) {
      g.setMode('yard')
      g.setDigger(pose)
    } else {
      g.setMode('survey')
    }
    const gl = g.stage.renderer.getContext()
    const frame = () => new Promise((r) => requestAnimationFrame(r))
    for (let i = 0; i < 20; i++) await frame()

    const gaps = []
    let last = performance.now()
    for (let i = 0; i < 60; i++) {
      await frame()
      const now = performance.now()
      gaps.push(now - last)
      last = now
    }

    const draws = []
    const pixel = new Uint8Array(4)
    const render = g.stage.render
    g.stage.render = (scene, camera) => {
      const t0 = performance.now()
      render(scene, camera)
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
      draws.push(performance.now() - t0)
    }
    while (draws.length < 60) await frame()
    g.stage.render = render

    const stat = (xs) => {
      const s = [...xs].sort((a, b) => a - b)
      return { median: s[Math.floor(s.length / 2)], p90: s[Math.floor(s.length * 0.9)] }
    }
    return { draw: stat(draws), gap: stat(gaps), buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight] }
  }, [pose, eyes])
}

const server = await startDevServer()
const ms = (n) => n.toFixed(1).padStart(6)
try {
  for (const [renderer, args] of RENDERERS) {
    const browser = await chromium.launch({ ...browserLaunchOptions(), args })
    for (const [screen, options] of SCREENS) {
      const page = await (await browser.newContext(options)).newPage()
      await page.goto(`${server.url}voxel-digger/?qa=1`)
      await page.waitForSelector('#stage > canvas')
      await page.waitForTimeout(800)
      const gpu = await page.evaluate(() => {
        const gl = window.__game.stage.renderer.getContext()
        const info = gl.getExtension('WEBGL_debug_renderer_info')
        return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
      })
      await page.evaluate(STAGE)
      console.log(`\n${renderer}, ${screen}: ${gpu}`)
      console.log('                       draw ms (median  p90)   gap ms (median  p90)')
      for (const [name, pose, eyes = false] of VIEWS) {
        const t = await time(page, pose, eyes)
        console.log(
          `  ${name.padEnd(18)}  ${ms(t.draw.median)} ${ms(t.draw.p90)}          ${ms(t.gap.median)} ${ms(t.gap.p90)}` +
            (name === 'survey' ? `   buffer ${t.buffer.join('x')}` : ''),
        )
      }
      await page.close()
    }
    await browser.close()
  }
} finally {
  server.stop()
}
