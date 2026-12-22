# Deck Runner — Course Repurpose (draft)

> Renamed from Tube Runner. The folder, URL and save key keep the original
> `tube-runner` slug, so existing best distances survive the name change.

Status: **milestones 1–8 built**. The straight deck, the jump over a hurdle,
the bends with their gate, the lanes with tap and swipe controls and the
arches, the course proper — the pit, the barrel, an obstacle mix that escalates
by period, a distance score saved as version 2 — and the fork: one bend per
period splits into two branches, the outside one open and the inside one a
dead end. Both branches' deaths are named on the over panel with a line of
advice, and the hub card is the split itself. The saved best is a white band
across the deck, shown beside the live distance, and reaching it flashes the
HUD and plays a chime. The ring/gap loop is replaced by a three-lane
obstacle course inside the tunnel: jump, take the bend, slide under, dodge the
barrel, pick the open fork. The look and the fairness discipline stay. Both
tracks are selectable from the title, and each keeps its own best distance,
best coin haul and run count; a v2 save moves its one record to the opening
track.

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
| `PIT_DEPTH` | 1.2 u | 0.267 s take-off window at 7 u/s |
| `BARREL_HEIGHT` | 1.4 u | above the 0.82 u apex plus the 0.5 u body |
| `BARREL_DEPTH` | 0.6 u | a lane's width of trouble |
| `BEAT` | 0.8 s | one demand per beat, at most |
| `BEND_RADIUS` | 16 u | 45° of arc is 12.6 u, 0.9 s at the cap |
| `FORK_WALL_DEPTH` | 0.6 u | a gate's depth; 114 ms under the body at 7 u/s |
| `FORK_WALL_INSET` | 0.6 u | the wall stands this far before the bend's exit |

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

**Test:** `bend_test.ts` builds two periods of every demand — hurdles, arches,
forks and gates — and requires each consecutive pair to be ≥ `BEAT` at the cap;
the touch suite plays a run to 14 u/s answering each one. **Control:** the old 6
u ring spacing at 14 u/s is 0.43 s.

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
after the path's exit `s`; `fork_test.ts` holds the fork's own exit.

### 7. A jump clears a pit

The pit is 1.2 u deep and the body is 0.2, so it is under the runner for
`(1.2 + 0.2) / v`: 0.2 s at the opening speed and 0.1 s at the cap. The airtime
is 0.467 s, so the take-off window is 0.267 s at 7 u/s and 0.367 s at 14. Any
height clears; landing inside is the hit, which is why the rule reads the deck
rather than a clearance height.

**Test:** `jump_test.ts` steps the parabola over a real pit at 240, 60 and
20 Hz — 20 is the slowest the game's clamped loop can step. **Control:** a
3.2 u pit fails the 150 ms window at 7 u/s.

### 8. A barrel asks for a lane, and the gate after it leaves one

The barrel blocks one lane and stands 1.4 u, above the 1.32 u a jump reaches
(apex 0.82 plus the body 0.5), so neither jump nor slide answers it. The gate
after each barrel walls one outside lane, so two are open and at least one is
never the barrel's lane. The first barrel is in the middle, where the player
who never steers is, so the first one is felt.

**Test:** `course_test.ts` holds the barrel's height above the apex plus body,
the lane rule, the middle-lane first barrel and the rotation through all three
lanes, and the gate after every obstacle a beat away; `bend_test.ts` holds the
demand spacing with the new kinds. **Control:** the hurdle is the same test's
counter-example — the same jump clears a 0.35 u bar and does not clear the
barrel.

### 9. A fork has two bounded branches, and the wrong one is fatal

The middle lane is a gap for the whole bend, so the deck splits into the two
outer branches. Each is 1.2 u, the runner is 0.5, and the gap is the third
lane. The outside branch is open; the inside one is walled 0.6 u before the
bend's exit. The wall is 1.7 u tall, above the 1.32 u a jump reaches, and is a
lane rule: neither jump nor slide is an answer. The gap is the space between
two decks, not a pit, and is fatal at any height too. The entry is the bend's
start, the gate's old demand, so bounds 2 and 6 are unchanged; the wall is a
consequence inside the wrong branch.

**Test:** `fork_test.ts` rotates the four bends, holds the entry, exit and
wall, both branches and the gap, and plays the closed branch at 240, 60 and 20
Hz and every speed from 7 to 14. **Control:** a fork with its wall removed runs
the inside branch through silently; the fatal check must fail against it.

## The escalating mix

Each period still holds four obstacle slots, one in each straight, so no gap
falls under a beat. What changes is which four:

| Period | 16 u | 50 u | 86 u | 127 u |
|---|---|---|---|---|
| 0 | hurdle | hurdle | arch | barrel |
| 1 | pit | hurdle | arch | barrel |
| 2 | barrel | pit | arch | hurdle |
| 3 | pit | barrel | arch | hurdle |
| 4+ | period 1 onward, repeating | | | |

The first period is the milestone-4 tutorial plus the first barrel. From the
second period the pit joins and the pit and barrel trade places, so all four
kinds are met every period after 154 u. The speed caps at 192 u (the old
game's 32nd ring); this table is what the course does after that instead of
repeating one loop for ever.

## The runner

`runner.ts` is the figure and its poses: a hooded jacket, a pack, headphones
and trainers, on a skeleton with knees, elbows, ankles, a waist and a neck.
`game.ts` picks a pose and places it. The camera is behind the runner, so the
back carries the character, and it is 78 pixels tall on a phone, so the head,
the pack and the shoes are drawn larger than life.

A pose is a set of joint angles, so two poses can be eased between. A new
stance takes 90 ms, and going in and out of the slide 45 ms: a body drawn low
is a promise that the rule is holding it low. In the run the hips are placed
from the legs, so the lower foot is on the deck at every moment.

**Test:** `runner_test.ts` measures every vertex in every pose. Standing and
running it is `BODY_HEIGHT` tall and never low enough to pass for a slide, and
sliding it is under `SLIDE_HEIGHT` and above the deck. The first slide drawn
had the pack 0.05 u inside the deck, which no photograph from behind showed.
The colours are held clear of the four the road uses: hazard red, lane amber,
coin gold and the best line's cool white.

### Outfits

`outfits.ts` has six (#258), each seven colours and a price in coins. They are
colours only, so a run plays the same in any of them. The figure is repainted
in place: `createRunner` works out once which part each vertex belongs to, and
`dress` writes the colours over. No geometry or material is made by a change,
so nothing is compiled or thrown away.

The shipped outfit is the measure for the rest. Each jacket is at least as far
from all five zones' decks and walls as its mint, and at least 9 from the four
taken colours. Its brightness rule leaves only pale jackets, and pale is near
the best line's white: a first lavender passed at 10.5 and was drawn as white
under the runner's light. A search for the pink and violet furthest from white
gave the two there are now.

The purse is every coin taken, in any run, cleared or not. The ten stages hold
458 coins and the first two 139, so the prices run from 120 to 360.

Outfits opens over either title. A tile is tried on by the runner behind the
panel, and an owned one goes on at once; the first button buys the rest. Trying
one on writes nothing, and it comes off as the panel closes.

## Stages

The rules of ten stages are in `stages.ts` (#251), and the game opens on them
(#253). Endless is beside them on the title and is the game as it was. A stage is one zone with a finish line at 510 u, about 42 s.
Stages 1 to 5 run the opening track through the five zones and 6 to 10 the
alternate track through the same five. `createCourse` takes a stage as an
optional second argument. With none, the course is the endless one above.

A stage replaces the mix and the fork rotation and nothing else, so every bound
in this document holds for it unchanged. The speed curve and `SPEED_CAP` do not
change either: each bound is derived for 7 to 14 u/s.

| Stage | Track | Obstacles | Forks | Barrels | Coins a run | Coins | Asks |
|---|---|---|---|---|---|---|---|
| 1 | opening | 10 | 0 | by turn | 3 | 73 | 9 |
| 2 | opening | 10 | 2 | by turn | 3 | 66 | 11 |
| 3 | opening | 11 | 2 | by turn | 3 | 69 | 11 |
| 4 | opening | 12 | 2 | by turn | 3 | 66 | 12 |
| 5 | opening | 13 | 3 | by turn | 2 | 42 | 14 |
| 6 | alternate | 13 | 5 | paired | 2 | 40 | 17 |
| 7 | alternate | 13 | 5 | paired | 2 | 38 | 18 |
| 8 | alternate | 13 | 7 | paired | 2 | 34 | 19 |
| 9 | alternate | 13 | 9 | paired | 1 | 15 | 21 |
| 10 | alternate | 13 | 11 | paired | 1 | 15 | 22 |

"Asks" is how many demands end a run that stands in the middle and does
nothing. A gate is not one of them and a fork always is, which is why forks do
most of the work. A paired barrel stands in the lane its bend wants: the open
branch before a fork, the middle before a gate.

The line is at 510 and not a zone's 500 because the alternate track is still in
a bend at 500. A demand that would not be over by the line is left out of the
course, so nothing past it can end a run.

**Test:** `stages_test.ts` plays every stage at 60 and 20 frames a second. A
pilot who answers `REACTION` after the last demand clears all ten with no crash
and three stars. One half a second later clears 1 to 5 and loses 6 to 10.
`npx tsx tube-runner/stages_test.ts --table` prints both pilots' runs, for
tuning a stage. **Controls:** two demands half a beat apart, a stage 6 with
stage 1's schedule, and a stage with a barrel in all three lanes.

The finish is a chequered band and a banner in the lane marking's amber. The
rule is only that the runner has reached it: every demand is over before the
line, so nothing past it can end a run. The stage is scored on that frame, and
the runner coasts to a stand behind the result card.

The first clear of stage 10 goes on from its card to an end screen: every zone
is cleared, there are no more stages, and Endless is open. It shows the
campaign's score. A later clear shows only its card, and the picker, which is
marked finished, opens the end screen again (#254). Endless is never locked.

Clearing a stage scores 500, each coin 10 and each life left 250. A stage that
is not cleared scores 0. One star is for clearing, two for at most one crash,
and three for no crash and 80% of the coins. The campaign's score is each
stage's best added up, and is the one number the Playables build sends.

### The streak

Each demand passed without a crash adds one to a streak, gates included, and a
crash puts it back to nothing (#257). A coin is worth twice as much from 8
demands and three times from 16. A stage has 23 to 26, so a perfect run is at x3
for its last third. The step was first at 20, which left stage 2 three demands
and 8 of its 66 coins at x3. A coin is worth the streak where it stood, not
where the frame ended, so the score does not depend on the frame rate.

The stars count coins and not their points, so they ask what they did. No run
scores less than it did when every coin was 10, so a best from before the streak
can still be beaten and needs no guard. Endless has no streak: its score is a
distance.

The multiplier stands beside the coin count from x2 up, pulses as it rises and
goes at a crash, and the coins' notes go up a fourth with each step. Under
reduced motion it does not pulse.

**Test:** `stages_test.ts` crashes a perfect run at every demand of every stage in
turn: on a streak that costs more than the life. The touch suite adds up stage
1's coins as they are taken and holds the card to the sum. **Controls:** the
streak kept through a crash, a star counted from points, a coin scored by the
frame's end.

## Forks

One bend per period is a fork, from the second period on: period 1 forks its
first bend, period 2 its second, and so on, repeating after all four. The first
period keeps four normal gates so the gate is learned before the fork asks the
player to read one; the first fork is at 184 u, just before the old game's
192 u wall.

The fork is the bend's gate turned into a choice. The middle lane is a gap for
the whole bend, so the deck splits into the two outer branches. The outside
branch is open and carries into the next straight; the inside branch is a dead
end, walled 0.6 u before the bend's exit. The entry is the bend's start, so the
demand is the gate's old slot — bound 2 is unchanged, and the wall is a
consequence inside the wrong branch, not a second demand on the right one. The
next obstacle is a beat past the exit (bound 6).

Both branches are bounded: each is one lane of the 3.6 u deck, and the runner
is 0.5 u; the gap is the third lane. The wall is 1.7 u, above the 1.32 u a jump
reaches, and it is a lane rule — `y` does not clear it, and neither does a
slide. The gap is not a pit: it is the space between two decks, so it is fatal
at any height too.

The choice is visible. The gap begins with a pale lip at the bend's entry; the
inside branch's wall stands 7.8–12.0 u into the bend with the gate's cream
band. The inside of the curve is the side the camera can see, so the dead
branch's wall is in view as the player turns. The open branch is the outside,
which the tunnel hides, so the choice is read as "not the walled one", not as
a guess.

A fork is drawn from the bend's own pooled mesh: its normal gate is hidden and
a gap strip, two lips and an inside wall are shown instead. Every bend carries
both pieces, so the pool and the allocation count do not grow. The touch suite
reads the frame at the first fork's entry and counts the inside wall, the
middle gap and the lips; a normal gate's red is on the outside lane, where the
wall is not, so a bend that shows the gate instead of the fork fails the check.

The fork has two ways to end a run, and the over panel gives each its own title
and one line of advice: the wall is "Took the dead branch — the open branch is
the outside of the bend", the middle lane is "Fell through the split — the
middle lane is the split, keep to an outer branch". The title alone says which
one happened; the advice says which branch was the open one, which is what a
player meeting the fork for the first time cannot yet read. The touch suite
takes both branches into their deaths and holds each panel to its title and
advice. The hub card is the first fork's split, in the open branch, so the card
shows the choice the game is built around rather than the first hurdle.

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
| `thumbnail.mjs` pose | rewritten: at the first fork's split, ring-free |

The hold-zone and `runnerScreen` checks survive, retargeted to lanes.

The rail-recycle defect this document used to open with went with the rails:
there is no rail dash left to recycle. The deck's dashes are part of each
chunk, phased by the chunk's own `s`.

## Score and save

Endless's score is distance, not rings. A v1 best is treated as never played,
as Minigolf's course change did — an old 40-ring best must not sit unbeatably
on a distance score. The HUD shows the best in metres on the title and the over
panel, and says when a run set a new one; the hub badge reads through the same
`loadTubeSave`, so a ring best cannot appear there either. `save_test.ts` holds
the migration, including a v1 save being overwritten by the next run.

`SAVE_VERSION` is 4 (#252). Version 3 keyed Endless's records by track, and
version 4 keeps them unchanged beside one record per stage: the best score, the
best stars and whether it was cleared. The score and the stars are kept
separately, because two crashes and every coin can outscore one crash and few
coins, for a star less. A stage that was not cleared writes no record. Stage 1 is always open, and each of the
others opens when the one before it is cleared. The hub badge is Endless's best
until a stage is cleared, then `Stage 4 of 10`, and it is finished at stage 10;
`shared/completion_test.ts` holds that.

The purse, the outfits bought and the one worn are beside those (#258), still in
version 4: a save without them has an empty purse and the first outfit. An id
there is none of is passed over, and one worn but not owned comes off.

`SAVE_KEY` and the `/games/tube-runner/` URL do not change unless the game is
renamed, and renaming breaks both.

How a crash looks is `crash.ts`, and decides nothing (#259): a tumble for each
thing hit, and up to ten coins out of the backpack that are never taken from
the count. `runner_test.ts` and the touch suite's `tube-crash` hold it.

A crash does not cut the road to a stop: the road skids to nothing over 0.22 s
while the pose plays, holds while the runner gets up, then builds back to the
course pace over 0.8 s once they are on their feet. The speedometer reads this
real pace, so it empties at a crash and climbs back. The skid is a third of
0.22 s of the hit's pace, at most 1.03 u at the cap, and `pace_test.ts` holds
it short of the next demand on both tracks; the build is never faster than
the course pace, so a crash cannot shorten the beat the course promises.

While a run is going, the best travels with the live distance in the score
pill, and a cool-white band crosses the deck at the saved best. The band is
flat at `BEST_LINE_Y`, above the lane dashes and below the gap and pit planes,
so a best that falls inside a fork or a pit is covered by the hole rather than
drawn as a bridge over it; where the band would overlap a pit or the fork's
gap it is omitted instead, because at the far end of the course the hole and
band can fight for the same depth and the band reads as a line across the gap.
It is hidden on the title and over panels and once the run has reached it. Reaching it sets a run flag and calls the crossing
hook; the HUD turns that into a short full-frame tint, a pulse on the score
pill and a white highlight on the label, and the game plays a two-note chime.
The check sits after the collision, so a crossing that ends the run does not
celebrate over the over panel. The phone pass found the first
tint too close to the warm fog, so the score pill carries the state and the
frame adds an edge glow; reduced motion keeps the pill ring and label change
without the animation or tint. The touch suite seeds a low best and crosses
it, holding the label, the band's pixels, the pill pulse, the tint class and
the sound.

## On YouTube Playables

The Playables build is the same game on the shared layer (#243). What differs:

- The save is YouTube's cloud, loaded before the game is made, so the first
  frame is the stage the player reached. It is sent as a run ends.
- A Playable has no URL of its own, so the track Endless was left on is in the
  save, as `track`. The game always opens on the stages, and Endless opens on
  that track. The website never writes `track`, and `save_test.ts` pins its
  string by value.
- The campaign score is sent when a stage's best rises, and at no other time.
  Endless sends none: YouTube takes one kind of score from a game.
- The frame, the HUD's timers and the music stop while YouTube has it paused,
  and nothing is played. A finger down at the pause is let go of.
- There is no way back, no sound button and no M. YouTube's mute is the one.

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
5. **The course proper.** Built: the obstacle mix (hurdle, arch, pit, bend
   wall, barrel), escalation past the old 32-ring wall by unlocking hazard
   types, distance scoring, `SAVE_VERSION` 2 and the recaptured card.
   Acceptance: `course_test.ts`, `jump_test.ts`, `bend_test.ts` and
   `save_test.ts` hold the new bounds and their controls; the touch suite
   clears the barrel, falls in the pit, and reaches the cap answering every
   demand kind; a v1 save is not shown.
6. **Forks.** Built: one bend per period is a fork; the outside branch is
   open, the inside one dead-ends at a wall, and the middle lane is the gap.
   Acceptance: `fork_test.ts` holds the schedule, both branches and the
   wall-less control; `bend_test.ts` labels the fork demand; the touch suite
   takes the open branch at the cap, takes the inside one into its wall and the
   middle lane into the gap, holds each over panel to its own title and
   advice, and reads the first fork's frame for its inside wall, middle gap and
   lips; the hub card is recaptured at the split with `npm run thumbnail --
   tube-runner` and passes `src/thumbnails_test.ts` and `npm run qa:dist`.
7. **The saved best on the road.** Built: the band, the score-pill label and
   the crossing flash/chime. Acceptance: the touch suite seeds a v2 save at
   5 m, crosses it before the first hurdle, and holds the label, the band's
   cool-white pixels, the run flag, the pill pulse and label highlight, the
   tint class and the measured sound.
8. **A second track, with its own record.** Shipped: the alternate layout is
   selectable from the title and by `?track=alt`; each track keeps its own
   best distance, best coin haul and run count, so a best from one layout is
   never shown as the best on the other. A v2 save's single record migrates
   to the opening track. Acceptance: `save_test.ts` holds the migration, the
   cross-track records and the hub badge; `course_test.ts` still holds both
   presets' slots and gaps.

## Open decisions

The course settled these as it was built: three lanes with tap, swipe and
keyboard steering; one hit; bend-as-gate; no ring motif; the name and URL kept.
Milestone 6 settled the fork too. It is a bend variant, so its entry is the
gate's old demand and its branches are the outer lanes; the wall is the inside
branch's dead end, not a second demand. Bounds 2 and 6 are unchanged.
