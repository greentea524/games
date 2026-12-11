// Tilt Maze's boards, as data (#112).
//
// Grids of characters, the way `cart-crate/levels.ts` does it, because a maze
// is a grid and anything richer would be authoring tooling for a game with
// sixteen levels in it.
//
//   #  wall      a solid block standing on the floor
//   .  floor     open, safe
//   o  hole      no floor; the ball falls through and the level restarts
//   S  start     where the ball is placed. Floor.
//   G  goal      where it has to come to rest. Floor.
//   i  ice       floor the marble slides on and barely slows over (#198).
//                Drawn as ice in the Alpine chapter and glazed tile in the
//                Desert one; the physics is the same.
//   s  snow      floor that drags the marble to a crawl (#198). Snowdrift in
//                the Alpine chapter, sand in the Desert one.
//
// Every grid is walled around its edge, so the ball can only leave through a
// hole. That is a rule rather than a habit: without it the ball rolls off the
// board and the failure reads as the game losing track of it.

export interface Level {
  name: string
  /** Rows of cells, indexed [row][column]. All rows the same length. */
  grid: string[]
}

/** Where a chapter's boards are, and what they are drawn as (`terrain.ts`). */
export type Theme = 'workshop' | 'alpine' | 'desert'

export interface Chapter {
  readonly name: string
  readonly theme: Theme
  /** Index into `LEVELS` of the chapter's first board. */
  readonly start: number
  readonly count: number
  /**
   * Said on the chapter's first board, where the hint used to be only on the
   * very first: a chapter that brings a new surface says what it does.
   */
  readonly intro?: string
}

/**
 * Three chapters (#198). The Workshop is the eight boards as they shipped, in
 * the same order, so a save's `reached` still names the board it did.
 */
export const CHAPTERS: readonly Chapter[] = [
  { name: 'Workshop', theme: 'workshop', start: 0, count: 8 },
  {
    name: 'Alpine',
    theme: 'alpine',
    start: 8,
    count: 4,
    intro: 'Ice: the marble glides and hardly slows. Snow: it drags the marble to a crawl.',
  },
  {
    name: 'Desert',
    theme: 'desert',
    start: 12,
    count: 4,
    intro: 'Glazed tile is as slick as ice. Sand drags like snow.',
  },
]

/** Index into `CHAPTERS` of the chapter holding board `index`. */
export function chapterOf(index: number): number {
  for (let i = CHAPTERS.length - 1; i >= 0; i--) {
    if (index >= CHAPTERS[i].start) return i
  }
  return 0
}

export const LEVELS: Level[] = [
  {
    name: 'Roll',
    // Nothing to avoid. It teaches that the board leans and the ball keeps
    // going after you let go, which is the whole of the game's feel.
    grid: [
      '#########',
      '#.......#',
      '#.S...G.#',
      '#.......#',
      '#########',
    ],
  },
  {
    name: 'Gap',
    // One hole, directly on the obvious line. The first thing to go around.
    grid: [
      '#########',
      '#.......#',
      '#.S.o.G.#',
      '#.......#',
      '#########',
    ],
  },
  {
    name: 'Corridor',
    // A turn. Momentum carries you past it if you lean too long.
    grid: [
      '#########',
      '#S......#',
      '#####.###',
      '#...#...#',
      '#.#...#.#',
      '###...###',
      '#...G...#',
      '#########',
    ],
  },
  {
    name: 'Rim',
    // Holes along the walls, so hugging one is punished.
    grid: [
      '#########',
      '#S.o...o#',
      '#.......#',
      '#o.....o#',
      '#.......#',
      '#o...o.G#',
      '#########',
    ],
  },
  {
    name: 'Sieve',
    // A field of holes with a safe lattice through it. Rewards small leans.
    grid: [
      '#########',
      '#S.o.o..#',
      '#.......#',
      '#o.o.o.o#',
      '#.......#',
      '#.o.o.oG#',
      '#########',
    ],
  },
  {
    name: 'Spiral',
    // Long, with no holes at all. The hazard is the walls and your own speed.
    grid: [
      '###########',
      '#S........#',
      '#.#######.#',
      '#.#.....#.#',
      '#.#.###.#.#',
      '#.#.#G#.#.#',
      '#.#.#.#.#.#',
      '#.#...#...#',
      '#.#####.###',
      '#.........#',
      '###########',
    ],
  },
  {
    name: 'Bridge',
    // Two narrow crossings over a void, offset from each other so the route
    // has to double back. The first version of this board was unwinnable — the
    // goal was sealed behind holes — and the flood fill in `tilt_test.ts`
    // caught it the moment that check was written.
    grid: [
      '#########',
      '#S......#',
      '#.oooooo#',
      '#.......#',
      '#oooooo.#',
      '#.......#',
      '#...G...#',
      '#########',
    ],
  },
  {
    name: 'Needle',
    // The last one. A thread through staggered holes, with the route changing
    // column twice. Also caught unwinnable by the flood fill on its first
    // draft.
    grid: [
      '###########',
      '#S...o....#',
      '#.o.o.o.o.#',
      '#.........#',
      '#o.ooooo.o#',
      '#.........#',
      '#.o.ooo.o.#',
      '#....G....#',
      '###########',
    ],
  },

  // --- Alpine (#198) -------------------------------------------------------

  {
    name: 'Black Ice',
    // An open sheet of ice, and a line of holes in front of the far wall with
    // one gap to the goal. The first board where letting go does not stop
    // the marble: it has to be leaned back.
    grid: [
      '###########',
      '#S.iiiiio.#',
      '#..iiiiio.#',
      '#..iiiii.G#',
      '#..iiiiio.#',
      '#..iiiiio.#',
      '###########',
    ],
  },
  {
    name: 'Drift',
    // Icy lanes with a drift of snow before every turn, and a hole past each
    // turn for the marble that did not slow down.
    grid: [
      '###########',
      '#Siiiiss.o#',
      '########i##',
      '########s##',
      '#o.siiii.##',
      '##i#####o##',
      '##s########',
      '#..iiiiiG.#',
      '###########',
    ],
  },
  {
    name: 'Crevasse',
    // Snow islands joined by bridges of ice over open drops. The islands are
    // where the marble can be stopped and lined up for the next bridge.
    grid: [
      '###########',
      '#Ssiiiisso#',
      '#ssoooosso#',
      '#oooooooio#',
      '#oooooooio#',
      '#oooooooio#',
      '#ssoooosso#',
      '#Gsiiiisso#',
      '###########',
    ],
  },
  {
    name: 'Whiteout',
    // A ring of ice with snow at its choke points, round a goal on an island
    // ringed by holes. One way onto the island, and a hole straight past the
    // goal for a marble that came in fast.
    grid: [
      '###########',
      '#Siiiiiiii#',
      '#i#######i#',
      '#i#ooooo#i#',
      '#s#o...o#s#',
      '#i#o.G.o#i#',
      '#i#o...o#i#',
      '#s#oo.oo#s#',
      '#i###s###i#',
      '#iiiisiiii#',
      '###########',
    ],
  },

  // --- Desert (#198) -------------------------------------------------------

  {
    name: 'Dune',
    // Sand across the middle of an open board. Gentle: it teaches that sand
    // is somewhere to stop, with a few holes to stop short of.
    grid: [
      '#########',
      '#S..ss..#',
      '#.o.ss.o#',
      '#..ssss.#',
      '#o.ss.o.#',
      '#..ss..G#',
      '#########',
    ],
  },
  {
    name: 'Mirage',
    // Glazed lanes doubling back down the board, holes along their sides and a
    // bank of sand at every end to turn on.
    grid: [
      '###########',
      '#Siiiiiiss#',
      '#oooooo#ii#',
      '#ssiiiiiii#',
      '#ii#oooooo#',
      '#iiiiiiiss#',
      '#oooooo#ii#',
      '#G.iiiiiii#',
      '###########',
    ],
  },
  {
    name: 'Oasis',
    // A glazed courtyard with holes in it, and the goal in a patch of sand in
    // the middle: the one place on the board that helps you stop.
    grid: [
      '###########',
      '#S.iiiiiii#',
      '#.iioiiioi#',
      '#iiiiiiiii#',
      '#ioiisssii#',
      '#iiissGsoi#',
      '#iioisssii#',
      '#iiiiiioii#',
      '###########',
    ],
  },
  {
    name: 'Sandstorm',
    // The last one. Spiral's walls with glazed lanes, sand at the corners, and
    // the innermost ring opened into holes, so the goal is at the end of a
    // pier with a drop on three sides.
    grid: [
      '###########',
      '#Siiiiiiis#',
      '#i#######i#',
      '#i#siiis#i#',
      '#i#ioooi#i#',
      '#i#ioGoi#i#',
      '#i#iosoi#i#',
      '#i#sis#sis#',
      '#i#####i###',
      '#siiiiis..#',
      '###########',
    ],
  },
]

/** Cell characters, for anything that needs to switch on one. */
export type Cell = '#' | '.' | 'o' | 'S' | 'G' | 'i' | 's'

/** The first cell matching `what`, scanning rows top to bottom. */
export function findCell(grid: string[], what: Cell): { col: number; row: number } | null {
  for (let row = 0; row < grid.length; row++) {
    const col = grid[row].indexOf(what)
    if (col >= 0) return { col, row }
  }
  return null
}
