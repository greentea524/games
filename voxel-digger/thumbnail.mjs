// How Deep Signal wants to be photographed (#124, #205).
//
// A round part played, because an untouched block is a brown cube and says
// nothing about the game. Four readings, one in each band (a red 2, an amber
// 4 and 3, a blue 5), and the chest found by the drill after them, glowing in
// its hole: that is the game in one picture. The fifth drill's reading, a
// dash, stands in the chest's hole, since the reading is about the caches
// still buried.
//
// The drills are driven through `dig` at the points where the game draws
// each face, after `probe` says nothing is in front of it, so the shot is a
// state a player can reach. Then the block is turned a little toward the side
// the chest was found from, so the dash does not cover it.
export const viewport = { width: 900, height: 690 }

/** One deal, always: a card that changes every time it is retaken cannot be reviewed (#153). */
const SEED = 7

export async function pose(page) {
  await page.evaluate(async (seed) => {
    const g = window.__game
    g.restart(seed)
    const look = (yaw, pitch) => {
      const v = g.view()
      g.orbit(yaw - v.yaw, pitch - v.pitch)
    }
    const SIZE = 13
    const key = (x, y, z) => (x * SIZE + y) * SIZE + z
    // Drills into a cube's face where the game draws it, if nothing is in
    // front of it. A drill that cannot be made throws: a card posed on a
    // round that has changed would show something else, silently.
    const drill = (cell, axis) => {
      const p = g.pointOf(cell, axis, -1)
      const hit = g.probe(p.nx, p.ny)
      if (hit?.cell !== cell || hit.axis !== axis || !g.dig(p.nx, p.ny)) {
        throw new Error(`the pose cannot drill cell ${cell} on axis ${axis}: seed ${seed} has changed`)
      }
    }
    look(0.7, 0.62)
    drill(key(SIZE - 1, 6, 5), 0) // the right face, toward the gem: 2
    drill(key(4, SIZE - 1, 6), 1) // the top, between the chest and the gem: 5
    drill(key(7, SIZE - 1, 5), 1) // the top, over the gem: 3
    drill(key(3, 8, SIZE - 1), 2) // the front, toward the chest: 4
    drill(key(4, 5, SIZE - 1), 2) // the front, onto the chest
    if (!g.found()[1]) throw new Error(`the pose did not find the chest: seed ${seed} has changed`)
    look(0.45, 0.55)
    g.zoom(0.8)
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  }, SEED)
}
