// How Voxel Digger wants to be photographed (#124).
//
// Part-dug, because an untouched block is a brown cube and says nothing about
// the game. The drills are driven through `dig` at real screen points rather
// than by reaching into the grid, so the shot is a state a player can reach:
// drills down from the top and in from the side (#152), with their readings
// standing in the holes.
//
// The hub card is retaken for the hunt in #205; this keeps the pose working
// until then.
export const viewport = { width: 900, height: 690 }

/** One deal, always: a card that changes every time it is retaken cannot be reviewed. */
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
    const MID = 6
    const key = (x, y, z) => (x * SIZE + y) * SIZE + z
    // Taps a cube's face where the game draws it, if nothing is in front.
    const tapCube = (cell, axis) => {
      const p = g.pointOf(cell, axis, -1)
      return g.probe(p.nx, p.ny)?.cell === cell ? g.dig(p.nx, p.ny) : null
    }
    // Straight down twice, then square on to one side: a drill goes in
    // through the face that is tapped.
    look(0, 1.42)
    tapCube(key(MID, SIZE - 1, MID), 1)
    tapCube(key(3, SIZE - 1, 3), 1)
    look(0, 0.02)
    tapCube(key(MID, MID, SIZE - 1), 2)
    // Then the angle the game opens at.
    look(0.7, 0.62)
    await new Promise((r) => requestAnimationFrame(r))
    await new Promise((r) => requestAnimationFrame(r))
  }, SEED)
}
