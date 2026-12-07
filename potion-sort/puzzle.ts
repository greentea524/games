/**
 * Pure liquid-sorting puzzle rules, state management, and solvability solver
 * for Potion Sort (#189).
 *
 * Kept free of `three` and DOM imports so it runs directly under `tsx` in
 * `npm run qa:units`.
 */

export const FLASK_CAPACITY = 4

export const MAX_EXTRA_FLASKS = 1

export const POTION_COLORS = [
  'crimson',
  'azure',
  'amber',
  'emerald',
  'violet',
  'coral',
  'teal',
  'rose',
  'indigo',
] as const

export type PotionColor = (typeof POTION_COLORS)[number]

/** Index 0 is the bottom layer; `flask[flask.length - 1]` is the top layer. */
export type Flask = readonly PotionColor[]

export interface PourMove {
  readonly from: number
  readonly to: number
  readonly color: PotionColor
  readonly count: number
}

export interface PuzzleState {
  readonly flasks: readonly Flask[]
  readonly capacity: number
  readonly initial: readonly Flask[]
  readonly history: readonly PourMove[]
  readonly moves: number
  readonly extraFlasksUsed: number
}

export interface SolveOptions {
  readonly capacity?: number
  readonly maxStates?: number
  readonly weight?: number
}

export interface SolveResult {
  readonly solvable: boolean
  readonly moves: readonly PourMove[]
  readonly explored: number
}

function cloneFlasks(flasks: readonly Flask[]): PotionColor[][] {
  return flasks.map((flask) => [...flask])
}

/** Creates a fresh puzzle state with a deep copy of the initial flasks. */
export function createPuzzle(
  initial: readonly Flask[],
  capacity = FLASK_CAPACITY,
): PuzzleState {
  const copy = cloneFlasks(initial)
  return {
    flasks: copy,
    capacity,
    initial: cloneFlasks(initial),
    history: [],
    moves: 0,
    extraFlasksUsed: 0,
  }
}

/** Returns the top color in a flask, or `null` if empty. */
export function topColor(flask: Flask): PotionColor | null {
  return flask.length > 0 ? flask[flask.length - 1] : null
}

/** Counts contiguous matching layers starting from the top of `flask`. */
export function topRunLength(flask: Flask): number {
  const top = topColor(flask)
  if (top === null) return 0
  let run = 0
  for (let i = flask.length - 1; i >= 0; i--) {
    if (flask[i] !== top) break
    run++
  }
  return run
}

/** True when the flask is non-empty and all its layers share one color. */
export function isFlaskMonochrome(flask: Flask): boolean {
  return flask.length > 0 && topRunLength(flask) === flask.length
}

/** True when the flask is filled to `capacity` with a single color. */
export function isFlaskComplete(
  flask: Flask,
  capacity = FLASK_CAPACITY,
): boolean {
  return flask.length === capacity && topRunLength(flask) === capacity
}

/** Checks whether pouring from `from` into `to` is legal. */
export function canPour(state: PuzzleState, from: number, to: number): boolean {
  if (from === to) return false
  if (from < 0 || from >= state.flasks.length) return false
  if (to < 0 || to >= state.flasks.length) return false
  const src = state.flasks[from]
  const dst = state.flasks[to]
  if (src.length === 0 || dst.length >= state.capacity) return false
  if (dst.length === 0) return true
  return topColor(dst) === topColor(src)
}

/** Number of liquid layers that would transfer on a pour from `from` to `to`. */
export function pourCount(state: PuzzleState, from: number, to: number): number {
  if (!canPour(state, from, to)) return 0
  const src = state.flasks[from]
  const dst = state.flasks[to]
  return Math.min(topRunLength(src), state.capacity - dst.length)
}

/** Applies a legal pour, returning the next state and move record, or `null`. */
export function applyPour(
  state: PuzzleState,
  from: number,
  to: number,
): { state: PuzzleState; move: PourMove } | null {
  const count = pourCount(state, from, to)
  if (count === 0) return null
  const color = topColor(state.flasks[from])
  if (color === null) return null

  const nextFlasks = cloneFlasks(state.flasks)
  const src = nextFlasks[from]
  const dst = nextFlasks[to]
  for (let i = 0; i < count; i++) {
    src.pop()
    dst.push(color)
  }

  const move: PourMove = { from, to, color, count }
  return {
    state: {
      flasks: nextFlasks,
      capacity: state.capacity,
      initial: state.initial,
      history: [...state.history, move],
      moves: state.moves + 1,
      extraFlasksUsed: state.extraFlasksUsed,
    },
    move,
  }
}

/** Reverses the most recent pour, or returns `state` unchanged if at move 0. */
export function undo(state: PuzzleState): PuzzleState {
  if (state.history.length === 0) return state
  const last = state.history[state.history.length - 1]
  const nextFlasks = cloneFlasks(state.flasks)
  const src = nextFlasks[last.from]
  const dst = nextFlasks[last.to]
  for (let i = 0; i < last.count; i++) {
    dst.pop()
    src.push(last.color)
  }
  return {
    flasks: nextFlasks,
    capacity: state.capacity,
    initial: state.initial,
    history: state.history.slice(0, -1),
    moves: state.moves - 1,
    extraFlasksUsed: state.extraFlasksUsed,
  }
}

/** True when the puzzle is still active and another extra flask is allowed. */
export function canAddExtraFlask(state: PuzzleState): boolean {
  return !isSolved(state) && state.extraFlasksUsed < MAX_EXTRA_FLASKS
}

/** Appends one empty helper flask up to `MAX_EXTRA_FLASKS`, or returns `null`. */
export function addExtraFlask(state: PuzzleState): PuzzleState | null {
  if (!canAddExtraFlask(state)) return null
  return {
    flasks: [...cloneFlasks(state.flasks), []],
    capacity: state.capacity,
    initial: state.initial,
    history: state.history,
    moves: state.moves,
    extraFlasksUsed: state.extraFlasksUsed + 1,
  }
}

/** Resets the puzzle back to its initial layout with zero moves. */
export function restart(state: PuzzleState): PuzzleState {
  return createPuzzle(state.initial, state.capacity)
}

/** True when every flask is either empty or full of a single color. */
export function isSolved(state: PuzzleState): boolean {
  return state.flasks.every(
    (flask) => flask.length === 0 || isFlaskComplete(flask, state.capacity),
  )
}

/** Lists every legal `(from, to)` pour in the current state. */
export function legalMoves(
  state: PuzzleState,
): Array<{ from: number; to: number }> {
  const moves: Array<{ from: number; to: number }> = []
  for (let from = 0; from < state.flasks.length; from++) {
    for (let to = 0; to < state.flasks.length; to++) {
      if (canPour(state, from, to)) {
        moves.push({ from, to })
      }
    }
  }
  return moves
}

/** True when the puzzle is not solved and no legal pour exists. */
export function isStuck(state: PuzzleState): boolean {
  return !isSolved(state) && legalMoves(state).length === 0
}

/**
 * Validates that a flask layout has valid dimensions, capacity bounds, and
 * balanced color counts (each color present is a multiple of `capacity`).
 * Returns `null` when valid, or an error description string.
 */
export function validateLayout(
  flasks: readonly Flask[],
  capacity = FLASK_CAPACITY,
): string | null {
  if (capacity < 1) {
    return `invalid capacity ${capacity}`
  }
  if (flasks.length === 0) {
    return 'layout must contain at least one flask'
  }
  const counts = new Map<PotionColor, number>()
  for (let i = 0; i < flasks.length; i++) {
    const flask = flasks[i]
    if (flask.length > capacity) {
      return `flask ${i} has ${flask.length} layers, exceeding capacity ${capacity}`
    }
    for (const color of flask) {
      counts.set(color, (counts.get(color) ?? 0) + 1)
    }
  }
  for (const [color, count] of counts) {
    if (count % capacity !== 0) {
      return `color ${color} appears ${count} times, not a multiple of ${capacity}`
    }
  }
  return null
}

// --- Duplicate boards (#199) ------------------------------------------------

/**
 * A summary two boards share if they are the same puzzle. Each flask is
 * written by the order its colours first appear (`RRBY` and `BBGR` are both
 * `0012`), and the flasks are sorted. Boards with different shapes are
 * different puzzles; boards with the same shape need `sameBoard`.
 */
export function boardShape(flasks: readonly Flask[]): string {
  return flasks
    .map((flask) => {
      const seen = new Map<PotionColor, number>()
      return flask
        .map((c) => {
          if (!seen.has(c)) seen.set(c, seen.size)
          return seen.get(c)
        })
        .join('')
    })
    .sort()
    .join('|')
}

/**
 * True when `b` is `a` with its flasks reordered and its colours renamed: the
 * same puzzle to a player, whatever it looks like.
 */
export function sameBoard(a: readonly Flask[], b: readonly Flask[]): boolean {
  if (a.length !== b.length) return false
  const used = new Array<boolean>(b.length).fill(false)
  const forward = new Map<PotionColor, PotionColor>()
  const backward = new Map<PotionColor, PotionColor>()

  const match = (i: number): boolean => {
    if (i === a.length) return true
    const src = a[i]
    for (let j = 0; j < b.length; j++) {
      const dst = b[j]
      if (used[j] || dst.length !== src.length) continue
      const added: PotionColor[] = []
      let fits = true
      for (let k = 0; k < src.length && fits; k++) {
        const mapped = forward.get(src[k])
        if (mapped === undefined) {
          if (backward.has(dst[k])) fits = false
          else {
            forward.set(src[k], dst[k])
            backward.set(dst[k], src[k])
            added.push(src[k])
          }
        } else if (mapped !== dst[k]) {
          fits = false
        }
      }
      if (fits) {
        used[j] = true
        if (match(i + 1)) return true
        used[j] = false
      }
      for (const c of added) {
        backward.delete(forward.get(c)!)
        forward.delete(c)
      }
    }
    return false
  }
  return match(0)
}

// --- Bounded weighted A* solvability solver ---------------------------------

interface SearchNode {
  readonly flasks: readonly Flask[]
  readonly g: number
  readonly h: number
  readonly f: number
  readonly parent: number
  readonly move: PourMove | null
}

class MinHeap {
  private readonly items: number[] = []
  private readonly nodes: readonly SearchNode[]

  constructor(nodes: readonly SearchNode[]) {
    this.nodes = nodes
  }

  get size(): number {
    return this.items.length
  }

  push(nodeIdx: number): void {
    this.items.push(nodeIdx)
    this.siftUp(this.items.length - 1)
  }

  pop(): number | undefined {
    if (this.items.length === 0) return undefined
    const top = this.items[0]
    const last = this.items.pop()!
    if (this.items.length > 0) {
      this.items[0] = last
      this.siftDown(0)
    }
    return top
  }

  private less(aIdx: number, bIdx: number): boolean {
    const a = this.nodes[aIdx]
    const b = this.nodes[bIdx]
    if (a.f !== b.f) return a.f < b.f
    if (a.h !== b.h) return a.h < b.h
    return a.g < b.g
  }

  private siftUp(idx: number): void {
    let i = idx
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (!this.less(this.items[i], this.items[parent])) break
      const tmp = this.items[i]
      this.items[i] = this.items[parent]
      this.items[parent] = tmp
      i = parent
    }
  }

  private siftDown(idx: number): void {
    let i = idx
    const n = this.items.length
    while (true) {
      const left = i * 2 + 1
      const right = left + 1
      let best = i
      if (left < n && this.less(this.items[left], this.items[best])) best = left
      if (right < n && this.less(this.items[right], this.items[best])) {
        best = right
      }
      if (best === i) break
      const tmp = this.items[i]
      this.items[i] = this.items[best]
      this.items[best] = tmp
      i = best
    }
  }
}

function canonicalKey(flasks: readonly Flask[]): string {
  return flasks
    .map((f) => f.join(','))
    .sort()
    .join('|')
}

function heuristic(flasks: readonly Flask[]): number {
  let runs = 0
  const colors = new Set<PotionColor>()
  for (const flask of flasks) {
    let prev: PotionColor | null = null
    for (const color of flask) {
      colors.add(color)
      if (color !== prev) {
        runs++
        prev = color
      }
    }
  }
  return runs - colors.size
}

function isBoardSolved(flasks: readonly Flask[], capacity: number): boolean {
  return flasks.every(
    (flask) => flask.length === 0 || isFlaskComplete(flask, capacity),
  )
}

/**
 * Searches for a legal sequence of pours that solves `initial` using bounded
 * weighted A* with symmetry pruning across empty flasks and permutations.
 */
export function solvePuzzle(
  initial: readonly Flask[],
  options: SolveOptions = {},
): SolveResult {
  const capacity = options.capacity ?? FLASK_CAPACITY
  const maxStates = options.maxStates ?? 50_000
  const weight = options.weight ?? 2

  const startFlasks = cloneFlasks(initial)
  if (isBoardSolved(startFlasks, capacity)) {
    return { solvable: true, moves: [], explored: 1 }
  }

  const nodes: SearchNode[] = [
    {
      flasks: startFlasks,
      g: 0,
      h: heuristic(startFlasks),
      f: weight * heuristic(startFlasks),
      parent: -1,
      move: null,
    },
  ]
  const heap = new MinHeap(nodes)
  heap.push(0)

  const bestCost = new Map<string, number>([[canonicalKey(startFlasks), 0]])
  let explored = 0

  while (heap.size > 0 && explored < maxStates) {
    const curIdx = heap.pop()!
    const cur = nodes[curIdx]
    explored++

    if (isBoardSolved(cur.flasks, capacity)) {
      const path: PourMove[] = []
      let trace = curIdx
      while (trace > 0) {
        const node = nodes[trace]
        if (node.move !== null) path.push(node.move)
        trace = node.parent
      }
      path.reverse()
      return { solvable: true, moves: path, explored }
    }

    const firstEmpty = cur.flasks.findIndex((f) => f.length === 0)

    for (let from = 0; from < cur.flasks.length; from++) {
      const src = cur.flasks[from]
      if (src.length === 0 || isFlaskComplete(src, capacity)) continue

      const srcColor = src[src.length - 1]
      const srcRun = topRunLength(src)
      const srcMono = srcRun === src.length

      for (let to = 0; to < cur.flasks.length; to++) {
        if (from === to) continue
        const dst = cur.flasks[to]
        if (dst.length >= capacity) continue

        if (dst.length === 0) {
          // Moving a pure-color flask into an empty one is a permutation no-op,
          // and all empty flasks are equivalent targets.
          if (srcMono || to !== firstEmpty) continue
        } else if (dst[dst.length - 1] !== srcColor) {
          continue
        }

        const count = Math.min(srcRun, capacity - dst.length)
        const nextFlasks = cloneFlasks(cur.flasks)
        for (let k = 0; k < count; k++) {
          nextFlasks[from].pop()
          nextFlasks[to].push(srcColor)
        }

        const nextG = cur.g + 1
        const key = canonicalKey(nextFlasks)
        const prevG = bestCost.get(key)
        if (prevG !== undefined && prevG <= nextG) continue
        bestCost.set(key, nextG)

        const h = heuristic(nextFlasks)
        const nextIdx = nodes.length
        nodes.push({
          flasks: nextFlasks,
          g: nextG,
          h,
          f: nextG + weight * h,
          parent: curIdx,
          move: { from, to, color: srcColor, count },
        })
        heap.push(nextIdx)
      }
    }
  }

  return { solvable: false, moves: [], explored }
}

export type HintResult =
  | { readonly kind: 'move'; readonly move: PourMove }
  | { readonly kind: 'unsolvable'; readonly undoSteps: number }
  | { readonly kind: 'solved' }

/**
 * Returns the next suggested solver move from the current state, or reports how
 * many `undo` steps are needed to recover from an unsolvable branch.
 */
export function getHint(
  state: PuzzleState,
  options: SolveOptions = {},
): HintResult {
  if (isSolved(state)) return { kind: 'solved' }

  const res = solvePuzzle(state.flasks, {
    ...options,
    capacity: state.capacity,
  })
  if (res.solvable && res.moves.length > 0) {
    return { kind: 'move', move: res.moves[0] }
  }

  let cursor = state
  for (let steps = 1; steps <= state.history.length; steps++) {
    cursor = undo(cursor)
    const retry = solvePuzzle(cursor.flasks, {
      ...options,
      capacity: cursor.capacity,
    })
    if (retry.solvable) {
      return { kind: 'unsolvable', undoSteps: steps }
    }
  }
  return { kind: 'unsolvable', undoSteps: 0 }
}

// --- Objective puzzle difficulty scoring (#196) -----------------------------

export type Difficulty = 'easy' | 'medium' | 'hard'

export interface TierBand {
  readonly min: number
  readonly max: number
  readonly minDeadlock: number
  readonly maxDeadlock: number
}

/**
 * The `evaluateDifficulty` score and deadlock rate each tier must land in
 * (#196, #199). The bands leave gaps between them, so no level's tier is a
 * matter of a point or two: an easy level sits at least 8 below any medium,
 * and a medium 15 below any hard.
 */
export const TIER_BANDS: Readonly<Record<Difficulty, TierBand>> = {
  easy: { min: 0, max: 36, minDeadlock: 0, maxDeadlock: 0.1 },
  medium: { min: 44, max: 85, minDeadlock: 0, maxDeadlock: 1 },
  hard: { min: 100, max: Infinity, minDeadlock: 0.8, maxDeadlock: 1 },
}

export interface DifficultyMetrics {
  readonly colors: number
  readonly emptyFlasks: number
  readonly transitions: number
  readonly solverMoves: number
  readonly deadlockRate: number
  readonly score: number
}

function makeRng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Evaluates a puzzle's structural and branching difficulty by combining
 * adjacent color transitions, empty-flask headroom, solver move depth, and
 * random legal playout deadlock rate (`0x506f7469` seed for reproducibility).
 */
export function evaluateDifficulty(
  flasks: readonly Flask[],
  capacity = FLASK_CAPACITY,
): DifficultyMetrics {
  const colorSet = new Set<PotionColor>()
  let emptyFlasks = 0
  let transitions = 0
  for (const flask of flasks) {
    if (flask.length === 0) emptyFlasks++
    for (let i = 0; i < flask.length; i++) {
      colorSet.add(flask[i])
      if (i > 0 && flask[i] !== flask[i - 1]) transitions++
    }
  }

  const rand = makeRng(0x506f7469)
  const trials = 80
  let failed = 0
  for (let t = 0; t < trials; t++) {
    let sim = createPuzzle(flasks, capacity)
    for (let step = 0; step < 80 && !isSolved(sim); step++) {
      const candidates = legalMoves(sim).filter((m) => {
        const src = sim.flasks[m.from]
        const dst = sim.flasks[m.to]
        if (isFlaskComplete(src, capacity)) return false
        if (dst.length === 0 && isFlaskMonochrome(src)) return false
        return true
      })
      if (candidates.length === 0) break
      const pick = candidates[Math.floor(rand() * candidates.length)]
      const applied = applyPour(sim, pick.from, pick.to)
      if (!applied) break
      sim = applied.state
    }
    if (!isSolved(sim)) failed++
  }

  const deadlockRate = failed / trials
  const solverRes = solvePuzzle(flasks, { capacity })
  const solverMoves = solverRes.moves.length
  const score = Math.round(
    transitions * 1.5 +
      solverMoves * 1.5 +
      deadlockRate * 45 +
      (emptyFlasks <= 1 ? 22 : 0),
  )

  return {
    colors: colorSet.size,
    emptyFlasks,
    transitions,
    solverMoves,
    deadlockRate,
    score,
  }
}
