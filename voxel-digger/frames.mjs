// How long Deep Signal takes to draw a frame, from outside the block and from
// inside it (#206), and from the cavern round it (#212).
//
//   QA_URL=http://localhost:5173/games/ node voxel-digger/frames.mjs
//
// The descend view puts the camera inside the block, which no view did
// before, and #206 asked for it to be measured before anything is built on
// it. This plays the touch suite's round, seed 7 with a shaft and a tunnel
// drilled, and times six views of it: the survey as the game opens, and an
// eye looking into the tunnel, out of it, and down the shaft from its rim,
// clinging to the cavern's wall across from the block, and standing on the
// ground under it looking up. Each eye is somewhere the miner can be.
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
const VIEWS = [
  ['survey', null],
  ['into the tunnel', { x: 7, y: 10, z: 11.5, yaw: 0, pitch: 0 }],
  ['out of the tunnel', { x: 7, y: 10, z: 10, yaw: Math.PI, pitch: 0 }],
  ['down the shaft', { x: 5, y: 14, z: 5, yaw: Math.PI / 2, pitch: -1 }],
  ['from the cavern', { x: 7, y: 5, z: 14.2, yaw: 0, pitch: 0 }],
  ['under the block', { x: 6, y: -1, z: 9, yaw: 0, pitch: 0.5 }],
]

/** The touch suite's round: a shaft from the top and a tunnel into the +z face. */
const STAGE = () => {
  const g = window.__game
  g.restart(7)
  const K = (x, y, z) => (x * 13 + y) * 13 + z
  const look = (yaw, pitch) => {
    const v = g.view()
    g.orbit(yaw - v.yaw, pitch - v.pitch)
  }
  const drill = (cell, axis, dir) => {
    const p = g.pointOf(cell, axis, dir)
    if (!g.dig(p.nx, p.ny)) throw new Error(`cannot drill ${cell}`)
  }
  look(0.7, 0.62)
  drill(K(3, 12, 5), 1, -1)
  look(0, 0)
  let next = K(7, 10, 12)
  for (let i = 0; i < 3; i++) {
    drill(next, 2, -1)
    next = g.readings().at(-1).at - 1
  }
  look(0.7, 0.62)
}

async function time(page, pose) {
  return page.evaluate(async (pose) => {
    const g = window.__game
    g.setHead(pose)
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
  }, pose)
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
      for (const [name, pose] of VIEWS) {
        const t = await time(page, pose)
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
