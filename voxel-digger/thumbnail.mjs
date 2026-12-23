// How Deep Signal wants to be photographed (#124, #205, #215, #216).
//
// The yard, part played: the digger on the lawn beside its holes, each in its
// reading's colour. A blue hole read 6. Beside it, an orange 4 runs into the
// gem's shaft, whose top is the orange 3 and whose lower wall the red 2. The
// gem was found at the bottom, and glows gold through the granite in front
// of it. No number is up: in the yard a reading's number stands only for a
// moment, so the pose waits for the last one to go.
//
// Each dig is made through `dig` with the digger standing over its column,
// after `aim` says the spade reaches that cube, so the shot is a state a
// player can reach. A dig that cannot be made, or that reads otherwise,
// throws: a card posed on a round that has changed would show something else,
// silently.
export const viewport = { width: 900, height: 690 }

/** One deal, always: a card that changes every time it is retaken cannot be reviewed (#153). */
const SEED = 7

export async function pose(page) {
  await page.evaluate((seed) => {
    const g = window.__game
    g.restart(seed)
    const { size: N, height: H } = g.world()
    const key = (x, y, z) => (x * H + y) * N + z
    const topOf = (x, z) => {
      const dug = new Set(g.dugCells())
      for (let y = H - 1; y >= 0; y--) if (!dug.has(key(x, y, z))) return y
      return -1
    }
    const down = (x, z) => {
      const y = topOf(x, z)
      g.setDigger({ x, y: y + 0.5, z, yaw: 0, pitch: -1.4 })
      const a = g.aim()
      if (!a || a.cell !== key(x, y, z) || !a.inReach || !g.dig()) {
        throw new Error(`the pose cannot dig ${x},${y},${z}: seed ${seed} has changed`)
      }
      g.finishDig()
      const value = g.readings().at(-1).value
      return value === null ? '-' : String(value)
    }
    // The blue, the orange beside the shaft, and the shaft to the gem.
    const read = [down(9, 4), down(8, 5), down(7, 5), down(7, 5), down(7, 5)].join(' ')
    if (read !== '6 4 3 2 -' || !g.found()[2]) {
      throw new Error(`the pose read ${read} and did not find the gem: seed ${seed} has changed`)
    }
    // Back from the holes and looking up a little, so the shed, the fence
    // and the tree are in the picture behind them.
    g.setDigger({ x: 6.7, y: H - 0.5, z: 8.6, yaw: 0.12, pitch: -0.52 })
  }, SEED)
  // The last number goes after its moment; then the camera has settled.
  await page.waitForFunction(
    () => [...document.querySelectorAll('.vd-marker')].every((el) => getComputedStyle(el).visibility === 'hidden'),
    null,
    { timeout: 30_000 },
  )
  await page.waitForTimeout(800)
}
