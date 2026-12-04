// How Tube Runner wants to be photographed (#124, #120, #189).
//
// The card is the jump: the runner in the air over the first hurdle, the lane
// dashes running under them and the road receding into the fog. The pose runs
// to the hurdle on the game's own clock — this renderer clamps long frames, so
// a wall-clock wait reaches a different distance in a different container —
// and takes off 2.2 units before it, inside the clearance window at every
// speed from 7 to 14.
export const viewport = { width: 900, height: 690 }

export async function pose(page) {
  await page.evaluate(async () => {
    const g = window.__game
    g.press()
    // The same take-off lead the touch suite uses. The first hurdle is at 16;
    // the window at 7 u/s opens 2.47 u before it and closes 0.8 before.
    const takeoff = 16 - 2.2
    const deadline = g.clock() + 20
    while (g.screen() === 'run' && g.distance() < takeoff && g.clock() < deadline) {
      await new Promise((r) => requestAnimationFrame(r))
    }
    g.jump()
    // 0.12 s up: the runner is 0.6 u off the deck and the hurdle is still a
    // unit in front of them, so the card shows what is being jumped. At the
    // 0.23 s apex the bar is under the body and the camera looks past it.
    const started = g.clock()
    while (g.clock() - started < 0.12 && g.screen() === 'run') {
      await new Promise((r) => requestAnimationFrame(r))
    }
    // Freeze the frame. The tool returns from `pose` and only then
    // screenshots, which is several frames of game time later; a 0.467 s
    // jump can be over by then, and the first capture of this pose caught the
    // runner landed with the hurdle behind them. Replacing rAF lets the frame
    // already queued render, then stops the loop. The screenshot composites
    // what is left on the screen.
    window.requestAnimationFrame = () => 0
  })
}
