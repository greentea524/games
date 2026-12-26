# Deep Signal — the detector hunt

Deep Signal shipped as Voxel Digger: a block of rock with one shape buried in
it. You drilled 3×3 cores into it, and named the shape from four pictures in
as few drills as you could. It had no tension: no limit, one find, and a guess
at the end. With the score already counting digs, a dig limit only ended
rounds early, so there was none.

This repurposed it as a treasure hunt where **information costs something**.
Each drill is a charge spent, and what it buys is a reading. It was built in
four tickets, #202 to #205, and the last gave it its name.

The block, the drill, the glow and the camera framing all stayed. The folder,
its URL and the save's key stayed too, so links and saves keep working.

## The round

A 13×13×13 block of ground holds **three caches**. You have **12 drill
charges**. Every drill reports how far its end is from the nearest cache you
have not found. You reason from the readings to where the caches are, and dig
them out before the charges run out.

### The drill

A tap drills the 3×3 core it always has, but **four cubes deep**, not clean
through the block. A second tap at the bottom of the hole goes on another
four. This was not in the first draft. With the old drill, a player who never
read the detector and drilled a 3×3 grid down the top face cleared 67% of
rounds; with four deep, 11%. Depth costing charges is what makes the readings
worth having.

### The detector reading

When a core stops, the bottom of its hole shows the **distance in cells**
(Manhattan) from the core's last cell to the nearest unfound cache cell.

| Reading | Colour | Meaning |
|---|---|---|
| 1–2 | hot red | almost on it |
| 3–4 | warm amber | close |
| 5–6 | cool blue | in range |
| — | grey | nothing within 6 |

The number is always drawn, so the reading never depends on colour alone.
Readings stay on screen as markers in their holes. Orbiting the block to line
up two or three of them is how a cache is pinned down: the 3D view is the
puzzle, not decoration.

A reading is the nearest *unfound* cache. Once a cache is collected the
markers already placed keep the number they showed; they are a record of what
was known, not a live display.

### The caches

| Cache | Size | Value | Placement |
|---|---|---|---|
| Coin pouch | 1 cube | 10 | anywhere below the surface layer |
| Chest | 2×2×1 | 30 | anywhere below the surface layer |
| Gem | 1 cube | 50 | always in the inner 5×5×5 |

A cache is collected when a drill uncovers any cube of it. It then glows
through the rock, as an uncovered find does today. An unfound cache never
glows, or the detector would be pointless.

### The rock

- **Soil** drills freely.
- **Granite** comes in veins. A column stops when it meets granite — walking
  into it from soil or out of an open hole. A tap on the granite drills
  through it, however thick, so going on costs exactly one more charge. A
  wasted charge is how a guess is paid for.
- **Bedrock** cannot be drilled. It is generated as a few slabs; a cache is
  never sealed behind it (see *Fairness*).

Each type has its own colour and texture, so a vein already found can be
planned around. All three must stand clear of every reading colour and of the
cache colours, held by a check the way `terrain.ts` holds Minigolf's grounds.

### End of round

The round ends when the charges run out or all three caches are found. (The
backyard's rounds have no charges to run out of since: "As much as you like",
near the end.)

- **Score** is the value collected.
- Finding **all three** adds 10 for each charge left.
- **Undo is removed.** It would let a player take back a drill after seeing
  its reading.

The end panel shows each cache found or missed, where the missed ones were
(they are revealed, glowing), and the score against the best.

## Fairness

The guessing round's `dig_test.ts` proved every layout identifiable within
`PROOF_BUDGET`. That became: **a solver that uses only the readings — never the answer —
finds all three caches within 12 charges on every seed it is run over.** The
solver plays through the game's own rules (`drillCells` and the reading
function), not a copy of them, as Minigolf's `solve.ts` plays the real
physics.

The generator rejects a layout the solver cannot clear, and the test runs the
solver over a fixed range of seeds. A seed with a cache sealed behind bedrock
must fail.

(The drill, its solver and their tests went once the yard's scoops had
replaced it in the game. This section and the next describe it as it was, with
the numbers as they were measured. The scoops' are under "The backyard".)

A greedy player who ignores the readings — drilling evenly spaced cores
without looking — must fail most rounds, or the detector is decoration. That
is held as a rate, like Tilt Maze's player who does not brake (#198).

As built in #202, over 150 raw deals (before the generator throws any away):

| Player | Clears |
|---|---|
| The solver, reading the detector | 89% |
| The same solver with the detector off | 18% |
| A cross through the middle, never reading | 13% |
| A 3×3 grid down the top, never reading | 11% |
| That grid with the old through-drill | 67% |

So about one deal in nine is thrown away; a round takes 1.1 deals on average
and about 25 ms to generate in Node.

**The solver** (`solve.ts`) is given a `View` — what has been dug, the rock in
sight, the caches found, the readings — and never the layout. It rules out
every cell a reading says is too near, and weights each cell left by how many
unexplained readings point exactly at it. It drills the cheapest straight
route to the cells the most readings agree on, and where nothing is pointed
at, drills wherever its reading would cover the most cells still in question.
It is greedy on purpose: it only has to show the readings are enough.

## What carries over

| Kept | Changed |
|---|---|
| The block as one `InstancedMesh`, one draw call | Four shapes and the picture buttons → caches, a charge count and the readings |
| Tap-to-drill (`drillCells`), stopped at granite and bedrock | Undo goes |
| Glow on what has been uncovered | "Fewest digs" → "most treasure". The save's `unit` changes, so an old best drops out, as `SCORE_UNIT` did in #151 |
| Screen-shape framing and the orbit | `dig_test.ts`'s identifiability proof → the fairness solver |
| `voxel-digger/` folder and URL | Title, hub description and hub capture. Name ideas were *Dowser*, *Deep Signal* and *Dig Site*; #205 chose Deep Signal |

## Optional

**Daily dig.** One seed per day, the same for everyone, as Potion Sort's
Daily board. Not in the first four tickets.

## Files

| File | What it holds |
|---|---|
| `hunt.ts` | The rules: rock, caches, the scoop, the reading, par, score, and the `View` a player has |
| `solve.ts` | The fairness solver, and the blind players that are its controls |
| `generate.ts` | Seeded deals, reachability, and `generateLayout`, which keeps only fair deals |
| `hunt_test.ts`, `solve_test.ts`, `generate_test.ts` | One each |
| `palette.ts` | Every colour the hunt is read by: rock, reading bands, caches, glow; and the ground, stilts, cavern and miner (#212) |
| `models.ts` | The three cache models, built inside the cells they fill |
| `palette_test.ts`, `models_test.ts` | The colours held to rules; the models held inside their cells |
| `save.ts`, `save_test.ts` | The best in treasure, its unit, and the shipped save as the control |
| `hud.ts` | The status, the end card, How to play, and recording a round as it ends |
| `main.ts` | Touch, mouse and keys, and the keyboard's sight |
| `thumbnail.mjs` | The hub card's pose: seed 7, a reading in each band and the chest found |
| `head.ts`, `head_test.ts` | The first-person view's arithmetic: field of view, near plane, lamp, fog, line of sight, and a yaw and pitch as a direction (#206, #212) |
| `frames.mjs` | Frame times in the survey, from behind the digger and through its eyes, with a GPU and without (#206, #210, #212) |
| `faces.ts`, `faces_test.ts` | Which faces of the rock are drawn, kept as digging uncovers them; the check that every scoop leaves the faces in view (#210) |
| `walk.ts`, `walk_test.ts` | The miner walking, jumping, climbing, crawling and clinging, and the spade's reach; the check that every cube the solver digs is walked to (#211, #212, #214) |
| `figure.ts`, `figure_test.ts` | The digger's body and spade, in pieces with joints; the checks of every pose, vertex by vertex |
| `hands.ts`, `hands_test.ts` | The spade and arms seen in first person, posed in the eye's frame; the checks that the spade goes in at the face, stays in the picture, and that no sleeve ends in it |
| `soil.ts` | The ground's material: layers, stones, slab and turf, coloured by place (#216) |
| `yard.ts`, `yard_test.ts` | The fence, shed, tree, string and what is past them; the check that they are drawn where the digger is stopped (#216) |
| `cutaway.ts`, `cutaway_test.ts` | What the survey leaves out; the checks that every reading shows and that the cut tells nothing (#216) |

`fly.ts` and `fly_test.ts`, the drill head's flying, went in #212 with the
head they flew; their lessons are under "Flying" below. The game moved onto
the hunt in #203, not #204 as first planned: a reading
cannot be drawn without a hunt to take it. `dig.ts`, `dig_test.ts`,
`preview.ts` and the four shapes in `block.ts` went in #204, with the save
that still read its unit from `dig.ts`.

## As drawn (#203)

- **Rock** is one `InstancedMesh`, one draw call. Each cube has a tint from
  `ROCK` and an instance attribute that picks its tile of one texture: soil
  is a fine grain, granite is flecked, bedrock is laid in strata. Soil is a
  dark brown and granite a cool grey, because a lighter soil sat near the hot
  red and a pink granite near the warm amber.
- **Readings** are pins on the page over the canvas, their point on the
  middle of the hole's bottom cube. A pin and not a label on the spot,
  because the spot is right above whatever the drill found. They read at any
  angle and zoom. A pin whose hole was drilled from a face turned away from
  the camera is faded, so near holes stand out from those seen through the
  block.
- **Caches** are drawn whole once found, and their glow is the model again
  with `GreaterDepth`, in gold. An unfound cache is not drawn at all. When
  the round is over, the missed ones are drawn and glow magenta; a cold blue
  was tried first and barely showed on the grey granite.
- **Colours are rules.** `palette_test.ts` holds every reading, cache and
  glow clear of every rock, by at least what the shipped game's find and glow
  stood from its one rock, which the touch suite had already measured on
  screen. Each rule has a colour that breaks it as its control.
- **The HUD** was the least a hunt needs until #204: charges, caches found, a
  hint, and an end card listing what was found and missed. Nothing wrote to
  the save.

## The round (#204)

- **The status** is the charges left out of 12, a chip for each cache and
  the score. Every round buries one of each kind, so a chip lit says which is
  found, and that is worth knowing: the gem is always in the inner five, and
  a reading measures only to the caches not yet found. On a phone the pill
  stands right of the way back, in two rows.
- **The end card** lists each cache found or missed with its value, the
  bonus for charges left when all three were found, and the score and best
  side by side, with "New best" when it is. Dig another, Space or Enter
  deals a new seed. A focused button or link keeps its own Space and Enter,
  and a key's repeats are ignored.
- **The card covers none of the block.** At the foot it covered the lower
  third of the block on a desktop, which is where a missed cache might be
  glowing. It stands at the foot of an upright screen and at the right of a
  wide one, and the game frames the block in the space it leaves
  (`setClearance`), lifting it or moving it left with the same view offset
  that keeps it clear of the HUD.
- **The save** is the best score, the rounds played and the rounds cleared,
  under a unit built from the score's terms: each cache's value, the bonus
  and the charges. A save from the guessing round has another unit and shows
  no best. Its `finds` were shapes named, not hunts, so they are not carried
  over as rounds. The hub's badge reads `Best N` through the same reviver, and
  ticks once a round has been cleared.

## Name, How to play and the keys (#205)

- **The name** is Deep Signal: the readings are the game, and the name says
  so. It is the page's title and the hub card's; the folder, the URL and the
  save's key keep the old one.
- **How to play** opens from a button under the way back, or H. It covers
  the hunt, the drill, the readings and their bands, the three kinds of rock,
  the score and the controls, with every number taken from `hunt.ts`. Nothing
  is drilled, turned or aimed behind it, and it fits an upright phone.
- **The sight.** Until #205 the keyboard could turn and zoom the block and
  not drill it. WASD now moves a sight a cube at a time over the screen, and
  Space or Enter drills under it, exactly where a tap there would. The first
  press only shows it, a pointer on the block hides it, and a held Space
  drills once. It is four ticks round an open middle, drawn under the
  readings, because the reading a drill makes is pinned right beside the
  point it was drilled from. It dims where there is nothing to drill.
- **The hint** names the arrow keys, WASD, Space and H, and
  `qa/touch/hints.mjs` presses each.
- **The hub card** is a capture of seed 7 with a reading in each band and the
  chest glowing in the hole it was found from.

## Tickets

1. **Rules and generator.** Caches, rock types, the reading, the generator
   and the fairness solver. Pure code with tests; no rendering.
2. **The block drawn, and the detector.** Rock textures, reading markers in
   holes, cache models, revealed misses. A check that readings and caches
   stand out against every rock type.
3. **Charges, round end, score and save.** HUD, end panel, the save's unit
   change and the hub badge read through it.
4. **Name, hub, How to play, hint and touch suite.** New title and
   description, a retaken capture, a hint that names its keys (#140), and a
   touch suite rewritten to play from the angle the game opens at (#152).

## Traps already known here

- **Play from the opening angle.** #151 was verified looking straight down
  every shaft and did nothing from the angle the game opens at. A check that
  taps must tap from there.
- **Randomness in a check is a flake waiting.** #153's suite deals each shape
  in turn rather than one at random. Here, the touch suite fixes its seeds.
- **A best is only a best in its own unit.** A "most treasure" best compared
  with a "fewest digs" best would be unbeatable or meaningless, on the game's
  screen and on the hub badge alike.
- **`#stage > canvas`.** The overlay held the guess pictures' canvases until
  #204; select the game's own canvas by that selector all the same.

## First person: the descend view (#206 to #209)

The survey view, the block seen from outside and turned by a drag, is where
the puzzle is solved: lining up readings by eye is how a cache is pinned
down. A first-person view from inside the tunnels loses that overview, so it
is added beside the survey view, not in its place. The two are views of one
round. V or a button switches between them, and a drill made in either is the
same drill.

#206 built the camera inside the block and measured it; "Measured" below
has what it found. #207 built the flying, in `fly.ts`, and #208 put the
view in the game. #209, the head's controls, was closed: the head is to
become a miner who walks, jumps and climbs. "The miner", at the end, is
that plan. #212 made it so, and took out the head, `fly.ts`, `fly_test.ts`
and `entryPose`; what follows about them is the record of how the view was
built, and the camera, the near plane, the lamp and the pins still stand.

### The drill head

In the descend view the player is the drill head: a camera with a body, a
sphere of radius 0.3 cubes, that flies. There is no gravity and no floor.

A walking miner was weighed and set aside. A core is ragged wherever a column
met granite, a walker needs a floor and headroom, and a shaft straight down is
a fall. The solver would have to plan routes as well as drills, and #202's
fairness proof would be redone. It was taken up again for #211 to #213,
which answer each of these: see "The miner".

**Reach equals sight**, which is why a flying head changes no rule. A cube can
be drilled when it is in sight: on the surface or beside a cube dug out
(`isVisible`). Every dug cube joins the outside face to face, because each
column starts on a cube in sight and goes on through the one before. A sphere
less than a cube across passes any opening a cube wide, round any corner. So
every face a tap in survey can drill is one the head can fly up to. The rules,
the solver and its proof, the generator, the score, the save and the colours
stay as they are.

The head may fly in every open cube and in a shell four cubes deep around the
block.

### Flying (`fly.ts`)

Pure, so it is tested under tsx like Minigolf's physics.

- Forward flies where the head looks, pitch included, so there are no up and
  down controls. Strafing is level.
- Speed is in cubes a second, with a short ease in and out. No head bob and
  no roll.
- A frame is split into substeps shorter than the body's radius, so a wall a
  cube thick cannot be passed at any frame rate. Against rock the head slides
  along the face.

As built (#207):

- **4 cubes a second**, eased with a time constant of 0.12 s: two thirds
  of full speed after 0.12 s, and under 5% 0.36 s after letting go. The ease
  is solved exactly over each substep, not stepped, so with nothing in the
  way a flight ends in the same place at 12 frames a second as at 240, to
  10⁻¹⁴ of a cube.
- **Substeps are half the radius**, 0.15 cubes. In one the head's centre
  cannot reach a cube's face from outside it, so every contact is met from
  the side the head came from. `fly` takes any frame length; a stall of two
  seconds is cut into 54 substeps and slides as a stream of short frames
  would.
- **A contact is a sphere against a cube**, the nearest point of the cube to
  the head's centre. The deepest is pushed out first and the velocity into
  it is taken away. Deepest first is right but worth little: whichever came
  first was measured at half a percent off a slide's speed.
- **The shell is a box**, four cubes out from the block's outer faces, and
  the head's body stays inside it.
- **Pitch stops at 89°**, short of straight, where yaw and pitch stop meaning
  different things. A face straight below is still met within a hundredth of
  a cube of the middle of the screen.

### Drilling

The crosshair is the middle of the screen, and a drill there is
`dig(0.5, 0.5)`: the same probe, face and core as a tap in survey. There is no
reach limit, which would only make descend a weaker way to play the same
puzzle. #205's sight belongs to the survey view; in descend the crosshair
takes its place.

### Seen from inside

- **Light.** The four lights from outside know nothing of rock, so they
  light a tunnel's walls as if it were open to the sky. They are dimmed by
  how deep the head is (`outsideShare`): all of them outside the block and
  in a hole's mouth, down to 0.42 two cubes in. Lower than that, at 0.32,
  and the walls a cube from the head were too dark to read. A headlamp, a
  point light falling off with distance, gives a tunnel its depth, and fog in
  the background's colour from 3 to 17 cubes closes its far end. The lamp is
  0.6 behind the eye: at the eye, a wall the head was pressed against was a
  white patch. It falls off at decay 1, since 2, the physical rate, left the
  end of a twelve-cube tunnel black. Both lamp and fog stay in the scene in
  the survey, at nothing and beyond everything, because adding either
  changes the shader and the first switch of view would stall on a compile.
  Every intensity goes through `lambertIntensity` (#133).
- **The near plane** stays well inside the body, so a wall the head is
  pressed against is never cut open. At a 70° field of view the plane's
  corners must stay within 0.3 of the eye.
- **Field of view.** 70° in the vertical, against the survey's 46°. A narrow
  view in a tunnel is a common cause of motion sickness.
- **Readings.** Pins are page elements projected from the camera. From
  outside the block none was ever behind it; from inside, half are, and a
  point behind a camera projects to its mirror in front. A pin behind the
  head is hidden, and one with rock between it and the head is faded. The
  test is a walk through the grid (`lineOfSight`), a dozen steps a pin,
  rather than a ray against two thousand cubes, and it is run when the head
  moves or a drill opens something. Down a straight tunnel every reading is
  on one line of sight and their pins are drawn at one point, so the nearest
  is stacked on top. The pin layer is its own stacking context, or that
  order would lift pins over How to play and the end card.
- **Caches** as now: a found cache glows through rock, and one not found is
  not drawn.

### Switching views

- Into descend, the head is placed a cube outside the face at the middle of
  the screen, or under the sight if it is shown, looking into it. With
  nothing there, it starts over the middle of the top face, looking down.
- Back to survey, the orbit turns to look at the block from where the head
  was.
- The end of a round returns to survey, so the end card frames the block as
  #204 built it, with the missed caches glowing.

As built (#208):

- **The button is under How to play** and names the view it goes to,
  Descend or Survey. It is hidden on the end card, where V does nothing.
- **"A cube outside the face" became two.** The head goes in at the middle
  of the second cube out from the face, so the face and the cubes round it
  are in view. One out, the face is half a cube from the eye and a single
  cube fills an upright phone's screen. Where the second cube is rock, as
  two out from the floor of a tunnel a cube wide, it goes in one out:
  `entryPose` in `fly.ts`. Over the solver's 487 faces that is 9.
- **Looking up or down keeps the survey's yaw,** so the top of the screen
  is the same side of the block before and after.
- **The crosshair is the sight's drawing, under the readings' pins** as the
  sight is (#205). Looking down a tunnel, the next reading is pinned just
  above the middle of the screen, and its number matters more than the
  crosshair's top tick. The rest of the HUD keeps clear of it.
- **The frame the head flies is at most 0.1 s.** `fly` is right at any
  length, but after a tab comes back the head should not fly on, out of
  sight, for the seconds it was away.

### Controls

| | Survey (as now) | Descend |
|---|---|---|
| Touch | drag turns, pinch zooms, tap drills | left thumb flies (a stick where it lands), right thumb looks, tap drills at the crosshair |
| Mouse | drag turns, wheel zooms, click drills | a click locks the pointer; the mouse looks and a click drills; Esc lets go |
| Keys | arrows turn, WASD aims, Space drills | arrows look, WASD flies, Space drills |

V switches view and H opens How to play in both. WASD moves what you aim
with in either view: the sight in one, the head in the other.

#208 gave descend enough of these to be played, as `main` deploys straight to
the site: the keys as in the table, a drag looks, and a tap or click drills
at the crosshair. A drag right turns the head right, as a first-person game
on a phone does, where in the survey it turns the block. The stick, the
second thumb and pointer lock are #209's.

Pointer lock follows Anomaly Room (#185): leaving descend or opening a panel
lets the pointer go, a click under lock is not moved first, and a focused
button keeps its keys.

### Motion

No decorative motion is planned. Turning and flying are the player's own
input. If any is added, such as a flicker in the lamp or dust in the light, it
stops under reduced motion with a `qa:motion` pair (#138).

### Checks

- **`fly_test.ts`.** The head is never inside rock at 12, 20, 60 and 240
  frames a second: flown at a lone cube from all 26 sides, at a wall a cube
  thick head on and slanting, and at random through a cave. It keeps its
  speed along a floor, a wall or a ceiling it slides on at 30°, across every
  seam. Each has a control. With no substeps it goes through the wall on a
  stall of a quarter second or more: 160 of 200 approaches. The plan said 12
  frames a second, but a frame there moves a third of a cube, and a head
  stepped once a frame needs to land past a cube's middle to come out the
  far side. A head that undoes a substep meeting rock, rather than sliding,
  sticks to every surface.
- **Reach.** Over the solver's first 60 rounds, every face it drills, 487 of
  them, is flown to and seen at the middle of the screen. The route is
  planned over cells, and the flight is the proof: the head is flown along
  it through `fly.ts`, aiming at each cell's middle and pressing forward,
  and must arrive. Then it turns to the face, and a ray from the middle of
  the screen must meet that face of that cube first. A pocket sealed by
  bedrock is the control: the rules call its floor drillable, there is no
  route, and given a route straight through the seal the flight stops at
  the rock. A head 1.1 cubes across is a second: it reaches 94 of 98 faces
  in 12 rounds. Most drills leave a hole three wide, so only a few faces are
  down a hole one cube wide.
- **The near plane.** A frame drawn with the head pressed to a wall shows no
  background through it. A near plane at 0.5 is the control.
- **The touch suite plays from inside a tunnel.** It descends, flies into a
  hole by the stick, drills at the crosshair and reads the pin, and never
  finds the head inside rock. Switching views keeps the round. A round is
  played to the end card in descend by touch and by keyboard.
- **As built for #208**, the suite taps Descend and finds the same charges,
  readings and caches inside, and the head in an open cube in front of the
  face that was under the middle of the screen, which is then under the
  crosshair. A head put inside that face's cube is the control. A tap off
  the middle drills the crosshair's cube, a drag turns the head and not the
  block, W flies until rock stops it 0.3 off, and V goes back turned to
  where the head was. With the sight shown V goes in under the sight, and
  with nothing under the point over the top face. A round played to its end
  on Space inside ends in the survey with its card over none of the block;
  the control puts the head back behind the card, and finds rock there. At
  three shapes of screen the switch clears the rest of the HUD, and the
  crosshair is at the middle with none of the HUD over it. `fly_test.ts`
  holds the entry over every face the solver drills.
- **Frame times** are measured with no GPU (SwiftShader) and at phone size,
  inside a tunnel and outside, before anything is built on them.

### Measured (#206)

`node voxel-digger/frames.mjs` plays the touch suite's round, seed 7 with a
shaft from the top and a tunnel three drills into the +z face, and times four
views. *Draw* is a frame drawn and waited for, so it is the frame's cost
whatever the refresh rate. Medians, in milliseconds; no 90th percentile was
more than a fifth above its median. With the GPU, every view's frames came 16.7 ms
apart, the refresh rate.

| | Survey | Into the tunnel | Out of it | Down the shaft |
|---|---|---|---|---|
| Intel UHD, phone 390×844 at 2× | 10.0 | 12.1 | 3.4 | 13.6 |
| Intel UHD, desktop 1280×800 | 7.1 | 15.4 | 4.7 | 12.2 |
| SwiftShader, phone | 417 | 965 | 43 | 1293 |
| SwiftShader, desktop | 260 | 915 | 85 | 869 |

**The verdict is to go on.** A tunnel reads: its walls, its floor and the
granite where the side columns stopped are told apart, the middle column
goes on into the dark, and from above, a pin through rock is told from one
in sight. On a GPU, an integrated one, every view fits a 60 Hz frame. With
no GPU the view inside costs two to three times the survey's. But the
survey there is already two frames a second, so SwiftShader is a container's
renderer, not a player's.

**What to fix before #208 makes descend playable.** Looking into the tunnel
on a desktop takes 15.4 of the frame's 16.7 ms, on the laptop GPU that
everything here was measured on, so a weaker phone's would not hold 60.
The likely cost is rock behind rock. The block is one mesh of whole cubes
drawn in no order, so every cube in view is rasterised, buried ones and the
faces two cubes share included, and the nearest only wins at the depth test.
Looking out of the tunnel has a few dozen cubes in view, and without a GPU
draws in a tenth to a twentieth of the time of looking in, where most of the
block is. Drawing
only the faces that border open space or the outside would leave each pixel
a face or two. That is a change to how the rock is built, so it is a ticket
of its own, measured with this script: #210, below.

**Pins down a tunnel stack.** Nearest on top was enough for #206. For #208:
from the mouth of a straight tunnel only the next reading can be read, and a
player wanting the ones beyond has to fly to each.

### The rock drawn as faces (#210)

`faces.ts` draws the rock as the faces with no rock across them, one
instance of a square each, where it was whole cubes. The nearest surface
along any line of sight from open space is always one of those faces, so
the picture and the depth buffer are whole cubes': a cache's glow, which
reads the depth, is unchanged. A cache's cells are never rock, so the faces
round one are drawn, as whole cubes drew them. A face is `cell * 6 + side`
and goes through `instances.ts` as a cube did, so a tap still reads a slot
through the index. Each side's turn is read off three's own `BoxGeometry`,
so a face's texture lies as the cube's did.

Before building it, the same frames were timed with the cubes put in order
by distance, to see whether the cost was rock behind rock. It was. On the
phone, into the tunnel took 12.5 ms as the game draws it, 4.8 with the
nearest cubes first, and 19.8 with the farthest first. Ordering would have
had to be redone as the head moved and kept in step with the slots, and it
still rasterises every buried cube. Faces draw none of them.

Timed again with `frames.mjs`, on the same laptop, medians of a frame drawn
and waited for, in milliseconds. *Before* is the game as it stood after
#208, timed the same day. It is slower than #206's figures in most views,
which was not looked into.

| | Survey | Into the tunnel | Out of it | Down the shaft |
|---|---|---|---|---|
| Intel UHD, phone, before | 9.7 | 18.9 | 2.9 | 18.4 |
| Intel UHD, phone, faces | 3.2 | 5.0 | 2.8 | 4.9 |
| Intel UHD, desktop, before | 7.7 | 16.6 | 4.3 | 15.8 |
| Intel UHD, desktop, faces | 4.0 | 5.9 | 4.5 | 5.7 |
| SwiftShader, phone, before | 384 | 977 | 48 | 1406 |
| SwiftShader, phone, faces | 63 | 173 | 52 | 191 |
| SwiftShader, desktop, before | 297 | 998 | 103 | 1148 |
| SwiftShader, desktop, faces | 63 | 182 | 99 | 131 |

Every view fits in half a 60 Hz frame on the laptop now. The rock is about
1,200 faces in seed 7's round with the shaft and tunnel, where whole cubes
were 12,636. Looking out of the tunnel was cheap already, and is unchanged.

Checked by:

- **`faces_test.ts`.** After every drill of 60 solver rounds, and of 8,000
  batches of cells taken out anywhere, the faces kept are the faces worked
  out from scratch, and the slots `drill` names are enough to redraw them.
  20,000 lines of sight from open space meet the rock through a drawn face.
  The control forgets the faces a drill uncovers, and fails all of it.
- **The touch suite**, from the four views `frames.mjs` times, with the
  round dealt and drilled afresh for each so the faces are the ones drilling
  kept. The picture is whole cubes' (`setWholeCubes`): from inside the
  tunnel 121 pixels of 1.3 million differ, 22 by more than a shade, and
  from the other three views 3 at most. `probe` gives the cube and face
  that a walk through the grid from the camera meets first, at a grid of 961
  points. The control leaves out the faces drilling uncovered, and the
  picture into the tunnel then differs at 1.3 million pixels. The picture
  stopped being whole cubes' in #217, which measures how far it is from
  them instead.

### Tickets

1. **#206 The camera inside the block, measured.** The headlamp, fog, near
   plane and field of view; pins hidden behind the head and faded through
   rock. The head is placed by a QA hook, with no controls yet. Frame times
   inside a tunnel with no GPU. It is a spike, and it can stop the work if a
   tunnel does not read.
2. **#207 Flying.** `fly.ts`, its tests and control, and the reach check over
   the solver's rounds.
3. **#208 The descend view.** V and a button switch views, the head is placed
   on entering, the crosshair drills through `dig`, and a round's end returns
   to survey.
4. **#209 Controls, How to play and the touch suite**, closed for #211 to
   #213, the miner. Twin-stick touch,
   pointer lock and keys; How to play; the hint, with V in `hints.mjs`'s
   vocabulary; a touch suite that plays from inside a tunnel; and CLAUDE.md.

#210 came out of #206's measurement: the rock drawn as the faces in view.

### Traps already known here

- **Play from where a player plays (#152).** The checks fly into a tunnel and
  drill from there, not from a camera placed by hand.
- **A frame rate is not 60.** Movement is checked from 12 to 240 frames a
  second, and every touch move is settled before it is read (#182).
- **Every light takes `lambertIntensity`.** `shared/stage3d_test.ts` scans
  for one that does not.

## The miner (#211 to #213)

The backyard below replaces this from #214 on. #211 and #212 shipped; #213
was closed before its checks, and its controls carry into #215.

The descend view's player becomes a miner who walks, jumps and climbs, in
place of the flying drill head. The survey stays as it is, and the two are
still views of one round. #209, the head's controls, is closed: #213 is its
work for the miner.

**The rules do not change.** The miner drills whatever is under the
crosshair, with no reach limit, as the head does. A limit was weighed and
set aside for the same reason as before: the survey drills anything in
sight, so a limit on the miner alone would only make it the weaker way to
play. Walking, jumping and climbing are how the miner gets somewhere to see.
The solver, the generator, the score, the save and the colours stay as they
are.

The miner answers each reason a walker was set aside for the head:

- **A core is ragged where a column met granite,** so a tunnel can narrow
  to a gap one cube high. The miner ducks to crawl through one.
- **A walker needs a floor, and a shaft is a fall.** There is no health, so
  a fall does no harm, and pushing into rock climbs it, out of any shaft.
- **The solver would have to plan routes.** It does not: a check plans a
  route to every face it drills and walks it, as #207's flew one.

### The body (`walk.ts`, #211)

- **A box 0.6 cubes wide and 1.7 tall**, eye at 1.5, and a box 0.9 tall
  while ducking. A drill's 3×3 hole is a tunnel to walk along.
- **Gravity, and a jump that clears one cube.**
- **Climbing:** pushing into rock climbs it, and at the top the miner pulls
  up over the edge. Letting go drops it.
- **A fixed step** run from a frame's time by an accumulator, so a jump
  reaches the same height at every frame rate, and a box against the cubes
  resolved an axis at a time. A step moves less than half a cube.
- **Solids:** the rock, a found cache, the ground, the stilts and the shell.

What #211 built, in `walk.ts`, with no three in it:

- **The numbers.** Eye 1.5, or 0.75 ducking. A walk of 4.3 cubes a second, a
  crawl of 2.2, a climb of 2.2. Gravity 28, and a jump that lifts the feet
  1.25. A step is 1/120 of a second, and the fastest move is a fall of 24
  cubes a second: 0.2 of a cube a step. A jump still works for 0.1 s after
  walking off an edge. Pushing within 40° of square into rock climbs it, and
  a push at a wider angle slides along the wall.
- **A move stops at the first face it would cross.** Each axis's move looks
  at every cell it sweeps through, so no move carries the body through a
  cube. The fixed step guards the same thing a second way: a step moves at
  most 0.2 of a cube, so even a move made whole and pushed out the shorter
  way comes back out of the side it went in. Taking the sweep out alone
  fails only the stilt check. The control takes out both, moving a whole
  frame at once, and a two-second stall falls through a floor and walks
  through a wall.
- **Ducking starts only on the ground.** The first version ducked wherever
  standing was blocked and ducking was not. A jump at the block's side then
  tucked under the gap beneath the block instead of catching the side.
- **The stilts are between the cells' middle lines.** A stilt is 0.3 wide on
  the block's corner, and a miner walking from one cell's middle to the
  next's passes 0.05 clear of it. A route over cells never meets one.

The checks, in `walk_test.ts`:

- **Whole steps make every frame rate one path.** Running and jumping across
  the top, the miner is in the same place every quarter second at 12, 20,
  60 and 240 frames a second, to 1e-9 of a cube. Stepped by each frame, it
  is up to 0.58 apart.
- **Reach is walked.** In the solver's first 60 rounds, all 487 faces are
  put under the crosshair from where the miner walked to, in about 10
  seconds. The routes took 2,336 walks, 76 falls, 5 climbs and 88 jumps.
  The block's sides start 2 cubes over the ground, so nearly every climb
  onto them begins with a jump to catch the side. No route crawled: a drill
  leaves holes three wide, so the crawl has a check of its own. Twice the
  miner did not finish a route, and planned again from where it stood.
- **A pilot at 12 frames a second must arrive stopped.** It reached a cell's
  middle still moving and slid 0.19 past it once it let go of the stick.
  From there a face it had stopped to see was behind the edge of a hole.
- **The controls.** A miner that cannot climb sees 71 of 98 faces in 12
  rounds. The sealed pocket has no route, and walked at through a tunnel to
  its bedrock wall the miner stops at the wall.

### Where it stands (#212)

The block stands 2 cubes over the ground on four corner stilts, inside a
cavern whose walls are 2 cubes out and whose ceiling is 2 cubes over the
top. The plan said 2.5 under and four out. #211 made the ground 2, so it is
whole cells in the same grid as the rock, and the standing miner still walks
under the block with 0.3 to spare. The solver drilled the block's sides from
outside in 85% of 1,630 drills over 200 rounds, and upward in 12%. So the
miner must reach the sides, which climbing gives, and stand under the bottom
face, which the stilts give.

#212 brought the walls and ceiling in to 2, the least that works: on the top
the miner stands 1.7 under a ceiling 2 over it, and clinging to a wall 2 out
its eye is 1.7 from the block's side, square on. Four out was floor nobody
needed, and the survey frames all of it.

### What #212 built

- **Descend walks.** The frame loop runs `walk.ts` on the miner with what
  the keys ask: forward, strafe and jump. In the survey the miner is still
  stepped, asked nothing, so it lands, or falls if a drill takes the rock
  from under it. `setHead` still holds the eye at a pose for checks of the
  view alone, and `setMiner` puts the miner somewhere for checks.
- **Going in stands or clings (`entryFor`, which went with the drill: a
  round in the yard starts on the lawn).** Every cell the miner could
  stand in, or cling in beside rock, is costed by how far its eye is from
  the point 1.75 out in front of the face, plus 0.25 for clinging and 2 a
  cube for an eye nearer the face than one. The first, cheapest, from which
  the face is first under the crosshair, by five lines of sight a tenth
  apart, is where it goes in, looking at the face. Over the solver's 487
  faces it clings at 346, stands on the ground at 43, and stands on the top
  or in a hole at the rest; it ducks at 4. No eye is more than 2.7 from its
  face. The nearest place to stand, chosen without looking, does not see
  the face at 248 of them.
- **Clinging is why the miner can go in at the block's side.** Halfway up a
  side there is nowhere to stand in front of a face: the ground is under it.
  Seed 7's opening face went in from the ground below, looking up at 86°,
  at a face seen edge on. A clinging miner holds on until it is asked to
  walk or jump, or until there is no rock within 0.25 straight out from a
  side, not round a corner. It is put pressed to the rock behind it as it
  looks at the face, so pushing back into that rock climbs at once. Put in
  the middle of its cell, 0.2 off, a push dropped it 0.3 before the climb
  caught.
- **The ground, the stilts and the cavern are drawn.** The ground is three
  draws and the stilts one, and the cavern's walls and ceiling one more, in
  descend only. The ticket asked for the walls in both views. From outside
  only the inside of their far side would show, behind the block, near the
  backdrop's colour, and framing them too would draw the block at 0.77 of
  its old size where the ground costs it 0.85. So the survey frames the
  ground and stilts and leaves the walls out. The ground's underside is faint, at 0.3, so the survey still looks
  up through it at the block's underside (#152), and the miner seen from
  below still stands on something.
- **The survey frames the ground and stilts with the block.** The smallest
  sphere round all of them, centred 3.1 under the block's middle, is 13.3
  across where the block's was 11.3, so the block is drawn at 0.85 of its
  size. That was measured before it was kept: turned to 96 angles, framed
  round the block alone, an upright phone cut the ground off at the screen's
  edge at 32 of them and a phone on its side at 8; framed round all of it,
  at none. The end card was not the reason. At none of those angles, at any
  of the three shapes of screen, does the card cover anything, framed
  either way.
- **The miner is seen in the survey** where it stands, drawn between its
  last two steps, and not in descend. It is plain shapes in the game's own
  style, inside its box: a hi-vis green suit with a pale band, a pack, and
  a pale helmet with a lamp. The suit is held clear of every rock, the
  ground, the stilts and every cache by the floor the old find stood from
  the old rock. Orange was the first choice and sat near the warm reading's
  amber, and red on the hot reading's red.
- **Keys:** WASD walks, Space jumps, F or Enter drills, the arrows look and
  V switches. Space and Enter on the end card still deal another round. A
  drag looks and a tap drills at the crosshair, as in #208.

Timed with `frames.mjs` on the laptop #206 and #210 were timed on, medians
of a frame drawn and waited for, in milliseconds. Each eye is one the miner
can have. The first four are #210's, but down the shaft is now from its rim,
where the miner stands, so that column is not #210's view.

| | Survey | Into the tunnel | Out of it | Down the shaft | From the cavern | Under the block |
|---|---|---|---|---|---|---|
| Intel UHD, phone | 3.8 | 5.8 | 5.0 | 5.7 | 5.4 | 5.3 |
| Intel UHD, desktop | 4.6 | 6.9 | 5.9 | 6.4 | 6.2 | 6.3 |
| SwiftShader, phone | 76 | 266 | 137 | 286 | 257 | 121 |
| SwiftShader, desktop | 65 | 253 | 169 | 154 | 137 | 157 |

With the GPU every view's frames came 16.7 ms apart, the refresh rate.
Looking out of the tunnel costs more than at #210, 5.0 against 2.8 on the
phone, because there is a cavern to see out there now. The first timing had
the inside views at 8.1 ms: three draws opaque things in the order their
materials were made before it sorts by distance, and the cavern's were made
first, so its walls were shaded across the screen and then covered by rock.
The world's group is drawn after the rock now (`renderOrder`). On
SwiftShader the order made little difference, and the views inside cost
about half as much again as #210's; that is a container's renderer, not a
player's.

### Controls (#213)

| | Survey (as now) | Descend: the miner |
|---|---|---|
| Touch | drag turns, pinch zooms, tap drills | left thumb walks (a stick where it lands), right thumb looks, a Jump button, and a tap or a Drill button drills at the crosshair |
| Mouse | drag turns, wheel zooms, click drills | a click locks the pointer; the mouse looks and a click drills; Esc lets go |
| Keys | arrows turn, WASD aims, Space drills | arrows look, WASD walks, Space jumps, F or Enter drills |

Space jumps in descend now, where #208 made it drill. Climbing and ducking
take no control.

### Checks

- **Reach is walked, not searched.** Over the solver's first 60 rounds,
  every face it drills is put under the crosshair from a place the miner got
  to. A route is planned over cells and proven by driving `walk.ts` along
  it. The sealed pocket stays out of reach.
- **A jump agrees from 12 to 240 frames a second**, and no cube is passed by
  a fall, a jump or a stall. Climbing out of a shaft and crawling through a
  gap each have a control that cannot.
- **The touch suite plays as the miner (#152):** it walks into a tunnel,
  jumps a ledge, climbs out of a shaft and drills. It also plays a round to
  the end card by touch and by keyboard. The end card's check counts the
  ground and stilts as the block.

As built in #212:

- **`walk_test.ts` goes in at every face the solver drills,** and the miner
  is judged by the test's own plan of the world: clear of rock, standing on
  something or with rock straight out from a side, the face first under its
  crosshair by the test's own walk through the grid, and in the same place
  after a second asked nothing. A miner put in the block is in rock to that
  judge. Every face is seen within 70° of square, by the angle between its
  outward side and the line to the eye: the most is 63.5° and the median
  3.4°. Standing alone passed every other check, and looked at 266 faces
  past 70°, at a median of 73.6°; the nearest place to stand, the control,
  sees 335 past it. Clinging has checks of its own: it holds, looking about does not
  let go, pushed in it climbs, walked away it falls, it jumps off, and with
  the block's side drilled away it falls; the control, put clinging with
  clinging off, falls at once.
- **The touch suite goes in, walks, climbs and drills.** The switch keeps
  the charges, readings and caches. Going in is judged in the page from
  the round and `world()`, with a miner put in the face's own cube as the
  control. From the cavern wall across from the block it lets go, walks,
  jumps to catch the block's side, climbs into the tunnel's mouth, walks
  down it and drills its end with F, and the pin is read there, clear. From
  the middle of the top it walks into the shaft, falls in and climbs out
  over the far rim. At no look is the miner in rock. Back in the survey,
  the frame drawn with the miner's figure and without it differs where the
  camera puts the middle of its body. Switched to the survey in mid-jump,
  the miner comes down and stands: a game that steps it only in descend
  leaves it in the air, and nothing else in the suite noticed.
- **The survey's framing is held by the screen's edge.** At 48 angles round
  the block, at three shapes of screen, nothing drawn reaches the screen's
  outermost pixels; framed round the block alone, an upright phone fails
  it. The end card's check counts the ground and stilts with the block, and
  a round ended in descend ends in the survey with the card clear, the view
  inside put back behind it as the control.
- **The rock is still one draw call.** The suite counted the frame's calls,
  and the ground and stilts made it five; it takes the world out of the
  scene for a frame and counts the rock alone.

## The backyard (#214 to #217)

Seen from the miner's eyes, Deep Signal looked too much like a well-known
block game: first person among cubes the size of a body, a dark seam round
every cube, a crosshair, and jumps up block steps. A drill also took a 3×3
core four deep, 36 cubes, about twenty times the miner's own size. The
player asked for the digger to start on top, for the block to be the ground
under a backyard, for a shovel with a dig to watch, and for less ground
broken at a time. This plan is the answer, and it replaces the rest of the
miner's. #213's controls were written and tried before it was closed, and
#215 takes them in.

| Was | Becomes |
|---|---|
| Seen from the miner's eyes, with a crosshair | Seen from behind and above, the camera following |
| Going in at the face in the middle of the screen | Starting on the lawn, in the middle of the plot |
| A drill: a 3×3 core four deep | A scoop: one cube |
| Any face in sight, from either view | The lawn, and the walls and floors of your own pits, within the spade's reach |
| The survey, a view to drill from | A cutaway of the yard, to read the hunt from; it digs nothing |
| A block on stilts in a cavern | The ground under a fenced lawn, with a shed and a tree |
| Cubes with a seam round each | One soil, in layers by depth, cut where it is dug |
| A miner in a hi-vis suit and helmet | A gardener with a spade |
| Pins in the holes | Garden stakes where each scoop was |

### The rules (#214)

- **A scoop is one cube.** A cube can be dug when it is on the lawn's
  surface or beside a cube already dug. The plot's sides and underside are
  underground, so nothing is dug from them.
- **Granite takes two scoops,** and bedrock none. A cache is still never
  sealed behind bedrock.
- **Every scoop spends a charge and reads,** from the cube it took, with
  the distance and bands the drill used.
- **Since then a round has no limit on its scoops** ("As much as you like",
  below). Forty is what the deals are still made to be cleared in, and what
  the bonus is counted from.
- **The numbers are measured, not chosen.** How many scoops a round has, how
  deep the plot is and how deep the caches lie are set so that over 150 raw
  deals a player reading the detector clears about nine in ten, and one
  digging straight shafts down a grid without reading about one in ten, as
  #202's 89% and 11% did. A backyard plot is shallower than it is wide:
  13 by 13, starting near 7 deep, with the caches 1 to 6 under the lawn.
  `Block` gains a depth apart from its size.
- **The spade has a reach,** where the miner had none: the survey drilled
  anything in sight, so a limit on the miner alone only made it the weaker
  way to play. Now only the digger digs. The reach is the ticket's to
  settle, about one and a half cubes from the digger's middle.
- **The solver plays scoops.** It weighs cells by the readings as it does,
  and takes the cheapest run of scoops to them from the lawn or a pit, a
  granite cube counted twice. `walk_test.ts` walks to within reach of every
  scoop it makes, as #211 walked to every face.
- **A best is in the score's terms,** and `SCORE_UNIT` is built from the
  charges, so old bests set themselves aside when the game moves over.

The rules go in beside the drill's, as #202's did beside the guessing
round's, and nothing on screen changes until #215.

#### As built and measured

- **`PLOT` is 13 by 7 by 13, sunk.** `Block` has a `height` and a `sunk`
  flag. A cube keys its cells exactly as before, and a sunk block's surface
  is its top layer, so `isVisible`, `isDiggable`, the dealer's "below the
  surface" and the solver's "could hold a cache" are right for a plot with
  no change. The dealer lays a plot out per axis.
- **`scoop(hunt, cube)`** is the rule. Granite's first scoop is a crack: it
  spends a scoop, takes nothing and reads nothing, and the view shows it.
  `SCOOPS`, now `PAR`, is 40 and `SCOOP_BONUS` 3 a scoop left, the drill's 120 spread
  over the round.
- **The reach is 1.5,** from the middle of the body to the middle of a face,
  with nothing solid on the line (`canReach` in `walk.ts`). Standing in a
  cell the digger reaches the cube under its feet (0.85), the walls beside it
  (0.61 and 0.82) and the top of the cube one ahead and one down (1.31). It
  does not reach the bottom of a hole one ahead (2.1): it steps down into the
  hole to dig its floor. A plan keeps 0.1 in hand, and from a tenth of a
  cube off the middle each way.
- **The solver only scoops what the digger can reach** from somewhere it can
  stand (`reachableScoops`). Then it takes the cheapest run of scoops to the
  cells the most unexplained readings agree on, granite counted twice. Where
  none do, it scoops the cube in reach whose reading would cover the most
  cells still in question, for what it costs.

| 13 × 7 × 13, over 150 raw deals | clears |
|---|---|
| reader, 32 scoops | 70.7% |
| reader, 36 scoops | 82.0% |
| **reader, 40 scoops** | **91.3%** |
| reader, 44 scoops | 94.7% |
| reader, 40 scoops, 6 deep | 98.7% |
| blind shafts, 40 scoops | 0.0% |
| blind shafts, 240 scoops (the control) | 76.0% |
| the same reasoning, detector off | 2.7% |

The drill's were 89.3% and 10.7%. The reader is where it was. The blind
digger fails harder than the drill's grid did: a shaft shows only the
columns beside it, and 40 scoops sink about six. The blind digger sinks
straight shafts down one column in five, the pattern that leaves no column
more than one from a shaft, from the middle out. With six times the scoops
that pattern clears most rounds, so the scoops are what make it fail. The
generator throws away about one plot in ten, 1.10 deals a round.

**The digger can always climb out of what it dug.** `walk_test.ts` walks
to within reach of all 1,644 scoops of the solver's first 60 rounds. The
first run failed 154 of them in two ways, and both were `walk.ts`:

- Digging out the floor of a crawlway left the digger in a hole one cube
  deep. The only way on was a gap one cube high. Standing, its head met the
  ceiling a fifth of a cube short of the gap's floor. Now a climber whose
  head meets a ceiling ducks and climbs on.
- A gap one cube high in the side of a shaft was climbed straight past,
  because the digger ducked only on the ground. Now a climber ducks into a
  gap when the gap's floor is within a tenth of a cube under its feet. #211's
  rule still holds: a jump at a wall does not tuck under an overhang in it,
  because under an overhang there is no floor that near.

The test's route planner has the same two moves. A digger that cannot climb
reaches 74 of 365 scoops in 12 rounds, and is the control.

Every new rule was broken on purpose in a copy, and each break turns a check
red. Three checks first passed for the wrong reason:

- **The solver's reach.** Over 60 rounds the reader never wanted a cube out
  of reach, so a solver that ignored the reach went unnoticed. A shaft five
  deep under a granite lawn makes a cube in the shaft's wall the cheapest
  way in, and nowhere the digger can stand reaches it (2.7 from the shaft's
  floor). `solve_test.ts` stages that.
- **The reach's far side.** Measured from the lawn into a hole beside the
  digger, the line ran through the cube it stood on. So a reach of 2.5
  passed. It is measured across the lawn now: the next cube's top is 1.31
  away, and the one after it is 2.17, with nothing between.
- **Caches kept off the lawn.** Two guards do it, the placement's range and
  the refusal of surface cells, and breaking either alone changes nothing.

### The digger (#215)

- **Seen from behind and above.** The camera follows on a spring and comes
  in rather than pass into soil. Every pit is open to the sky, so in one
  the camera rises and looks down into it. `head.ts`'s near-plane check
  carries over: the camera is never inside soil.
- **The body is `walk.ts`'s,** unchanged: 0.6 by 1.7, a jump of one cube,
  climbing by pushing into soil, and ducking. It is drawn as a gardener in
  rounded shapes with a spade, not boxes, and in the game's own style.
- **A scoop is a dig to watch,** about half a second: the spade goes in,
  levers, and tosses the soil aside as a few clods that land and fade. The
  cube goes as the spade comes out. Under reduced motion no clods are
  thrown and the swing is a short dip, held by `qa:motion` as a pair.
- **The face to be dug is marked,** where the aim meets soil within the
  spade's reach: a soft dark patch on the face, not a wire box. Nothing in
  reach, nothing marked, and a dig spends nothing.
- **The game opens in the yard** with the digger on the lawn, in the middle
  of the plot. V and the button switch to the cutaway and back, and the
  digger stays where it was.
- **The survey digs nothing,** and #205's keyboard sight goes with its
  drilling. A round ends in the survey with the end card, as now.
- **The cavern and stilts stay until #216.** Walking off the plot's edge is
  a fall to the cavern's floor, and climbing gets back up.

| | The yard: the digger | The survey |
|---|---|---|
| Touch | left thumb walks (a stick where it lands), right thumb turns the camera, a tap on soil in reach digs it, Dig digs the marked face, Jump | drag turns, pinch zooms |
| Mouse | a click locks the pointer; the mouse turns the camera and a click digs the marked face; Esc lets go. Refused the lock, a drag turns and a click digs what is under the cursor | drag turns, wheel zooms |
| Keys | WASD walks, the arrows turn, Space jumps, F or Enter digs | the arrows turn, + and − zoom |

V switches and H opens How to play in both. The pointer lock is Anomaly
Room's (#185): leaving the yard, How to play and the round's end let go; a
press under the lock is the click handler's alone, at the marked face; and
the click that takes the lock digs nothing.

### What #215 built

The game is on #214's rules, in the yard, with the digger seen from behind.
`camera.ts` is the follow camera's arithmetic and `pose.ts` the digger's
animation, both pure and both under `qa:units`. Where it differs from the
plan above, or the plan left it open:

- **The cavern and stilts went now, not at #216.** `walk.ts` has had the
  yard's space since #214: a flat lawn round the plot, 4 cubes out, at the
  plot's top. So that is what is drawn, and the digger walks off the plot
  onto grass. #216 still does the shed, the tree, the fence, the layered
  soil, the cutaway and the look of the readings.
- **The aim is the digger's own sight, not the camera's.** The marked face
  is where a line from the digger's eye along its look first meets rock,
  and only if the spade reaches it (`canReach`). The camera stands behind
  and to one side, so its centre ray meets other faces than the digger
  faces, and the digger digs what it faces. There is no crosshair: the
  patch is the aim.
- **The camera is over the right shoulder,** on a spring, and comes in
  rather than pass into soil (`followPoint`). Looking down, it can tip to
  -1.565, so it sees straight down a shaft. As it comes in, from a boom of
  1.4 to 0.5, the digger fades to 0.18, so a camera close behind it in a
  shaft is not looking at its back.
- **A still digger over a hole is eased into it.** A body 0.6 across stands
  on the rim of a hole one cube wide until it is within 0.2 of the middle,
  so a digger that took the cube at its feet stood over it. With no input
  it is pushed toward the middle at 0.6 of a walk, and drops.
- **The survey shows the lawn as a ring** 4 cubes round the plot, pale, so
  the plot's sides show through it.
- **The digger wears lilac.** The overalls are most of what is seen of it.
  #212's green was lost on the lawn, and blue, orange and red sat on the
  chest and two of the readings. `palette_test.ts` holds it.
- **A reading in the yard is its hole's colour.** The plan kept #212's pins
  over every reading. On the lawn they were a field of little circles round
  the digger, and the player asked for them gone. Each dug cube's reading
  now tints the faces of soil and granite that look into it (`HOLE` in
  `palette.ts`): red 1 to 2, orange 3 to 4, blue 5 to 6. The number stands
  over the hole for 2.5 seconds of play and the status bar keeps the
  latest. The survey still shows every number. A hole with nothing in range
  stays plain, since tinted it was the loudest thing on the lawn for the
  least useful reading. Bedrock stays plain too: blue over it came out the
  chest's own lacquer.
  - **The tints are not the markers' colours.** They are the same hues,
    set further apart and mixed in at 0.8. At 0.55 the amber on granite was
    9 from a found cache's gold glow, and the markers' blue over soil was 5
    from the chest. `palette_test.ts` holds a hole's colour 13.7 from its
    rock, the three bands 15 apart on every rock, and every hole 13.7 from
    every cache and both glows, each rule with a control that fails it.
- **The stick rests at the bottom left.** It was drawn only where the
  left thumb landed. Meanwhile another session gave the old first-person
  view Anomaly Room's stick, a circle fixed at the bottom left, and the
  player chose both: the stick rests there in Anomaly Room's look, so a
  player can see there is one, and a thumb anywhere on the left half takes
  it, drawn under the thumb while held.
- **Jump and Dig stand above the hint,** in the foot's column. Placed on
  their own at the foot, they covered the hint's last two lines on a phone.
  The hint goes after the first dig but keeps its room, or the buttons
  dropped a hint's height under the thumb.
- **The zoom guard cancels only what can be cancelled.** A second finger's
  `touchstart` is not cancelable once the first is moving on a
  `touch-action: none` surface. Chromium logs an error for the attempt, and
  the stick and Jump held together made one.

**Checks.** The touch suite plays the yard from where it opens, at phone
size, then on a desktop under real pointer lock, and again with the lock
refused. It walks with the stick, turns with the right thumb, digs by tap,
by Dig, by click and by F and Enter, drops into its own pit and climbs out,
jumps, and plays a round to the end card by touch and by keyboard. A tap
out of reach spends nothing, and so does Dig with nothing marked. The
camera is counted inside soil on every frame of the run: never, against
218 of 218 frames down a shaft with the camera held at full length as the
control. `qa:motion` holds the clods and the swing as a pair, by the game's
count and by the clods' pixels.

**Frame times** (`frames.mjs`, seed 7 with the gem's shaft and a pit two
wide and three deep). On this laptop's integrated GPU (Intel UHD), median
draw and 90th percentile, in ms; every view ran at the 60 Hz refresh, a
median gap of 16.6 to 16.8 ms:

| | phone, 390×844 at 3× | desktop, 1280×800 |
|---|---|---|
| survey | 8.4, 13.9 | 5.1, 8.8 |
| as it opens | 8.9, 13.3 | 5.9, 8.8 |
| across the plot | 8.8, 13.1 | 6.1, 9.7 |
| from the lawn | 8.9, 13.0 | 6.0, 8.2 |
| down the shaft | 9.0, 13.6 | 6.1, 11.1 |
| in the pit, down | 8.7, 13.4 | 5.4, 8.2 |
| in the pit, out | 8.8, 13.4 | 5.5, 9.2 |

The view barely changes the cost: the plot is one draw of the faces in
view (#210), and from the lawn most of it is its top. On SwiftShader at
phone size the survey drew in 32 ms and the yard in 180 to 200, four or
five frames a second; the run was stopped there, so the rest of
SwiftShader is not measured.

### The yard (#216)

- **The plot is flush with a lawn** that runs a few cubes out to a fence,
  with a shed and a tree in the yard. The lawn outside the plot can be
  walked on and not dug. The cavern and stilts go.
- **The soil is one ground.** No seam is drawn round a cube. Colour and
  grain follow depth in world space, topsoil to subsoil to clay, so a pit's
  wall reads as a cut through layers. Granite is stones in the soil, bedrock
  an old buried slab, and the turf's cut edge shows at a hole's rim.
- **The survey is a cutaway:** the yard from outside, with the plot's near
  sides cut open, so every pit and every reading shows in section.
- **A reading is a garden stake in the survey only.** The plan was a stake
  over every hole. #215 took the numbers off the yard at the player's
  asking, so the player was asked: digging stays clean, with the hole's
  colour, and the survey's circles became stakes.
- **Colours stay rules.** `palette_test.ts` holds every reading, cache,
  stake and the digger clear of every layer, by the floors the shipped
  game set.

**What was built.**

- **The ground is coloured by place, not by cube.** `soil.ts` is one
  material for the plot's faces and for the lawn's ground round it. The plot
  is still one draw. A layer's edge wanders with where it is over the ground,
  so it meets itself round a pit's corner. The per-cube shade is gone. The
  touch suite measures how much darker the line between two cubes of turf is
  than their middles, 0.2%, with the edges between two stones, 33%, as the
  control.
- **The plot is turfed, inside a string on pegs** with a knot at every cube,
  since the grid that helped a player count cubes is gone. Its turf is a shade
  paler than the lawn's.
- **Three soils fit only just.** A soil has to stand 19.5 from the hot
  reading's red and 15 from bedrock, which leaves a narrow band of browns. So
  bedrock went a shade darker, and the layers differ in hue: a dark topsoil,
  an ochre subsoil and a grey clay, 4 apart where they meet.
- **The fence, the shed and the tree are solid, and not climbed.** Pushed
  into the edge of the lawn, #215's digger climbed three cubes up the air
  over it. Only ground under the lawn's top is climbed now.
- **What stands between the camera and the digger is not drawn:** a side of
  the fence the camera has backed over, and the shed or the tree when the
  line between them goes through it. Making them solid to the camera instead
  brought it in on the digger's back.
- **The cutaway is a wedge in front of each pit,** opening toward the eye as
  seen from that pit, from its floor up, as far out as a line of sight stays
  underground. A side of the yard goes when the camera is out past the plot's
  edge on it. Cutting every pit for the one way the view faces left 2% of
  readings behind soil, because the camera stands near. `cutaway_test.ts`
  holds it at none of 25,920 lines from random orbits, and three more sets of
  rounds were tried while its widths were chosen.
- **The cut tells the player nothing.** A section goes through ground nobody
  has dug, so it is drawn as soil by its depth and never as granite or
  bedrock, and a buried cache is ground like the rest. #215's survey drew the
  plot's sides with the veins in them. Two rounds a player cannot tell apart
  must be drawn the same, and drawn as what they are they are not.
- **The digger keeps the ground it stands on,** or it stood on air. A stake
  behind that one column is faded.
- **The survey opens from over the lawn,** however low the yard's camera was,
  and frames the yard by the rings its corners turn on, so an orbit level
  round it does not move the camera in or out.

**Frame times**, timed back to back with #215's on the same laptop (Intel
UHD), median and 90th percentile in ms; every view ran at 60 Hz:

| | phone, before | phone | desktop, before | desktop |
|---|---|---|---|---|
| survey, the cutaway | 4.5, 6.0 | 4.9, 8.3 | 5.7, 7.7 | 5.8, 6.2 |
| as it opens | 5.7, 6.4 | 8.4, 10.4 | 7.2, 8.6 | 8.6, 9.3 |
| across the plot | 5.7, 6.1 | 8.3, 10.3 | 6.5, 7.6 | 9.3, 10.0 |
| from the lawn | 6.4, 7.0 | 9.0, 9.5 | 7.0, 7.6 | 9.2, 9.5 |
| down the shaft | 6.2, 6.8 | 7.6, 8.3 | 7.2, 7.7 | 8.2, 8.9 |
| in the pit, down | 5.5, 6.2 | 7.7, 8.0 | 7.3, 7.7 | 9.0, 9.4 |
| in the pit, out | 5.5, 6.5 | 8.1, 8.4 | 7.2, 7.8 | 8.5, 9.0 |

The yard fills the screen where the background was, and its ground reads its
pattern two to four times a point. On SwiftShader at phone size a few frames
of each view drew in 150 to 230 ms, about what they did before.

### The digger's body

#215's digger was capsules, each leg and arm one straight piece, and the
player called it a stick figure. `figure.ts` has knees, elbows, ankles, a
waist and a neck, and clothes drawn for the camera behind it: dungarees with
crossed straps, rolled sleeves, gloves, wellingtons, and hair under the hat.
The rules' box, 0.6 by 1.7, is unchanged, so nothing about the walk is.

- **A pose is where the hands and feet have to be,** and the joints are
  worked out from that. So a boot is on the ground and a hand on the shaft by
  construction, and the thing left to check is that a limb is not stretched
  to get there: at most 1.09 times, over every dig in reach.
- **The body goes to its work.** It leans and its knees give by how low the
  hands are, and the left hand slides along the shaft to where the shoulder
  is nearest. Without that the arms fell short by up to 1.6 times.
- **The spade is carried at the side, its blade edge on.** In front, where
  #215 had it, a bending knee went through it.
- **In a crawlway it squats.** It was the standing figure squashed to half
  its height. A squat is 1.18 cubes high and is drawn at 0.76 of that.
- **One material and one mesh a piece,** 16 in all.

### Holes that look dug (#217)

A scoop's hole is a cube, and a cube is the look this started from. The
soil is rounded where it is cut. Two ways are tried and measured before one
is kept: a mesh over the solid cells, built again after each scoop, and
rounded strips along the cut edges of #210's faces. The digger still walks
on cubes, so the surface drawn stays within a set distance of the cubes it
collides with, or it would seem to stand on air. That distance check takes
the place of #210's "the picture is whole cubes'".

**Two ways, measured.**

- **Strips.** Each face pulled in from its sharp edges, a quarter round laid
  along them, a fillet along each inside edge, and a piece for a corner. It
  drew in about the same time as the faces alone. But a corner can be any of
  nine shapes, over eight solver's rounds with 134 corners in each, and every
  shape needs its own piece. Built with the edges and only the plainest
  corner, every hole had a notch at each of its corners, and its edges were
  ruled straight.
- **A mesh.** Each face is a grid of nine points by nine, and one rule says
  where any point goes. It covers every corner alike, can be uneven, and is
  what is kept.

**What was built.**

- **`surface.ts` moves a point to where the box round it is half ground,**
  0.24 of a cube each way. That is nowhere on a flat side, into the ground at
  an edge, and out of it in a corner. A few waves then make it uneven, by up
  to 0.06, and at the turf only sideways, so the lawn stays level and a rim
  wanders.
- **Nothing is drawn more than 0.14 of a cube from the cubes.** The yard's
  camera keeps 0.22 off them and its near plane reaches 0.07, so the soil
  cannot come through the picture. `surface_test.ts` measures every triangle
  over the solver's rounds, 0.126 at most in the yard and 0.140 in a cut, and
  the full smoothing, its control, is out by 0.33. #210's check held the
  picture to whole cubes' pixel by pixel. The picture is no longer theirs on
  purpose, and what mattered in it was that a player sees the cubes that are
  there, which is this distance.
- **Where a point goes depends on where it is and not on its face,** so
  faces that meet move their shared edge alike. A flat face, which most are,
  is a fan with its full points only on an edge a rounded face meets. The
  test finds no edge that is not shared, and with the fan's extra points left
  out finds 1,809.
- **A cache still buried counts as ground,** and so does what the survey
  cuts away. An edge rounded otherwise beside a cache would give it away. A
  section is a flat slice through rounded holes.
- **Colour goes by where a point was on its cube,** so the turf goes over
  the rim with the ground it grows on. The patch that marks the aimed face
  lies on the same points as the soil.
- **By the string the plot stays level with the lawn,** which is flat boxes.
  A rim sinking there showed the lawn's square side as a dark wedge.
- **The survey's pick is a walk through the grid too.** It asked the
  renderer what it hit, which is the rounded soil now.
- **The touch suite walks the digger down into a pit, up the far side and
  into a dig,** and reads the mesh at its feet and its front each frame: at
  most 0.095 from it, and 0.27 with the full smoothing.

**What it costs.** Shaping is on the CPU, when something is dug. The first
version took half a second over a cut and doubled a desktop's frame. Three
things brought it back: faces with nothing dug beside them are not worked
out, the plot's sides that lie against the lawn's ground are not drawn (786
faces became 257), and flat faces are fans. Now a scoop takes 3.4 ms, where
it took 1.3; the survey opens in 27, where it took 15, and turning it on to
another cut takes 6, as it did.

**Frame times**, timed back to back with #216's on the same laptop (Intel
UHD), median and 90th percentile in ms; every view ran at 60 Hz:

| | phone, before | phone | desktop, before | desktop |
|---|---|---|---|---|
| survey, the cutaway | 5.0, 8.0 | 4.8, 7.8 | 5.5, 6.2 | 5.7, 6.4 |
| as it opens | 8.9, 12.2 | 8.4, 12.1 | 8.6, 9.2 | 9.2, 11.1 |
| across the plot | 8.4, 11.8 | 8.4, 9.1 | 8.9, 9.4 | 10.8, 13.1 |
| from the lawn | 9.1, 12.9 | 8.0, 8.6 | 9.2, 9.6 | 10.1, 11.0 |
| down the shaft | 7.2, 10.1 | 8.7, 13.0 | 8.4, 8.9 | 10.6, 12.9 |
| in the pit, down | 7.4, 10.2 | 7.7, 8.0 | 8.2, 8.6 | 11.0, 12.2 |
| in the pit, out | 9.2, 14.6 | 8.3, 11.3 | 8.2, 8.7 | 9.6, 10.3 |

On SwiftShader the same version timed twice was out by half, so the two were
opened together and drew turn about, ten frames of each view. The medians
are level in the survey and over the lawn, 70 ms against 67 and 351 against
350 on the phone's screen, and up to a fifth more down a pit, 367 against
325 and 377 against 326.

### As much as you like

The player asked for the limit on digging to go. A round ends now when all
three caches are found, or when the player gives up.

- **Forty is a mark and not an end.** `SCOOPS` is `PAR`: finding all three
  under it still adds 3 a scoop, and over it adds nothing and takes nothing.
  The score's terms are the same numbers, so `SCORE_UNIT` is the same string
  and every best saved stays a best that can be beaten.
- **The deals and the solver keep the forty** (`limited: true`). A round
  dealt is still one a player who reads the detector clears inside it, and a
  bonus nobody could reach would be no bonus.
- **Give up is in the survey, once something is dug, and asks twice.** With
  no running out, a player who is stuck had no way to see where the rest was.
  It is not in the yard, where a thumb is digging.
- **The survey stands stakes at the latest forty readings.** At 420 digs a
  stake at each hid the plot. An older hole keeps its colour, which is the
  reading.
- **A digger can always get out.** `walk_test.ts` lets one dig whatever it
  can reach for 120 digs and asks, every sixth, that it can walk back to the
  lawn or dig its way there. Over 120 seeds, its long run, it was never
  trapped and needed up to 13 more digs; six of them had to dig a way out at
  all, so the four seeds of the everyday run include three of those. The
  control is one that cannot climb.
- **420 digs in one plot** cost 5 ms a scoop and 70 ms to open the survey.

### Through the digger's eyes

First person was what looked too much like that block game, and the player
asked for it back as a way to play, now that the yard is a yard. It is the
same round, digger, controls and readings with the camera somewhere else. C
or a button changes it, the choice is kept in `voxel_digger_eyes`, and a new
player still starts from behind.

- **What made it look like a block game stays out.** No cross in the middle,
  only a soft dot, under the readings as the old crosshair was (#205). The
  ground is #216's soil and #217's holes. There are two arms and a spade, and
  a scoop is something they do.
- **The spade is `hands.ts`,** the figure's own pieces and the same clock, in
  the eye's frame. The figure itself holds the spade at its side, under the
  eye and out of the picture.
- **The spade goes in where the dot is,** kept within 0.3 of the face's
  middle. Aimed at the middle, as the figure's is, it left the picture: up
  close a face is larger than the picture. That is 76 of 600 faces on an
  upright phone and 21 on a wide screen.
- **It is drawn over the world,** in the near tenth of the depth range,
  because a wall at 0.3 is nearer than a spade is long. So the blade is cut
  off at the face by a plane in its shader, or it would show whole through
  the soil it is in. Carried in front of a wall it is past the wall before it
  is swung, so the cut starts at the tip and closes to the face.
- **A sleeve is drawn long rather than the shoulder brought forward.** The
  shoulder came into the picture and the sleeve ended in the air.
- **The body and the hands are switched by camera layers, not `visible`.**
  `renderer.compile` skips what is not visible, so pressing C for the first
  time would have stopped to build a shader.
- **The eye does not nod with the steps,** which makes some people ill. The
  spade rides a little instead, and not under reduced motion.
- **The eye keeps 0.3 of a cube from every cube,** the ceiling as it ducks
  included, and soil is drawn up to 0.14 nearer. The near plane's furthest
  corner is 0.153 out at the widest screen. `head_test.ts` holds that; the
  touch suite presses the eye against each side of a pit and counts sky.
- **70 degrees up and down, and up to 84 on an upright screen,** where 70 is
  36 across: a keyhole.
- **The patch on the face to dig is lighter,** 0.5 where it is 0.72 from
  behind. As dark as that and three times the size, it looked like a pit
  already dug.
- **Looking up goes to 1.2,** where the camera behind stops at 0.6 so as not
  to go into the lawn. Going back behind brings the look down to that.
- **It costs no more than the view from behind.** Median milliseconds to draw
  a frame on an integrated GPU, over the same places, with 16.7 to spend:

| | From behind | First person |
|---|---|---|
| Phone's screen | 6.7 to 8.1 | 6.0 to 7.7 |
| Desktop | 8.3 to 12.8 | 7.6 to 10.2 |

On SwiftShader, turn about at the phone's size, the lawn took 374 ms against
502 from behind and a pit 592 against 608. The laptop was busy with other
work for all of these, so they say how the two views compare and not how
fast either is alone.

### Tickets

| | |
|---|---|
| #214 | The rules: one-cube scoops from the lawn, measured, and reach walked. Headless |
| #215 | The digger seen from behind, its spade and dig, its controls (#213's), and the game on #214's rules |
| #216 | The yard and the soil drawn as ground, the cutaway, and the stakes |
| #217 | Holes that look dug |
