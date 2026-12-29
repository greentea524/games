# Working in this repo

Five GameBoy-styled Phaser games sharing one shell: `static`, `windup`,
`lantern-keeper`, `pocket-dungeon`, `cart-crate`. Vite multi-entry, deployed to
GitHub Pages from `main` under `/games/`.

## Commit authorship

**Set the git identity before making any commit.** Sessions run in fresh
containers, so this is not inherited — without it, commits land authored by
`Claude <noreply@anthropic.com>`, which is not what this project wants.

```sh
git config user.name  "greentea524"
git config user.email "8950614+greentea524@users.noreply.github.com"
```

The repo owner is the **author**; Claude is credited in a trailer:

```
Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>
```

The GitHub noreply address is deliberate — it links commits to the account
without publishing a real address in a public repo's history.

Do not rewrite the authorship of commits already on `main`. It is published,
deployed, and linked from issue comments; changing it would need a force-push
to a shared branch and break those references. Fix authorship only on commits
that have not been merged yet.

## Verifying a change

```sh
npm run qa         # everything below, side by side where it can be
npm run build      # tsc -b && vite build — typecheck included
npm run lint       # oxlint; a handful of pre-existing warnings are expected
npm run qa:static  # Static: reachability + a full scripted playthrough
npm run qa:touch   # all five games under real multi-touch, on a phone viewport
npm run qa:contrast# DMG sprites must not be drawn in their background's tone
npm run qa:painted # the five painted hub cards still match their games (#132)
npm run qa:units   # pure-logic checks (floor modifiers, storage migration)
npm run qa:csp     # the CSP's script hashes still match the scripts (#108)
npm run qa:dist    # the site as it ships: every page loaded from dist/ (#135)
npm run qa:motion  # prefers-reduced-motion is honoured, paired runs (#138)
npm run qa:a11y    # names, contrast, keys and dialogs on every page
```

`*_test.ts` files run under `tsx` and use `process.exit`, so they are excluded
from `tsconfig.app.json` — that config targets the browser and has no node
types.

**`qa:units` runs its files side by side, and the list is in
`qa/units/run.mjs`, not `package.json`.** A new `*_test.ts` goes there. None
of them may read the clock into a pass or a fail, or write a file, because all
but one CPU's worth run at once. `qa/units/README.md` says why that is safe and
what to do with a test that is not. `minigolf/course_test.ts` is most of the
wall time on its own.

The browser suites start their own dev server and exit non-zero on failure, and
treat any page or console error as a failure. That server is
`qa/vite.config.mjs`: its own cache and port, no reloads and no socket, so a
suite can run beside `npm run dev`, another suite, and somebody editing. Point
`QA_URL` at a running server to skip the spawn — `static/qa/` takes a game URL,
`qa/touch/` takes the games *base* URL.

**Hub thumbnails have one rule, and it is written down (#123).** A card's
picture is a capture of the running game, produced by `npm run thumbnail` at
the size `src/App.tsx` declares. There are exactly two sets of exceptions and
both are *closed lists* in `qa/thumbnails.mjs`: five GameBoy games carry
commissioned painted art, and five games are hosted elsewhere with nothing
here to photograph. A new game is a capture — `src/thumbnails_test.ts` fails if
one is neither on a list nor has a `thumbnail.mjs` exporting `pose(page)`.

The rule exists because there never was one, so each card was decided on its
own and the answers drifted into three styles. Keep the lists closed; adding to
them is the drift.

The painted five are the ones nothing regenerates, so `npm run qa:painted`
records an approval instead: a hash of each card plus a digest of the textures
its game builds, red when the game moves on and nobody has looked at the
picture since. Comparing the painting to the game directly was tried first and
measured — four of the five paintings resemble some *other* game more than
their own — so do not reach for it again; `qa/painted/README.md` has the
matrix.

The tool photographs the page, not the canvas. Reading a canvas back with
`drawImage` only works if the renderer asked for `preserveDrawingBuffer`, and
Phaser does not — every GameBoy game captured as a rectangle of solid black,
written to disk and reported as a success. A screenshot composites what the
player sees whatever the renderer did, and the tool now refuses a capture with
no variation in it.

**DMG art is the repo's most repeated defect.** Six sprites have shipped
invisible — #52, #58, #83, #62, #85, #84 — always the same way: the DMG ramp
has four tones, three games draw their background in `PAL.lightest`, and a
sprite that also reaches for `PAL.lightest` or `PAL.light` lands on ground of
its own colour. Every one passed every functional check and was caught only by
screenshot. `npm run qa:contrast` guards this; run it after any sprite work,
and read `qa/contrast/README.md` before adding art.

Two of the six got past a *green* run of that suite, which is worth knowing
before trusting it. Legibility is a whole-sprite score, so a dark body carries
a sprite whose horns or lid band are painted in the floor tone; #107 added a
silhouette rule for that. #131 closed the other gap: a sprite is listed against
a *named* surface, so the HUD bar is measured like anything else — an exclusion
whose reason is a place rather than a duplicate is the next one of these.

**A palette that nothing can switch to is art nobody sees (#134).** Pocket
Dungeon shipped a full DMG set it could never display: `setPaletteMode` and
`reloadPalette()` both existed with no callers, because its shell had no
palette control. Every `_dmg` check in the repo reads the texture manager, and
textures exist whether or not anything draws them, so four issues passed over
it. `qa:contrast` now uses each game's real toggle and requires **no GBC art
left on screen** afterwards — `dmg > 0` was the first bar and three relic pips
satisfied it with the whole dungeon still in colour. That check immediately
found two more: both `reloadPalette` implementations are a list of sprite kinds,
and Cart & Crate's decor and Windup's whole backdrop were missing from theirs.
Prefer rewriting the key's palette suffix over naming each sprite.

That walk read `texture.key`, which a tilemap layer does not have — so Static's
whole ground went unexamined and the check called a six-sprite overworld clean
(#137). It reads `tileset[].image.key` too now. Enumerate what is actually on a
display list before trusting a walk over it; assuming was the error both times.

**When a light feature lands on the light floor, outline it — do not retone
it.** There are four tones and the dark two are usually already in use, so a
face or a bone drawn dark enough to survive the grass stops reading as a face
or a bone. A one-pixel `PAL.darkest` edge costs one pixel of silhouette and
lets everything inside stay light. DMG only; GBC's floors are dark.

See `static/qa/README.md` and `qa/touch/README.md` before extending either.
Both carry hard-won notes: `scene.isActive()` is false during `create()`,
Phaser polls `Key.isDown` once a frame so zero-length presses fall between
frames, and CDP's `touchEnd` carries the contacts being *released* rather than
those remaining.

**three's Lambert BRDF carries a 1/PI factor, and it has cost four games.**
three applies it to the ambient term as well as the direct one, so a rig
written from the brightness you actually want renders at a third of it —
Tower Stacker, Tube Runner, Tilt Maze and Minigolf each met it separately and
each time it looked like a lighting choice rather than a bug. `lambertIntensity`
in `shared/stage3d.ts` is the fix and it was opt-in, which is why it kept
happening; #133 made it enforced, so every light built by a file on that stage
must take its intensity from the helper or `npm run qa:units` fails (the check
is `shared/stage3d_test.ts` — it was called `lighting_test.ts` until #139, which
falsely implied the unrelated `shared/lighting.ts` was covered). The factor is
right for the diffuse response of every lit material three ships.

**The 3D stage starts every shader at its first `render`.** Drawing compiles
one, waits for it and goes on to the next, and that was most of the start of
every game on it: 1.0 s of Minigolf's 1.4, 0.65 of Deck Runner's 1.1.
`renderer.compile` starts them together and the driver works side by side. The
pictures are the same to the pixel. Minigolf opens in 1.0 s now, and what is
left is mostly the driver compiling 17 shaders. Three things from the work:

- **At the first render, not as a game is made.** Potion Sort opens a saved
  level by building its flasks again, which throws the liquid's program away.
  Called before the loop, it made 16 of 18 and waited for the other two.
- **The shadow map's shaders cannot be started early.** three makes them as it
  draws the shadows, so the first of them waits for the whole queue. Its long
  wait in a trace is everyone else's.
- **`qa:dist` counts them on the real pages,** and fails on the five games that
  drew one at a time. `shared/pausable_test.ts` holds the stage's two ways to
  draw, because a game paused before its first frame draws by the other one.
  `countShaders` in `qa/playables/harness.mjs` holds the two YouTube builds.

**The 3D stage antialiases only below a pixel ratio of 2, and keeps no frame.**
Deck Runner's performance review measured its frame on an integrated GPU at
about 3 ms of GPU time and 2.5 ms of CPU, so no game was slow on a desktop. The
browser pane's 30 frames a second came from the pane: a frame that only cleared
the screen ran no faster there. Two settings in `shared/stage3d.ts` cost every
player for little. Multisampling was 27% of the GPU time, and on a screen of
ratio 2 or more a stair-step is half a CSS pixel; `antialiasFor` decides it
once, when the context is made. `preserveDrawingBuffer` was there so QA could
read a frame later, and it copied every frame to do so. `readPixels` now draws
the last frame again and reads it in the same task, which is the picture as it
stands at the call. `shared/stage3d_test.ts` holds the ratio and the redraw,
and the touch suites' pixel checks fail without the redraw. The touch suite
runs at ratio 3, so it plays the games without antialiasing; the desktop runs
keep it.

**Every other suite runs against `npm run dev`, which cannot 404 (#135).** Vite
and `vite preview` both fall back to serving index.html for an unmatched path,
so a missing asset, a wrong `base` or a filename whose case is only right on
this filesystem all answer 200 in dev and 404 on Pages — the one defect class
that reaches production, since `main` deploys straight there. `npm run qa:dist`
builds, serves `dist/` from a server that returns real 404s, and loads every
page. Measured: a literal `/games/src/...` asset path fails against
`dist/` and is completely green in dev, where the path itself answers 200.

**The built site puts a game's own stylesheet before the shared one.** `main.ts`
imports `shared/stage3d.css` first and the game's after, and in dev they apply
in that order. The build links them the other way round, so where both name an
element equally well, the shared rule wins on the live site and nowhere else.
Ding!'s way back was a dark pill there from its first release, and cream in
every suite. Name such a thing more closely, as `#stage .stage3d-back` does.
`qa:dist` lays each game's sheet on again, last, and fails if anything changes,
with a notch at every edge. Potion Sort's rule for its way back had lost too,
and differs from the shared one only there.

**The way back keeps clear of a notch in `shared/stage3d.css`, and its row goes
with it.** Every game on the stage asks for the whole screen, so what stands at
the top or down the left adds `--stage-top`, `--stage-left` or `--stage-right`.
Five games moved nothing, and moving the way back alone would have put it on How
to play. `qa:dist` looks at it on every built page at four shapes of screen: it
must be whole, clear of the notch, take a tap anywhere on it and have nothing
written over it. Anomaly Room's round was, on a phone under 389 wide.

In the five GameBoy games it is words 16 pixels tall, and `shared/shell.css`
gives it 44 to be tapped in: padding, and a margin that takes the same back, so
nothing is drawn differently. Placing it, for a larger `::after`, lifted the
words over Pocket Dungeon's name, which touches them.

**Sound was checked as a label for three games and as sound for none (#136).**
The suites asserted the button's text changed, which is also what a toggle that
flips the label and not the gain does. `driver.mjs` now installs an
`AnalyserNode` in front of `destination` before any page script and holds the
peak RMS, and `checkSound` mutes, replays and unmutes. Two traps are written
down there: measure the instant the button is clicked and you catch Anomaly
Room's mute *ramp* rather than its silence, and a brand-new `AudioContext` is
`running` in this headless browser, so a suspended-context defect cannot be
staged under the driver at all. The Phaser five are checked too since #142, by
`qa/touch/sound.mjs`, and since #143 every one has a Sound item a phone can
reach — the suite taps it, and holds its label to the real mute state. Pocket
Dungeon's is on its title, because it has no pause menu.

**Listening found two games whose sound was broken in ways no other check
could see (#142).** Windup's M toggled twice per press and did nothing on its
title menu. Cart & Crate's effects had never made a sound: its ZzFX port built
a one-sample NaN buffer, and under that sat a missing envelope, a
phase-scaled amplitude and a route past the mute. #144 replaced it with the
synth the other four use, and the suite now hears each game's effect *alone*,
music stopped through `exposeSoundForQA`'s `silence` — every listen that
included music had passed the silent effects. Three traps from that work: a
first effect call can release music queued at load, so "before any input" is
not silence; a page-side `import()` of a game's module can
return a *second copy* of it under Vite (`?t=`), so a game hands the check its
own `effect` via `exposeSoundForQA`; and a short listen can land in a tune's
rest, so the window is a whole musical cycle.

**Reduced motion is honoured in five games, and the check is a *pair* (#138).**
`shared/motion.ts` is read at six sites and nothing measured any of them until
`qa:motion`, which loads each game twice — once plain, once with the preference
emulated — and asserts the motion is there by default and gone under it, plus a
denominator saying the run was equally busy both ways. "Nothing moved" alone is
satisfied by a game that never moved. Emulate on the context, not after load:
two of the four read the preference during `create()`.

The other four stage3d games never call it and that is correct — none has
decorative motion. Anomaly Room looks like the exception and is the clearest
case: its renderer contains no time-varying transform at all, because the room
is still by design.

**A source-scanning check must not read comments, and must not confuse a
mention with an import (#139).** `shared/stage3d_test.ts` scans for lights that
skip `lambertIntensity`. Renaming it put its own name into `shared/stage3d.ts`'s
docstring, which made that file match a filter written as
`includes('shared/stage3d')` — and the docstring *illustrates the defect* with
`new THREE.AmbientLight(0xffffff, 0.55)` in prose. The check reported the
documentation of the bug as the bug, and the tempting fix was to delete the
explanation. It strips comments and matches a real `from '...'` import now; the
file count went from a misleading 18 to the 6 that actually import it.

**A test file named for a module is a claim that the module is covered (#139).**
`shared/lighting_test.ts` checked three.js light *intensities* while
`shared/lighting.ts` is a Phaser darkness overlay with no check at all — so the
name asserted coverage that did not exist. The three.js one is
`shared/stage3d_test.ts` now, and the overlay's two pieces of pure arithmetic
moved to `shared/darkness.ts` where `darkness_test.ts` can reach them: Phaser
touches `window` on import, so nothing importing it runs under `tsx` (the reason
`tower-stacker/framing.ts` exists apart from its game). Both checked pieces fail
*invisibly* — a dropped radius in the screen cull leaves a room dark where a
torch should light it, and dropped rounding mints a brush texture every frame.

**A standalone 3D game's hint names its keys, and a check holds it to them
(#140).** All six have full keyboard schemes; five hints said only "tap" or
"drag". `qa/touch/hints.mjs` reads each hint on screen, requires it to name a
key, and presses every key it names to confirm the game consumes it — a hint
naming a dead key is worse than none. The hints are unconditional by decision,
not by omission. Screenshot a hint you lengthen, at phone *and* desktop width:
these boxes sit at `left: 50%`, so they shrink to half the screen unless
`width: max-content` lets their `max-width` apply, and Minigolf's lands on its
pale front rail on a wide screen.

**Tilt Maze frames the whole board at any screen shape, and reframes when it
changes (#186).** The camera stood back by the board's longest side times 1.15,
whatever the screen's shape, and the field of view is fixed in the vertical. So
on an upright phone it cropped all eight boards: Spiral's side wall landed at
1.88 against the screen's ±1. `framing.ts` finds the nearest distance at which
every corner the board can reach is on screen and clear of the HUD: the floor's
underside and the walls' tops, at every lean to `MAX_TILT`. It is a search over
its own projection, and has no three.js in it. `framing_test.ts` holds every
board at five screen shapes, fitted and no further back than needed. The game
reframes from the stage's `onResize`. The touch suite reads `cornersOnScreen`,
which uses three's own projection, upright and after turning the phone on its
side; both checks fail on the old framing.

**Tilt Maze has three chapters, and its surfaces are a damping each (#198).**
The Workshop is the eight boards as they shipped; Alpine (9–12) and Desert
(13–16) add `i` and `s` cells. `SURFACES` in `physics.ts` gives ice almost
no damping and no friction, and snow or sand a heavy damping. cannon applies
damping *before* `preStep`, so the damping for the cell under the ball is set
in `postStep`, for the next step. Ice lets the ball reach speeds the old
anti-tunnelling margin never met, so `MAX_SPEED` caps it at the floor's
terminal speed; `tilt_test.ts` launches at three times that with the cap off,
and holds the cap to it on a hundred cells of ice.

- **Every board is played, not searched.** Reachability alone passed boards
  a player could not stop on. `levels_test.ts` plays each through
  `createRun`, the game's own frame loop, at 60 and 20 frames a second, and a
  player who does not brake for turns must lose most of the new ones.
- **A save from the eight-board game is not "finished".** It said
  `completed`, which would have hidden boards 9 to 16 from the player who
  earned them. Saves carry `boards` now; `reviveTiltSave` turns an old
  completed save into one standing on board 9, and the hub badge reads
  through it.
- **A hole is looked into, not at.** Through a far-row hole the camera sees
  past the well's floor to the housing's inside, and a pale birch housing
  made those holes pale. The well is lined with dark felt; the touch suite
  reads the frame inside the farthest hole of every board, and fails with the
  lining taken out.
- **Colours are rules in `terrain.ts`.** `terrain_test.ts` holds the Workshop
  to its shipped colours, every standable surface as far from the well as the
  shipped floor, and far enough from the marble, the walls and each other.
  Two first choices failed them: sand was too near the marble's gold, and the
  Alpine wall too near the ice. A snow cap is a dusting, not a white top:
  solid caps on Drift read as more snow field to stand on.
- **Snow and dust are motes**, and stop under reduced motion; `qa:motion`
  holds that as a pair.

**Minigolf's solver measures how far the ball still has to *walk* (#141).**
`course_test.ts` plays every hole greedily, and it used to score a resting ball
by straight-line distance to the cup. That only works for a route that closes
on the cup the whole way; #141's Shelf and Summit parked the solver under the
cup's shelf and against the wall between a U's legs for six strokes each. It
scores by a walking-distance field now: walls block, and a change of level
connects only along a ramp. The field only guides — where it finds no route
the solver falls back to the old measure and plays on, so a sealed hole still
fails through the physics and not through the map. Every hole #141 added has a
sealed copy in that file that must fail. `mirrorZ` in `holes.ts` is how a ramp
climbs toward the camera; do not write a second ramp builder.

**A score is only a best on the course it was set on (#141).** Minigolf's save
keeps the round total, and growing the course from par 8 to par 26 would have
left an old best of 8 unbeatable on the game's screen and the hub's badge.
Both readers compare `COURSE_KEY` (names and pars) and ignore a best from
another course. Any game whose levels are counted into one score has this
shape.

**Minigolf's grass slows the ball through rolling resistance, and only on
level greens (#146).** Contact friction in cannon-es acts on *sliding*, and a
putt rolls, so raising the grass's friction does nothing. Damping is
proportional, so it leaves a long tail of creep at low speed. `ROLLING_DECEL`
is a constant deceleration. It cut the time from 1 u/s to rest from 3.56 s to
1.75 s. It is applied only
on level greens. Applying it everywhere, as the ticket proposed, slows a ball
on the gentlest ramp enough that the at-rest detector calls it stopped while it
is still on the slope. The ticket's 0.083 s figure came from *dropping* the
ball onto the slope rather than settling it and letting go. `rest_test.ts`
stages exactly that case through `rollingOnRamps` and must catch it. The same
work found that `REST_TIME`'s derivation used a sliding block's acceleration
and the wrong threshold, so its "2.2× margin" was 1.6×. It now uses a rolling
sphere's 5/7 g·sinθ, against `STILL_SPEED`.

**Minigolf's keyboard turns the game's own aim, and shows it (#184).** The
arrow keys used to turn an aim that was drawn only once Space gave it power,
so a keyboard player aimed blind. The angle was also kept in `main.ts` apart
from the game's aim, so it drifted from what was drawn. It is read from
`game.aim()` now, and `previewAim` shows the direction as a short pale shaft
before any power. The game points the aim at the cup on a new hole, a re-tee
and a ball come to rest; after a stroke it used to keep the old stroke's
direction while the camera turned to face the cup. Held arrows turn smoothly
in the frame loop, and a first press also steps a little, so a tap shorter
than a frame still turns. The touch suite counts the preview's cream pixels
on screen, and all three of its keyboard checks fail on the old code.

A held arrow turns by the time the page saw the key held, from the events'
own `timeStamp`s, not by frames. This was found when the scenery that followed
took this container to 6 frames a second. A per-frame cap of 0.05 s turned a
held arrow at under a third of its rate. Crediting whole frames made a tap a
sixth of a second's turn. Timing by the handler's clock counted the frames the
event waited for. And a check cannot time a press from its own side: each
synthetic key event waits for a frame, so a 40 ms press reached the page as a
264 ms hold. The check reads the same timestamps the game does.

**Minigolf has a How to play panel.** A button under the way back opens it, and
so does H. It covers the aim, touch and keyboard putting, the rules and the
names of scores, from `HOW_TO_PLAY` in `hud.ts`. It does not open by itself,
so the hub capture and every check see the course as before. While it is
open it takes pointer events (`data-interactive`), and the keyboard handler in
`main.ts` returns early, so nothing is played behind it. Focus is let go when
it closes, not handed back to the button, because Space is the putt: on a
focused button it pressed the button and opened the panel again. The touch
suite drives it by tap and by key, and the drag check fails without the
pointer blocking. On a phone the first draft was taller than the screen and
the centred card lost its title above the top. The card now scrolls from its
top when it does not fit, and the text was cut to fit a 390-by-844 phone.

**Minigolf's cup is a hole the ball falls into.** It was a distance and a
speed: within 0.3 of the middle at under 2.4 u/s and the ball vanished, and
anything faster rolled across a painted disc. A graze dropped as surely as a
putt through the middle, and nothing lipped out. The green is still not cut
in the physics. While the ball's centre is over the hole, `physics.ts` takes
the greens out of its collision mask, gravity takes it, and the rim, wall and
floor are applied by hand as a circle, a cylinder and a plane. A slow ball
tips in, a firm one rides up the far lip, and a graze is turned by the rim.
None of it is tuned: the fastest putt that drops is 4 u/s through the middle
and 1.8 u/s at 0.2 off. All of it is worked out from the ball's position,
with no state, because `course_test.ts` copies a ball between sims.
`cup_test.ts` holds it. The cup is the
green's 0.4 thickness deep and drawn inside that slab: that green's top is a
turf sheet with a round hole in it. A holed ball stays drawn and settles on
the floor. The flagstick cannot be in the physics: a 0.3 cup has no room for
a 0.32 ball beside a pin, and a ball wedged there never drops. So it lifts out
and fades as a rolling ball comes near, as if someone were tending it.

**Minigolf has three courses, and a green can be ice, snow or sand (#197).**
`COURSES` in `holes.ts` is the Parkland as it shipped, an Alpine six and a
Desert six; a green's `ground` picks one of `GROUNDS` in `physics.ts`. Ice
is a skid, not a lower deceleration: with any friction the ball rolls, spin
drags it, and ice played like turf, so ice has none. Snow and sand are a
heavy deceleration. All three are flat by rule, like the rolling
resistance they use, and `course_test.ts` holds every hole of every course,
each new one with a sealed copy that must fail. The solver moved to
`solve.ts`, unchanged.

- **A best is kept per course.** The save holds `bests` by each course's
  key, and the Parkland's key is the string it always was, so its bests
  carry over; `save_test.ts` pins that string by value. The game and the
  hub read through `reviveGolfSave`.
- **Colours are rules in `terrain.ts`, measured against the Parkland.** The
  ball, rails, aim and cup must stand as far from every ground as the
  Parkland's do, by a fraction, and each ground well clear of the turf.
  Four first choices failed: a white ball in the snow (the Alpine's is
  orange), grey timber on frosted turf, pale ice beside it, and the yellow
  aim over sand. Darkening the Desert turf to clear the sand then took the
  cup below its contrast, so the sand sits between two limits.
- **The Parkland draws the same random numbers.** `scenery.ts` builds all
  three from one path, and every Parkland branch makes the calls it made, so
  its holes look as they did. A new course's props must not be put in a
  Parkland branch.
- **Snow is one `Points` object** and holds still under reduced motion;
  `qa:motion` holds that as a pair. A course's materials and sky are painted
  the first time it is played and kept.
- **The status pill names the course,** which ran it over the way back on a
  390-wide phone; below 480px it wraps to two rows.
- **The course button names the course.** It read "Courses", styled like
  How to play, and was taken for more help. It shows the course being played,
  a swatch for each of the three and a caret, in the accent green.
- **The touch suite's `putt` waits for `canPutt`.** A new hole's ball
  settles for 14 to 17 frames, and the Opener's putt waited a fixed 400 ms:
  enough at 40 frames a second, and a refused press, read as a miss, below.
  The hint check's Space press waits for it too: it failed once, run straight
  after the Minigolf suite.

**Minigolf's ball kicks up grass clippings on turf, and works out the turf
itself.** `clippings.ts` is one instanced mesh of 128 small blades: flicked up
behind a rolling ball, landed on the green's own plane (a ramp's too), and
shrunk away. `underfoot.ts` says what the ball is on from its position against
the hole's boxes, not from the physics, so nothing the solver or
`course_test.ts` uses was touched. Ice, snow and sand kick nothing. Under
reduced motion nothing is kicked; `qa:motion` holds that as a pair, by the
game's count and by drawing the same frame with the mesh shown and hidden.

- **`underfoot_test.ts` plays every hole against cannon's contacts.** Its
  first rule allowed 0.05 above the green and called a ball hopping off a
  seam on Split "on turf"; it allows 0.012 above now. Laying the ramps flat
  is the control.
- **The colours are the blades' tips, from `terrain.ts`.** A clipping half
  way to the Parkland's blade mid was its light stripe again, so the third
  colour is a fifth of the way.
- **On SwiftShader it costs nothing measurable.** Shown against hidden in
  the same roll, 40 frames each: 389 ms a frame shown against 382 hidden at
  phone size, 340 against 329 on a desktop, inside the run-to-run spread.
  The whole game is that slow there.

**Anomaly Room's models live inside their boxes, and a tap hits only what is
drawn (#147).** The round picker decides what is out of view, shadow included,
from each candidate's box in `room.ts`. So the models in `models.ts` are
built from parts *inside* that box, and `anomaly_test.ts` holds every one to it.
A model that poked out could change on screen while the picker believed it
was hidden. three's raycaster does not skip hidden meshes. The game used to take the
first thing a ray touched, so every hidden twin under the player's feet, and
every object vanished in an earlier round, went on catching taps and spending
guesses. `resolveHit` passes hidden meshes over, except where *this* round's
object vanished. Every QA check here finds the answer through `anomaly()`, so
none of them ever played the game as a player does, and none could see this.

**Anomaly Room changes only what the player has seen (#148).** "Out of view"
was the only rule, and at load everything out of view had never been seen. So
round 1 was a blind guess on 2,000 of 2,000 seeds. Every run now opens on a
study phase that ends with Ready. The game counts each object's time on
screen, and `pickRound`'s `seen` option limits a round to objects with at least
`SEEN_TIME` of it. Being out of view is necessary for a fair change; being seen
before is necessary too, and only the first was ever checked.

**Anomaly Room outlines what can be chosen (#176).** Nothing said which
things in the room could be flagged. Pressing or hovering now outlines the one
object under the pointer and names it, and "Show objects" outlines all twelve
for a couple of seconds. The outline is the candidate's box as a wire frame,
parented to its model. It is taken out of raycasting: a line has a wide hit
area, and an outline left in would be chosen in place of the wall behind it.
`anomaly_test.ts` keeps a frame with raycasting left on as its control.

**Anomaly Room plays from end to end on the keyboard, and Mouse look lets go
at a panel (#185).** Space and Enter now do what a panel's button does:
'right' and 'wrong' go on, 'won' and 'over' start again. They are ignored
on a key repeat, so a held key does not run through the panels. Leaving
'study' or 'looking' releases pointer lock; it kept the cursor hidden and
every click on the canvas, so a panel's button could not be pressed without
Esc. The arrow keys no longer turn the room behind a panel. Two traps came
with it:

- **A focused button takes Space and Enter for itself.** The room's key
  handler leaves keys on a button to the button, or one press would act
  twice. So a HUD button clicked with a pointer lets go of focus; left on
  Mouse look, the next Space asked for mouse look again instead of going on.
  A click the keyboard made has `detail` 0 and keeps focus, for Tab users.
- **Do not focus a panel's button as it opens.** That was tried. The panel
  opens on the Space key-down that flagged, so the key-up then pressed the
  newly focused button, and one press flagged and dismissed together.

The touch suite's desktop run plays a run by keyboard and clicks under real
pointer lock, which this headless browser grants. It clicks where the mouse
already is: moving there first is a movement under the lock and turns the
head off the target. Every new check after the first two fails on the old
code.

That run studies the room before it presses Ready. A round arms in a frame,
and only on an object that was seen and is now out of view (#148). Pressed at
once, Ready starts a round that cannot arm until the head turns. The check
aimed inside one `evaluate`, where no frame runs, and passed only when a
frame fell between the aim and the Space. Now it holds an arrow until the
game counts all twelve objects seen. It waits for the round on animation
frames, and stops on a failed check if none arms. `aimCentre` refuses an
unarmed round, and its grid is 2 degrees each way. The old grid could not
aim at the change in 35 of 128 dealt rounds. The rug at the player's feet
was out of its reach, and so were a moved clock and a moved lamp.

A press under Mouse look belongs to the click handler alone. Under pointer
lock, a pointer event's `clientX` and `clientY` stay where the lock began.
`pointerdown` took the press as a tap there as well. So one click flagged
whatever the cursor had been over, and only then the centre, and could spend
a guess the player never aimed. Clicking the Mouse look button leaves the
cursor in its corner, so the old check caught this in some deals only. The
check now leaves the mouse on another object and asks for the lock from the
keyboard, so the lock freezes there in every deal.

**Deep Signal, in `voxel-digger/`, is a detector hunt (#202 to #205).** It
shipped as Voxel Digger, one shape buried in a block to dig out and name.
Three caches are buried now, and each dig reads the distance to the nearest
cache not yet found. `voxel-digger/DESIGN.md` has the
design. The folder, the URL and the save's key keep the old name, so links and
saves still work. Two lessons from the guessing round still hold:

- **Play from the angle the game opens at (#151, #152).** #151 widened the dig
  to a 3×3 patch and was verified by looking straight down every shaft. From
  the opening angle a second tap at one spot lands on the hole's wall and digs
  sideways, and six taps found nothing. So a tap drills (`drillCells`), what
  it uncovers glows through the rock (`GreaterDepth`), and the camera distance
  follows the screen's shape. A check that taps must tap from where a player
  does.
- **Deal from fixed seeds (#153).** Which shape was buried was random, and a
  check that passes on three deals in four is a flake waiting to happen. The
  touch suite and the hub card deal from fixed seeds.

#202 added the rules alone, in `hunt.ts`, `solve.ts` and `generate.ts`. #203
moved the game onto them and drew the rock, readings and caches. #204 built
the round: the charges and a chip per cache on the HUD, an end card with the
score and the best, and a save in the hunt's unit. #205 gave it its name, How
to play, a keyboard sight and the hub card.

- **The drill bites four deep.** The old drill went clean through the block,
  and with it a player who never read the detector cleared 67% of rounds with
  a 3×3 grid down the top. At four deep that player clears 11% and a reader
  89%. The yard's scoops replaced it (#214), and its code and tests are gone:
  the rules, solver and dealer know only the plot. Points about drills, taps
  and charges below are lessons from it, not code to look for.
- **The solver is given a `View`, never the layout.** A view is what has been
  dug, the rock in sight, the caches found and the readings. The test plays
  two rounds a player cannot tell apart side by side and requires the same
  taps, with a solver that peeks at the coin as the control.
- **Every round dealt is cleared by the solver.** `generateLayout` throws away
  the deals it cannot clear, about one in nine. A rate measured on dealt
  rounds would be 100% by construction, so the detector's checks are measured
  on raw deals.
- **A round with no caches is over before it starts.** `found.every` is true
  of an empty list. A hand-made test layout needs a cache somewhere, even one
  out of every reading's range.
- **An unfound cache is not drawn, and the check is a glow-on, glow-off
  pair.** The touch suite renders each frame with the glow and without it
  and counts the pixels that change: zero at four angles before anything is
  found, and thousands once the misses are revealed, which is what makes the
  zero mean something. Drawing every cache all the time fails it at once.
- **The readings are page elements, so `elementFromPoint` cannot see them.**
  The overlay is `pointer-events: none`, and the hit test passes over it to
  the canvas. The suite makes the overlay hit-testable for the one reading.
  The pin's point is checked against where the game draws the hole's bottom
  cube, from `pointOf`; a pin moved three cubes up the hole is 43 pixels out.
- **A cache can be found by its side.** A drill passes through the open
  cubes of the one before, so the columns beside the middle go deeper and
  uncover a cache's side while its top is still rock. A check that wants to
  see a cache from above drills until its top shows.
- **The colours' floors are the shipped game's.** `palette_test.ts` holds
  every reading, cache and glow as far from every rock as the old orange find
  and its glow stood from the old rock. Those had passed a check on screen.
- **A best is a best only in its unit, and the unit is the score's terms.**
  `SCORE_UNIT` in `save.ts` is built from each cache's value, the bonus and
  the charges, so retuning any of them sets old bests aside without anyone
  remembering to. The shipped "fewest digs" save is the control in
  `save_test.ts`, and its round count is reset on purpose: it counted shapes
  named, not hunts. The game and the hub read through `reviveDiggerSave`.
- **The end card covers none of the block.** The caches missed glow on the
  block, and #203's card at the foot covered its lower third on a desktop.
  The card stands at the foot of an upright screen and at the right of a wide
  one (`--vd-panel-edge` in the stylesheet says which), and the HUD tells the
  game what it covers through `setClearance`, which frames the block in the
  rest. The touch suite counts the canvas pixels under the card at three
  shapes of screen, with #203's card as the control.
- **Space and Enter on the card deal another round, and a focused button or
  link keeps its own.** The handler cancels the keys it acts on, so on the
  card's own button a missing guard changes nothing visible. The check that
  fails without it is Enter on the focused way back. A key's repeats are
  ignored, or Space held through the last drill would deal past the card.
- **A keyboard player aims with a sight (#205).** Until then the keys could
  turn and zoom the block and nothing else. WASD moves the sight a cube at a
  time over the screen (`cubeOnScreen`), and Space or Enter drills under it
  through `dig`, the path a tap takes. The first press only shows it, so a
  Space pressed blind spends nothing; a pointer on the block hides it; a held
  Space drills once. It is four ticks round an open middle, under the
  readings: a ring over the middle hid the number of the reading it had just
  made. The touch suite plays a whole round on the keys, with Space held
  through the last drill to the card.
- **How to play takes its numbers from the rules.** `HOW_TO_PLAY` in `hud.ts`
  is built from `CHARGES`, `CACHE_SPECS`, `DRILL_DEPTH`, `READING_RANGE` and
  `CLEAR_BONUS`, and the suite reads the game's own values off the panel. It
  fits a 390-by-844 phone unscrolled, nothing is played behind it, and the
  dimmed screen round it closes on the click, not the press (#200). Its check
  that focus is let go passes without the `blur()`: Chrome drops focus from a
  button that is hidden. The blur stays for the browsers that do not, and that
  check does not cover it. `qa/touch/hints.mjs` presses H wherever a hint says
  "H for how to play", which holds Minigolf's to it too.
- **The hub card finds the chest.** `thumbnail.mjs` deals seed 7, takes one
  reading in each band and finds the chest from the front, then turns the
  block so the dash in the chest's hole does not cover it. A drill the pose
  cannot make throws, so a changed deal fails the capture rather than
  photographing something else.
- **The descend view's camera is measured, not yet played (#206).** #206 to
  #209 add a first-person view from a flying drill head beside the survey,
  and `DESIGN.md` has the plan. #206 is a camera checks place with
  `setHead`, and `head.ts` is its arithmetic. The near plane is inside the
  head's 0.3 body at its *corners*, which are further out than its middle:
  the touch suite presses the head under a ceiling one cube thick and counts
  sky pixels, 0 against 720,000 with the plane at 0.5. A point behind a
  camera projects to its mirror in front, so a pin behind the head is hidden,
  and one through rock is faded by `lineOfSight`, a walk through the grid.
  The lamp and fog stay in the scene in the survey, at nothing, because
  adding either recompiles the shader. Pins stack nearest on top, so their
  layer is isolated, or they rose over How to play. `frames.mjs` times
  views: inside on an integrated GPU is near the 60 Hz budget, which points
  at rock drawn behind rock.
- **The head flew by `fly.ts`, and reach was flown, not searched (#207).**
  #212 took the head and `fly.ts` out for the miner; what was learned holds.
  A sphere of 0.3 in substeps of half that, pushed out of the deepest cube
  it overlaps, with an ease solved exactly so frame rates agree. Three things
  measured against the plan:
  - **The tunnelling control is a stall, not 12 frames a second.** A frame
    there moves a third of a cube, and a head stepped once a frame only
    comes out the far side of a wall if it lands past the cube's middle.
  - **The order contacts are resolved in barely matters.** Deepest first was
    meant to stop a slide catching on seams; the first contact found instead
    lost half a percent. The slide's control is a head that undoes a substep
    against rock, which sticks.
  - **The reach check plans a route over cells and proves it by flying it.**
    A planner that found no route would fail the sealed pocket without
    testing `fly.ts`, so that control is also given a route through the
    seal, and the flight must stop. A head 1.1 across still reaches 94 of 98
    faces: most drills leave a hole three wide.
- **Descend is in the game, with enough controls to play (#208).** `main`
  deploys straight to the site, so the view went in with its keys, a drag
  to look and a tap at the crosshair; #209 adds the stick and pointer lock.
  `setMode` switches and `setHead` only stages a pose for checks. Three
  things from the work:
  - **The keyboard's sight outlives the round that showed it.** Only a
    finger on the block hides it, and descend goes in under it when it is
    shown. The first descend check tapped Descend after the keyboard round
    and went in under a sight it never saw. A check that wants the middle
    of the screen drills by finger first.
  - **The head went in two cubes out from the face, not one.** One out, a
    single cube fills an upright phone's screen. #212 kept that as a cost:
    the miner's eye went nearest a point 1.75 out.
  - **The crosshair is under the pins, as the sight is (#205).** Down a
    tunnel the next reading is pinned just above the middle of the screen.
    "Nothing covers it" is held against the HUD, at three shapes of screen.
- **The rock is drawn as the faces in view, not whole cubes (#210).** From
  inside a tunnel whole cubes drew most of the block one behind another,
  and looking in took 16.6 ms of a 16.7 ms frame on a laptop GPU; it takes
  5.9 now. `faces.ts` keeps the faces with no rock across them as drills
  uncover more, one instance each, through `instances.ts` as cubes were.
  Three things from the work:
  - **Time the order before changing the build.** The same frames drawn
    with the nearest cubes first took 4.8 ms against 12.5, and farthest
    first 19.8. That settled the cause before anything was built.
  - **A control that rebuilds hides what was kept.** Whole cubes were the
    control for the picture until #217, and putting them back rebuilt the
    faces from scratch. So that check dealt and drilled afresh before each
    view, or it held only the from-scratch build and never the faces
    drilling kept.
  - **A tap is checked against a walk through the grid, not against the
    renderer.** A face's side gives the drill's axis and way in. The hit's
    normal no longer does, because a turned square's normal is in its own
    space.
- **The miner walks by `walk.ts`, and reach is walked, not searched
  (#211).** The descend view's player becomes a miner who walks, jumps,
  climbs and crawls; #212 puts it in the game. It is a box against the
  cubes, an axis at a time, in fixed steps of 1/120 s, so a jump follows one
  path at every frame rate. `walk_test.ts` plans a route over the cells it
  can stand in to every face the solver drills, and drives `walk.ts` along
  it. Three things from the work:
  - **Duck only on the ground.** Ducking wherever standing was blocked made
    a jump at the block's side tuck under the gap beneath the block, and the
    miner never caught the side.
  - **The ground is 2 cubes under the block, not the 2.5 planned,** so it is
    whole cells in the rock's grid. The block's sides start 2 cubes up, and
    nearly every climb onto them begins with a jump to catch the side: 88
    jumps against 5 standing climbs over 60 rounds.
  - **A pilot must arrive stopped.** At 12 frames a second the scripted
    miner reached a cell's middle still moving and slid 0.19 past it. From
    there a face it had stopped to see was hidden by the edge of a hole.
- **Descend is the miner, and it goes in standing or clinging (#212).**
  The block stands on stilts over the ground of a cavern 2 cubes round it,
  all drawn, and the survey shows the miner where it stands. `setHead`
  still holds the eye for checks of the view; `setMiner` puts the miner.
  Space jumps in descend, and F or Enter drills. Four things from the work:
  - **A face on the block's side has nowhere to stand in front of it.**
    The first entry stood on the ground below and looked up at 86° at a
    face seen edge on. The miner clings now: it holds on to rock straight
    out from a side until asked to move. 346 of the solver's 487 faces go
    in clinging, pressed to the rock behind, so a push back climbs at once.
  - **The framing is measured by the screen's edge, not the end card.**
    Framed round the block alone, the card covered nothing at any of 84
    angles and three screens; the ground was cut off at the screen's edge
    at a third of an upright phone's. So the block is framed with the
    ground at 0.85 of its size, and the suite sweeps the edges.
  - **A check that counts the frame counts everything in it.** "The rock
    is one draw call" read the frame's calls, and the ground and stilts
    made it five. It takes the world out of the scene for a frame and
    counts the rock alone. Edit nothing Vite serves while a suite runs:
    the page reloads under it.
  - **three draws opaque things by material before distance.** The
    cavern's materials were made before the rock's, so its walls were
    shaded across the whole screen and then drawn over: inside a tunnel,
    8.1 ms a frame against 5.0 at #210. `renderOrder` on the world's group
    draws it after the rock, and it is 5.8. Time a view after adding
    anything large behind what is already drawn.
- **The backyard's rules are scoops, one cube each, beside the drill (#214).**
  `PLOT` is 13 by 7 by 13 and sunk: its surface is the top layer alone, so
  every rule that asks `onSurface` is right for it unchanged, and a cube is
  keyed as before. 40 scoops clear 91% of raw deals by reading and 0% by blind
  shafts. Four things from the work:
  - **The solver scoops only what the digger can reach.** The spade
    reaches 1.5 from the body's middle, and `walk_test.ts` walks to within
    reach of every scoop over 60 rounds. A cube under the lawn is reached
    from the hole over it, not from the lawn beside it.
  - **A digger must be able to climb out of anything it can dig.** The
    first walk failed 154 of 1,644 scoops. Digging out a crawlway's floor
    left a hole whose only way on was a gap one cube high, and a gap in a
    shaft's side was climbed past. A climber now ducks when its head meets
    a ceiling, and into a gap whose floor is just under its feet. A jump
    still catches a wall, because under an overhang there is no floor that
    near.
  - **A blind digger fails harder than the drill's did,** because a shaft
    shows only the columns beside it. So the control is the same shafts
    with six times the scoops, which clear 76%.
  - **A distance check must have a clear line.** The reach's far side was
    first measured from the lawn into a hole, through the cube the digger
    stood on, and a reach of 2.5 passed it. And a rule the solver never
    leans on in 60 rounds needs a staged case: ignoring the reach went
    unnoticed until a granite lawn made a wall out of reach the cheapest
    way in.
- **The digger is seen from behind, and a reading is its hole's colour
  (#215).** The game is on #214's rules, in the yard: the camera follows
  over the right shoulder (`camera.ts`), the spade's swing is `pose.ts`,
  and the face to dig is the one the digger's own sight meets, marked when
  the spade reaches it. Six things from the work:
  - **Pins over every hole were a field of little circles.** In the yard a
    reading's number stands for 2.5 s, then the hole's soil and granite
    keep its band's colour and the status bar keeps the number. A hole
    with nothing in range and bedrock stay plain. The tints are the
    markers' hues mixed in at 0.8, set further apart: the markers' own
    colours, mixed in, put a blue hole 5 from the chest and an amber one 9
    from a found cache's glow. `setHoleTint(false)` is the touch suite's
    control frame.
  - **The stick rests at the bottom left and is taken from anywhere.** It
    rests in Anomaly Room's look at the left of the foot's row, and a thumb
    anywhere on the left half takes it. That replaced a fixed stick another
    session had given the old first-person view, at the player's choice.
  - **A spent hint keeps its room.** Jump and Dig stand on the hint in the
    foot's column, and a hint taken out of the layout after the first dig
    dropped Dig 59 pixels under the thumb. The suite's control hides it
    with `display: none`.
  - **The zoom guard cancels only a cancelable `touchstart`.** A second
    finger's is not, once the first is moving on a `touch-action: none`
    surface, and Chromium logs an error for the attempt: the stick and Jump
    held together. That guard is in `shared/noZoom.ts`, so every game's
    touch suite ran again.
  - **A turn is checked on the cell ahead, not beside.** A cell beside the
    digger is near the camera's pivot and barely moves on screen when the
    camera turns, so the mouse-turn check read the cell `probe` finds ahead.
  - **A found cache's glow can be all behind the lawn's edge.** From a low
    angle the gem's glow was one pixel. The check takes the most over its
    four angles, about 200 elsewhere.
- **The yard is drawn as ground, and the survey is cut open (#216).**
  `soil.ts` colours a point by where it is, so no seam is drawn round a cube
  and a pit's wall is a cut through layers. The survey takes away the ground
  in front of each pit (`cutaway.ts`) and stands a garden stake at each
  reading; the yard has no stakes, at the player's choice. Seven things from
  the work:
  - **A cutaway can tell the player what is buried.** It goes through ground
    nobody has dug. A section is drawn as soil by its depth, whatever is in
    it, and a buried cache is not a hole. The check draws two rounds a player
    cannot tell apart and requires the same faces. It failed at first,
    because the ground behind a found cache was counted as seen.
  - **Cut toward the eye from each pit, not one way for all.** The camera is
    near enough to look into two pits from different ways round.
  - **A new wall is climbed unless something says not.** The digger went
    three cubes up the air at the lawn's edge, and #215 shipped it. Only
    ground under the lawn's top is climbed now.
  - **What blocks the view is hidden, not made solid to the camera.** Solid,
    the shed pushed the camera into the digger's back.
  - **An instance's colour is `USE_COLOR` in three's fragment shader,** and
    `USE_INSTANCING_COLOR` only in the vertex one. The holes lost their
    colours and nothing failed to compile.
  - **The digger is posed by where its hands and feet have to be**
    (`figure.ts`, `pose.ts`), and its joints follow. What can go wrong then
    is a limb stretched to reach, which a picture from behind does not show;
    `figure_test.ts` measures every pose. It was a stick figure in capsules.
  - **The page's checks are `voxel-yard.mjs`,** apart from
    `voxel-digger.mjs`. `QA_SHOTS` names a folder for pictures.
- **The soil is drawn rounded over the cubes, and is never more than 0.14 of
  a cube from them (#217).** The digger still walks on cubes. `surface.ts`
  says where each point of a face goes and `plotmesh.ts` keeps the mesh. Six
  things from the work:
  - **Strips along the edges were built too, and lost.** A corner can be any
    of nine shapes and each needs its own piece. A rule for a point needs
    none.
  - **A point's place comes from where it is, never from its face.** That is
    what keeps cracks out. A flat face has few points, so where it meets a
    rounded one it takes that one's. The test counts edges no other triangle
    shares.
  - **What is not dug must not be asked about as if it were.** The shapes
    count a buried cache as ground, or a hole beside one would be rounded
    differently.
  - **A point inside the ground is not on its surface.** Hidden and sectioned
    faces near the turf were first pulled up to it, and showed as dark
    slivers along the string.
  - **Small triangles cost a desktop more than a phone.** The lawn in full
    grids took a frame from 9 ms to 17 at ratio 1, where the stage
    antialiases, and nothing on the phone's screen.
  - **Gaps at a rim are distances, not drops.** With the boots on the last of
    a rim, the soil straight below is further than the soil beside them. The
    first check measured down and failed a surface that was right.
- **Digging has no limit, and forty is a mark.** A round ends when all three
  are found or the player gives up. `PAR` is what `SCOOPS` was: the bonus
  counts down from it, and deals and the solver still keep to it
  (`limited: true`). Three things from the work:
  - **The score's terms did not change, so its unit must not.** `save_test.ts`
    holds the string, and every best saved is still one that can be beaten.
  - **No limit means a player can be stuck,** so Give up is in the survey and
    asks twice. And it means any hole can be dug: `walk_test.ts` lets a digger
    dig what it likes and asks that it can always get back to the lawn. Its
    first seeds never needed to dig a way out, so the check now requires that
    some do.
  - **A stake at every reading hid the plot** at 420 digs. The survey stands
    the latest forty; an older hole keeps its colour.
- **The yard can be played through the digger's eyes,** by C or a button, and
  the choice is kept. The spade in its hands is `hands.ts`. It is the same
  round, so `voxel-eyes.mjs` holds only what moving the camera can break. Five
  things from the work:
  - **`renderer.compile` skips what is not visible.** The body and the hands
    are switched by camera layers, or the first press of C stops to build a
    shader.
  - **A spade is longer than a wall is far.** It is drawn in the near tenth of
    the depth range, and its blade is cut off at the face by a plane in its
    shader.
  - **Up close a face is larger than the picture,** so the spade goes in
    where the look meets it and not at its middle.
  - **An arm that is too short is drawn long.** Brought forward instead, the
    shoulder was in the picture and the sleeve ended in the air.
  - **The eye keeps 0.3 from a ceiling as it ducks,** not only from walls. The
    near plane's corners are 0.153 out and soil is drawn up to 0.14 off its
    cube.
- **`QA_PART=phone|shapes|desktop` runs one part of `voxel-digger.mjs` or
  `voxel-eyes.mjs`,** and `npm run qa:motion -- voxel-digger` one game's pairs.

**Pocket Dungeon is 240×216 with 24-pixel tiles, reworked to match its card
(#155 to #159).** Every screen is laid out at that size now. `sx()` remains
for the dungeon's offsets, which were written as lengths on a 16-pixel tile.
#156 drew the floors and walls at 24 in `tiles.ts`: flagstones, a brick face
where a room is below a wall, a darker capstone rim where it is beside or
above, and nothing where there is no room within a cell. The rim was first
drawn lighter than the floor and read as more floor; `tiles_test.ts` holds
every biome's rim below its floor, and the green screen to its four tones.
Two checks had the old screen written into them, a tile of 16 and a width of
160, and failed by tapping the wrong tile while the game was right. A check
should read sizes from the game. `qa/touch/sound.mjs` and `static.mjs` still
carry a literal 160: correct for the games they drive today, and the next
thing to break when one of those is resized.

**Pocket Dungeon's sprites are pictures in `sprites.ts`, and the outline is
added for them (#157).** Each is 24 rows of letters, one letter an ink with a
colour and a green-screen tone. `pixels()` puts a one-pixel dark edge round
the silhouette, so a pale bone or scroll needs no retoning to survive the pale
floor. Two things went wrong on the way. Art drawn up to the tile's edge has
no room for that edge, and `qa:contrast` failed the boss, brute and choir on
it: keep a picture one pixel inside the tile. And on the green screen a sprite
whose inks all map to the lightest tone is an outline round nothing;
`DMG_SWAP` gives those sprites a second tone inside. `sprites_test.ts` holds
both.

**Pocket Dungeon's HUD is placed by `hud.ts`, and the test checks the same
boxes the scene draws (#158).** The font is Press Start 2P at its native 8
pixels, so a string is eight pixels a character and the layout is arithmetic.
`layout()` returns every box; `UIScene` draws from it and `hud_test.ts` holds
it clear of overlaps at three-digit HP, four-digit gold and the best gear in
the item table. The
shell rounds the screen's corners, which no layout check sees: with a 6-pixel
margin the bottom line lost the foot of its last digit to the curve.
Screenshot the corners. `qa:contrast` read the bar's tone before switching
palette, so the green screen's pips were scored against the colour mode's
bar; it reads the bar in DMG now, and at once failed the empty pip, drawn in
`PAL.dark` on a `PAL.darkest` bar. The game has no level, so the card's LEVEL is not on
the bar, and the turn counter is gone because nothing in play shows the
player a use for it.

**Pocket Dungeon's other screens use the HUD's font and colours, from
`theme.ts` (#159).** Title, shop and game-over are laid out at 240×216 with
text at 8 pixels or twice it, and `legacyCamera` is gone. `THEME` has a set
for each palette, and the toggle recolours the title and shop in place.
`screens_test.ts` wraps every description the way the screen does: the shop
was first given two lines for it, and a recovered regeneration ring takes
three. `showRunSummary` takes a `screen` size for a game that is not 160×144.
The dungeon's floating text was 12 pixels, which this font cannot draw
cleanly; it is 8 with a shadow now.

**Cart & Crate is 240×216 with 24-pixel tiles, part-way through the same
rework (#160 to #165).** #160 changed the canvas and left the art alone, as
#155 did for Pocket Dungeon. The art has since been redrawn at 24 (#161,
#162) and `BootScene.enlarge` is gone, and since #165 every screen is laid
out at 240×216 and `legacyCamera` is gone too. The screen is still ten tiles
by nine, so the six levels larger than that scroll exactly as they did. A check that taps an
object in a scene behind that camera must multiply by the camera's zoom:
`tapObject` in `qa/touch/sound.mjs` takes it from the game. And a key sent
with no hold falls between frames on the menu, which polls `JustDown`; hold
it for a frame or the screenshot script sits on the title for ever.

**Cart & Crate's floor, walls and targets are drawn by `tiles.ts`, and a
level is framed by what is drawn (#161).** A grey-blue checker, walls with a
top and a brick face where floor is below them, and a bright ✕ in a lit
square. A wall cell takes one of 16 pieces from which sides face floor;
`wallcorner` notches the inside corners. A wall with no floor within a cell is
not drawn at all: levels are padded to ten by nine with rows of it, which as
wall-top were a slab the size of the room. The camera then frames the drawn
box, so a small room sits between the HUD bars with its upper wall in view.
Counting the bars against every level was tried and would have made eleven
more scroll; a level that fits the screen but not the gap is centred on the
screen as before. A filled target is drawn 32 pixels square, so its glow
shows round the crate that covers its tile. `reloadPalette` reads the
kind off the texture key and keeps the frame, instead of naming each kind.

**Cart & Crate's fox and crates are pictures in `sprites.ts` (#162).** The
same letter-per-pixel pictures and automatic outline as Pocket Dungeon's. The
fox has a picture for each facing, and a step and a push for each: the game
shows the push while a crate is moving and the step otherwise, and
`finishMove` stands it up again. A crate on its target is its own picture,
`crate_on`, with a brass frame, green slats and a tick; it was the same crate
under a tint, which changed its colour and nothing else. `showCrateHome` is
the one place that picks between the two, and undo calls it. On the green
screen the uniform is pale: dark like the cap and trousers, the fox was one
dark shape from the neck down.

**Cart & Crate's warehouse is drawn only outside the level, by `decor.ts`
(#163).** "Outside" is a cell beyond the grid, or a wall with no floor within
a cell of it: the cells `tiles.ts` leaves undrawn. Each gets a dim floor, and
some get a shelf, a tool rack, a barrel or stacked boxes, chosen from the
level's number so a level always looks the same. Shelves and racks go in the
row behind the room's back wall. It is all pulled toward grey and darkened,
and `decor_test.ts` holds it darker than the play floor and never as bright
as a crate, so the stacked boxes cannot be taken for one to push. Dimming
wood and floor alike made them the same grey in two worlds, where a barrel
was only its hoops; the wood is lifted clear of the floor. On the green
screen the surround is the darkest tone with pale edges on things. Two levels
fill the screen and get nothing. `levelView` is the one place a level's
framing is worked out; the camera and the surround both read it.

**Cart & Crate's HUD is placed by `hud.ts`, and its bottom line is written for
the controls in the player's hands (#164).** Solid bars in the warehouse's
dark, text at 8 pixels, the stage on the left, moves against par on the right
and the level's best between them when there is one. `hud_test.ts` holds it
clear at a three-digit stage and four-digit moves. The bottom line named Z, H
and R, which a phone does not have. It reads `B:UNDO SEL:RESET START:MENU`
there and names the keys on a desktop. Writing it found that the hint had no
phone control at all: it was the H key and nothing else. It is the pause
panel's seventh row now, and `BoardScene.toggleHint` is the one path both use.
The pause and help panels are in the same scene and take the same colours, on
both palettes.

**Cart & Crate's five worlds are five places, and floor nobody can reach is
the outside (#165).** The worlds after the first were the warehouse tinted
toward their old ground colour. `WORLDS` in `tiles.ts` gives each a floor, a
wall and what the floor is made of: the warehouse's flagstones, an ice
depot's frosted blue stone, ruins of pale sandstone and mossy walls, a
labyrinth of hedges on purple gravel, and a master's hall of marble and
crimson. The rest of each palette is worked out from those. `tiles_test.ts`
holds the five apart by floor colour, wall colour and floor marks, and a
crate's wood clear of every floor. Two of the first choices failed the
existing rule that a wall's rim is darker than its floor; the hedge and the
master's floor were changed, not the rule.

37 of the 50 levels mark cells outside their walls as floor, and the board
drew them as floor, so a room sat among patches nobody could stand on.
`sealUnreachable` walks from the player's start and makes the rest wall, so
they are drawn as the warehouse round the room. Every such cell is plain
floor, and it throws on anything else, so it changes no puzzle;
`tiles_test.ts` runs it on all 50, with a level whose target is outside the
walls as the control. A pale world's surround, dimmed, was bright enough
that its lifted wood matched a crate's: `decorPalette` holds the outside's
floor at the warehouse's brightness at most.

The title and level select are at 240×216 in the HUD's colours, from
`screens.ts`, where they had a navy that is none of the green screen's four
tones. The level select has a page per world, where pages of twelve cut
across them. The palette switch only reloaded the board, so the menus kept
the old palette until the next screen; they restart now.

**Static is 240×216 with 24-pixel tiles, at the start of the same rework
(#177 to #181).** #177 changed the canvas and left the art alone. Three things
are specific to this game.

- **The maps are scaled as they load.** The seven Tiled files still declare
  16-pixel tiles, and open in Tiled as they always did. `maps.ts` multiplies
  the tile size and every object's position on the way in, and `maps_test.ts`
  holds each object to the cell it was in.
- **Every length goes through `scaled`.** The kid moves by velocity, so the
  speed, collision boxes, reach and light radii are all lengths. Nothing was
  retuned by feel, and `qa:static`'s playthrough passes untouched but for its
  own literal 16, which it reads from the game now.
- **Enlarging a texture destroys the old one.** `enlargeTextures` runs once at
  boot, before anything holds a texture. The walk animations were made first
  and lost their frames, which stopped the game at boot. Called again from the
  world scene, it took the darkness overlay's canvas out from under it in the
  middle of the playthrough. A texture made later is enlarged by name.

Every screen is on the real one now: the dialogue, inventory and toasts since
#180, the title and endings since #181.

**Static's village is drawn over its maps, not in them (#178).** The maps
still hold twelve tile kinds, and that layer still collides and is still what
the story rewrites, but it is hidden. `tiles.ts` chooses a picture for each
cell from its kind and its neighbours: which sides of a path meet a lawn,
where a roof's edge is, whether a wall is a cottage's front or a room's. So
nothing that blocks the kid changed, and `qa:static` passes untouched. Two
layers are drawn: one under everything, and one over the kid for the top of a
tree and a chimney. A cell something stands in gets nothing drawn over it, so
a sign is never under leaves, and a door never is either.

Three things to know before touching it. `map.addTilesetImage` returns null
for a tileset a Tiled map does not declare, so the village's is made by hand.
The ground's `putTileAt` is wrapped, so a house the story rebuilds is redrawn
on the next frame without each beat having to ask. And the layer is painted
twice at start: once at once, and again when the scene has finished building
and the cells that signs and people stand in are known.

The street furniture and the furniture are in `props.ts`, drawn through the
same painter in the village's own colours: a barrel's wood is a door's wood.
Each replaces the enlarged drawing `buildProps` made under the same key, at
boot, before anything holds the old one. The items, the tear, the entity and
the kid are still the old art: that is #179.

**Static's people are built, not typed, and its static crackles (#179).**
`sprites.ts` holds the kid, the four townsfolk, the patches, the television,
the entity, the beacon and the ten items, with the same inks and automatic
outline as the other two games. A person is made by `person()` from a
description: hat, hair, beard, apron, pack, build. That gives six people four
facings each without twenty-four drawings that have to agree. Everyone used to
be one body in a different shirt; `sprites_test.ts` holds every pair of
outlines apart, and the first run found Gus and the baker two pixels apart.

Three things to know. The outline is drawn only from the outside in: an open
patch is a ring with ground showing through, and outlining every clear pixel
put a dark cross round each spark and filled it in. Each thing that shows
static has a second picture under `<key>_b`, and one timer in the world scene
swaps them all. And the television, entity and beacon take the palette in
their key now, as `tv_gbc`; they were single textures drawn in one palette.

Static reads `shared/motion.ts` now. Under reduced motion the full-screen
noise at a crossing is not shown, and the patches change every 640 ms instead
of every 110. `qa:motion` holds both, each as a pair.

**A flash is counted across presses, not in one effect.** WCAG 2.3.1 allows
three in any one second over a quarter of a 341 by 256 block. No single effect
in the thirteen games went over it, and Static still did: a crossing was two
pulses over the whole screen, and nothing stood between one crossing and the
next, so pressing A over and over at the television reached four. A crossing is
one rise of noise now, a house goes in two pulses and not three, and the
television rests a second, with no prompt while it does. The touch suite
presses it over and over and counts, and all four of its checks fail on the
old code. The rest is timed on the game's clock, because each crossing
restarts the scene.

**Static's text and minimap are placed by `hud.ts`, on the real screen
(#180).** The UI was 160×144 through a zoomed camera, so 8-pixel text came out
at 12, eighteen characters to a line. It is native now: twenty-six to a line,
and `hud_test.ts` wraps every line in `dialogue.ts` and holds each to three
rows. The scenes draw the lines `wrap()` returns with Phaser's wrapping off,
so the test measures what is drawn. `dialogue.ts` reaches `localStorage` as it
loads; the test stubs it and imports the file dynamically.

- **The dialogue box goes to the top** when the kid, or who they face, would
  be under it. The camera centres the kid in the town, but a room does not
  scroll and its door is the bottom row.
- **The minimap is two pixels a tile and changes corner.** It first only hid
  when over something to walk up to. Every lamp post and signpost can be
  looked at, so it was hidden for most of a walk. It keeps its corner while
  that is clear, and moves to the next when not. The bottom right is its last
  choice and is inset: the shell's rounded corner cut it, which a screenshot
  showed and no layout check could. On the green screen it is four tones; it
  was terracotta and blue there.
- **The prompt says what the button does**: `A TALK`, `A LOOK`, `A USE`, with
  Z on a desktop. It goes under its target when the kid stands above it.

There is no status line. The ticket allowed one only for something true, and
the objective and items are one press away in the bag.

The touch check of the prompt used to read every text object in the scene. It
passed on a prompt that was never shown. It now stands the kid in front of
someone and reads the prompt that appears.

**Static's title, endings and Static side follow the palette (#181).** The
last of the five tickets was mostly a walk through every map in both worlds
and both palettes, and it found four things.

- **The palette switch threw on the title.** It reloaded the world scene
  whether or not that had started. It restarts whichever scene is showing
  now. Nothing caught it because `qa:contrast` only uses the switch in play.
- **The title drew colour sprites on the green screen**, over its own text.
  `screens.ts` lays it out and gives it a set of colours for each palette, and
  `screens_test.ts` holds the green set to the four tones. The two figures
  stand on a patch of lawn: the entity is dark and so is the screen.
- **The Static side was slate blue on the green screen.** `StaticWorldFX`
  is a duotone over the whole camera, so every pixel was a colour that mode
  does not have, and no texture check could see it: the textures were right.
  There it snaps the picture to the four tones and its grain is a speckle
  of pixels moved a tone. Shifting every tone darker too was tried, and with
  the darkness over it the town was one tone.
- **The endings told a phone to press Z**, were wrapped by hand for the old
  screen, and their tally was green in colour mode over the ending's words.

The Static side's grain and glitch hold still under reduced motion. That one
is not measured: it is a shader, and `qa:motion` reads game objects.

**Lantern Keeper is 240×216 by its camera, and its world is untouched
(#171).** A platformer's jumps are tuned in pixels, so the rule was that every
speed and distance scale by one factor and none be missed. Here none was
changed. `VIEW_ZOOM` is 2 and is applied in one place, the play camera; a tile
is still 8 units and the keeper still runs at 60. On screen everything is
exactly twice what it was, and the reachability checks pass untouched.

Two, not the 1.5 the screen grew by. The keeper is six units tall. At 1.5
that is 9 pixels of 216, the same twenty-fourth of the screen as before. At 2
it is 12, an eighteenth, and the existing art is a clean two by two. A keeper
drawn taller than its hitbox is for the art ticket. The cost is the view: fifteen tiles by thirteen and a half,
down from twenty by eighteen. The keeper's light reaches three tiles and a
dash five, so what is given up is dark.

Three things a magnifying camera does that are easy to miss:

- **It magnifies what is fixed to it, about the middle of the screen.** The
  HUD is a scene of its own, `HudScene`, at the screen's real size. A launch
  does not happen until the next frame, so it keeps what it is asked for
  before then; and `prepare()` stops a new level drawing on the last level's
  HUD, which is still up for one frame.
- **The darkness overlay must be the size of the view, and inset.**
  `zoomInset` in `shared/darkness.ts` is where to put it and how far a
  light's place on it is from the camera's scroll. At zoom 1 both are 0, so
  Static is unchanged.
- **A level one screen tall now scrolls.** The keeper is dropped in above
  the ground, so where they will stand is not known as the stage is built:
  the stage's name goes at the top, and later messages go wherever the
  keeper is not.

Every screen is on the real one since #175. The inner green frame the ticket
asked about was the shell's padding, already removed in #177.

**Lantern Keeper's forest is drawn by `forest.ts`, at the screen's
resolution (#172).** The world is 8 units to a tile and the camera magnifies
by two, so a picture drawn at 16 pixels a tile and shown at half size is one
drawn pixel to one screen pixel. Everything new is made that way.

- **Stone.** The map's own layer still collides and is hidden. A second map
  with 16-pixel tiles is laid over it at half scale, each piece chosen from
  which neighbours are stone: a moss cap where the sky is above, a dark lip
  underneath, and a darker mass with faint joints where a block is buried.
- **Backdrop.** Three pictures that repeat both ways, fixed to the camera and
  slid under it by different amounts. They are the size of the view and
  inset, like the darkness, because the camera magnifies what is fixed to it.
- **Light.** The darkness is the forest's own dark at 0.5 to 0.62, where it
  was black at 0.76 to 0.82; `forest_test.ts` holds every stage lighter and
  none out of its old order. A light is three rings, each lifting more
  (`rings` on `shared/lighting.ts`), and a lit lantern and the keeper each
  throw a warm glow, added over the darkness.
- **Vines** sway from where they are rooted, and not under reduced motion.
  `qa:motion` holds that as a pair, beside the fireflies.

`forest_test.ts` holds the order of brightness: the forest behind is darker
than any stone, the near leaves darker than the far trunks, moss brighter
than stone and the light brighter than moss.

**Lantern Keeper's keeper is drawn larger than its box (#173).** `sprites.ts`
holds the keeper, the lanterns and the props as pictures in letters with an
automatic outline, at two pixels to a world unit like the forest. The keeper
is 16 by 20 pixels, 8 by 10 units: a hooded figure with a pack and a lantern
held out in front. Its hitbox is still the 6 units square it always was, at
the picture's foot, and the sprite's origin is the middle of that box, so
every spawn and respawn point means what it meant. The touch suite holds the
box to 6 by 6 and the keeper's place to its middle.

Three things from the work. The sign has the word DANGER on it now and is no
longer flipped to face the drop, since a mirrored word is no warning. A
picture that joins end to end, a vine or a plank, gets no outline, or there
is a dark line at every join. And `sprites_test.ts` first failed seven
pictures for being drawn up to the edge, where there is no room for the
outline: the keeper's pack was in the first column.

This game has one palette and no entry in `qa:contrast`. `sprites_test.ts`
does that job here: the outline darker than anything in any stage's forest,
and every sprite carrying something brighter than the brightest stone. The
unlit lantern is dark on purpose and is found by its iron.

The plank art is for crumbling platforms, which only `world.json` has, and no
stage loads that map.

**Lantern Keeper's HUD is two solid bars, and the forest is drawn between
them (#174).** `hud.ts` lays out the card's arrangement: lanterns lit on the
left of the top bar and the stage on its right, in amber, and the oil gauge
along the bottom. The play camera's viewport is the screen less a bar at each
end, so nothing is laid over the forest; `VIEW_HEIGHT` follows from
`PLAY_HEIGHT`, and the darkness and backdrop are sized from it. The touch
suite holds the viewport to the space between the bars and the darkness to
the viewport's four edges.

Only what the game counts is shown. The card's score, lives and health are
not, and the run's total of lanterns moved to the end-of-run summary: two
lantern counts on one bar was one too many. The gauge is labelled OIL, the
game's own word for what a flask fills. `hud_test.ts` holds the bars clear
at two-digit counts and the text to 7:1 against its strip.

This game has one palette, so `qa:contrast` has no entry to measure the HUD
against; `hud_test.ts`'s contrast ratios do that here.

**Lantern Keeper's other screens stand in the forest, and its four kinds of
place differ in shape (#175).** `screens.ts` lays out the boot screen, the
title, the controls, the story and the forest path at 240×216, and
`screenForest()` puts the backdrop and a strip of mossy stone behind each.
The boot screen said RETRO PAD over the game's name; it lights a lantern now.
The controls page names the pad and buttons on a phone and the keys on a
desktop. The path's marker is the keeper walking, over the forest of the
stage about to start. The map's touch check had the old screen's 156 and 112
written into it; it reads the layout from the game.

The four kinds of place were one forest in four colours. The canopy has
shafts of light, the marsh mist and hanging moss, and the hollow roots where
the others have trees. `forest_test.ts` holds every pair of backdrops apart
by shape, and a backdrop's seam to no bigger a step than any two rows inside
it: a root leans and a shaft slants, so exact equality was the wrong test.
A shaft of light slopes one in four and the four are a quarter apart, so each
reaches the next one's start at the foot of the picture.

The game has one palette, so the ticket's green-screen pass does not apply.

**Lantern Keeper is being readied for YouTube Playables (#218 to #227, tracked
in #228).** Playables asks for every action by touch alone and by mouse
alone, Esc never cancelled, and a screen that says when there is no more to
play. `qa/touch/lantern-keeper.mjs` holds what this game owes it.

- **Esc is never cancelled (#218).** Phaser `preventDefault`s every key it
  captures, and `addKey` captures by default, so the pause key took Esc from
  the page. It is added with `capture` off. The title's pages close by Esc,
  a tap or a click on the way back; the pause panel's last item is Main
  Menu, since an in-game Exit is not allowed there.
- **A mouse plays through the pad's corners (#219).** One pointer cannot hold
  Right and press A. `setupDpad({ diagonals: true })` holds two arrows
  within 15 degrees of a corner, and only this game asks for it; the other
  four keep the four-way pad, which `shared/dpad_test.ts` holds point for
  point. A thumb drifting toward a corner must still run, so the diagonal is
  narrow. A mouse rolls off the
  corner and back to jump again, and the suite plays a double jump and a
  wall kick that way. Read the keeper within a jump's time of the roll: a
  check that waited 300 ms read a keeper that had landed.
- **The end says there is no more (#220).** The Heart Tree's tally goes to
  `EndScene`, and Continue on a finished run opens it, where it put the
  player back in The Hollow. The save's `runOver` says the run in it is over;
  `completed` says the game was ever finished, and New Game keeps it, so the
  hub's badge survives a second run. A save from before #220 that says
  `completed` was written at the tree, so it loads as over.
- **The shell is placed by `shell.ts`, at any shape of screen (#221).**
  The column of `shared/shell.css` fell off a phone on its side and off a
  32:9 window, and cut A off at 9:32. `shellLayout` tries a stacked, a
  narrow and a side-by-side arrangement and keeps the one with the bigger
  picture; `main.ts` puts every part on its box, before the game is made
  and on each resize, and `shell.css` only takes the column's own placing
  away. The picture is a whole number of device pixels to the game's pixel
  wherever one fits; at 225 wide on a 1x screen none does, and it is a
  fraction there by design. `shell_test.ts` holds every view from 9:32 to
  32:9 down to 320 on the short side,
  and the suite holds the five shapes the ticket names on a real page, a
  resize in the middle of a stage, and a start in a frame of no size. The
  sizing script is gone from this page and its hash from the policy.
  - **A smaller pad, buttons and frame for small screens changed nothing.**
    Breaking them out of the layout passed every check: the full sizes fit
    every view held. So there is one size.
  - **The picture must be checked to fill its frame.** The canvas is held
    to `max-width: 100%`, so a resize that never changed the zoom still
    looked right while the screen shrank. Only growing past the starting
    size shows it.
  - **SELECT and START are shown on a desktop now.** A mouse has no Enter
    key, and pausing is something a mouse alone must reach.
  - **A finger's press has a length.** A tap of none on START falls between
    the frames on which the game reads its keys; the check holds it 120 ms.
- **Storage can be denied outright, and the game must still start.** A
  Playable runs in a frame from another origin, and with third-party
  cookies blocked, reading `localStorage` at all throws. `audio.ts` read
  its mute flag that way as it loaded, so the game never started; found by
  the zero-view check before it was moved to the game's own origin. It goes
  through `readSetting` and `writeSetting` in `shared/storage.ts` now. This
  browser denies storage to a cross-origin frame, so the suite stages it
  there.
- **A suite that throws must still fail.** Each half of the suite runs under
  a catch that fails a named check, the title wait returns instead of timing
  out, and the last line counts every check. Before that, a break that
  stranded both halves exited 0 with its failures printed.

**Lantern Keeper's Playables bundle is built by `npm run build:playables --
lantern-keeper` and played by `qa/playables/lantern-keeper.mjs` (#222 to
#224).** It is the first Phaser game on the shared layer that Potion Sort and
Deck Runner use. The website's page is unchanged. What was new:

- **`loop.sleep()` is enough to stop Phaser.** Its handlers for the page being
  hidden, shown, blurred or focused only move a clock, and cannot wake it. The
  first draft took them off, and leaving them on failed no check.
- **A sleeping loop still hears keys.** A scene's `keydown` and `pointerdown`
  handlers run from the event, not from a frame, so Enter under a pause chose a
  menu's option. The start of a press is stopped at the window. The end of one
  is let through, or the pad would hold its arrow after the thumb had gone.
- **The run is timed by `clock.ts`,** which stands still for a pause. It was a
  difference of two `Date.now()`s.
- **`website-only` comments mark what a bundle leaves out of a page,** here the
  way back. A font a page names as `/games/fonts/...` is put beside it, and the
  build refuses one whose licence is not in `FONT_NOTICES`.
- **A click on the picture did not give the frame the keyboard.** That is a
  press's default action, and Phaser and the pad cancel theirs, so the keys
  stayed with YouTube's page. `takeKeyboardOnPress` asks for them. It was found
  because a check's own keys were going nowhere: M and Enter had passed having
  tested nothing. `takeKeys` clicks the picture and proves a key arrives.
- **Phaser takes the page's focus as it starts,** which a frame from another
  origin is refused with a console error. `autoFocus` is off in the bundle.
- **Never write `__PLAYABLES__` bare.** The QA server's client defines no
  constants, so it threw there and the game did not start, while the built site
  and the bundle were fine. A game uses `PLAYABLES` from its `constants.ts`.

**Windup is 240×216 by its camera, like Lantern Keeper (#166).** The world
is untouched: a tile is 16 units, a level is 160 by 144 of them, and the toy
runs at 80. `VIEW_ZOOM` is 1.5, the tile ratio and also what the screen grew
by, so the view is the same ten tiles by nine and a tile is 24 pixels on the
screen (`DRAWN_TILE`, what the art tickets draw to). Every camera, the menu's,
the HUD's and the pause panel's too, is zoomed from the top left, so anything
still laid out at 160×144 lands where it did; the later tickets lay those out
natively. The play camera has no bounds: Phaser clamps a bounded camera's
scroll as if its origin were the middle, and with the origin at the top left
the clamp moved the level a quarter of the screen down and right, with every
functional check still green. The camera never scrolls, so a bound had nothing
to do. Phaser's `worldView` ignores the origin as well, and reports 40,36 for
the right picture; the touch check reads where the camera's matrix puts the
level's corners, and goes red with the bound put back.

**Windup's factory is drawn by `factory.ts`, over bodies that did not move
(#167).** Mossy stone with a grass cap that runs across a ledge's joints,
steel spikes, a rolling lava pool, belts with an arrow that points the way they
carry, springs, striped moving plates, an insulator at each end of an arc, and
three backdrop layers with two gears. All of it is drawn at 24 pixels a tile
and shown at two thirds. Every sprite is still created from its 16-unit frame
of `tiles_<mode>` and only then given its picture: a static body ignores its
sprite's scale, so no hitbox changed; a moving platform's body follows its
sprite's scale and is given the new frame's size instead.

- **The rules are colours.** `factory_test.ts` holds the backdrop below a
  stone face's brightness, gives every hazard a colour brighter than anything
  that is not one, and on the green screen keeps the backdrop to the two dark
  tones.
- **The gears step through drawn frames.** Rotating a sprite smears pixel art
  at this size. A loop is as long as the gear's symmetry, which is set by its
  holes as well as its teeth. Looping on the tooth pitch alone jumps the holes.
  The gears turned under reduced motion from #52 until now. Only the steam was
  measured, and `qa:motion` has a gear pair now.
- **The palette swap walks the display list.** It was a list of groups, and
  the spikes, lava and belts had been missing from it since they were added.
- **The DMG sky is still not one of the four tones.** It is the near-black it
  always was. On `darkest`, every sprite's dark edge vanished, and
  `qa:contrast` failed eleven of fourteen. That check reads the sky in DMG now
  (`inDmg`), because each palette has its own camera colour.

**Windup's toy, key, orb, station and goal are pictures in `sprites.ts`
(#168).** They use the same inks and automatic outline as the other three
games, drawn at 24 and shown at two thirds. The toy has six poses: idle, two
run frames, jump, fall and wall-slide. It faces left by flipping.

- **The key is a sprite of its own.** It turns at `keyRate(charge)`: brisk
  when full, slowing as the toy runs down, and still when it is empty. That
  is how much energy is left, so it turns under reduced motion too.
- **The toy's body follows its sprite's scale,** unlike a static body. So
  `ROBOT_BODY` gives the old 10 by 12 at 3, 4 in the picture's pixels, times
  1.5. The touch suite holds the box to 10 by 12, five left of the middle and
  four above. Sized the old way, after the scale, it came out 6.7 by 8, and
  that check fails it.
- **The pickups, station and goal are made from their new pictures and
  refreshed after the scale.** A static body takes its size only then.
- **`sprites_test.ts` checks colours and shape.** The toy must stand out on
  every backdrop and stone colour in both palettes. Its feet must meet the
  floor in every grounded pose, and the key's bow must narrow to edge-on and
  open again. On the green screen the toy is three tones, head to legs. The
  body's shadow is the body's own tone there: one tone darker, it was too close
  to the backdrop's line art.

**Windup's HUD is two panels laid where the level is empty, and they step
aside for the toy (#169).** A level is the whole screen, ten tiles by nine at
24, and level 2 has walls, its goal and its spawn in the top row. A bar would
have meant shrinking the view to a tile the art is not drawn at. So `hud.ts`
places a framed ENERGY panel and a clock panel, with the level number under
the time. Each is four tiles by one, in the top three rows, anywhere along a
row to the pixel. Per level they go to the places nearest their homes, top
left and top right, that cover no tile the level uses, including a bolt's
path and a moving platform's sweep. Every frame, a panel the toy comes under
moves to the next clear place, as Static's minimap does.

- **Placement is to the pixel because level 2 needs it.** Whole tiles, then
  steps of three, left its clock nowhere at the start: the one gap is 93
  pixels for a panel of 92.
- **`hud_test.ts` holds all 32 levels.** Both panels must be placed at every
  start, and none may be over the level, the toy or the other panel at any
  of 36,224 places the toy can be. The energy panel has nowhere at 33 of them,
  all brief.
- **Low is a colour and an alarm, not a number.** The bar runs yellow, orange,
  red, and at low the label turns to the alarm colour. On the green screen the
  label inverts.
- **The portrait has no outline now.** It sits on the panel, which on the
  green screen is the outline's own tone. `qa:contrast` scores the HUD as a
  named surface and counted 37 pixels of the head lost into it.

**Windup's title, info pages, pause panel and run summary are on the real
screen (#170).** `screens.ts` lays them out at 240×216 in the HUD's panels
and colours, and `screens_test.ts` holds the same boxes. The title stands in
the factory: its backdrop behind, a ledge of mossy stone, and the toy beside
a station at twice play size. The run summary is drawn on the HUD's scene,
because the play camera magnified it by 1.5. The HUD's panels step out while
the summary is up.

- **The palette switch reaches every screen.** It reached only a running
  level, so the title kept its colours until play began, and a paused level
  stayed in the old palette behind the pause panel. The title and pause
  restart now, and a paused level is recoloured in place. A touch check
  holds the title to no colour art after the switch, and fails without the
  restart.
- **`screens_test.ts` found the desktop's controls page running 14 pixels
  into the ledge.** Its sound line wrapped to a tenth line; it is 26
  characters now.
- **The key follows the toy between levels.** `update` returns early while
  a level ends, and the key stayed where the toy had last walked.

All 32 levels were looked at in both palettes for this ticket, and nothing
in the art left a platform edge or a hazard unclear.

**Ding!, in `ding/`, is a rhythm fight in the style of a 1930s cartoon.** A
hotel desk bell stands on one of three spots and one of the hotel's furnishings
throws things at it. Small things are rung back and big ones hopped away from,
on the beat. It is a plain 2D canvas with no engine and no picture, font or
sound files: `main.ts` lists what each file does. It uses `shared/stage3d.css`
for its page and none of the 3D stage. There are eight stages, a room, a
boss and a tune each, four upstairs and four downstairs, on Easy and on Hard. From the first fight:

- **Size says what to do, never colour.** Small is rung and big is hopped. A
  colour rule would fail a colour-blind player, and the film's grain and
  sepia as well.
- **Where a character is moves every frame; how it is held changes 12 times a
  second.** That is most of the look. A pose that answers the player starts
  its own twelfth at the press, so it is never late.
- **The band is booked to the fight's clock,** not the fight to the band's. A
  paused or slow page cannot put the two apart.
- **A decent player is a script with slow hands.** `rules_test.ts` plays
  hundreds of fights: a perfect player is never hit at 240, 60 or 20 frames a
  second, a decent one usually wins in about 80 seconds, and idling, mashing
  the bell or only dodging never does. A heart back between rounds came from
  this: without it one bad stretch decided the fight.
- **The key of a best is the fight's own numbers (#141).** `fightKey` is each
  round's hits, tempo and gap, and `save_test.ts` pins the trunk's by value.
  Retune a boss and its old bests are set aside; the win, and the stage it
  opened, are kept.
- **The hearts and the strap are drawn, and the buttons are not.** Nothing but
  arithmetic keeps them apart, so `planHud` is given the page's own boxes.
  `scene_test.ts` holds it on 7,475 sizes of screen and the touch suite on the
  real page.
- **The picture's words are drawn, so `lettered` records every one of them.** The
  touch suite and `hints.mjs` read the screen through it. A label that is part
  of a drawing is `painted`, and is left out.
- **`qa/ding-player.mjs` is the good player** for the rules test, the touch
  suite, the motion pair and the hub's picture. The suite holds the page's
  frames and hands them out, so a whole fight by thumb takes seconds and does
  not depend on the machine. `QA_PART=` one of `phone`, `desktop`, `stages`,
  `checkout`, `downstairs`, `firedoor`, `shapes`, `menus`, `options`, `wins` or
  `fights` runs one part. Run three at a time: with six, a browser crashed.

From making it three stages:

- **A stage is a table in `stages.ts` and an `Act`.** The rules read the table
  and know no boss by name. The picture reads the `Act`: how it moves, what it
  throws and how that flies. `rules_test.ts` pins eight of the trunk's fights
  by digests taken from the code before the change, because a copy worked out
  from today's code would agree with itself.
- **The lift's call had to be worth listening to.** It lights a lamp over each
  spot in order and then throws in that order. With the throws in the air for
  a beat and a half, a player who never looked at the lamps won as often as one
  who did. At one beat it is 62% against 99%, and the rules test holds the gap.
- **The call is shown as well as heard,** with its place in the order on the
  lamp, so it can be played muted. The touch suite reads each number off the
  screen, over its spot, before the thing is thrown.
- **A script that knows the rules cannot tell that a player was not told.** The
  first round's lamps stay lit, and where one spot was called twice the first
  lamp covered the second: 179 of 7,562 calls were never shown, and every
  scripted player answered them. `calledOn` returns both, and `scene_test.ts`
  holds how long each is lit.
- **A stage opens when the last round of the one before is *reached*,** and it
  is written at that moment and not at the end, because a player can leave
  from the pause. A beginner's script reaches the trunk's third round 37% of
  the time and seldom wins.
- **Each stage's record is written with the other two.** Losing one is the
  defect to test for. The trunk's is where the one-stage game kept it, so its
  bests carry over.
- **The title is the controls.** It has a spot for every stage: hop to one and
  ring to go in. The name goes between the page's buttons or under
  them, whichever lets it be larger; on a small square screen it was under them.

From giving it a band of its year (`songs.ts`, `instruments.ts`, `band.ts`):

- **A cartoon of 1930 sounds of its middle.** The first band had up to 70% of
  its sound under 200 Hz, which neither a film nor a phone can play. The tuba
  is heard by its overtones now, and `onFilm` takes off both ends, overloads
  the track a little and lets the reel waver. The noises do not go through it,
  so they stand clear of the band.
- **Nothing in the band rings like a bell or falls like a whistle.** Those are
  the ring, the lift's call and a big thing on its way, and a player acts on
  them. The band holds back while a call is out.
- **A chord's first three notes are the lift's three spots.** A bar can hold
  two chords, so `songs_test.ts` holds every chord's first note under every
  other's second. The old voicings did not: a call to the right could be no
  higher than one to its left.
- **That test found two wrong notes nobody had heard.** Both tunes came home on
  a chord that had already moved on. It holds a note that is held, or comes in
  with a chord, to that chord.
- **Each note costs about 0.3 ms to ask for, whatever it is made of.** Twenty on
  one beat is a dropped frame on a phone. What is struck is worked out once and
  played back, and `follow` makes four notes a frame, the soonest first.
- **To hear it without playing, book it on an `OfflineAudioContext`** and
  suspend that every 0.1 s to call `follow`. The tune can be taken out that way
  to weigh it against the band. Import `songs.ts` by the path `band.ts` names,
  or Vite hands over a second copy and nothing changes.

From adding The Bill, the fourth and last. It bats back what is rung at it, two
beats later, and from the second round some of it comes back big:

- **The rules had to stay one rule.** What comes back is small or big like
  anything else, so nothing new is asked of the hands. What is new is that a
  ring is not the end of a thing: a player who never expects one back wins 0%
  of fights against 77%.
- **What will come back is never shown early.** A follower has no throwing time
  until the thing it was reaches the boss, so `warn` and `thrown` are
  `Infinity` until then. Anything sorting or subtracting them must allow for
  it. If the thing it was is not rung, it never comes.
- **Speed was the limit, not the pattern.** The third round at 142 beats a
  minute left 0.44 s to see what size a thing had come back, and at 146 the
  perfect player was hit at 20 frames a second. It is 138.
- **The title has its own spots, and a fight still has three.** `titleSpots`
  is spaced by the number of stages. `__game.spots()` is whichever are on the
  screen, and a check that taps must use it.
- **The layout test could not see the right-hand edge.** It cut every box to
  the screen's width before asking whether it was on the screen, so the last
  prompt ran off a phone with the test green. A screenshot showed it.
- **A coaching word is checked at the moment it is due.** "AGAIN!" goes over
  the spot a thing will land on. Asked at any time before the landing, the
  check passed with the word over the bell instead, because by then the bell
  had hopped there.
- **A stage added is a game unfinished.** Whoever had beaten all three lost the
  hub's tick until they beat the fourth. That is not to happen again: the tick
  is for beating the first four, whatever is added (`finished` in `save.ts`).

From adding the four downstairs: the laundry, the phone room, the boiler room
and the fire door:

- **Each twist is a line in a round's table** and not a boss's name in the
  rules: `line` for things that ride in overhead, `cords` for a plug that may
  move, a `steam` step with its length in beats, and `call.echo` for a rhythm.
- **A twist nobody needs is decoration, so play without it.** The fire bell's
  rhythm did not matter until its throws were in the air for less time. A player
  who does not listen wins 14% now against 92%. One who believes the first plug
  wins none, and one who never looks for steam 61% against 91%.
- **Steam can box a player in.** With a spot shut and a big thing on each of the
  others there was nowhere to be, and the perfect player was hit. A pattern
  lasts until a beat after its steam has gone, and the rules test counts the
  moments with no way out.
- **The last swap is 0.92 s or more before the landing.** Later is a cheat.
- **Downstairs is open from the start.** It was locked until the checkout had
  been reached, and a player asked to be let straight down. The laundry is open
  to everyone and the other three open one by one, as upstairs. `furthest` is
  where a player has got to and not what is open, or a new one would start
  downstairs.
- **The title shows one floor,** and `pick.i` is the stage's number of all
  eight. The sign to the other floor is a button of the page: at the end of the
  cards, under the bell or beside the way back, whichever has room. 176 of the
  7,475 sizes have none, all smaller than a phone, and the options have it too.
- **`seenComing` in the touch suite draws the picture with a thing and without
  it.** What changes is what a player is shown, and it must be over the spot
  the thing will land on.
- **A hint can be written and never shown.** "THE LAST PLUG COUNTS!" waited on
  `said`, which only a called thing has. The scripts won without it, and only
  the check that reads the words off the screen could tell.
- **Under tsx, a function made inside a hot one is most of its cost.** Each is
  given its name as it is made. One in `blocked` was two thirds of the time
  `rules_test.ts` took; it is a plain function beside it now.
- **Starting a stage counts as having opened it,** so a check that has looked at
  the next one is not told that it "IS OPEN!". Give each check a fresh save.

From adding Easy, which is where a player starts. The owner played all four and
found them hard, where the scripts had said a decent player wins most of them:

- **A scripted win rate understates how hard a fight feels.** Tune a fight for
  the beginner's script first. On Easy that one wins 70 to 75% of every stage,
  and on Hard 3 to 23%.
- **Hard is the fights as they shipped, to the digit.** The tables in
  `stages.ts` are Hard's, and `stageOf(id, 'easy')` eases them, so every best
  set before there was a choice is still one on Hard. Hard's best is kept where
  the only one was, and Easy's beside it under `easy`.
- **The patterns are the same on both.** Easy is 0.82 of the tempo, which puts
  its last round at the pace of Hard's first. A ring can be later, a knock
  wears off more slowly, and a round survived mends the bell.
- **The hits are a list for each stage, not a share of Hard's.** At 0.55 of them
  all, the lift let through 68% of players who never hop: its rounds were over
  before enough big things had come. `rules_test.ts` holds the cheats on both.
- **What is open and what is beaten are shared.** The hub counts a stage once,
  by its better level. The title says a best on the other level is on that one,
  or a returning player's stars would seem to have gone.
- **The share of `rules_test.ts` that `qa:units` runs is dealt out by number.**
  It was a share to a stage in three, and the fourth stage was in none of them.

From the ways on from a fight. A ring on the end card used to start the same
fight again, won or lost, and a player who had just won took it for a fault:

- **A win's ding goes on, and a loss's tries again.** The end card has signs for
  Retry, Next stage and All stages beside the bell. One is lit, and a ring
  takes it. Arrows light another, and a tap on any sign takes that one.
- **A tap on the card does nothing.** `wayAt` takes a tap only on a sign or the
  bell. The signs come up as a press begins to count (`OVER_READY`), because
  the player may still be ringing.
- **A sign is 44 pixels at the smallest screen and no more,** so three fit
  beside the bell. `scene_test.ts` holds them on all 7,475 sizes.
- **A press that starts a fight must be used up by that.** The first try at this
  asked the mode after starting, and rang the bell in the new fight at 0 s.

From making a win, and then the fights, flicker less. No boss's end flashed as one, which is what
WCAG counts, but spots adding up to three times its area each flickered more
than three times a second, and a stricter tool could fail that:

- **The flying pieces were the least of it.** Without them most was still
  there on two stages of three. A shake moves every edge in the room, and a boss trembling ten times a
  second flickers over all of itself. So the room holds still once a fight is
  won, a beaten boss sways (`wobble`) and flops once (`flop`), and the lines are
  redrawn twice a second and not nine times.
- **Pieces out of one place cross where the last one was.** Twelve go out from
  four places in turn, where 46 came out of one.
- **`QA_PART=wins` counts it,** on a wide screen, where the most of it is large
  enough to count. All eight fail on the old picture.
- **In a fight it was the shake again.** The room rattled at every landing, 30
  times a second. It is knocked down now and comes back up once, and everything
  that trembled does so at `tremble`, one and a half times a second. The eight
  last rounds were over the mark 61% of the time and are over it 32%.
- **The rest is the fight.** A boss crossing the screen, or a big thing falling
  across it, shows a spot all its lines in a moment.
- **A boss who sweeps is drawn in few pieces.** The chandelier passes the same
  spots a beat apart, and was over the mark for 71% of her last round. As a
  plain shape it is 1%, so it was all in her lines. A spot is safe while it
  turns only twice as she goes by, so what is inside her edge is near it in
  tone: one skirt of deep glass where there were 19 pale drops, a darker gown,
  gloves to match, and her candles on her rim. It is 26%. What is left is
  mostly her eyes, and a face needs those.
- **So `QA_PART=fights` holds the room and not the bosses.** No spot of the
  walls down either side may be over, and the last rounds only for less than
  half the time between them, and three fifths for any one. Every part of it
  fails on the old picture.

From the Story and Options panels (`menus.ts`), which are the page's own and
not drawn, so they are read out and scroll with no work of ours:

- **All of the story can be read from the start, and its pictures are covered.**
  The words were locked with their stage until the owner asked for them. A
  picture waits for its stage to open, and an end's for its boss to be beaten.
  `story_test.ts` also holds what each page says a boss does to that stage's
  table, so a retuned fight cannot leave its page telling a lie.
- **The options start as the game shipped,** and a full bar is that loudness.
  The film and the shake are choices of look, apart from reduced motion, which
  stops the shake whatever is chosen, and so hides the switch.
- **The band and the noises had one gain between them.** Each has its own now,
  and the band's comes after `onFilm`, whose overload would change with it.
- **A sleeping page is silent whatever its volumes.** `__game.start` is no
  press, so after a pause it left the sound asleep, and "both off is silent"
  passed on that. A check for silence asks that the sound is awake.
- **Two quick taps hide a tap that falls through (#200).** The zoom guard sends
  the second one's click itself, to where the tap began. Wait 400 ms first.
- **The Story button goes where the title has room,** beside the way back or
  under the bell. 158 of the 7,475 sizes have neither, all smaller than a
  phone, so the options have a way to the story too.

**The page round a game is held to WCAG 2.1 AA, and `shared/pageControls.ts` is
what holds it.** `npm run qa:a11y` checks every page, and `qa/a11y/README.md`
says what it cannot see. Five things from the work:

- **Phaser cancels every key it captures, on `window`.** So Enter on a focused
  "< Games" or palette switch did nothing. `leavePressKeysToControls` stops
  those keys at `document`, which hears them first. A control clicked with a
  pointer lets go of focus, or the game's next Space presses it again.
- **The pad, A, B, SELECT and START are real buttons, out of the Tab order.**
  Assistive technology clicks with no pointer events, so a click whose
  `detail` is 0 is a press of 120 ms: one of none falls between frames.
- **A dialog makes the rest of the overlay `inert`** (`holdInDialog`).
  `aria-modal` only says so, and Tab went on to the buttons behind.
- **Focus is still not handed back to a dialog's opener,** because Space is
  the putt. `letGoAt` focuses it and lets go at once, and Tab goes on from it.
- **Score text by its worst part, not its middle.** The hub's white titles
  ran into the pale end of their button.

Zoom is still blocked on the game pages, on purpose, and that is a failure
left standing.

**The band between the bezel and the picture is gone (#177).** `#game` had 15
pixels of dark green padding. Three games' canvases used to overflow and cover
it, so it showed only in Static and Lantern Keeper, as an inner frame. #183
made every canvas the right size and gave all five the band. The padding is
removed in `shared/shell.css`; the picture goes up to the bezel in every game.

**Tube Runner's steering moves the runner, not the tube (#145).** The camera
used to sit at the runner's angle every frame, which pinned them to the middle
of the screen, so steering showed only as the tube turning. It trails now: the
runner swings up to 0.44 of the half-width toward the side held, and the
camera eases round after them. That exposed a second, older fault the locked
camera had hidden — the left of the screen steered the runner *right* — so the
input uses `STEER_LEFT` / `STEER_RIGHT` from `game.ts`, which record the
handedness once. The touch suite reads the runner's position on the screen
through `runnerScreen()`: every angle check passed against the original
complaint, and only a check on what the player sees could tell. Under reduced
motion the camera stays locked, and `qa:motion` holds it to that as a pair.

**Tube Runner's camera follows on a spring, and its speed must not jump
(#154).** #145's trailing camera was an exponential catch-up with a hard cap.
The cap engaged 0.1 s into every turn and jumped the camera's speed by 2.35
rad/s, which is the speed the whole tube turns at on screen. `follow.ts` is a
critically damped spring whose stiffness is derived from `ROTATE_SPEED` and
the lag wanted, so there is no cap to hit. Smooth the camera, never the
runner: the track's fairness bound assumes the runner turns at full rate from
the moment they ask. The first spring solved each frame as if the runner stood
still, and settled at less than half the lag at 12 frames a second;
`follow_test.ts` steps it from 240 down to 12 and keeps that version as a
control.

**Deck Runner's ten stages are a table each, and a pilot plays them (#251).**
`tube-runner/stages.ts` is the rules alone; #253 put them in the game. `createCourse(track, stage)` plays a stage in place of the endless mix,
and with no stage it must be the course that shipped. `stages_test.ts` pins
that by fingerprints taken from the code before the change, because a copy
worked out from today's code would agree with itself.

- **Later stages are harder by forks, not speed.** Every bound in `DESIGN.md`
  is derived for 7 to 14 u/s. A runner who goes home to the middle answers a
  gate by doing nothing, so what a stage asks is counted as the demands that
  end a run standing still.
- **`obstacleAt` throws past a stage's last obstacle.** The game's pool reads
  three ahead, so it has to stop at `obstacleCount`.
- **A rule that another rule hides needs its own check.** Ignoring a stage's
  coin cap passed every check at first: more forks leave fewer windows, so the
  totals fell anyway.
- **The save's version 4 keeps Endless's records as they were (#252).**
  `save_test.ts` starts from a version 3 string the shipped code wrote, pinned
  by value. `recordRun` and `recordStage` each write the whole save, and
  leaving out the other's half is the defect to test for. A stage's best has no
  guard yet for a stage retuned later (#141). When one is, a record with no key
  is from the stages as they shipped.
- **The hub reads every game's save as it loads, so one throw loses the page.**
  `findLastIndex` typechecks and builds, and Safari before 15.4 does not have
  it. Vite lowers syntax and adds no methods.
- **The game opens on the stages, and `?track=` opens Endless (#253).** The
  touch suite's Endless half loads that and is otherwise untouched. A tap on
  the road starts Endless and nothing else: the picker and the result card
  come up under a thumb that is still steering, so they take their buttons,
  or Space and Enter, and the card takes neither for its first 450 ms.
- **A stage's strip follows `position()`, not `distance()`.** The distance
  leaves out the steps a crash skips, so after one it comes up short of the
  finish.
- **The picture moves up for the panel.** The title stood on the runner on
  every upright phone. The HUD says how much of the foot the panel covers
  (`setClearance`) and the camera's view offset lifts the runner over it; on a
  wide screen the panel is a column at the side. The touch suite measures the
  picker, the run, the finish and the card at five shapes against
  `screenBoxes()`, with the frames stopped, and it found the crash notice on
  the speed dial. It stages the notice, because no clean run shows one.
- **The end screen is a face of the panel, not a screen of the game (#254).**
  The game stands on stage 10's title under it. It is owed from the first clear
  until it is shown, so a Retry off that card does not lose it. YouTube
  Playables requires a game to say when there is no more.
- **On Playables the chosen track is in the save, and only there (#243).** The
  website keeps it in `?track=` and must never write it: `save_test.ts` pins
  the website's string by value. The campaign score is sent only when a
  stage's best rises, and Endless sends none.
- **A streak makes a stage's coins worth more, and stars still count coins
  (#257).** x2 from 8 demands passed without a crash and x3 from 16. The rule may
  only ever add to a score: `stages_test.ts` plays 281 runs against the old one,
  because a saved best has no key saying which rule set it. A coin is scored by
  the streak where it stood. Scored at the frame's end, a slow frame that passes
  a demand and takes the coins before it pays more for them.
- **`qa/playables/tube-runner.mjs` plays the Playables bundle by mouse alone and
  by touch alone (#244).** The game's frames are stopped while a gesture is made,
  so it checks that a drag is read and not how fast this machine sends one.
  `PLAYABLES.md` names the evidence for each of YouTube's requirements.
- **Two traps in timing a start.** A browser that has just opened spends 1.4 s
  starting its graphics, which was first put down to the game, and a reload has
  its shaders cached. Time a first load in a browser that has already drawn
  something else.

**Deck Runner's runner is a jointed figure in `runner.ts`, held to the rule's
box.** It was capsules in three shades of mint with straight limbs. The figure
is decoration over a box 0.5 u tall, or 0.25 u in a slide, so
`runner_test.ts` measures every vertex in every pose against those heights
and the deck. Three things from the work:

- **A figure seen from behind hides its own faults.** The first slide had the
  pack inside the deck, and it looked right in every screenshot.
- **A tumble turns about the body's middle.** About the feet, the head went
  down through the deck and the hurdle. The turn hands back to the feet as it
  lands, because the get-up stands up from there.
- **Four colours are taken.** Red ends a run, amber is a lane, gold is a coin
  and cool white is the saved best, whose touch check counts cool-white
  pixels. The soles are a green white for that reason.

**Deck Runner's outfits are colours in `outfits.ts`, bought with coins
(#258).** Every coin taken goes into the save's purse, on a lost run too.
Four things from the work:

- **The hub reads this list.** The save reads `outfits.ts` and the hub reads
  the save, so nothing there may import three.js. `KIT` moved out of
  `runner.ts` for that.
- **The figure is repainted, not rebuilt.** Each vertex's part is found from
  its colour as it is made, once, and a colour that is none of the kit's
  throws. A second colour in `KIT` with the same value would be taken for the
  first.
- **A colour rule measures the paint, not the picture.** A pale lavender jacket
  passed at 10.5 from the best line's white and was drawn as white. Look at the
  figure close up in the game.
- **`readPixels` rows start at the foot of the screen.** The outfit check first
  read them from the top and counted no jacket at all, in any outfit.

**A Deck Runner crash is a picture in `crash.ts`, worked out from its age
(#259).** A forward somersault over a hurdle, a stamp on a barrel, gate or
fork's wall and then off it backwards, right over backwards off an arch, and
arms going round down a hole. Up to ten coins fly out of the pack. The count,
the score and how long a crash takes are untouched.

- **A body is placed from the face it hit, not from the road.** The road skids
  on, and the rule finds a hit up to 0.7 u late at 20 frames a second. The
  first try spread the runner against a gate from behind it. `stoppedAt` has
  the faces. Stopping them further back then put the gate's placement past
  `RECOVER_STEP`, and the get-up became a cut of 4 u.
- **`crashFrame` says where the body's middle is and `feetOf` turns that into
  the feet,** so a tumble ends on the get-up's first frame with nothing to
  blend. `runner_test.ts` measures every vertex of every moment of it.
- **Flying coins are a third of the size of one to take.** At full size, that
  near the camera, ten hid the runner. They only go back up the road, and are
  gone in 0.8 s where the shortest crash and get-up is 0.88.
- **`qa/touch/tube-crash.mjs` hands out the game's frames itself,** at exactly
  60 or 20 a second and drawing nothing on the way. It hits all seven things in
  seven seconds, and its timings do not depend on the machine. `QA_SHOTS`
  names a folder for a picture of each.

**The zoom guard sends the click it cancels.** `shared/noZoom.ts` cancels
the `touchend` of a tap within 300 ms of the last, which is what stops iOS
double-tap zoom. That also cancels the tap's `click`, and its comment said
this cost nothing, because the d-pad, A and B act on `touchstart`. But every
HUD button in the seven three.js games acts on `click`. So two quick taps on
Potion Sort's Undo undid once, and a tile tapped just after a Level Select tab
was lost. The suites hid it: they waited out the window between taps.

The guard now sends that click itself, from inside `touchend`, with
`detail: 1` as a pointer's has. It does not for a tap whose `touchstart` was
cancelled: Cart & Crate's Start acts on that and would act twice. It does not
for a pinch or a drag either, and it drops a click the browser sends for the
same tap anyway. Two cheaper fixes look right and are not:

- **Exempting buttons from the cancel** relies on Safari honouring
  `touch-action` for double-tap. It does, except on absolutely positioned
  elements (WebKit bug 218015, open), and the three.js overlay is one.
- **Cancelling only when the two taps are close** still loses the click of two
  taps on one button.

`qa/touch/clicks.mjs` holds it, and each of its checks fails on the old guard
or with one rule removed. It moves the guard's `Date.now()` by hand, because two
taps meant to be 100 ms apart were past 300 on a busy machine.

**The CSP hashes an inline script, and a stale hash fails silently.** Editing
the pre-init sizing script in any `index.html` changes its hash; the browser
then declines to run it, nothing throws, and every functional check goes on
passing. `npm run qa:csp` recomputes it. If you touch that script, run it.
The hash covers the script's line endings too. With `core.autocrlf` on,
Windows checked all five pages out with CRLF, and `qa:csp` failed on every
one of them with nothing changed. A page built there was refused its own
script, because Vite keeps the CR. `.gitattributes` keeps HTML at LF; on an
older checkout, delete the HTML files and check them out again.

**A check must not assume 60 frames a second.** A container with no GPU
renders WebGL on the CPU (SwiftShader): Tube Runner and Tilt Maze measured
10–14 frames a second on an idle machine, Static 60. Three checks failed
there and passed elsewhere — a retry lock timed on a clamped game clock, a
thumb-steering loop tuned for a fast round trip, and the audio probe, which
read one 45 ms window per frame and so missed short sounds between frames.
All three are fixed and `qa/touch/README.md` has the measurements. Before
trusting anything timed, run it with two shell busy-loops alongside; that is
how the probe's gap was found, after the other two fixes had gone green.

**A touch move arrives with the next frame, so settle before reading (#182).**
Eight checks sent a move and read the game on the next line. On a slow
renderer the read came first: a 120 pixel drag measured as 50, and which check
failed changed from run to run. `hand.settle()` waits two frames, one to
deliver the move and one for the game to act on it. It is a call a check
makes, not part of `move`, because the steering loops are tuned for a fast
round trip.

**The shell cropped three games' pictures on every device, and every check
looked through the crop (#183).** Windup, Pocket Dungeon and Cart & Crate use
Phaser's `Scale.FIT`, which measures `#game`'s whole box, border and padding
included. The canvas came out 60 CSS pixels wider than the space inside, and
`overflow: hidden` cut 15 off each side: 6 to 12 game pixels, half a tile on a
short phone. It was there for the life of the shell. It showed when #158 and
#164 put HUD text nine pixels from the edge and a phone lost the first and
last letters. `#game canvas` is held to `max-width: 100%` now, and
`qa/touch/fit.mjs` measures the canvas against the space a player can see.
Two habits hid it. Every touch check places its taps from the canvas's own
box. And every screenshot taken for #155 to #163 was clipped to that box, on
a desktop viewport. Screenshot the page at phone size, bezel included, before
calling a layout done.

**Potion Sort's levels 16–100 are generated, and levels 1–15 must not
change (#199).** `potion-sort/scripts/generate_levels.ts` deals each board
from a seed by level number, to a plan of name, tier, colors and empty flasks,
and writes them between the markers in `levels.ts`; `--check` fails if the
file is not what it would write. `puzzle_test.ts` checks every level again
without trusting the script. The tier bands in `TIER_BANDS` have gaps between
them, and each chapter is harder on average than the last. Levels 1–15 are
the 15-level campaign as it shipped. A save keyed to that campaign carries
over because its `levelsKey` is a prefix of today's (`savedCampaignLength`).
The game's save and the hub's badge both read it through `reviveProgress`, so
they agree. `progress_test.ts` pins the old key by hash. A check rebuilt from
today's levels would agree with itself whatever they became.

Going to 100 levels found two things wrong in the phone layout, and neither
could be fixed by renaming levels:

- **The label ran under ← Games.** `Level 15/100 · Philosopher` already
  touched it, and Level 15 cannot be renamed without breaking those saves.
  Below 480px the label has its own line, and tier and moves go under it. The
  framing's top margin follows the same breakpoints through `clearFor`.
- **The front row took taps meant for the back row.** Each flask's tap
  cylinder is 1.15 times its rim. On every two-row board, from 6 flasks, the
  middle of a back row's outer flask went to the front flask beside it. A tap
  now tries the glass first, then the wider cylinder. No check had tapped a
  back-row flask before.

**Potion Sort's Level Select opens from the level label, and a dialog's
backdrop closes on click (#200).** The label is a button now, with a caret.
A new button would not fit a phone's top rows, and the label is on every
screen already. What the dialog shows is `levelselect.ts`, pure, and
`levelselect_test.ts` judges each tile from the save directly rather than
through `isUnlocked`. Two things came out of the work:

- **A backdrop closed on `pointerdown` lets the tap through.** The dialog is
  gone before the click, so the click lands on whatever was behind. On a
  390-wide phone that is + Flask, and a tap outside the card spent the
  player's extra flask. How to play had the same bug from the start. Both
  close on the backdrop's `click` now. The touch check taps over + Flask on
  purpose, and fails on the old handler.
- **A tap's click comes later than `hand.settle()`.** Two frames cover a
  touch move, not the click a browser makes from a tap. A check that taps a
  tab and then reads the grid read the old tab. The suite's `tapAt` waits for
  the click itself.

The card is `box-sizing: border-box`. Without it, `max-height: 100%` capped
only the content, and on a landscape phone the card ran off the screen by its
own padding. `goTo` keeps the Daily board when Level Select jumps from it, as
switching modes does.

**Potion Sort's five chapters are five benches, and a prop behind a flask is
not seen (#201).** `bench.ts` says what each chapter's bench is made of and
where its props stand; it is pure, and `scenery.ts` only builds it. Walnut is
the bench as it shipped, colour for colour. `bench_test.ts` holds the five
tops apart, every potion clear of every top and riser shelf, and every prop
out of the rack and out of every other prop at 100 levels and four screen
shapes. In the old layout the candle could stand in its cork
bowl on 4 of the first 15 levels. Two things came out of the screenshots:

- **Perspective hides what stands behind the rack.** Props placed straight
  behind it, as #193 did, were covered by the flasks, and the first try at
  this ticket hid the Distillery's still the same way. Something further back
  is drawn nearer the middle, so each chapter's own props stand well past the
  rack's ends. On an upright phone they are off screen; the bench's colours
  carry the chapter there.
- **The reddish woods sit near crimson.** The shipped walnut's riser was
  25.8 from crimson, the nearest any potion came. Oak and cedar shelves at
  first came to 16 and 19, so they were darkened.

Each bench's textures are painted the first time its chapter is shown and
kept. Repainting on every change stalled the first frame after a sweep through
the levels by a quarter of a second, and that was enough to make the touch
suite's sound check hear nothing. Flagging the materials for an update on each
change recompiled their shaders too; only the first bench needs it.

The touch suite reads the drawn desk per chapter and counts the renderer's
textures over three tours of the chapters. Both go red, on one bench for every
chapter and on painting afresh at every change. `shared/stage3d_test.ts` now scans
every three.js module beside a file that imports the stage. `scenery.ts`
imports three and not the stage, so a light built there was never checked.

**Potion Sort's liquid sloshes on a spring, and bubbles ride its skin.**
`slosh.ts` is pure: each flask's surface is a plane whose slope is a damped
spring, pulled level by gravity and kicked by the flask's change of velocity
each frame, in substeps, so a carry sloshes within 15% from 240 frames a
second down to 12. The liquid's materials lean every layer boundary by that
same plane in the vertex shader, so layers stay parallel and colours cannot
cross; only the bottom layer is a wedge, and `MAX_SLOPE` keeps 65% of it.
`slosh_test.ts` holds both. A lift is straight up and
tilts nothing, so it kicks the spring instead.

- **Each rig has its own five liquid materials.** The slope is a uniform, and
  three only uploads a material's uniforms when the material changes between
  draws, so shared per-colour materials would give every flask one slope.
  They share one program through `customProgramCacheKey`, and
  `disposeFlaskRig` gives them back on a rebuild.
- **Bubbles sit on the liquid's front skin.** The liquid is opaque, so a
  bubble inside it is never seen. They are one instanced mesh outside the
  rigs, so no tap target changed and nothing raycasts against them.
- **Under reduced motion the surface is level and there are no bubbles.**
  `qa:motion`'s pair also reads the pixels inside the flasks nobody touched;
  with the bubble mesh hidden that half goes red while the sample still
  counts bubbles.

**Wait for the game, not for a time.** Every flake found by running all of
this ten times was a fixed wait and one reading: a jump looked for 120 ms after
the press, a sound listened for once, a double tap that had to land inside
300 ms of real time. `until` and `heard` in `qa/touch/driver.mjs` read until
the thing has happened and still fail if it never does. Use a fixed wait only
to show that something does *not* happen.

**Make a check prove it can fail.** Several checks in this repo passed for the
wrong reason when first written — asserting a fall speed was capped, against a
player standing still on the ground. Where the defect is known, reintroduce it
and watch the check go red before trusting it.

**Do that once, by hand. Leave a control in the file only if it runs the
game's code.** 138 checks went because they did not. Most were "the old screen
fails" or "a colour I made up fails": a helper written in the test, run on data
written in the test, so no change to a game could turn one red. A control
earns its place when it hands the game's own rule a broken input, or shows a
source scanner is not blind. The same goes for a check that a removed feature
is still gone, and for one the types already prove.

**`performance.now()` is an input to cannon-es.** `world.step` drops a frame's
remaining substeps once they have taken longer than the frame, so a test that
steps several to a frame gives a different answer on a busy machine. Tilt
Maze's cap check failed one full run in eight that way.
`qa/units/steady_clock.ts` stops the clock: import it first in any test that
steps a world.
