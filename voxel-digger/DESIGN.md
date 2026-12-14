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

The round ends when the charges run out or all three caches are found.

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
is the control that must fail.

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
| `hunt.ts` | The rules: rock, caches, the drill, the reading, charges, score, and the `View` a player has |
| `solve.ts` | The fairness solver, and the blind players that are its controls |
| `generate.ts` | Seeded deals, reachability, and `generateLayout`, which keeps only fair deals |
| `hunt_test.ts`, `solve_test.ts`, `generate_test.ts` | One each |
| `palette.ts` | Every colour the hunt is read by: rock, reading bands, caches, glow |
| `models.ts` | The three cache models, built inside the cells they fill |
| `palette_test.ts`, `models_test.ts` | The colours held to rules; the models held inside their cells |
| `save.ts`, `save_test.ts` | The best in treasure, its unit, and the shipped save as the control |
| `hud.ts` | The status, the end card, How to play, and recording a round as it ends |
| `main.ts` | Touch, mouse and keys, and the keyboard's sight |
| `thumbnail.mjs` | The hub card's pose: seed 7, a reading in each band and the chest found |

The game moved onto the hunt in #203, not #204 as first planned: a reading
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
