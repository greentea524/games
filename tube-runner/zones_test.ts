// Deck Runner's zones on the road, checked without a browser (#187).
//
//   npx tsx tube-runner/zones_test.ts
//
// A zone repaints the tunnel's wall, deck and kerb. It must not touch the lane
// markings or the hazard red, and it must not move the luminance table by so
// much as a thousandth. The final block measures the *distance between* the
// hazard and every zone surface, because "the wall is exactly 0.24" would
// still pass if someone moved the hazard down to meet it.
//
// The boundary arithmetic is checked at the metre, including the lap wrap;
// the crossfade at its start, middle and end; and the whole table for all five
// places. The first zone's numbers are pinned to the road's pre-zone look, so
// the place a run opens in cannot drift.
import {
  DECK_LUMA,
  HAZARD_COLOUR,
  HAZARD_LUMA,
  KERB_LUMA,
  MARK_COLOUR,
  MARK_LUMA,
  PROP_LUMA,
  WALL_LUMA,
  ZONES,
  ZONE_BLEND,
  ZONE_LENGTH,
  colourAt,
  luma,
  zoneDeck,
  zoneIndexAt,
  zoneKerb,
  zoneProp,
  zoneTransitionAt,
  zoneWall,
} from './zones'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps

/** Shortest distance between two hues, in turns. */
const hueGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % 1
  return Math.min(d, 1 - d)
}

// --- the shape of the route ------------------------------------------------

{
  check('there are five places', ZONES.length === 5, `${ZONES.length}`)
  check('each one lasts 500 m', ZONE_LENGTH === 500, `${ZONE_LENGTH}`)
  check('the crossfade is a short lead-in', ZONE_BLEND > 0 && ZONE_BLEND < ZONE_LENGTH)
  check('the names are all different', new Set(ZONES.map((z) => z.name)).size === ZONES.length)
  check(
    'and every place has its own kind of scenery',
    new Set(ZONES.map((z) => z.prop)).size === ZONES.length,
    ZONES.map((z) => z.prop).join(', '),
  )
  // The road's pre-zone numbers. If these move, the opening place is not the
  // tunnel the game shipped with.
  check(
    'the first zone is the road as it was before zones existed',
    ZONES[0].wallHue === 0.56 &&
      ZONES[0].wallSat === 0.45 &&
      ZONES[0].deckHue === 0.58 &&
      ZONES[0].deckSat === 0.45 &&
      ZONES[0].kerbHue === 0.56 &&
      ZONES[0].kerbSat === 0.45,
    `${ZONES[0].wallHue}/${ZONES[0].wallSat} wall, ${ZONES[0].deckHue}/${ZONES[0].deckSat} deck`,
  )
}

// --- which place a distance is in -----------------------------------------

{
  check('zero is the first zone', zoneIndexAt(0) === 0)
  check('just before the first change is still the first', zoneIndexAt(499.999) === 0)
  check('five hundred is the second', zoneIndexAt(500) === 1, `${zoneIndexAt(500)}`)
  check('and just before a thousand is still the second', zoneIndexAt(999.999) === 1)
  check('a thousand is the third', zoneIndexAt(1000) === 2)
  check('two thousand is the last', zoneIndexAt(2000) === 4)
  // The loop. After the fifth place the tunnel returns to the first, rather
  // than running out of scenery or inventing a sixth name nobody chose.
  check('two and a half thousand wraps to the first', zoneIndexAt(2500) === 0, `${zoneIndexAt(2500)}`)
  check('and the next lap keeps going', zoneIndexAt(3000) === 1, `${zoneIndexAt(3000)}`)
  check('a negative distance is clamped to the start', zoneIndexAt(-40) === 0)
}

// --- the crossfade ---------------------------------------------------------

{
  check('a fresh run is not blending', zoneTransitionAt(0) === 0)
  check('nor is most of a zone', zoneTransitionAt(400) === 0)
  check('the blend starts at the lead-in', zoneTransitionAt(ZONE_LENGTH - ZONE_BLEND) === 0)
  check(
    'halfway through is halfway',
    near(zoneTransitionAt(ZONE_LENGTH - ZONE_BLEND / 2), 0.5),
    `${zoneTransitionAt(ZONE_LENGTH - ZONE_BLEND / 2)}`,
  )
  check(
    'just before the boundary is nearly complete',
    zoneTransitionAt(ZONE_LENGTH - 0.001) > 0.999,
    `${zoneTransitionAt(ZONE_LENGTH - 0.001)}`,
  )
  // The boundary itself is the new zone, at the start of its own blend. A
  // value of 1 here would blend the new place back into itself and stall.
  check('the boundary resets the blend', zoneTransitionAt(ZONE_LENGTH) === 0)
  check('every later boundary does the same', zoneTransitionAt(2 * ZONE_LENGTH) === 0)
  check('including the lap', zoneTransitionAt(5 * ZONE_LENGTH) === 0)
  check('and the blend works on the lap too', near(zoneTransitionAt(5 * ZONE_LENGTH - ZONE_BLEND / 2), 0.5))
}

// --- the luminance table ---------------------------------------------------

{
  const wallLumas = ZONES.map((z) => luma(zoneWall(z)))
  const deckLumas = ZONES.map((z) => luma(zoneDeck(z)))
  const kerbLumas = ZONES.map((z) => luma(zoneKerb(z)))
  const propLumas = ZONES.map((z) => luma(zoneProp(z)))
  check(
    'every wall is the wall luminance, hue notwithstanding',
    wallLumas.every((l) => near(l, WALL_LUMA, 1e-9)),
    wallLumas.map((l) => l.toFixed(4)).join(' '),
  )
  check(
    'every deck is the deck luminance',
    deckLumas.every((l) => near(l, DECK_LUMA, 1e-9)),
    deckLumas.map((l) => l.toFixed(4)).join(' '),
  )
  check(
    'every kerb is the kerb luminance',
    kerbLumas.every((l) => near(l, KERB_LUMA, 1e-9)),
    kerbLumas.map((l) => l.toFixed(4)).join(' '),
  )
  check(
    'every scenery surface is the scenery luminance',
    propLumas.every((l) => near(l, PROP_LUMA, 1e-9)),
    propLumas.map((l) => l.toFixed(4)).join(' '),
  )
  check('the hazard is the hazard luminance', near(luma(HAZARD_COLOUR), HAZARD_LUMA, 1e-9))
  check('the marking is the marking luminance', near(luma(MARK_COLOUR), MARK_LUMA, 1e-9))
  // The control: `colourAt` is not simply returning the target. If it were,
  // the checks above could not distinguish a correct call from a lucky one.
  const control = colourAt(0.56, 0.45, 0.5)
  check(
    'a different target really does produce a different luminance',
    !near(luma(control), WALL_LUMA, 1e-3),
    `${luma(control).toFixed(3)} against the wall's ${WALL_LUMA}`,
  )
}

// --- the road has to stay a road ------------------------------------------

{
  const closestWall = Math.max(...ZONES.map((z) => luma(zoneWall(z))))
  const closestDeck = Math.min(...ZONES.map((z) => luma(zoneDeck(z))))
  const closestKerb = Math.max(...ZONES.map((z) => luma(zoneKerb(z))))
  const closestProp = Math.max(...ZONES.map((z) => luma(zoneProp(z))))
  const hazard = luma(HAZARD_COLOUR)
  const mark = luma(MARK_COLOUR)
  check(
    'the deck stays above the wall it sits in',
    closestDeck > closestWall,
    `deck ${closestDeck.toFixed(2)} against wall ${closestWall.toFixed(2)}`,
  )
  check(
    'the kerb stays below the deck, so it is a lip and not another lane',
    closestKerb < closestDeck,
    `kerb ${closestKerb.toFixed(2)} against deck ${closestDeck.toFixed(2)}`,
  )
  check(
    'the lane markings stay brighter than the deck',
    mark > closestDeck,
    `mark ${mark.toFixed(2)} against deck ${closestDeck.toFixed(2)}`,
  )
  check(
    'and brighter than every piece of scenery',
    mark > closestProp,
    `mark ${mark.toFixed(2)} against scenery ${closestProp.toFixed(2)}`,
  )
  // The hazard is the thing a zone must never approach: a wall or a prop that
  // outshines it would make the danger the least visible thing on the road.
  check(
    'the hazard stays above every wall, deck and prop',
    hazard > Math.max(closestWall, closestDeck, closestProp),
    `hazard ${hazard.toFixed(2)} against ${Math.max(closestWall, closestDeck, closestProp).toFixed(2)}`,
  )
}

// --- a zone may not repaint the signals -----------------------------------

{
  const zoneColours = ZONES.flatMap((z) => [zoneWall(z), zoneDeck(z), zoneKerb(z), zoneProp(z)])
  const same = (a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) =>
    near(a.r, b.r) && near(a.g, b.g) && near(a.b, b.b)
  check(
    'no zone surface is painted in the hazard colour',
    zoneColours.every((c) => !same(c, HAZARD_COLOUR)),
    `${zoneColours.length} surfaces`,
  )
  check(
    'nor in the marking colour',
    zoneColours.every((c) => !same(c, MARK_COLOUR)),
  )
  check(
    'the hazard is the one warm red every zone keeps',
    HAZARD_COLOUR.r > HAZARD_COLOUR.g * 1.6 && HAZARD_COLOUR.r > HAZARD_COLOUR.b * 1.6,
    `rgb ${HAZARD_COLOUR.r.toFixed(2)}/${HAZARD_COLOUR.g.toFixed(2)}/${HAZARD_COLOUR.b.toFixed(2)}`,
  )
}

// --- the places have to look different ------------------------------------

{
  let worst = { a: '', b: '', gap: Infinity }
  for (let i = 0; i < ZONES.length; i++) {
    for (let j = i + 1; j < ZONES.length; j++) {
      const gap = hueGap(ZONES[i].wallHue, ZONES[j].wallHue)
      if (gap < worst.gap) worst = { a: ZONES[i].name, b: ZONES[j].name, gap }
    }
  }
  // 0.08 turns is 28.8 degrees. Below that two walls read as the same paint
  // once the fog is on them, and the progress map is doing all the telling.
  check(
    'every pair of walls is a different colour',
    worst.gap >= 0.08,
    `closest: ${worst.a} / ${worst.b} at ${(worst.gap * 360).toFixed(0)} degrees`,
  )
  check(
    'the map swatches are distinct',
    new Set(ZONES.map((z) => z.map)).size === ZONES.length,
    ZONES.map((z) => z.map).join(' '),
  )
  check(
    'and each is a plain six-digit hex colour',
    ZONES.every((z) => /^#[0-9a-f]{6}$/i.test(z.map)),
  )
}

// --- every colour stays inside the gamut ----------------------------------

{
  const colours = ZONES.flatMap((z) => [zoneWall(z), zoneDeck(z), zoneKerb(z), zoneProp(z)])
  colours.push(HAZARD_COLOUR, MARK_COLOUR)
  check(
    'no channel is clipped, so the luminance table survives the renderer',
    colours.every((c) => c.r >= 0 && c.r <= 1 && c.g >= 0 && c.g <= 1 && c.b >= 0 && c.b <= 1),
    `${colours.length} colours`,
  )
}

console.log(ok ? '\nALL DECK RUNNER ZONE CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
