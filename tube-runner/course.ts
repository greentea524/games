// Tube Runner's course, in track space (#111, #189).
//
// The player is three numbers: distance `s` along the deck, lateral offset
// `x` from its centre, and height `y` above it. Nothing here knows about
// three.js, the camera or the tunnel — `game.ts` maps `s` to a place in the
// world and builds everything from it. That split is DESIGN.md's whole
// argument: the deck bends, and none of that curvature reaches a rule; the
// rules only ever see `s`, `x` and `y`.
//
// The old ring game's rules and their check are deleted (milestone 4); the
// course bounds in DESIGN.md replace them. The jump arrived in milestone 2,
// the bend gate in milestone 3, the slide and its arches in milestone 4, the
// pit, the barrel and the escalating obstacle mix in milestone 5, and the fork
// in milestone 6.

/**
 * Half the deck's width.
 *
 * The deck is a flat ribbon whose edges meet the tube wall: with the tube at
 * 2.2 and this at 1.8, the wall stands 0.94 above the deck at its edges and
 * the lower 55 degrees of the tunnel become the course's kerbs.
 */
export const DECK_HALF = 1.8

/** Distance between lane centres. Three lanes, so the deck is 3.6 wide. */
export const LANE_WIDTH = 1.2

/**
 * How fast the player moves across the deck, in units per second.
 *
 * A lane takes 0.267 s. This is the number DESIGN.md's lane bound is derived
 * from: a visual ease is allowed, but the *logical* `x` moves at exactly this
 * rate, so the generator is never told about a speed the player does not get.
 */
export const LANE_RATE = 4.5

/**
 * How close the runner's centre may come to the deck's edge.
 *
 * The body is about half a unit wide; stopping at the edge itself would hang
 * it over the kerb and into the wall.
 */
export const EDGE_MARGIN = 0.25

/** The body's depth into the deck; every obstacle's reach includes it. */
export const RUNNER_DEPTH = 0.2

/**
 * The old ring game's speed curve, keyed on distance instead of ring count.
 *
 * It was 7 u/s plus 0.22 a ring, capped at 14: a ramp of 7 over 32 rings of
 * 6 units, so 192 units to the cap. Keying the same ramp on `s` keeps the
 * pacing the game already had while the repurpose decides what replaces it.
 * Later milestones escalate by unlocking hazards, not only by speed.
 */
const SPEED_BASE = 7
const SPEED_GAIN = 7
const RAMP_DISTANCE = 192
export const SPEED_CAP = SPEED_BASE + SPEED_GAIN

export function speedAt(distance: number): number {
  const d = Math.min(Math.max(distance, 0), RAMP_DISTANCE)
  return SPEED_BASE + (d / RAMP_DISTANCE) * SPEED_GAIN
}

/**
 * Seconds a run takes to reach `distance`, under the ramp above.
 *
 * The integral of `1 / speedAt`. Whether a first hazard comes early enough to
 * be read is a matter of *when* it arrives, not how far out it sits: 12 u is
 * 1.66 s and 15 u is 2.06 s, which a distance alone cannot say.
 */
export function timeToDistance(distance: number): number {
  const d = Math.max(distance, 0)
  const ramp = (RAMP_DISTANCE / SPEED_GAIN) * Math.log1p(Math.min(d, RAMP_DISTANCE) / RAMP_DISTANCE)
  return d <= RAMP_DISTANCE ? ramp : ramp + (d - RAMP_DISTANCE) / SPEED_CAP
}

/**
 * The inverse of `timeToDistance`: how far a run gets in `seconds`.
 *
 * A coin window is stated in time — `COIN_GAP` after the demand before it and
 * `COIN_LEAD` before the next — while the course is laid out in distance, so
 * the window is worked out on the ramp's clock and turned back into a
 * distance here.
 */
export function distanceAtTime(seconds: number): number {
  const t = Math.max(seconds, 0)
  const rampTime = (RAMP_DISTANCE / SPEED_GAIN) * Math.LN2
  if (t <= rampTime) return RAMP_DISTANCE * (Math.exp((t * SPEED_GAIN) / RAMP_DISTANCE) - 1)
  return RAMP_DISTANCE + (t - rampTime) * SPEED_CAP
}

// ------------------------------------------------------------------- jump

/**
 * How hard the jump pulls back down, and how fast it leaves the deck.
 *
 * DESIGN.md derives both from the clearance bound: 7 u/s of take-off under 30
 * u/s^2 reaches 0.82 u and is airborne for 0.467 s. A jump's height is
 * evaluated from its own clock, not integrated frame by frame, so the parabola
 * is the same at 240 Hz and at 12 Hz.
 */
export const GRAVITY = 30
export const JUMP_V0 = 7

/** How long a jump is off the deck, apex to landing. */
export const AIR_TIME = (2 * JUMP_V0) / GRAVITY

// ------------------------------------------------------------------- path

/**
 * The radius every bend is drawn at.
 *
 * 45 degrees of arc is 12.6 u, 0.9 s at the cap. A tighter bend would hide
 * more of the course behind its outside wall, which is the one thing the
 * look must not do to the gate (DESIGN.md bound 4).
 */
export const BEND_RADIUS = 16

/** How far into a bend its gate walls the outside lane. */
export const BEND_GATE_LENGTH = 3

/** Turn-around time, kept out of every bound (DESIGN.md). */
export const REACTION = 0.25

/** Seconds a lane change takes at the rate the player actually gets. */
export const LANE_TIME = LANE_WIDTH / LANE_RATE

/** Three lanes, and the middle is a lane of its own. */
export type Lane = -1 | 0 | 1

export type BendSide = -1 | 1

/**
 * One chunk of the course: a straight, or an arc at `BEND_RADIUS`.
 *
 * `start` is the chunk's `s` within its period, not an absolute distance, so
 * the same eight specs describe every repetition of the course.
 */
export interface ChunkSpec {
  kind: 'straight' | 'bend'
  /** Arc length along the centreline. */
  length: number
  /** -1 for a left bend, +1 for a right, 0 on a straight. */
  side: BendSide | 0
  /** The arc's angle in radians; 0 on a straight. */
  angle: number
  /** The chunk's `s` from the start of its period. */
  start: number
  /** The lane the bend's gate walls: the outside one; 0 on a straight. */
  outside: Lane | 0
}

export interface BendSpec extends ChunkSpec {
  kind: 'bend'
  side: BendSide
  outside: Lane
}

/**
 * The course's period.
 *
 * The straights are long enough for a hurdle to sit a beat clear of the gates
 * either side of it at the cap: 11.2 u of approach, the body, and 11.2 u out.
 * A 26 u straight is the shortest that fits (11.6 u before its hurdle and
 * 14.3 after), and the turns cancel — 30 left, 30 right, 45 right, 45 left —
 * so the next period begins at the same heading.
 */
interface LayoutSource {
  kind: 'straight' | 'bend'
  length?: number
  side?: BendSide
  degrees?: number
}

const OPENING_SOURCE: readonly LayoutSource[] = [
  { kind: 'straight', length: 30 },
  { kind: 'bend', side: -1, degrees: 30 },
  { kind: 'straight', length: 26 },
  { kind: 'bend', side: 1, degrees: 30 },
  { kind: 'straight', length: 30 },
  { kind: 'bend', side: 1, degrees: 45 },
  { kind: 'straight', length: 26 },
  { kind: 'bend', side: -1, degrees: 45 },
]

/**
 * The alternate track: a different rhythm, not a mirror.
 *
 * It opens with a 45 degree left sweep after 30 u, then runs both of its 26 u
 * straights before a last 30 u one. The opening instead alternates 30 and 26
 * and builds from two 30 degree bends to two 45s, so this front-loads the
 * sharp turns without mirroring them.
 *
 * The opening straight is as long as the opening track's for a reason: a first
 * hurdle two seconds in sits 15 u out, which leaves 15 u to a gate at 30. At
 * 26 u the two were 0.82 s apart, the tightest pair on the track.
 *
 * The turns cancel and the period is the same length.
 */
const ALT_SOURCE: readonly LayoutSource[] = [
  { kind: 'straight', length: 30 },
  { kind: 'bend', side: -1, degrees: 45 },
  { kind: 'straight', length: 26 },
  { kind: 'bend', side: 1, degrees: 30 },
  { kind: 'straight', length: 26 },
  { kind: 'bend', side: 1, degrees: 45 },
  { kind: 'straight', length: 30 },
  { kind: 'bend', side: -1, degrees: 30 },
]

function buildLayout(source: readonly LayoutSource[]): ChunkSpec[] {
  let start = 0
  return source.map((raw) => {
    const angle = ((raw.degrees ?? 0) * Math.PI) / 180
    const length = raw.kind === 'straight' ? (raw.length ?? 0) : angle * BEND_RADIUS
    const side: BendSide | 0 = raw.kind === 'bend' ? (raw.side ?? 1) : 0
    const spec: ChunkSpec = {
      kind: raw.kind,
      length,
      side,
      angle,
      start,
      outside: raw.kind === 'bend' ? ((side === -1 ? 1 : -1) as Lane) : 0,
    }
    start += length
    return spec
  })
}

/**
 * A track's stable id, and the key its records are stored under.
 *
 * A best belongs to the layout it was set on, so a new layout gets a new id
 * rather than inheriting an old record it cannot be compared with.
 */
export type TrackId = 'opening' | 'alt'

/** A layout and its obstacle slots: everything `createCourse` needs. */
export interface Track {
  layout: readonly ChunkSpec[]
  /** One obstacle slot per straight, as `s` within the period. */
  obstacleOffsets: readonly number[]
}

/** A track the title can offer, and the save can key records by. */
export interface NamedTrack extends Track {
  id: TrackId
  /** What the title's picker calls it. */
  label: string
}

/** The course the game shipped with; the default everywhere. */
export const OPENING: NamedTrack = {
  id: 'opening',
  label: 'Opening',
  layout: buildLayout(OPENING_SOURCE),
  obstacleOffsets: [16, 50, 86, 127],
}

/** The rhythm-changing alternate, selectable from the title. */
export const ALT: NamedTrack = {
  id: 'alt',
  label: 'Alternate',
  layout: buildLayout(ALT_SOURCE),
  obstacleOffsets: [15, 56, 90, 132],
}

/** Every track the title's picker offers, in the order it offers them. */
export const TRACKS: readonly NamedTrack[] = [OPENING, ALT]

/** The opening track's layout, kept as the module-level default. */
export const LAYOUT: readonly ChunkSpec[] = OPENING.layout

/** The period's length, in units of `s`. */
export const PERIOD = LAYOUT.reduce((sum, chunk) => sum + chunk.length, 0)

/** The four bends, in the order a run meets them. */
export const BENDS: readonly BendSpec[] = LAYOUT.filter((chunk): chunk is BendSpec => chunk.kind === 'bend')

/**
 * Where on the deck a point `s` is, and which way it faces.
 *
 * `x`/`z` are the world ground plane, `heading` is three.js's rotation about
 * Y: forward is `(-sin h, -cos h)` and the deck's screen-right is
 * `(cos h, -sin h)`. The walk integrates a whole period from its start; the
 * period's own displacement is added once per repetition, which is why the
 * course can be asked for an `s` in the thousands without stepping to it.
 */
export interface Pose {
  x: number
  z: number
  heading: number
}

function walk(layout: readonly ChunkSpec[], rem: number): Pose {
  let x = 0
  let z = 0
  let heading = 0
  let left = rem
  for (const chunk of layout) {
    const u = Math.min(Math.max(left, 0), chunk.length)
    if (u > 0) {
      if (chunk.kind === 'straight') {
        x += -Math.sin(heading) * u
        z += -Math.cos(heading) * u
      } else {
        const phi = u / BEND_RADIUS
        // The arc's end, in the chunk's own frame: lateral offset and ahead.
        const lateral = chunk.side * BEND_RADIUS * (1 - Math.cos(phi))
        const ahead = BEND_RADIUS * Math.sin(phi)
        x += Math.cos(heading) * lateral - Math.sin(heading) * ahead
        z += -Math.sin(heading) * lateral - Math.cos(heading) * ahead
        // A right-hand bend turns the heading negative; a left one positive.
        heading += -chunk.side * phi
      }
    }
    left -= u
    if (left <= 1e-9) break
  }
  return { x, z, heading }
}


/** A chunk placed at an absolute `s`: the spec, the cycle and its start. */
export interface ChunkRef {
  /** A global chunk index; the layout repeats every `LAYOUT.length`. */
  index: number
  cycle: number
  spec: ChunkSpec
  start: number
}


/**
 * Whether `lane` is the lane a bend's gate walls off.
 *
 * The gate is not a jump and not a slide: it is the outside of the bend, for
 * the first three units, so the inside two lanes are the answer. The middle
 * lane is one of those, which is why a player who never steers survives a
 * bend they did not read.
 */
export function gateBlocks(spec: ChunkSpec, lane: Lane): boolean {
  return spec.kind === 'bend' && lane === spec.outside
}

/** Whether the runner is inside a bend's gate, in the lane it walls. */
export function hitsGate(player: Player): boolean {
  return OPENING_COURSE.hitsGate(player)
}

// ------------------------------------------------------------------- fork
//
// Milestone 6: one bend per period is a fork. The middle lane is a gap for
// the whole bend, so the deck splits into the two outer branches. The outside
// branch is open; the inside branch dead-ends at a wall just before the exit.
// The entry is the bend's start, so the demand is the gate's old slot and
// bound 2 is unchanged. The wall is a consequence inside the wrong branch,
// not a second demand on the right one, and the next obstacle is a beat past
// the exit (bound 6).

/**
 * How deep the dead branch's wall is, in `s`.
 *
 * The runner's body is 0.2 u, so the wall is under it for `(0.6 + 0.2) / v`:
 * 0.114 s at the opening speed and 0.057 s at the cap. The wall is a lane
 * rule like the gate's, so only the branch matters; `y` does not.
 */
export const FORK_WALL_DEPTH = 0.6
/** Half the span over which the wall and the runner overlap in `s`. */
export const FORK_WALL_REACH = (FORK_WALL_DEPTH + RUNNER_DEPTH) / 2
/** How far before the bend's exit the wall's centre stands. */
export const FORK_WALL_INSET = 0.6

/** The two branches and the wall of one fork. */
export interface Fork {
  /** The bend's global chunk. */
  bend: ChunkRef
  /** The bend's entry, and the fork's one demand. */
  entry: number
  /** The bend's exit, where the open branch rejoins the full deck. */
  exit: number
  /** The dead branch's wall, and where a player in it is stopped. */
  wall: number
  /** The branch the player must take: the bend's outside lane. */
  open: Lane
  /** The branch that dead-ends: the bend's inside lane. */
  closed: Lane
}

/**
 * Which bend a period forks, or -1 for the tutorial period.
 *
 * Period 0 keeps all four gates, so the gate is learned before the fork asks
 * the player to read one. From period 1 the four bends take turns, so every
 * period after the first has a fork and all four variants are met in four.
 */
export function forkBendIndex(cycle: number): number {
  return cycle < 1 ? -1 : (cycle - 1) % BENDS.length
}

/** The fork on a chunk, or null if the chunk is not a bend the period forks. */
export function forkAt(ref: ChunkRef): Fork | null {
  return OPENING_COURSE.forkAt(ref)
}

/**
 * The fork's two ways to end a run: the middle gap, or the dead branch's wall.
 *
 * The middle lane is the gap for the whole bend. The outside branch is open;
 * the inside one is safe until the wall, which is what makes the choice a
 * branch rather than an immediate gate: a player who takes it can see the
 * wall ahead and cannot cross the gap to leave. `fork` is an optional
 * argument so the check can stage the wall-less control.
 */
export type ForkHit = 'fork' | 'gap'

export function hitsFork(player: Player, fork?: Fork | null): ForkHit | null {
  return OPENING_COURSE.hitsFork(player, fork)
}

// ----------------------------------------------------------------- hurdle

/**
 * The one hazard of milestone 2: a low bar you clear by jumping.
 *
 * Its height is what the feet must beat, and its depth (plus the runner's) is
 * how long the body is over it. Those two numbers are the whole collision;
 * `clearanceWindow` is the bound derived from them.
 */
export const HURDLE_HEIGHT = 0.35
export const HURDLE_DEPTH = 0.6

/** Half the span over which the hurdle and the runner overlap in `s`. */
export const HURDLE_REACH = (HURDLE_DEPTH + RUNNER_DEPTH) / 2

/**
 * The window of take-off times that clears a hurdle at `speed`.
 *
 * The feet are above `HURDLE_HEIGHT` for `(2/g) sqrt(v0^2 - 2 g h)` seconds,
 * and the hurdle is under the runner for `(HURDLE_DEPTH + RUNNER_DEPTH) / v`.
 * The difference is how long a player has to choose the moment — 239 ms at
 * the opening speed and 296 ms at the cap. `takeoffSpeed` exists so the test
 * can run the bound's own counter-example through the same function.
 */
export function airborneAbove(height: number, takeoffSpeed = JUMP_V0): number {
  const reach = takeoffSpeed * takeoffSpeed - 2 * GRAVITY * height
  if (reach <= 0) return 0
  return (2 / GRAVITY) * Math.sqrt(reach)
}

export function clearanceWindow(speed: number, takeoffSpeed = JUMP_V0): number {
  if (speed <= 0) return -Infinity
  return airborneAbove(HURDLE_HEIGHT, takeoffSpeed) - (HURDLE_DEPTH + RUNNER_DEPTH) / speed
}

/**
 * The least time the course leaves between one demand and the next.
 *
 * DESIGN.md bound 2: one demand per beat, and a beat has to fit the longest
 * recovery — airtime plus reaction. The spacing can be a distance, provided
 * it is at least this many seconds at the cap.
 */
export const BEAT = 0.8

/**
 * How long a run may go before its first hazard arrives.
 *
 * `BEAT` bounds the gap between one demand and the next; it says nothing about
 * the start, where the speed is still climbing. The opening's first hurdle is
 * 16 u out, 2.19 s in. The alternate's was 12 u, 1.66 s: a beat clear of its
 * gate, past every placement and gap check, and still too soon to read.
 */
export const FIRST_HAZARD_LEAD = 2

/** How far past a demand a crash puts the runner, in `s`. */
export const RESPAWN_GAP = 0.5

/** Half the span of `s` a demand occupies, for the respawn placement. */
const DEMAND_REACH = 0.8

/** Whether the runner, standing at `y`, is inside the hurdle's reach. */
export function hitsHurdle(player: Player, hurdleS: number): boolean {
  return Math.abs(player.s - hurdleS) < HURDLE_REACH && player.y < HURDLE_HEIGHT
}

// ------------------------------------------------------------------- arch

/**
 * The arch: a lintel over the whole deck that the runner has to get under.
 *
 * The body stands 0.5 u and the slide halves it to 0.25; the beam's underside
 * is at 0.4, so standing and jumping both hit it and only the slide fits
 * under. DESIGN.md bound 5: the beam is 0.6 deep, so it is overhead for 0.114 s
 * at the opening speed, and the low body lasts 0.35 s of the 0.45 s slide
 * (the first 0.1 s is the duck). The take-off window is the difference, 0.236 s
 * at 7 u/s and 0.293 s at the cap.
 *
 * A jump cannot answer it: the apex is 0.817 u, so the body's top is still
 * 1.3 u, inside a beam that runs up to 1.1. Jumping into the beam is a hit,
 * which is what keeps the two verbs from being interchangeable.
 */
export const BODY_HEIGHT = 0.5
export const SLIDE_HEIGHT = 0.25
export const SLIDE_DUCK = 0.1
export const SLIDE_TIME = 0.45
export const ARCH_DEPTH = 0.6
export const ARCH_CLEARANCE = 0.4
/** Half the span over which the arch and the runner overlap in `s`. */
export const ARCH_REACH = (ARCH_DEPTH + RUNNER_DEPTH) / 2

/** The body's height above its feet: standing, or low once the duck is done. */
export function bodyHeight(player: Player): number {
  return player.slideTime >= SLIDE_DUCK ? SLIDE_HEIGHT : BODY_HEIGHT
}

/**
 * The window of slide-start times that clears an arch at `speed`.
 *
 * The low body lasts `slideTime - SLIDE_DUCK`, and the arch is under it for
 * `(ARCH_DEPTH + RUNNER_DEPTH) / speed`. `slideTime` is a parameter so the
 * test can run DESIGN.md's counter-example through the same function.
 */
export function slideWindow(speed: number, slideTime = SLIDE_TIME): number {
  if (speed <= 0) return -Infinity
  return slideTime - SLIDE_DUCK - (ARCH_DEPTH + RUNNER_DEPTH) / speed
}

/** Whether the runner's body, at its height, is inside the arch's reach. */
export function hitsArch(player: Player, archS: number): boolean {
  if (Math.abs(player.s - archS) >= ARCH_REACH) return false
  return player.y + bodyHeight(player) > ARCH_CLEARANCE
}

// -------------------------------------------------------------------- pit

/**
 * A gap in the deck, answered by the jump.
 *
 * It is 1.2 u deep — twice the hurdle — so the take-off window is
 * `AIR_TIME - (PIT_DEPTH + RUNNER_DEPTH) / speed`: 267 ms at the opening
 * speed and 367 ms at the cap. Any positive height clears it; landing inside
 * is the hit, which is why `hitsPit` tests the deck rather than a height.
 */
export const PIT_DEPTH = 1.2
/** Half the span over which the pit and the runner overlap in `s`. */
export const PIT_REACH = (PIT_DEPTH + RUNNER_DEPTH) / 2

/** The window of take-off times that clears a pit at `speed`. */
export function pitWindow(speed: number, pitDepth = PIT_DEPTH): number {
  if (speed <= 0) return -Infinity
  return AIR_TIME - (pitDepth + RUNNER_DEPTH) / speed
}

/** Whether the runner is over the pit with their feet on the deck. */
export function hitsPit(player: Player, pitS: number): boolean {
  return Math.abs(player.s - pitS) < PIT_REACH && player.y <= 0
}

// ----------------------------------------------------------------- barrel

/**
 * A barrel in one lane, answered by leaving it.
 *
 * It stands taller than a jump can carry the body: the apex 0.82 plus the
 * 0.5 u body is 1.32, under the barrel's 1.4. So neither jump nor slide is an
 * answer, and the collision ignores `y` on purpose. The body is a lane, as
 * the gate is, so a mid-move runner is judged by the lane their centre has
 * reached.
 */
export const BARREL_HEIGHT = 1.4
export const BARREL_DEPTH = 0.6
export const BARREL_RADIUS = 0.42
/** Half the span over which the barrel and the runner overlap in `s`. */
export const BARREL_REACH = (BARREL_DEPTH + RUNNER_DEPTH) / 2

/** Whether the runner is in the barrel's lane at its reach. */
export function hitsBarrel(player: Player, barrelS: number, lane: Lane): boolean {
  return Math.abs(player.s - barrelS) < BARREL_REACH && player.lane === lane
}

// -------------------------------------------------------------- obstacles
//
// Milestone 5's mix: the hurdle and the arch, plus a pit to jump and a barrel
// to go round. Each period still holds four obstacle slots, one in each
// straight, so no obstacle is closer than a beat to the next demand
// (DESIGN.md bound 2). What changes with distance is *which* obstacles fill
// them.

export type ObstacleKind = 'hurdle' | 'arch' | 'pit' | 'barrel'

/**
 * The four obstacle slots in one period, as `s` from the period's start.
 *
 * One per straight, in the same places milestone 4 put its two hurdles and
 * two arches: 16 u into the opening straight, 11.6 u into the next, and so
 * on. Every gap between an obstacle and the bend gate after it is at least
 * 14 u, a beat at the 14 u/s cap.
 */
const OBSTACLE_OFFSETS = OPENING.obstacleOffsets

export const OBSTACLES_PER_PERIOD = OBSTACLE_OFFSETS.length

/** The `s` of the first obstacle of the run. */
export const OBSTACLE_FIRST = OBSTACLE_OFFSETS[0]

/**
 * What fills the four slots, by period.
 *
 * The first period is the tutorial milestone 4 built: two hurdles to learn
 * the jump, an arch to learn the slide, and at 127 the first barrel — the
 * course's first demand answered by *leaving* a lane. From the second period
 * the pit joins, and the pit and the barrel trade places each period, so the
 * four obstacle kinds are not in the same order twice.
 *
 * The old game stopped teaching anything at 192 u (its 32nd ring) and then
 * repeated one four-second loop for ever. This table is what takes over
 * there: the speed is capped, but the hazard mix is not.
 */
const MIXES: readonly (readonly ObstacleKind[])[] = [
  ['hurdle', 'hurdle', 'arch', 'barrel'],
  ['pit', 'hurdle', 'arch', 'barrel'],
  ['barrel', 'pit', 'arch', 'hurdle'],
  ['pit', 'barrel', 'arch', 'hurdle'],
]

/**
 * Which lane a barrel blocks, by period.
 *
 * Rotating matters: a barrel in the middle asks the player who never steers
 * to pick a side, and one in an outer lane asks anyone already there to move.
 * The first barrel is in the middle, so the first one is felt.
 */
const BARREL_LANES: readonly Lane[] = [0, -1, 1]

export interface Obstacle {
  /** A global index; the layout repeats every period. */
  index: number
  /** Absolute `s`. */
  s: number
  kind: ObstacleKind
  /** The lane a barrel blocks; 0 for the obstacles that span the deck. */
  lane: Lane
}

function mixFor(cycle: number): readonly ObstacleKind[] {
  if (cycle <= 0) return MIXES[0]
  return MIXES[1 + ((cycle - 1) % (MIXES.length - 1))]
}

function barrelLane(cycle: number): Lane {
  const n = BARREL_LANES.length
  return BARREL_LANES[((cycle % n) + n) % n]
}

/**
 * What one period of a stage asks for (#251).
 *
 * `slots` is one entry per straight, in the track's own order, and null
 * leaves that straight clear. `forks` names the bends this period forks, as
 * indices into the track's bends; the rest keep their gates.
 */
export interface PeriodPlan {
  slots: readonly (ObstacleKind | null)[]
  forks: readonly number[]
}

/**
 * A course with an end: what `createCourse` needs of a stage.
 *
 * It replaces `mixFor` and the fork rotation and nothing else. The slots, the
 * bends, the speed curve and every bound are the track's, so a stage cannot
 * put two demands closer together than its track already does.
 * `stages.ts` has the ten the game plays.
 */
export interface StagePlan {
  /** The finish line, in `s`. */
  length: number
  /** One plan per period, enough of them to reach the finish. */
  periods: readonly PeriodPlan[]
  /**
   * Which lane a barrel blocks. 'turn' rotates by period, as the endless
   * course does. 'paired' takes it from the bend after it: the open branch of
   * a fork, so the runner cannot already be standing in the answer, and the
   * middle before a gate, which leaves one lane that answers both.
   */
  barrels: 'turn' | 'paired'
  /** The most coins one run holds, up to `COIN_MAX`. */
  coinMax: number
}

/** The obstacle at a global index, including indices before the start. */
export function obstacleAt(index: number): Obstacle {
  return OPENING_COURSE.obstacleAt(index)
}

/**
 * The first obstacle index still at or ahead of `s - behind`.
 *
 * The presentation pools a few obstacle meshes and reassigns them by index;
 * this keeps the oldest one out of the picture instead of popping in front of
 * the camera. It is also how a check walks the schedule.
 */
export function firstObstacleIndex(s: number, behind = 0): number {
  return OPENING_COURSE.firstObstacleIndex(s, behind)
}

/** Whether the runner has hit `obstacle`, whatever kind it is. */
export function hitsObstacle(player: Player, obstacle: Obstacle): boolean {
  switch (obstacle.kind) {
    case 'hurdle':
      return hitsHurdle(player, obstacle.s)
    case 'arch':
      return hitsArch(player, obstacle.s)
    case 'pit':
      return hitsPit(player, obstacle.s)
    case 'barrel':
      return hitsBarrel(player, obstacle.s, obstacle.lane)
  }
}

// ----------------------------------------------------------------- course
//
// A `Track` is only a layout. `createCourse` binds the walk and the schedule
// to it once, so a game can hand the rules a different shape without any of
// them knowing which track they are on. The module-level exports below are
// the opening track's, so the tests, the thumbnail and the title screen keep
// the course they always had.

/** A demand's span of `s`, for placing a respawn clear of it. */
export interface DemandSpan {
  start: number
  end: number
}

// -------------------------------------------------------------------- coins
//
// Coins are optional pickups, not demands: they cost no input and cannot be
// failed, so they do not spend a beat. A run hangs off a demand — one per
// chunk — and sits in the clear window after it, in the middle lane only. The
// middle is the one lane from which every demand (a gate's inside lanes, a
// barrel's two, a fork's single open branch) is one lane move away, so one
// bound covers every next demand: LANE_TIME + REACTION, the course's own lane
// bound. An outer-lane coin before a fork would need two moves.

/** The lane every coin sits in. */
export const COIN_LANE: Lane = 0

/** The gap between the coins of one run: one lane width. */
export const COIN_SPACING = 1.2

/** The most coins one run holds; a tight window gets fewer. */
export const COIN_MAX = 3

/**
 * How much clear road a coin run leaves after the demand before it.
 *
 * Reachability, not fairness: a coin the player cannot get to is decoration.
 * `LANE_TIME` is one lane move from wherever the previous demand left them.
 */
export const COIN_GAP = LANE_TIME

/**
 * How much clear road a coin run leaves before the next demand.
 *
 * A player who takes a middle coin is one lane from every answer the next
 * demand can ask for, so this is the lane bound the course already uses
 * (DESIGN.md bound 3): a move plus a reaction.
 */
export const COIN_LEAD = LANE_TIME + REACTION

/** Presentation: a coin's radius, height and spin, in world units. */
export const COIN_RADIUS = 0.18
export const COIN_HEIGHT = 0.45
export const COIN_SPIN = 2.4

/** One coin: where it is on the deck, and the lane it rewards. */
export interface Coin {
  /** Absolute `s`. */
  s: number
  lane: Lane
}

/**
 * What the next demand asks for, so a coin run can refuse the middle.
 *
 * 'clear' is a stage's empty slot, or a bend past its finish: nothing to
 * answer. The endless course has neither.
 */
export type CoinNextKind = ObstacleKind | 'gate' | 'fork' | 'clear'

/**
 * The window after one demand, and the run in it.
 *
 * `coins` is empty when the window is too tight for even one coin, before a
 * fork (the middle is the gap) or before a barrel in the middle lane. The
 * fields are still filled in so a check can see why.
 */
export interface CoinRun {
  /** The chunk of the demand the window follows. */
  index: number
  prev: DemandSpan
  next: DemandSpan
  nextKind: CoinNextKind
  /** The lane the next demand blocks (a barrel's lane); 0 for the others. */
  nextLane: Lane
  coins: readonly Coin[]
}

/**
 * The angle a coin is turned to.
 *
 * Under reduced motion the spin stops, but at three-quarters face rather than
 * edge-on: a flat disc seen from the edge is a line, which is how this repo
 * has shipped invisible art before.
 */
export function coinAngle(elapsed: number, reduced: boolean, phase: number): number {
  return reduced ? 0.35 : elapsed * COIN_SPIN + phase
}

/**
 * The coins a step from `from` to `to` crosses.
 *
 * A crossing, not a proximity: a respawn can put the runner down next to a
 * coin it skipped, and a pickup radius would take it. `from` is exclusive and
 * `to` inclusive, so a runner standing exactly on a coin has not crossed it,
 * and a step backwards takes nothing.
 */
export function coinsCrossed(
  coins: readonly Coin[],
  from: number,
  to: number,
  lane: Lane,
  taken?: ReadonlySet<number>,
): Coin[] {
  if (to <= from) return []
  return coins.filter(
    (coin) => coin.lane === lane && coin.s > from && coin.s <= to && !taken?.has(coin.s),
  )
}

/**
 * Every run whose window can hold a coin crossed by a step.
 *
 * A run hangs off the chunk *before* its window, so the walk starts one chunk
 * back: a coin just past a gate is in the next chunk's `s` range but in the
 * previous chunk's run. Getting this wrong loses a run at every boundary.
 */
export function runsBetween(course: Course, from: number, to: number): CoinRun[] {
  if (to <= from) return []
  const first = Math.max(0, course.chunkAt(from).index - 1)
  const last = course.chunkAt(to).index
  const runs: CoinRun[] = []
  for (let index = first; index <= last; index++) runs.push(course.coinRunAt(index))
  return runs
}

/** Everything a game needs to walk one track. */
export interface Course {
  readonly layout: readonly ChunkSpec[]
  readonly period: number
  readonly bends: readonly BendSpec[]
  /** The `s` of the finish line, or Infinity for a course with no end. */
  readonly finish: number
  /**
   * How many obstacles there are: Infinity with no stage. `obstacleAt` throws
   * past it, so a pool that reads a few ahead has to stop here.
   */
  readonly obstacleCount: number
  poseAt(s: number): Pose
  chunkAt(s: number): ChunkRef
  chunkFrom(index: number): ChunkRef
  forkAt(ref: ChunkRef): Fork | null
  /** Whether a bend has its gate: not one that forks, nor one past the finish. */
  gateAt(ref: ChunkRef): boolean
  hitsGate(player: Player): boolean
  hitsFork(player: Player, fork?: Fork | null): ForkHit | null
  obstacleAt(index: number): Obstacle
  firstObstacleIndex(s: number, behind?: number): number
  /** The window after `index`'s demand, and the coins in it. */
  coinRunAt(index: number): CoinRun
  /** The first chunk whose window is still ahead of (or just behind) `s`. */
  firstCoinRunIndex(s: number, behind?: number): number
  /** The demand whose span contains `at`, or null between demands. */
  demandAt(at: number): DemandSpan | null
  /** How many demands a step from `from` to `to` leaves behind it. */
  demandsPassed(from: number, to: number): number
  /**
   * The distance to come back to after a crash at `at`.
   *
   * Just past the demand that took the life, with at least a beat before the
   * next one — see `respawnAt` inside `createCourse`.
   */
  respawnAt(at: number): number
}

/**
 * Binds the path and the obstacle schedule to one track's layout.
 *
 * With a stage, its plan replaces the endless mix, and the course ends. A
 * demand that would not be over by the finish is left out, so nothing past
 * the line can end a run: there is no rule about the finish anywhere else.
 */
export function createCourse(track: Track, stage?: StagePlan): Course {
  const { layout } = track
  const period = layout.reduce((sum, chunk) => sum + chunk.length, 0)
  const finish = stage ? stage.length : Infinity
  if (stage && stage.periods.length * period < finish) {
    throw new Error(`a stage ${finish} u long needs more than ${stage.periods.length} periods`)
  }
  const bends = layout.filter((chunk): chunk is BendSpec => chunk.kind === 'bend')
  // The turns cancel, so the period ends at heading 0 and the next one is this
  // displacement from it, not a rotation.
  const periodOffset = walk(layout, period)

  function poseAt(s: number): Pose {
    const cycle = Math.floor(s / period)
    const pose = walk(layout, s - cycle * period)
    return {
      x: pose.x + cycle * periodOffset.x,
      z: pose.z + cycle * periodOffset.z,
      heading: pose.heading,
    }
  }

  /** The chunk at a global index, including indices before the start. */
  function chunkFrom(index: number): ChunkRef {
    const cycle = Math.floor(index / layout.length)
    const i = index - cycle * layout.length
    const spec = layout[i]
    return { index, cycle, spec, start: cycle * period + spec.start }
  }

  /** The chunk a distance `s` is inside. */
  function chunkAt(s: number): ChunkRef {
    const cycle = Math.floor(s / period)
    let rem = s - cycle * period
    let i = 0
    while (i < layout.length - 1 && rem >= layout[i].length) {
      rem -= layout[i].length
      i++
    }
    return chunkFrom(cycle * layout.length + i)
  }

  /** Whether a period forks one of its bends. */
  function forks(cycle: number, bendIndex: number): boolean {
    if (stage) return stage.periods[cycle]?.forks.includes(bendIndex) ?? false
    return cycle >= 1 && (cycle - 1) % bends.length === bendIndex
  }

  function forkAt(ref: ChunkRef): Fork | null {
    if (ref.spec.kind !== 'bend') return null
    const bendIndex = bends.findIndex((bend) => bend.start === ref.spec.start)
    if (bendIndex < 0 || !forks(ref.cycle, bendIndex)) return null
    const bend = bends[bendIndex]
    if (ref.start + bend.length > finish) return null
    return {
      bend: ref,
      entry: ref.start,
      exit: ref.start + bend.length,
      wall: ref.start + bend.length - FORK_WALL_INSET,
      open: bend.outside,
      closed: (-bend.outside) as Lane,
    }
  }

  function gateAt(ref: ChunkRef): boolean {
    if (ref.spec.kind !== 'bend' || ref.start + BEND_GATE_LENGTH > finish) return false
    // A fork replaces the gate with a choice between two branches; the outside
    // lane is open past it, so there is no wall at the entry to hit.
    return forkAt(ref) === null
  }

  function hitsGate(player: Player): boolean {
    const ref = chunkAt(player.s)
    if (!gateAt(ref)) return false
    if (player.s - ref.start >= BEND_GATE_LENGTH) return false
    return player.lane === ref.spec.outside
  }

  function hitsFork(
    player: Player,
    fork: Fork | null = forkAt(chunkAt(player.s)),
  ): ForkHit | null {
    if (!fork || player.s < fork.entry || player.s > fork.exit) return null
    if (player.lane === 0) return 'gap'
    if (player.lane === fork.closed && player.s >= fork.wall - FORK_WALL_REACH) return 'fork'
    return null
  }

  const offsets = track.obstacleOffsets
  const obstaclesPerPeriod = offsets.length

  /** The lane a stage's barrel blocks: by turn, or from the bend after it. */
  function stageBarrelLane(cycle: number, slot: number): Lane {
    if (stage?.barrels !== 'paired') return barrelLane(cycle)
    const straights = layout.flatMap((chunk, i) => (chunk.kind === 'straight' ? [i] : []))
    return forkAt(chunkFrom(cycle * layout.length + straights[slot] + 1))?.open ?? 0
  }

  /**
   * A stage's obstacles, by slot. Only the filled ones, numbered in order, so
   * the pool that draws three ahead is never handed an empty one.
   */
  const staged = new Map<number, Obstacle>()
  if (stage) {
    stage.periods.forEach((plan, cycle) => {
      offsets.forEach((offset, slot) => {
        const kind = plan.slots[slot]
        const s = cycle * period + offset
        if (!kind || s + DEMAND_REACH > finish) return
        const lane = kind === 'barrel' ? stageBarrelLane(cycle, slot) : 0
        staged.set(cycle * obstaclesPerPeriod + slot, { index: staged.size, s, kind, lane })
      })
    })
  }
  const stagedList = [...staged.values()]
  const obstacleCount = stage ? stagedList.length : Infinity

  /** What a slot holds, or null where a stage leaves it clear. */
  function obstacleIn(cycle: number, slot: number): Obstacle | null {
    const at = cycle * obstaclesPerPeriod + slot
    if (stage) return staged.get(at) ?? null
    const kind = mixFor(cycle)[slot]
    return {
      index: at,
      s: cycle * period + offsets[slot],
      kind,
      lane: kind === 'barrel' ? barrelLane(cycle) : 0,
    }
  }

  function obstacleAt(index: number): Obstacle {
    const cycle = Math.floor(index / obstaclesPerPeriod)
    const obstacle = stage
      ? stagedList[index]
      : obstacleIn(cycle, index - cycle * obstaclesPerPeriod)
    if (!obstacle) throw new RangeError(`no obstacle ${index}: the stage has ${obstacleCount}`)
    return obstacle
  }

  function firstObstacleIndex(s: number, behind = 0): number {
    if (stage) {
      const at = stagedList.findIndex((obstacle) => obstacle.s >= s - behind)
      return at < 0 ? stagedList.length : at
    }
    let index = Math.max(0, Math.floor((s - behind) / period) * obstaclesPerPeriod)
    while (obstacleAt(index).s < s - behind) index++
    return index
  }

  // ---------------------------------------------------------------- coins

  /** The demand one chunk owns: its obstacle's span, or its gate/fork. */
  function demandOf(ref: ChunkRef): DemandSpan | null {
    if (ref.spec.kind === 'bend') {
      if (forkAt(ref)) return { start: ref.start, end: ref.start + ref.spec.length }
      return gateAt(ref) ? { start: ref.start, end: ref.start + BEND_GATE_LENGTH } : null
    }
    const slot = slotOf(ref)
    if (slot === null || slot >= offsets.length) return null
    const obstacle = obstacleIn(ref.cycle, slot)
    if (!obstacle) return null
    return { start: obstacle.s - DEMAND_REACH, end: obstacle.s + DEMAND_REACH }
  }

  /**
   * The same, for a coin window's two ends, which every chunk has.
   *
   * A chunk that asks for nothing is a point: a clear straight's is its slot,
   * so the road there holds a run before it and another after.
   */
  function demandSpanOf(ref: ChunkRef): DemandSpan {
    const slot = ref.spec.kind === 'bend' ? null : slotOf(ref)
    const point = slot === null ? ref.start : ref.cycle * period + offsets[slot]
    return demandOf(ref) ?? { start: point, end: point }
  }

  /** What a chunk asks for; a coin run reads the demand after it. */
  function nextDemandOf(ref: ChunkRef): { span: DemandSpan; kind: CoinNextKind; lane: Lane } {
    const span = demandSpanOf(ref)
    if (ref.spec.kind === 'bend') {
      return { span, kind: forkAt(ref) ? 'fork' : gateAt(ref) ? 'gate' : 'clear', lane: 0 }
    }
    const obstacle = obstacleIn(ref.cycle, slotOf(ref) ?? 0)
    return { span, kind: obstacle?.kind ?? 'clear', lane: obstacle?.lane ?? 0 }
  }

  function coinRunAt(index: number): CoinRun {
    const prev = demandSpanOf(chunkFrom(index))
    const next = nextDemandOf(chunkFrom(index + 1))
    const run: CoinRun = {
      index,
      prev,
      next: next.span,
      nextKind: next.kind,
      nextLane: next.lane,
      coins: [],
    }
    // There is no window before the run's first demand, and the middle lane is
    // a demand's answer at neither a fork (it is the gap) nor a middle barrel.
    if (index < 0) return run
    if (next.kind === 'fork') return run
    if (next.kind === 'barrel' && next.lane === COIN_LANE) return run
    // Earliest placement: the outbound lead is the safety-critical one, so the
    // run takes the first legal start and gives the rest of the window away.
    const earliest = distanceAtTime(timeToDistance(prev.end) + COIN_GAP)
    const latest = Math.min(
      distanceAtTime(timeToDistance(next.span.start) - COIN_LEAD),
      // A stage's last coin is a coin's gap short of the line, not on it.
      finish - COIN_SPACING,
    )
    if (latest < earliest) return run
    const count = Math.min(
      stage ? Math.min(stage.coinMax, COIN_MAX) : COIN_MAX,
      Math.floor((latest - earliest) / COIN_SPACING + 1e-9) + 1,
    )
    return {
      ...run,
      coins: Array.from({ length: count }, (_, i) => ({
        s: earliest + i * COIN_SPACING,
        lane: COIN_LANE,
      })),
    }
  }

  function firstCoinRunIndex(s: number, behind = 0): number {
    return Math.max(0, chunkAt(Math.max(0, s - behind)).index)
  }

  // -------------------------------------------------------------- respawn
  //
  // Where a life puts the runner back. A demand is a span of `s`: an
  // obstacle's body, a bend's gate for its first three units, and a fork for
  // its whole bend (the middle lane is a hole the length of it). A crash is
  // answered on the spot: the respawn goes just past the demand that took the
  // life, so the run carries on instead of meeting the same wall again.

  /** Which obstacle slot a straight holds, or null for a bend. */
  function slotOf(ref: ChunkRef): number | null {
    const i = ref.index - ref.cycle * layout.length
    if (layout[i].kind !== 'straight') return null
    let slot = 0
    for (let k = 0; k < i; k++) if (layout[k].kind === 'straight') slot++
    return slot
  }

  /** Every demand whose span falls in the window `[from, to]`. */
  function demandsNear(from: number, to: number): DemandSpan[] {
    const spans: DemandSpan[] = []
    const last = chunkAt(to).index
    for (let index = chunkAt(from).index; index <= last; index++) {
      const span = demandOf(chunkFrom(index))
      if (span) spans.push(span)
    }
    return spans.sort((a, b) => a.start - b.start)
  }

  function demandAt(at: number): DemandSpan | null {
    const spans = demandsNear(Math.max(0, at - period), at + period)
    return spans.find((span) => at >= span.start && at <= span.end) ?? null
  }

  /**
   * A demand is behind the runner once they are past its end, so `from` is
   * inside the count and `to` is not. A fork ends where the next chunk starts,
   * which is why the walk begins a chunk back.
   */
  function demandsPassed(from: number, to: number): number {
    if (to <= from) return 0
    const last = chunkAt(to).index
    let count = 0
    for (let index = Math.max(0, chunkAt(Math.max(0, from)).index - 1); index <= last; index++) {
      const span = demandOf(chunkFrom(index))
      if (span && span.end >= from && span.end < to) count++
    }
    return count
  }

  /**
   * The distance a crash comes back to.
   *
   * The runner comes back just beyond the demand that took the life, so the
   * run carries on from the spot rather than re-running what it has already
   * failed. Where the next demand is closer than a beat — the gap after a
   * fork's exit is the only one — that one is stepped over too, and no
   * further: the score does not take the ground either move covers. A crash
   * is always inside a demand; anywhere else returns the spot itself.
   */
  function respawnAt(at: number): number {
    if (at <= 0) return 0
    const spans = demandsNear(Math.max(0, at - 2 * period), at + 3 * period)
    const killer = spans.find((span) => at >= span.start && at <= span.end)
    if (!killer) return at
    // Normally just past the demand: a life moves the runner on, it does not
    // carry them through the course. Where the next demand is closer than a
    // beat — the gap after a fork's exit is the only one — that one is stepped
    // over too, and no further: the score does not take the ground either move
    // covers.
    let p = killer.end + RESPAWN_GAP
    for (let step = 0; step < 8; step++) {
      const next = spans.find((span) => span.start >= p - 1e-9)
      if (!next) return p
      if (timeToDistance(next.start) - timeToDistance(p) >= BEAT - 1e-9) return p
      p = next.end + RESPAWN_GAP
    }
    return p
  }

  return {
    layout,
    period,
    bends,
    finish,
    obstacleCount,
    poseAt,
    chunkAt,
    chunkFrom,
    forkAt,
    gateAt,
    hitsGate,
    hitsFork,
    obstacleAt,
    firstObstacleIndex,
    coinRunAt,
    firstCoinRunIndex,
    demandAt,
    demandsPassed,
    respawnAt,
  }
}

const OPENING_COURSE = createCourse(OPENING)

/** The opening track's pose. */
export function poseAt(s: number): Pose {
  return OPENING_COURSE.poseAt(s)
}

/** The opening track's chunk at a global index. */
export function chunkFrom(index: number): ChunkRef {
  return OPENING_COURSE.chunkFrom(index)
}

/** The opening track's chunk at a distance `s`. */
export function chunkAt(s: number): ChunkRef {
  return OPENING_COURSE.chunkAt(s)
}

/** The opening track's coin run after a demand. */
export function coinRunAt(index: number): CoinRun {
  return OPENING_COURSE.coinRunAt(index)
}

/** The opening track's first coin window at or behind `s`. */
export function firstCoinRunIndex(s: number, behind = 0): number {
  return OPENING_COURSE.firstCoinRunIndex(s, behind)
}

// ------------------------------------------------------------------ player

export interface Player {
  /** Distance down the deck. */
  s: number
  /** Lateral offset from the deck's centre. Positive is screen right. */
  x: number
  /** Height above the deck: zero on the ground, the jump's parabola in the air. */
  y: number
  /** The lane `x` is nearest, kept up to date by `stepPlayer`. */
  lane: Lane
  /** The lane the player has asked for; `x` eases toward its centre. */
  goal: Lane
  /** Seconds since the slide started, or -1 while standing. */
  slideTime: number
  /** Seconds since take-off; 0 while on the deck. */
  airTime: number
  /** True from take-off until the parabola lands. */
  airborne: boolean
}

export function createPlayer(): Player {
  return { s: 0, x: 0, y: 0, lane: 0, goal: 0, slideTime: -1, airTime: 0, airborne: false }
}

/**
 * Asks for one lane to the left or right.
 *
 * A tap moves the request; `x` follows at LANE_RATE, so the lane-arrival time
 * the generator is built on is the time the player actually gets. The outer
 * lanes are the ends: a tap outward from lane 1 is ignored rather than taking
 * the runner to the kerb, which is not a lane the course ever asks about.
 */
export function requestLane(player: Player, direction: -1 | 1): void {
  const next = player.goal + direction
  player.goal = (next < 0 ? -1 : next > 0 ? 1 : 0) as Lane
}

/** Which lane a lateral offset sits in. The boundary is halfway between. */
export function laneAt(x: number): Lane {
  const lane = Math.round(x / LANE_WIDTH)
  return lane < 0 ? -1 : lane > 0 ? 1 : 0
}

/** Keeps the runner's centre on the deck. */
export function clampToDeck(x: number): number {
  const limit = DECK_HALF - EDGE_MARGIN
  return Math.min(Math.max(x, -limit), limit)
}

/**
 * Advances the player one frame.
 *
 * `x` moves toward the lane `goal` at LANE_RATE itself rather than easing
 * into it, so the lane bound in DESIGN.md is the rate the player actually
 * achieves. The lane is re-read from `x` after the move: a gate is hit by the
 * body that is drawn, not by the lane that was asked for.
 *
 * `jump` and `slide` are one-frame requests from the input. A jump only takes
 * off from the deck (holding it through a jump does not double-jump), and its
 * height is sampled from the parabola so a long frame cannot flatten the arc.
 * A slide starts on the deck, stands the runner up to jump, and does nothing
 * while one is already running.
 */
export function stepPlayer(
  player: Player,
  speed: number,
  dt: number,
  jump = false,
  slide = false,
): void {
  if (jump && !player.airborne) {
    player.airborne = true
    player.airTime = 0
    player.y = 0
    // Standing up is part of the jump: a slide does not carry into the air.
    player.slideTime = -1
  }
  if (slide && !player.airborne && player.slideTime < 0) player.slideTime = 0

  player.s += speed * dt

  const target = player.goal * LANE_WIDTH
  const gap = target - player.x
  const step = LANE_RATE * dt
  player.x = Math.abs(gap) <= step ? target : player.x + Math.sign(gap) * step
  player.lane = laneAt(player.x)

  if (player.slideTime >= 0) {
    player.slideTime += dt
    if (player.slideTime >= SLIDE_TIME) player.slideTime = -1
  }

  if (!player.airborne) return
  player.airTime += dt
  if (player.airTime >= AIR_TIME) {
    player.airTime = 0
    player.airborne = false
    player.y = 0
    return
  }
  player.y = JUMP_V0 * player.airTime - 0.5 * GRAVITY * player.airTime * player.airTime
}
