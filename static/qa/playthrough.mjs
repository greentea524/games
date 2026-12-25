// Plays Static from a fresh save to the ending, asserting each story beat.
//
// This is the slow half of the QA (a couple of minutes). It exists because the
// flag graph is the part of this game most likely to break quietly: a beat can
// stop firing, or an item can stop transforming, without anything throwing.
//
// Two rules it enforces that are easy to regress:
//
//   - a beat must fire where the player is standing, not on the next map entry
//     (#95). `waitForBeat` fails rather than working around it.
//   - nothing is forced. Every flag below is set by the game, in response to
//     real input, so a blocker here is a blocker for a player.
import { Driver } from './harness.mjs'

const d = await Driver.launch()
const results = []
const blockers = []
let halted = false

const step = async (label, fn, { fatal = true } = {}) => {
  if (halted) {
    results.push(['skip', label, 'an earlier step blocked'])
    return
  }
  try {
    const note = await fn()
    results.push(['ok', label, note ?? ''])
    console.log(`  ok    ${label}${note ? ' — ' + note : ''}`)
  } catch (e) {
    const scene = await d.scene().catch(() => ({}))
    const save = await d.save().catch(() => ({}))
    results.push(['FAIL', label, e.message])
    blockers.push({ label, error: e.message, scene, save })
    console.log(`  FAIL  ${label}\n          ${e.message}`)
    console.log(`          at ${JSON.stringify(scene)}`)
    console.log(`          save ${JSON.stringify(save)}`)
    await d.shot(`fail-${label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`).catch(() => {})
    if (fatal) halted = true
  }
}

const need = (cond, msg) => {
  if (!cond) throw new Error(msg)
}
const flag = async (f) => (await d.save())?.flags?.[f] === true
const items = async () => (await d.save())?.inventory ?? []
const here = async () => (await d.scene()).mapKey

/** Waits up to ten seconds for `ok`, and then as long as a crossing takes. */
const arrived = async (ok, settle) => {
  for (let i = 0; i < 40 && !(await ok()); i++) await d.page.waitForTimeout(250)
  await d.page.waitForTimeout(settle)
}

const goThroughDoor = async (tx, ty, expect) => {
  await d.walkTo(tx, ty)
  await arrived(async () => (await here()) === expect, 1400)
  need(
    (await here()) === expect,
    `door at (${tx},${ty}) did not lead to ${expect}, got ${await here()}`,
  )
}

const talkTo = async (tx, ty, { choice = 0 } = {}) => {
  if ((await d.scene()).dialogue) await d.readDialogue() // clear a pending narration
  const speaker = await d.interactWith(tx, ty)
  need(speaker, `nothing to talk to at (${tx},${ty})`)
  const lines = await d.readDialogue({ choice })
  return { speaker, lines }
}

/** NPC positions are load-bearing and have moved before — never hardcode them. */
const npcAt = async (id) => {
  const n = (await d.scene()).npcs.find((x) => x.id === id)
  need(n, `npc '${id}' is not on the map`)
  return n
}

/**
 * A story beat must land where the player is standing.
 *
 * Beats used to be evaluated only when a map was built, so one whose trigger
 * flag was set on the map it belongs to was never seen until the player
 * happened to walk through a door — five of them in one playthrough (#95).
 * Waiting here and failing is the regression test for that.
 */
const waitForBeat = async (flagName) => {
  need(
    await d.waitForFlag(flagName, 6000),
    `'${flagName}' never fired where the player was standing (#95 regression?)`,
  )
  await d.readNarration()
  return 'fired in place'
}

const crossAtTV = async (expectWorld) => {
  await goThroughDoor(6, 8, 'house')
  await d.interactWith(7, 1)
  await arrived(async () => (await d.save()).world === expectWorld, 1700)
  const sv = await d.save()
  need(sv.world === expectWorld, `world is ${sv.world}, expected ${expectWorld}`)
  return sv
}

console.log('\n=== CHAPTER 1: the hook ===')
await step('a fresh save wakes up at home', async () => {
  await d.boot(null)
  need((await here()) === 'house', 'expected to wake at home')
  return 'chapter 1'
})
await step('the front door leads to town', () => goThroughDoor(5, 8, 'town'))
await step('Mom hands over the flashlight', async () => {
  const { speaker } = await talkTo(9, 8)
  need(speaker === 'MOM', `expected MOM, got ${speaker}`)
  need(await flag('got_flashlight'), 'got_flashlight never set')
  need((await items()).includes('flashlight'), 'flashlight not in inventory')
  return 'got_flashlight'
})
await step("the Baker's house vanishes", () => waitForBeat('baker_vanished'))
await step('Ren reacts to the vanishing', async () => {
  const { speaker } = await talkTo(10, 13)
  need(speaker === 'REN', `expected REN, got ${speaker}`)
  need(await flag('heard_about_house'), 'heard_about_house never set')
  return 'heard_about_house'
})

console.log('\n=== CHAPTER 2: discovery, and the crossover puzzle ===')
await step('Gus hands over the flower', async () => {
  const { speaker } = await talkTo(15, 8)
  need(speaker === 'GUS', `expected GUS, got ${speaker}`)
  need((await items()).includes('flower'), 'flower not in inventory')
  return 'flower + the belief choice'
})
await step('the TV crosses over, and the flower blooms', async () => {
  const sv = await crossAtTV('static')
  need(sv.inventory.includes('flower_fresh'), `flower did not bloom: ${sv.inventory}`)
  need(sv.inventory.includes('flashlight_dead'), `flashlight did not die: ${sv.inventory}`)
  return sv.inventory.join(', ')
})
await step('the Static town is reachable from the house', () => goThroughDoor(5, 8, 'town'))
await step('the frozen Baker takes the flower', async () => {
  const b = await npcAt('baker')
  const { speaker } = await talkTo(b.tx, b.ty)
  need(speaker === 'THE BAKER', `expected THE BAKER, got ${speaker}`)
  need(await flag('flower_delivered'), 'flower_delivered never set')
  need(await flag('seen_baker_static'), 'seen_baker_static never set')
  return `at (${b.tx},${b.ty})`
})
await step('crossing back spawns the photo, ending Chapter 2', async () => {
  const sv = await crossAtTV('normal')
  need(sv.inventory.includes('flashlight'), `flashlight did not recover: ${sv.inventory}`)
  await goThroughDoor(5, 8, 'town')
  await d.walkTo(5, 19)
  need(await d.waitForFlag('thread_flower_done', 4000), 'the photo pickup never fired at (5,19)')
  need(await flag('chapter2_done'), 'chapter2_done never set')
  return 'photo collected'
})

console.log('\n=== CHAPTER 3: the pattern ===')
await step('the Chapter 3 hook fires', () => waitForBeat('ch3_hint_shown'))
await step("Gus's hut vanishes", () => waitForBeat('gus_hut_vanished'))
await step('the frozen Baker is examinable on the Static side', async () => {
  await crossAtTV('static')
  await goThroughDoor(5, 8, 'town')
  const b = await npcAt('baker')
  const { speaker } = await talkTo(b.tx, b.ty)
  need(await flag('seen_baker_static'), 'seen_baker_static never set')
  return `${speaker} at (${b.tx},${b.ty})`
})
await step('the frozen Gus is examinable on the Static side', async () => {
  const gus = await npcAt('gus_static')
  const grid = await d.grid()
  const spots = Driver.approaches(grid, gus.tx, gus.ty)
  need(
    spots.length > 0,
    `every tile beside the frozen Gus at (${gus.tx},${gus.ty}) is blocked — ` +
      'seen_gus_static can never be set, which makes the game unfinishable (#93 regression?)',
  )
  const { speaker } = await talkTo(gus.tx, gus.ty)
  need(await flag('seen_gus_static'), 'seen_gus_static never set')
  return `${speaker} at (${gus.tx},${gus.ty}), ${spots.length} approach(es)`
})
await step('the pattern clicks', () => waitForBeat('ch3_done'))
await step('the beacon appears without leaving the map', async () => {
  const scene = await d.scene()
  need(
    scene.interactables.some((i) => i.tx === 19 && i.ty === 18),
    'the beacon is not on the map — it waits for a rebuild the player is never told to trigger',
  )
  return 'placed in place'
})

console.log('\n=== CHAPTER 4: the race ===')
await step('Ren hands over the key', async () => {
  await crossAtTV('normal')
  await goThroughDoor(5, 8, 'town')
  const { speaker } = await talkTo(10, 13)
  need(speaker === 'REN', `expected REN, got ${speaker}`)
  need((await items()).includes('ren_key'), 'ren_key not in inventory')
  return 'ren_key'
})
await step('the race narration fires on returning to town', () => waitForBeat('race_started'))
await step('the beacon is examinable on the Static side', async () => {
  await crossAtTV('static')
  await goThroughDoor(5, 8, 'town')
  const { speaker } = await talkTo(19, 18)
  need(speaker === 'STATIC BEACON', `expected STATIC BEACON, got ${speaker}`)
  need(await flag('beacon_found'), 'beacon_found never set')
  return 'beacon_found'
})
await step("anchoring Ren's door ends Chapter 4", async () => {
  await crossAtTV('normal')
  await goThroughDoor(5, 8, 'town')
  const { speaker } = await talkTo(19, 18)
  need(speaker === "REN'S DOOR", `expected REN'S DOOR, got ${speaker}`)
  need(await flag('ch4_done'), 'ch4_done never set')
  need(!(await items()).includes('ren_key'), 'ren_key should be spent by the anchoring')
  return 'ch4_done'
})

console.log('\n=== CHAPTER 5: the finale ===')
await step('the calling points home', () => waitForBeat('ch5_started'))
await step('the TV opens the core', async () => {
  await goThroughDoor(6, 8, 'house')
  await d.interactWith(7, 1)
  await arrived(async () => (await here()) === 'core', 1900)
  need((await here()) === 'core', `expected core, got ${await here()}`)
  return 'core'
})
await step('the entity offers a choice, and the ending plays', async () => {
  const speaker = await d.interactWith(5, 2)
  need(speaker === 'THE STATIC', `expected THE STATIC, got ${speaker}`)
  await d.readDialogue({ choice: 0 }) // Stay with it
  need(await flag('ending_empathy'), 'ending_empathy never set')
  need(await d.waitForFlag('game_ended', 5000), 'the ending never played')
  return 'empathy ending'
})

// The signposts (#63). The acceptance criterion is that they give directional
// information matching the actual map, which is exactly the sort of claim that
// rots the first time a door moves — so it is derived rather than eyeballed:
// each sign's compass words are checked against the real door tiles.
console.log('\n=== the signposts ===')
await step('every signpost points where it says it does', async () => {
  // A deliberately early state, not the run's own save: by this point in the
  // playthrough both Gus's hut and the Baker's house have vanished, and their
  // doors with them. The signs still name them, so the check needs the town
  // as a player first meets it.
  //
  // The run's own save is put back at the end. Booting a different state and
  // leaving it there is not a local decision — every later step reads
  // `d.save()` to build on, and the first version of this silently rewound the
  // run to Chapter 1, which surfaced two steps down as the Baker giving his
  // opening lines again.
  const resume = await d.save()
  await d.boot({
    chapter: 1,
    flags: { got_flashlight: true },
    inventory: ['flashlight'],
    world: 'normal',
    mapKey: 'town',
    tx: 11,
    ty: 18,
  })
  const scene = await d.scene()
  const doorAt = (target) => {
    const door = scene.doors.find((x) => x.target === target)
    need(door, `no door to '${target}' on the town map`)
    return door
  }
  const landmarks = {
    'GUS’S PLOT': doorAt('gus_hut'),
    'REN’S HOUSE': doorAt('ren_house'),
    'THE BAKERY': doorAt('bakery'),
    'THE NEIGHBOUR HOUSE': doorAt('house2'),
    HOME: doorAt('house'),
    'THE FOUNTAIN': { tx: 16, ty: 18 },
  }
  // Each sign: where it stands, and what it claims.
  const claims = [
    { at: [12, 13], says: [['WEST', 'GUS’S PLOT'], ['SOUTH-EAST', 'REN’S HOUSE'], ['SOUTH-EAST', 'THE FOUNTAIN']] },
    { at: [9, 17], says: [['WEST', 'THE BAKERY'], ['EAST', 'THE FOUNTAIN']] },
    { at: [20, 9], says: [['SOUTH-WEST', 'THE NEIGHBOUR HOUSE'], ['WEST', 'HOME']] },
  ]
  const bearing = (dx, dy) => {
    // Eight-point compass with a generous band, so 'WEST' does not demand a
    // landmark on exactly the same row.
    const ns = dy > 2 ? 'SOUTH' : dy < -2 ? 'NORTH' : ''
    const ew = dx > 2 ? 'EAST' : dx < -2 ? 'WEST' : ''
    return ns && ew ? `${ns}-${ew}` : ns || ew || 'HERE'
  }
  for (const { at, says } of claims) {
    for (const [dir, name] of says) {
      const l = landmarks[name]
      const got = bearing(l.tx - at[0], l.ty - at[1])
      need(
        got === dir,
        `the sign at (${at}) says ${name} is ${dir}, but it is ${got} ` +
          `(sign ${at} -> landmark ${l.tx},${l.ty})`,
      )
    }
  }
  const total = claims.reduce((n, c) => n + c.says.length, 0)
  await d.boot({ ...resume, mapKey: 'town', tx: 11, ty: 18 })
  return `${claims.length} signs, ${total} directions`
})

// The corruption patches (#64). The claim is that the world toggle is a
// movement verb here and not just a change of texture, so the check is that
// the same tiles are solid in one world and walkable in the other — asserted
// against the collision grid rather than against the sprite that is drawn.
console.log('\n=== the corruption patches ===')
await step('the same ground is sealed in town and open on the static side', async () => {
  const sv = await d.save()
  await d.boot({ ...sv, world: 'normal', mapKey: 'town', tx: 11, ty: 18 })
  const sealed = await d.grid()
  // Read off the scene rather than written down here. The first version listed
  // the three tiles as literals and went red the moment #76 moved one of them
  // — a check that has to be edited whenever the thing it guards is edited is
  // measuring the edit, not the behaviour. Same lesson as "never hardcode an
  // NPC tile" in the README, which #93 and #96 taught the hard way.
  const patches = (await d.scene()).worldGates.map((g) => [g.tx, g.ty])
  need(patches.length > 0, 'the town should have corruption patches')
  await d.boot({ ...sv, world: 'static', mapKey: 'town', tx: 11, ty: 18 })
  const open = await d.grid()
  for (const [x, y] of patches) {
    need(sealed[y][x] !== 1, `(${x},${y}) should be solid in the normal town`)
    need(open[y][x] === 1, `(${x},${y}) should be walkable on the static side`)
  }
  return `${patches.length} patches, solid one side and open the other`
})

// #76: the patch at (16,7) is the one that makes the toggle a way of *getting*
// somewhere. The claim is not that it is solid — the step above covers that —
// but that there is ground behind it you cannot stand on without crossing
// over, and that there is something there when you do.
await step('one patch seals ground that can only be reached from the other side', async () => {
  const sv = await d.save()
  await d.boot({ ...sv, world: 'normal', mapKey: 'town', tx: 11, ty: 18 })
  const nGrid = await d.grid()
  const nSeen = await d.reachable(nGrid)
  await d.boot({ ...sv, world: 'static', mapKey: 'town', tx: 11, ty: 18 })
  const sGrid = await d.grid()
  const sSeen = await d.reachable(sGrid)
  const sScene = await d.scene()

  const gated = []
  for (let y = 0; y < nGrid.length; y++) {
    for (let x = 0; x < nGrid[0].length; x++) {
      if (nGrid[y][x] === 1 && !nSeen.has(`${x},${y}`) && sSeen.has(`${x},${y}`)) {
        gated.push([x, y])
      }
    }
  }
  need(gated.length > 0, 'no ground is reachable only by crossing over')
  // And it is worth going to: an examine point the normal side cannot reach.
  const withContent = gated.filter(([x, y]) =>
    sScene.interactables.some((i) => i.tx === x && i.ty === y),
  )
  need(
    withContent.length > 0,
    `${gated.length} tile(s) gated but nothing to find there: ${gated.map((g) => g.join(',')).join(' ')}`,
  )
  return `${gated.length} tile(s) reachable only across, ${withContent.length} with something on them`
})

// The information transforms (#74). Both readers are on the Static side,
// which is the constraint that decides where they can live at all: the
// counterparts only exist while the player is across, so a branch on anything
// reachable only from the normal world could never fire. Both were placed
// wrongly first — the ledger on the normal-world fountain, the photo on the
// bakery wall, whose interior has no Static-side door — and this step is what
// caught it.
console.log('\n=== the information transforms ===')
await step('crossing over turns the photo whole and the ledger unstruck', async () => {
  const sv = await d.save()
  sv.inventory = ['photo', 'ledger']
  sv.world = 'normal'
  await d.boot({ ...sv, mapKey: 'house', tx: 5, ty: 6 })
  await d.interactWith(7, 1) // the TV
  await arrived(async () => (await d.save()).world === 'static', 1700)
  const after = await d.save()
  need(after.world === 'static', `world is ${after.world}`)
  need(after.inventory.includes('photo_intact'), `photo did not mend: ${after.inventory}`)
  need(after.inventory.includes('ledger_unredacted'), `ledger did not clear: ${after.inventory}`)
  return 'photo_intact, ledger_unredacted'
})
await step('the whole photo names the children, and survives being shown', async () => {
  await goThroughDoor(5, 8, 'town')
  const baker = await npcAt('baker')
  const { speaker, lines } = await talkTo(baker.tx, baker.ty)
  need(speaker === 'THE BAKER', `expected THE BAKER, got ${speaker}`)
  need(lines.some((l) => /REN/.test(l)), `the names were never given: ${JSON.stringify(lines)}`)
  need(await flag('learned_names'), 'learned_names never set')
  need((await items()).includes('photo_intact'), 'the photo should not be consumed by showing it')
  return 'learned_names'
})

// The Signal Shard's alternate anchoring (#75), checked from a save rather
// than by replaying four chapters. The scripted run above never crosses to
// fetch the shard, which is the point: the plain branch has to stay the
// critical path, and this asserts the optional one without displacing it.
console.log('\n=== the Signal Shard anchoring ===')
await step('carrying the shard changes how Ren\'s door is anchored', async () => {
  const sv = await d.save()
  // The save this borrows from is a finished run, so the later flags have to
  // come off too or the Chapter 5 beats fire the moment ch4_done is re-set.
  for (const f of ['ch4_done', 'prevented_vanishing', 'ch5_started', 'ending_empathy',
                   'ending_severance', 'game_ended']) {
    delete sv.flags[f]
  }
  sv.flags.beacon_found = true
  sv.inventory = ['ren_key', 'signal_shard']
  await d.boot({ ...sv, mapKey: 'town', tx: 19, ty: 19, world: 'normal' })
  const { speaker, lines } = await talkTo(19, 18)
  need(speaker === "REN'S DOOR", `expected REN'S DOOR, got ${speaker}`)
  need(
    lines.some((l) => /shard/i.test(l)),
    `the shard branch never fired: ${JSON.stringify(lines).slice(0, 120)}`,
  )
  need(await flag('ch4_done'), 'ch4_done never set by the shard branch')
  const left = await items()
  need(!left.includes('ren_key'), 'ren_key should still be spent')
  need(!left.includes('signal_shard'), 'the shard should be spent too')
  return 'ch4_done, both items spent'
})

// The other ending is a branch of one line, so it is checked from a save at
// the entity rather than by replaying five chapters.
console.log('\n=== the other ending ===')
await step('the severance ending is also reachable', async () => {
  const sv = await d.save()
  delete sv.flags.game_ended
  delete sv.flags.ending_empathy
  await d.boot({ ...sv, mapKey: 'core', tx: 5, ty: 8, world: 'static' })
  need(await d.interactWith(5, 2), 'the entity is not there')
  await d.readDialogue({ choice: 1 }) // End the signal
  need(await flag('ending_severance'), 'ending_severance never set')
  need(await d.waitForFlag('game_ended', 5000), 'the ending never played')
  return 'severance ending'
})

console.log('\n=== RESULT ===')
for (const [status, label, note] of results) {
  console.log(`${status.padEnd(5)} ${label}${note ? ' — ' + note : ''}`)
}

const errors = d.log
if (errors.length) console.log('\npage errors:', JSON.stringify(errors, null, 1))
await d.close()

console.log(
  blockers.length ? `\n${blockers.length} blocker(s)` : '\nno blockers — the game is finishable',
)
process.exit(blockers.length || errors.length ? 1 : 0)
