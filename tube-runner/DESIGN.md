# Tube Runner — Course Repurpose (draft)

Status: **in progress**. Milestones 1–4 are built: the straight deck, the
jump over a hurdle, the bends with their gate, and the lanes with tap and
swipe controls and the arches, at the opening speed and at the cap. The
course mix, scoring and the recaptured card are still proposals. The ring/gap
loop is replaced by a three-lane obstacle course inside the tunnel: jump,
take the bend, slide under. The look and the fairness discipline stay.

## Why

The ring game's difficulty is a bounded random walk. `reachableDelta` caps how
far a gap may move per ring and `MIN_DELTA` floors it, so the sequence can vary
but never escalate; speed saturates at `SPEED_CAP` = 14 u/s after 32 rings and
then the same four-second loop repeats for ever. The variety has to come from
more verbs and a course, not from more rings.

The old thesis survives. It was *the thing that can end the run resolves late*
— the fog eating a ring. It becomes the tunnel wall hiding what is past the
bend.

## Track space

The player is three numbers, and the rules only ever see those:

| | meaning | units |
|---|---|---|
| `s` | distance along the course | u |
| `x` | lateral offset from the deck's centre | u |
| `y` | height above the deck | u |

`course.ts` (new, no three.js, `qa:units`-shaped) owns `s`, `x`, `y`, the
speed curve, the generator and every collision test. `game.ts` maps `s` to a
point and a heading on the path, and places the runner, camera, deck and
tunnel from it. **Curvature never enters a rule.** A bend is path data.

| today | becomes |
|---|---|
| `track.ts` gap walk, `clearsRing` | `course.ts`: demands in track space |
| `game.ts` tube + rings + camera | path renderer, chunk pool, chase camera |
| `follow.ts` angle spring | heading spring, same maths, retargeted |

The deck is a flat ribbon 3.6 u wide; its edges meet the 2.2 u tube wall 55°
either side of the bottom, so the tunnel's lower walls become the course's
kerbs. Bends are the tunnel's centreline curving in the horizontal plane, at a
constant radius. Chunks are recycled ahead of the player exactly as rings are
now: one straight, one 30° left, one 30° right, one 45° of each, pooled and
re-placed by an integrated heading so joins meet without a gap or an
allocation.

## Constants (proposed, all derived below)

| Name | Value | Source |
|---|---|---|
| `LANE_WIDTH` | 1.2 u | 3 lanes on a 3.6 u deck |
| `LANE_RATE` | 4.5 u/s | 0.267 s per lane |
| `REACTION` | 0.25 s | turn-around time, kept out of every bound |
| `GRAVITY` | 30 u/s² | apex and airtime below |
| `JUMP_V0` | 7 u/s | apex 0.82 u, airtime 0.467 s |
| `HURDLE_DEPTH` | 0.6 u | a beat, not a wall |
| `RUNNER_DEPTH` | 0.2 u | the box body |
| `SLIDE_TIME` | 0.45 s | body 0.5 → 0.25 u, 0.1 s to duck |
| `BEAT` | 0.8 s | one demand per beat, at most |
| `BEND_RADIUS` | 16 u | 45° of arc is 12.6 u, 0.9 s at the cap |

## Bounds and their tests

Each bound is arithmetic, lives beside the course generator, and has a control
that **must** fail — the repo's rule, and the reason #130's rail check stayed
green while the rails stopped recycling.

### 1. A jump clears a hurdle at every speed

Feet are above `h` while `y(t) = v0 t − ½ g t² ≥ h`, i.e. for
`t_hi − t_lo = (2 / g) √(v0² − 2 g h)`: 0.353 s at h = 0.35. The hurdle
is under the runner for `(HURDLE_DEPTH + RUNNER_DEPTH) / v`, 0.114 s at
7 u/s and 0.057 s at 14. Clearance is 0.239 s at the slowest, 0.296 s at
the cap.

**Test:** `jump_test.ts` steps the parabola at 240, 60 and 12 Hz, lands it, and
requires the start-time window ≥ 0.15 s at every speed in [7, 14].
**Control:** `JUMP_V0` 5.5 (apex 0.50) fails at 7 u/s.

### 2. The next demand is a time, not a distance

Speed cancels out of every bound above, so the generator works in **seconds**:
at most one demand per `BEAT`. One beat must fit the longest recovery —
airtime 0.467 + reaction 0.25 = 0.717 s — so 0.8 s. A lane change fits too:
0.267 + 0.25 = 0.517 s.

**Test:** `bend_test.ts` builds two periods of every demand — hurdles, arches
and gates — and requires each consecutive pair to be ≥ `BEAT` at the cap; the
touch suite plays a run to 14 u/s answering each one. **Control:** the old 6 u
ring spacing at 14 u/s is 0.43 s.

### 3. A lane change arrives

`LANE_RATE` fixes the move at 0.267 s; the generator never asks for a
second lane in under `LANE_RATE⁻¹ + REACTION`. Easing the *visual* is
allowed now — the old "no easing" note was about an angular rate feeding
the fairness bound, and the bound here is lane-arrival time, which easing
cannot change.

**Test:** the same `course_test.ts` sweep, plus a touch check that a tap's hold
lands in the next lane within one beat.

### 4. A bend gate is visible and reachable

The bend's outside half is walled for its first 3 u, so a left bend demands the
inside two lanes at its entry. The gate is therefore one more lane demand and
is covered by bound 2. It must also be *seen*: the entry is visible from the
previous demand's position (one beat away, 5.6–11.2 u), and a 45° bend at
R = 16 offsets the outer wall by only 4.7 u, so it cannot hide its own gate.

**Test:** `bend_test.ts`, in 2D: for every bend variant and speed, the gate's
normal faces the approach from the previous demand point and the required lane
move fits in the distance to the entry. **Control:** a 60° bend with the gate
3 u after entry fails both.

### 5. A slide clears an arch

The body is 0.5 u; sliding halves it to 0.25 for 0.45 s after 0.1 s of duck.
The arch is 0.6 deep, so it is overhead for 0.114 s at 7 u/s — 0.336 s of slack,
0.24 s after the duck. **Test:** `jump_test.ts` (same file) steps slide and
arch; **control:** `SLIDE_TIME` 0.2 fails at 7 u/s.

### 6. A hazard is never behind another hazard

After a bend, hazards may be hidden until the corner is turned — that is the
point — but never closer than one beat past the exit. **Test:** `bend_test.ts` asserts the first demand after a bend is ≥ `BEAT`
after the path's exit `s`.

## What is kept, and what goes

| | Fate |
|---|---|
| `stage3d.ts`, fog, vignette, lamp, runner rig and run cycle | kept |
| `angleDelta`, `normaliseAngle`, `seededRandom`, `speedAt`'s shape | kept |
| `follow.ts` spring | deleted with the ring loop; the camera is a direct chase |
| HUD shell, `save.ts` envelope, audio synth | kept with new labels |
| recycle-never-allocate discipline | kept, extended to chunks |
| `clearsRing`, `GAP_HALF`, `PLAYER_HALF` | deleted |
| `nextGap`, `reachableDelta` | rewritten as bounds 1–6 |
| ring pool and geometry | deleted; one gate arch may survive as scenery |
| the lighting tone table | **redrawn** for a deck whose normal is +Y |
| `track_test.ts`'s ring bound | deleted with `track.ts`; the bounds are `course_test.ts`, `jump_test.ts` and `bend_test.ts` |
| `qa/touch/tube-runner.mjs` | rewritten except canvas/fit/back/sound |
| `thumbnail.mjs` pose | rewritten: mid-jump at a hurdle, ring-free |

The hold-zone and `runnerScreen` checks survive, retargeted to lanes.

The rail-recycle defect this document used to open with went with the rails:
there is no rail dash left to recycle. The deck's dashes are part of each
chunk, phased by the chunk's own `s`.

## Score and save

Score is distance, not rings. `SAVE_VERSION` goes to 2 and a v1 best is treated
as never played, as Minigolf's course change did — an old 40-ring best must not
sit unbeatably on a distance score. `SAVE_KEY` and the `/games/tube-runner/`
URL do not change unless the game is renamed, and renaming breaks both.

## Milestones

0. **Ship the defects.** Fix the rail recycle; add pause (`P`/`Escape`, a HUD
   button, a frozen loop). Independent of the repurpose.
1. **Track space on a straight deck.** Same speed curve, no hazards, no rings.
   Acceptance: canvas/fit/sound checks green, the frame holds on the harness's
   phone viewport, and the chunk pool count is constant after load. Screenshot
   at phone size before calling the look done.
2. **Jump and one hurdle**, keyboard only. Acceptance: `jump_test.ts` bounds,
   plus a touch check that clears a hurdle at 7 and at 14 u/s. The check must
   fail against the bound-1 control.
3. **Bends and the gate.** Acceptance: `bend_test.ts`; a touch check takes a
   bend in the inside lane and crashes in the outside one — and goes green on
   the straight-course control.
4. **Lanes, swipe jump/slide, arches.** Acceptance: one demand per beat is
   playable by thumb, slide clears an arch at both speeds, and the old ring
   checks are deleted rather than left passing.
5. **The course proper.** Obstacle mix (hurdle, arch, pit, bend wall, barrel),
   escalation past the old 32-ring wall by *unlocking hazard types*, scoring,
   `SAVE_VERSION` 2, recaptured card.
6. **Forks**, only if 1–5 hold: a Y chunk, both branches bounded, and a check
   that the wrong branch is fatal rather than silent.

## Open decisions

Three lanes or free lateral? One hit or three hearts? Bend-as-gate (cheap,
recommended) or forks? Keep a ring arch as scenery or drop the motif? Keep the
name — the tunnel is still the world — or rename and retire the URL?
