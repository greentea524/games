// Minigolf's course colours, held to rules (#197).
//
//   npx tsx minigolf/terrain_test.ts
//
// Each rule is measured against the Parkland as it shipped, which nobody has
// complained of, so "far enough apart" means "as far apart as the course that
// works" — a fraction of it — rather than a number chosen on the day. And each
// rule has a control: the first draft that failed it, or the obvious mistake.
import { CUP, TERRAINS, restingColours, type Terrain } from './terrain'
import { contrast, distance, rgb } from '../shared/colour'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const P = TERRAINS.parkland
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0')
const nearest = (c: number, against: number[]) => Math.min(...against.map((a) => distance(c, a)))

// --- the Parkland is the course as it shipped ------------------------------

check(
  'the Parkland keeps its ball, rails, flag and aim',
  P.ball === 0xf7f7f2 && P.rail === 0xc9d6cd && P.flag === 0xe4573d && P.aim === 0xffd166 && P.aimStrong === 0xef476f && P.aimPreview === 0xfff4cc,
)
check(
  'and its turf',
  rgb(P.turf.light) === 0x44a862 && rgb(P.turf.dark) === 0x328e52 && rgb(P.turf.slopeLight) === 0x369458 && rgb(P.turf.slopeDark) === 0x287c49 && P.turf.collar === 0x4db56c,
)
check(
  'and its sky, land and weather',
  P.horizon === 0xcfe7dc && P.sun.glow === '255, 247, 210' && P.sun.fade === '255, 245, 200' && P.land.join() === [0x2a663f, 0x3f844e, 0x529758, 0x68a671].join() && P.pond === 'water' && !P.snowfall && Object.keys(P.grounds).length === 0,
)

// --- the references -------------------------------------------------------

const BALL = nearest(P.ball, restingColours(P))
const RAIL = nearest(P.rail, restingColours(P))
const AIM = nearest(P.aim, restingColours(P))
const PREVIEW = nearest(P.aimPreview, restingColours(P))
const CUP_CONTRAST = Math.min(contrast(CUP, rgb(P.turf.light)), contrast(CUP, rgb(P.turf.dark)))
console.log(
  `  (the Parkland's nearest: ball ${BALL.toFixed(1)}, rails ${RAIL.toFixed(1)}, aim ${AIM.toFixed(1)}, ` +
    `preview ${PREVIEW.toFixed(1)}; the cup at ${CUP_CONTRAST.toFixed(2)}:1)`,
)

/** The rules, for one course. Returns the failures. */
function rules(t: Terrain): string[] {
  const rest = restingColours(t)
  const out: string[] = []
  const ball = nearest(t.ball, rest)
  if (ball < 0.6 * BALL) out.push(`ball ${hex(t.ball)} ${ball.toFixed(1)} from a ground it can stop on`)
  const rail = nearest(t.rail, rest)
  if (rail < 0.6 * RAIL) out.push(`rails ${hex(t.rail)} ${rail.toFixed(1)} from a ground`)
  const aim = Math.min(nearest(t.aim, rest), nearest(t.aimStrong, rest))
  if (aim < 0.6 * AIM) out.push(`aim ${aim.toFixed(1)} from a ground`)
  const preview = nearest(t.aimPreview, rest)
  if (preview < 0.6 * PREVIEW) out.push(`aim preview ${hex(t.aimPreview)} ${preview.toFixed(1)} from a ground`)
  // A ground must read as itself and not as the turf's other stripe: several
  // times further from the turf than the two stripes are from each other.
  const step = distance(rgb(t.turf.light), rgb(t.turf.dark))
  const turf = [rgb(t.turf.light), rgb(t.turf.dark)]
  const grounds = Object.entries(t.grounds) as [string, number][]
  for (const [g, c] of grounds) {
    const d = nearest(c, turf)
    if (d < 2.5 * step) out.push(`${g} ${hex(c)} ${d.toFixed(1)} from the turf, against a stripe step of ${step.toFixed(1)}`)
  }
  for (let i = 0; i < grounds.length; i++) {
    for (let j = i + 1; j < grounds.length; j++) {
      const d = distance(grounds[i][1], grounds[j][1])
      if (d < 2.5 * step) out.push(`${grounds[i][0]} and ${grounds[j][0]} ${d.toFixed(1)} apart`)
    }
  }
  const cup = Math.min(contrast(CUP, rgb(t.turf.light)), contrast(CUP, rgb(t.turf.dark)))
  if (cup < 0.85 * CUP_CONTRAST) out.push(`the cup at ${cup.toFixed(2)}:1 on the turf`)
  return out
}

for (const t of Object.values(TERRAINS)) {
  const failures = rules(t)
  const rest = restingColours(t)
  check(
    `${t.name}: the ball, rails, aim and cup stand out, and its grounds apart`,
    failures.length === 0,
    failures[0] ?? `ball ${nearest(t.ball, rest).toFixed(1)}, rails ${nearest(t.rail, rest).toFixed(1)}, preview ${nearest(t.aimPreview, rest).toFixed(1)}`,
  )
}

// --- the controls: what the rules caught ----------------------------------

const A = TERRAINS.alpine
const D = TERRAINS.desert
const controls: [string, Terrain][] = [
  ['a white ball in the snow', { ...A, ball: 0xf7f7f2 }],
  ['grey-brown timber rails on frosted turf (the first draft)', { ...A, rail: 0x6e5a48 }],
  ['pale glacier ice beside the turf (the first draft)', { ...A, grounds: { ...A.grounds, ice: 0x4f9fd6 } }],
  ["the Parkland's cream aim preview over snow", { ...A, aimPreview: 0xfff4cc }],
  ['a yellow aim over sand (the first draft)', { ...D, aim: 0xffd166 }],
  ['rails the colour of the sand', { ...D, rail: 0xdcaa6a }],
  ['pale sand under a white ball', { ...D, grounds: { sand: 0xe6c08a } }],
  ['the first olive turf beside the sand', { ...D, turf: { ...D.turf, light: [134, 156, 74], dark: [114, 136, 62] } }],
  ['turf too dark for the cup to show', { ...D, turf: { ...D.turf, light: [96, 138, 64], dark: [76, 118, 52] } }],
  ['snow the colour of ice', { ...A, grounds: { ...A.grounds, snow: A.grounds.ice! } }],
]
for (const [what, t] of controls) {
  check(`and ${what} is caught`, rules(t).length > 0, rules(t)[0])
}

// --- what each course is ----------------------------------------------------

check('snow falls on the Alpine course and nowhere else', A.snowfall && !P.snowfall && !D.snowfall)
check('the Alpine pond is frozen, and the Desert has none', A.pond === 'ice' && D.pond === null)
check('every course has a ground for each it lays', 'ice' in A.grounds && 'snow' in A.grounds && 'sand' in D.grounds)
check('three courses, three rails', new Set(Object.values(TERRAINS).map((t) => t.railKind)).size === 3)

console.log(ok ? '\nALL MINIGOLF TERRAIN CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
