/**
 * Potion Sort's 100-level wave-paced campaign, in five chapters (#189, #196,
 * #199).
 *
 * Each flask string is written bottom-to-top using the single-letter color
 * legend below, with `''` denoting an empty helper flask. Most levels provide
 * two empty helper flasks; Hard milestones tighten to a single empty flask
 * while remaining 100% solver-verified solvable.
 *
 * Levels 1–15 were written by hand and are kept exactly as they shipped, so a
 * player's progress through them carries over (`savedCampaignLength`). Levels
 * 16–100 are written by `scripts/generate_levels.ts`, which finds each board
 * to a plan of chapter, tier, colors and empty flasks, and checks it with the
 * same solver and difficulty score that `puzzle_test.ts` holds it to.
 */
import type { Difficulty, Flask, PotionColor } from './puzzle'

export const COLOR_LEGEND: Readonly<Record<string, PotionColor>> = {
  R: 'crimson',
  B: 'azure',
  Y: 'amber',
  G: 'emerald',
  V: 'violet',
  O: 'coral',
  T: 'teal',
  P: 'rose',
  I: 'indigo',
}

/**
 * Every level is solved by `solvePuzzle` within this many states from its
 * start. The hint runs that solver on the main thread, so a level that needs
 * far more would freeze the frame it is asked on.
 */
export const SOLVE_BUDGET = 3000

export interface Chapter {
  readonly name: string
  /** Index of the chapter's first level. */
  readonly start: number
  readonly count: number
}

export const CHAPTERS: readonly Chapter[] = [
  { name: 'Apprentice Bench', start: 0, count: 15 },
  { name: "Alchemist's Shelf", start: 15, count: 20 },
  { name: 'Grand Distillery', start: 35, count: 25 },
  { name: 'Master Apothecary', start: 60, count: 25 },
  { name: "Philosopher's Vault", start: 85, count: 15 },
]

/** Index into `CHAPTERS` of the chapter holding level `index`. */
export function chapterOf(index: number): number {
  for (let i = CHAPTERS.length - 1; i >= 0; i--) {
    if (index >= CHAPTERS[i].start) return i
  }
  return 0
}

export interface Level {
  readonly name: string
  readonly colors: number
  readonly difficulty: Difficulty
  readonly chapter: number
  readonly flasks: readonly Flask[]
}

interface RawLevel {
  readonly name: string
  readonly colors: number
  readonly difficulty: Difficulty
  readonly spec: readonly string[]
}

function parseFlasks(spec: readonly string[]): readonly Flask[] {
  return spec.map((layers) =>
    layers.split('').map((ch) => {
      const color = COLOR_LEGEND[ch]
      if (!color) throw new Error(`Unknown potion color code "${ch}"`)
      return color
    }),
  )
}

const RAW_LEVELS: readonly RawLevel[] = [
  {
    name: 'Primer',
    colors: 3,
    difficulty: 'easy',
    spec: ['RRBY', 'BBYR', 'YYRB', '', ''],
  },
  {
    name: 'Tincture',
    colors: 3,
    difficulty: 'easy',
    spec: ['RYBR', 'BYRY', 'RBYB', '', ''],
  },
  {
    name: 'Decant',
    colors: 4,
    difficulty: 'easy',
    spec: ['RRBG', 'YYBR', 'BBGY', 'GGRY', '', ''],
  },
  {
    name: 'Distill',
    colors: 5,
    difficulty: 'medium',
    spec: ['RBVG', 'BYGR', 'YVRB', 'GVBY', 'VRGY', '', ''],
  },
  {
    name: 'Elixir',
    colors: 5,
    difficulty: 'medium',
    spec: ['VYRG', 'BGYV', 'RBYG', 'GVBR', 'YVRB', '', ''],
  },
  {
    name: 'Infusion',
    colors: 5,
    difficulty: 'hard',
    spec: ['YGBY', 'GVVG', 'YYGR', 'RVRB', 'VBRB', ''],
  },
  {
    name: 'Draught',
    colors: 5,
    difficulty: 'easy',
    spec: ['RRBG', 'YYVR', 'BBGY', 'GGVB', 'VVRY', '', ''],
  },
  {
    name: 'Vial',
    colors: 6,
    difficulty: 'medium',
    spec: ['RBYO', 'GYVR', 'OBVG', 'VORY', 'BGVO', 'RYGB', '', ''],
  },
  {
    name: 'Alembic',
    colors: 6,
    difficulty: 'hard',
    spec: ['VVBG', 'GYYO', 'RYRY', 'OGBV', 'OBGB', 'RORV', ''],
  },
  {
    name: 'Crucible',
    colors: 6,
    difficulty: 'easy',
    spec: ['RRBB', 'YYGG', 'VVOO', 'BBRY', 'GGVY', 'OORV', '', ''],
  },
  {
    name: 'Tonic',
    colors: 6,
    difficulty: 'medium',
    spec: ['OBGY', 'VRBO', 'YGVR', 'ROYB', 'GVOR', 'BYVG', '', ''],
  },
  {
    name: 'Catalyst',
    colors: 7,
    difficulty: 'hard',
    spec: ['TROB', 'YRYB', 'OVBY', 'OGRY', 'RTGT', 'GGTO', 'VBVV', ''],
  },
  {
    name: 'Solvent',
    colors: 7,
    difficulty: 'medium',
    spec: ['GYRB', 'VBYG', 'OGVY', 'TVOG', 'RTOV', 'BRTO', 'YBRT', '', ''],
  },
  {
    name: 'Alkahest',
    colors: 8,
    difficulty: 'medium',
    spec: ['RRBT', 'YYGP', 'BBVR', 'GGTO', 'VVRY', 'OOBG', 'TTPO', 'PPVY', '', ''],
  },
  {
    name: 'Philosopher',
    colors: 8,
    difficulty: 'hard',
    spec: ['OPTP', 'RVYG', 'YGPV', 'ORYG', 'BTRV', 'OTPB', 'OBGY', 'RBVT', '', ''],
  },
  // BEGIN GENERATED LEVELS — npx tsx potion-sort/scripts/generate_levels.ts
  // Alchemist's Shelf, L16–35
  { name: 'Salve', colors: 6, difficulty: 'easy',
    spec: ['RROO', 'VVYY', 'OOGG', 'BBGG', 'RRYY', 'VVBB', '', ''] },
  { name: 'Balm', colors: 7, difficulty: 'medium',
    spec: ['YYRR', 'VVRR', 'GYYO', 'BGVO', 'OTTB', 'BVTT', 'OGGB', '', ''] },
  { name: 'Cordial', colors: 7, difficulty: 'medium',
    spec: ['OBOB', 'VOVV', 'VTYY', 'BGTR', 'RBGT', 'TGGO', 'YYRR', '', ''] },
  { name: 'Philter', colors: 7, difficulty: 'hard',
    spec: ['TOYR', 'BYVV', 'TOYR', 'VYOG', 'ORGG', 'VBRB', 'BTGT', ''] },
  { name: 'Ampoule', colors: 6, difficulty: 'easy',
    spec: ['GGVV', 'YYVV', 'BBOO', 'YYGG', 'RROO', 'BBRR', '', ''] },
  { name: 'Flagon', colors: 7, difficulty: 'medium',
    spec: ['YBBB', 'VVOO', 'TGGR', 'YOYT', 'YBRR', 'GGOR', 'TTVV', '', ''] },
  { name: 'Retort', colors: 7, difficulty: 'hard',
    spec: ['YVBB', 'RYRV', 'GVOG', 'VTBO', 'TBOY', 'TROY', 'RGTG', '', ''] },
  { name: 'Pestle', colors: 7, difficulty: 'easy',
    spec: ['OOVV', 'BBBR', 'ROOG', 'GRRT', 'TTTY', 'YVVB', 'YYGG', '', ''] },
  { name: 'Mortar', colors: 7, difficulty: 'medium',
    spec: ['GGVG', 'GOOO', 'BBYB', 'TBTT', 'TRVV', 'VYYY', 'ORRR', '', ''] },
  { name: 'Phial', colors: 8, difficulty: 'hard',
    spec: ['BVPT', 'VOBT', 'YVRB', 'PGGG', 'TGOR', 'VOYP', 'PORT', 'YYBR', '', ''] },
  { name: 'Essence', colors: 7, difficulty: 'easy',
    spec: ['TTGG', 'BBVV', 'GGVV', 'YYRR', 'OORR', 'BBYY', 'OOTT', '', ''] },
  { name: 'Extract', colors: 8, difficulty: 'medium',
    spec: ['BRRB', 'YYYB', 'PPOB', 'GVGG', 'TTPP', 'OOGR', 'ROTT', 'VYVV', '', ''] },
  { name: 'Syrup', colors: 8, difficulty: 'medium',
    spec: ['OOTP', 'GVVV', 'RYYY', 'BPTY', 'BOOP', 'BBRG', 'VGGT', 'TPRR', '', ''] },
  { name: 'Brew', colors: 7, difficulty: 'hard',
    spec: ['BGBG', 'GBTR', 'TTVR', 'ORYV', 'YGBV', 'OTOO', 'VYYR', ''] },
  { name: 'Nostrum', colors: 7, difficulty: 'easy',
    spec: ['OYYO', 'OOVV', 'YYGG', 'BBVV', 'GGBB', 'RRTT', 'RRTT', '', ''] },
  { name: 'Remedy', colors: 8, difficulty: 'medium',
    spec: ['OOTT', 'RROO', 'PPRG', 'PPBB', 'YYVV', 'TTRG', 'GBBY', 'YGVV', '', ''] },
  { name: 'Poultice', colors: 8, difficulty: 'hard',
    spec: ['VOBT', 'OGYR', 'VOGT', 'PTBB', 'OBYR', 'PVYR', 'PTGR', 'PGYV', '', ''] },
  { name: 'Lotion', colors: 7, difficulty: 'easy',
    spec: ['VVGG', 'BYYY', 'YTTT', 'TOOB', 'BBRR', 'GGVV', 'OORR', '', ''] },
  { name: 'Ointment', colors: 8, difficulty: 'medium',
    spec: ['TRGG', 'OYYV', 'VTTO', 'ORPY', 'BBOT', 'VPVY', 'GBBP', 'PRRG', '', ''] },
  { name: 'Decoction', colors: 8, difficulty: 'hard',
    spec: ['BRPT', 'GTVR', 'OPGT', 'ROYP', 'VGOB', 'BVRG', 'VYYO', 'YPBT', ''] },
  // Grand Distillery, L36–60
  { name: 'Condenser', colors: 8, difficulty: 'easy',
    spec: ['GGRR', 'VVYY', 'BBPP', 'OOBB', 'TTOO', 'RRVV', 'PPTT', 'YYGG', '', ''] },
  { name: 'Coil', colors: 8, difficulty: 'medium',
    spec: ['VOYY', 'TYOP', 'TTGG', 'YVVV', 'RPRB', 'BBPR', 'GGRB', 'OOPT', '', ''] },
  { name: 'Spirit', colors: 8, difficulty: 'medium',
    spec: ['YYVY', 'YPPO', 'VVPB', 'ORRO', 'RROV', 'GGTT', 'BGBB', 'PTTG', '', ''] },
  { name: 'Ferment', colors: 8, difficulty: 'hard',
    spec: ['YPBT', 'PGYO', 'RGYP', 'RVGT', 'OVRO', 'YTBO', 'VBVP', 'RTGB', '', ''] },
  { name: 'Cask', colors: 9, difficulty: 'easy',
    spec: ['VVYY', 'GGRR', 'IIYY', 'OOVV', 'TTPP', 'BBII', 'TTGG', 'PPOO', 'BBRR', '', ''] },
  { name: 'Mash', colors: 8, difficulty: 'medium',
    spec: ['BPPP', 'GTTP', 'RRVV', 'RRBY', 'YYTT', 'BVVO', 'OGGB', 'OOYG', '', ''] },
  { name: 'Wort', colors: 8, difficulty: 'hard',
    spec: ['VBVY', 'BBBV', 'VTYT', 'OYRP', 'PPOR', 'TGGO', 'GRTG', 'ROYP', ''] },
  { name: 'Reflux', colors: 8, difficulty: 'easy',
    spec: ['YYGG', 'BBGG', 'OOBB', 'VVRR', 'YYOO', 'PPTT', 'PPTT', 'RRVV', '', ''] },
  { name: 'Steam', colors: 9, difficulty: 'medium',
    spec: ['OOBB', 'VVPP', 'BBTI', 'RVVP', 'YPII', 'RRYY', 'GGOO', 'IRTT', 'TYGG', '', ''] },
  { name: 'Ember', colors: 8, difficulty: 'medium',
    spec: ['PPOB', 'BOYY', 'YYVV', 'RPPG', 'GTTG', 'GORR', 'BBRO', 'TTVV', '', ''] },
  { name: 'Furnace', colors: 9, difficulty: 'hard',
    spec: ['PGTR', 'YRVG', 'RVBP', 'YYTO', 'IBIT', 'BGVI', 'IPTY', 'VOPG', 'BORO', '', ''] },
  { name: 'Bellows', colors: 8, difficulty: 'easy',
    spec: ['GGYY', 'OOTT', 'PPBB', 'TTVV', 'VVOO', 'PPGG', 'YYRR', 'BBRR', '', ''] },
  { name: 'Athanor', colors: 9, difficulty: 'medium',
    spec: ['PPPT', 'TTTR', 'IGGR', 'RYYI', 'BBIB', 'BYRP', 'IVVG', 'GOOO', 'OYVV', '', ''] },
  { name: 'Kiln', colors: 8, difficulty: 'hard',
    spec: ['OGBV', 'PVPP', 'TGGO', 'PTTR', 'RYRY', 'YYRV', 'OVTB', 'GOBB', ''] },
  { name: 'Flux', colors: 9, difficulty: 'easy',
    spec: ['BBRR', 'GGYY', 'YYTT', 'TTOO', 'IIVV', 'IIVV', 'GGBB', 'PPRR', 'PPOO', '', ''] },
  { name: 'Cinder', colors: 9, difficulty: 'medium',
    spec: ['OOGY', 'PPII', 'RRTT', 'YYOG', 'TGVO', 'BRVI', 'IPPR', 'VBYT', 'VGBB', '', ''] },
  { name: 'Smoke', colors: 8, difficulty: 'medium',
    spec: ['RVVY', 'PPBB', 'OGVV', 'GGOT', 'OOPY', 'PYYG', 'RRRB', 'BTTT', '', ''] },
  { name: 'Filtrate', colors: 9, difficulty: 'hard',
    spec: ['YPGB', 'OVGG', 'ORPV', 'PYRG', 'OYPT', 'RIBT', 'ITIO', 'TVBI', 'RBYV', '', ''] },
  { name: 'Residue', colors: 8, difficulty: 'easy',
    spec: ['VVYY', 'VVPP', 'BBYY', 'TTOO', 'GGPP', 'OOGG', 'RRBB', 'RRTT', '', ''] },
  { name: 'Sediment', colors: 9, difficulty: 'medium',
    spec: ['RTTB', 'BIIP', 'PPGB', 'VTTY', 'OOOB', 'GPYY', 'VVOV', 'RGGI', 'IYRR', '', ''] },
  { name: 'Siphon', colors: 8, difficulty: 'hard',
    spec: ['YORT', 'GYGB', 'TRBY', 'PRPV', 'BVGV', 'YTBO', 'OGVT', 'PROP', ''] },
  { name: 'Funnel', colors: 9, difficulty: 'easy',
    spec: ['YYPP', 'GGRR', 'VVII', 'OOVV', 'TTPP', 'IIBB', 'TTGG', 'YYOO', 'BBRR', '', ''] },
  { name: 'Beaker', colors: 9, difficulty: 'medium',
    spec: ['IIRY', 'YGTT', 'YYOT', 'BBBG', 'PPVV', 'GRPG', 'OOBV', 'VRRP', 'OIIT', '', ''] },
  { name: 'Carboy', colors: 9, difficulty: 'medium',
    spec: ['YIIG', 'GGBB', 'GIIT', 'TPPP', 'YYYO', 'VBBP', 'OOOR', 'TVVV', 'RRRT', '', ''] },
  { name: 'Cucurbit', colors: 9, difficulty: 'hard',
    spec: ['TRPB', 'VYRB', 'OVTV', 'PIBP', 'IOIT', 'GRYT', 'RPIO', 'YGGY', 'BOVG', ''] },
  // Master Apothecary, L61–85
  { name: 'Panacea', colors: 8, difficulty: 'easy',
    spec: ['PPRR', 'OOYY', 'PPTT', 'TTVV', 'VVYY', 'BBGG', 'GGOO', 'RRBB', '', ''] },
  { name: 'Antidote', colors: 9, difficulty: 'medium',
    spec: ['PYYB', 'IIRR', 'YPPO', 'BVTT', 'PORG', 'GOOR', 'VBBV', 'VYII', 'GGTT', '', ''] },
  { name: 'Theriac', colors: 8, difficulty: 'hard',
    spec: ['GOTP', 'TGBR', 'PVTR', 'RYYB', 'ROVY', 'GVPT', 'VOPB', 'GBYO', '', ''] },
  { name: 'Physic', colors: 9, difficulty: 'easy',
    spec: ['IIGG', 'VVBB', 'TTPP', 'BBPP', 'OORR', 'YYVV', 'TTII', 'RROO', 'YYGG', '', ''] },
  { name: 'Simple', colors: 9, difficulty: 'medium',
    spec: ['RVOO', 'TTPP', 'RRYY', 'GGGB', 'VIOO', 'IIIB', 'GVVY', 'TTYB', 'BPPR', '', ''] },
  { name: 'Herbal', colors: 9, difficulty: 'hard',
    spec: ['ROBT', 'RYOY', 'YIOG', 'PBYB', 'VITV', 'VIGR', 'PBOI', 'PPGV', 'TTRG', '', ''] },
  { name: 'Compound', colors: 9, difficulty: 'easy',
    spec: ['GGVV', 'YYII', 'BBRR', 'GGII', 'TTYY', 'OOTT', 'PPOO', 'BBRR', 'PPVV', '', ''] },
  { name: 'Dram', colors: 9, difficulty: 'medium',
    spec: ['PBBR', 'OVII', 'GROV', 'VRRY', 'YYYO', 'OGGG', 'PPPT', 'TBBI', 'IVTT', '', ''] },
  { name: 'Scruple', colors: 8, difficulty: 'hard',
    spec: ['TBGR', 'OBVO', 'VGTV', 'RGPT', 'YROY', 'BPYO', 'YVBR', 'PTGP', ''] },
  { name: 'Grain', colors: 9, difficulty: 'easy',
    spec: ['RRII', 'GGYY', 'VVGG', 'OOPP', 'OOBB', 'BBTT', 'PPRR', 'IIVV', 'TTYY', '', ''] },
  { name: 'Measure', colors: 9, difficulty: 'medium',
    spec: ['PGYY', 'BVVI', 'GGTT', 'VVIG', 'OPBB', 'IIBR', 'RROO', 'PPRY', 'YOTT', '', ''] },
  { name: 'Electuary', colors: 9, difficulty: 'hard',
    spec: ['PIOV', 'POPR', 'RTGT', 'IORI', 'YOYG', 'TYVT', 'VIGR', 'VYBB', 'BBPG', '', ''] },
  { name: 'Lozenge', colors: 9, difficulty: 'easy',
    spec: ['GGPP', 'PPVV', 'VVGG', 'IITT', 'RRYY', 'BBOO', 'IITT', 'OORR', 'YYBB', '', ''] },
  { name: 'Pastille', colors: 9, difficulty: 'medium',
    spec: ['PTTT', 'POOO', 'GGPP', 'IIIB', 'BBYY', 'OVIV', 'GYTV', 'VYBR', 'RGRR', '', ''] },
  { name: 'Cachet', colors: 9, difficulty: 'medium',
    spec: ['PPPG', 'VORR', 'GGOO', 'IIYY', 'BBBT', 'TIIR', 'RGPT', 'TYOV', 'VVYB', '', ''] },
  { name: 'Bolus', colors: 9, difficulty: 'hard',
    spec: ['BRGV', 'VITP', 'PRPY', 'POYV', 'RBOG', 'GOIY', 'TTYT', 'BBRV', 'IIOG', ''] },
  { name: 'Tablet', colors: 9, difficulty: 'easy',
    spec: ['TTII', 'YYGG', 'RRGG', 'OOBB', 'BBVV', 'OORR', 'VVTT', 'IIPP', 'PPYY', '', ''] },
  { name: 'Capsule', colors: 9, difficulty: 'medium',
    spec: ['OYBB', 'GPYO', 'GGOI', 'TTVV', 'PYBY', 'VVTT', 'BOIP', 'IIRR', 'PGRR', '', ''] },
  { name: 'Gargle', colors: 9, difficulty: 'hard',
    spec: ['OVVG', 'IRRB', 'YGTB', 'BPOY', 'YTOP', 'BIGT', 'TVPY', 'ORPV', 'IGRI', '', ''] },
  { name: 'Drops', colors: 9, difficulty: 'easy',
    spec: ['RRBB', 'IIPP', 'TTYY', 'RRBB', 'VVTT', 'PPGG', 'YYOO', 'GGII', 'VVOO', '', ''] },
  { name: 'Linctus', colors: 9, difficulty: 'medium',
    spec: ['OVBB', 'TOGG', 'PPVV', 'IITI', 'RRBB', 'TPOY', 'YPIO', 'VGGR', 'RYYT', '', ''] },
  { name: 'Liniment', colors: 8, difficulty: 'hard',
    spec: ['POGO', 'RTBV', 'BTBT', 'PVRP', 'OVOY', 'GVGY', 'RBRP', 'TGYY', ''] },
  { name: 'Plaster', colors: 9, difficulty: 'easy',
    spec: ['VVBB', 'OOII', 'YYBB', 'TTRR', 'PPOO', 'VVGG', 'YYII', 'RRPP', 'GGTT', '', ''] },
  { name: 'Cerate', colors: 9, difficulty: 'medium',
    spec: ['YYTT', 'PIIP', 'GOOG', 'BBVB', 'RRRO', 'BRVV', 'OPPI', 'YYIT', 'TGGV', '', ''] },
  { name: 'Mithridate', colors: 9, difficulty: 'hard',
    spec: ['PGOI', 'TBRI', 'GIIO', 'RTTO', 'TYPV', 'GYVV', 'PVYY', 'PRRB', 'BOBG', ''] },
  // Philosopher's Vault, L86–100
  { name: 'Azoth', colors: 9, difficulty: 'easy',
    spec: ['IIOO', 'VVYY', 'RRBB', 'VVPP', 'YYPP', 'BBTT', 'GGOO', 'TTGG', 'IIRR', '', ''] },
  { name: 'Mercury', colors: 9, difficulty: 'medium',
    spec: ['YYBO', 'RRTT', 'TTOP', 'POVI', 'IVYY', 'IIOB', 'PPVG', 'GRVR', 'BBGG', '', ''] },
  { name: 'Sulfur', colors: 9, difficulty: 'hard',
    spec: ['TIRY', 'TPGI', 'YVBG', 'YPRG', 'OBBV', 'OTRB', 'RIPT', 'VIPV', 'OGOY', '', ''] },
  { name: 'Salt', colors: 9, difficulty: 'easy',
    spec: ['OORR', 'VVPP', 'GGPP', 'BBYY', 'RRBB', 'OOII', 'GGVV', 'YYTT', 'IITT', '', ''] },
  { name: 'Aether', colors: 9, difficulty: 'hard',
    spec: ['VPVY', 'OOTB', 'IIVY', 'PYTR', 'YGRB', 'TGGR', 'BIBI', 'RVOO', 'GPPT', ''] },
  { name: 'Luna', colors: 9, difficulty: 'easy',
    spec: ['RRBB', 'YYOO', 'PPVV', 'GGTT', 'BBII', 'VVRR', 'TTOO', 'YYII', 'PPGG', '', ''] },
  { name: 'Sol', colors: 9, difficulty: 'medium',
    spec: ['YYPP', 'GGPB', 'BRRT', 'RBBT', 'POOV', 'VVVT', 'ROTI', 'GGII', 'IOYY', '', ''] },
  { name: 'Nigredo', colors: 9, difficulty: 'hard',
    spec: ['IOIP', 'GVYT', 'RBYI', 'VYTG', 'RVPY', 'TGPR', 'BIPO', 'BGTV', 'ROOB', '', ''] },
  { name: 'Albedo', colors: 9, difficulty: 'easy',
    spec: ['TTBB', 'VVGG', 'PPYY', 'GGPP', 'OOII', 'YYRR', 'BBRR', 'OOII', 'TTVV', '', ''] },
  { name: 'Citrinitas', colors: 9, difficulty: 'hard',
    spec: ['OGPV', 'IRPO', 'GPBB', 'YORT', 'YYVY', 'IGGR', 'OBTT', 'BVVP', 'RIIT', ''] },
  { name: 'Rubedo', colors: 9, difficulty: 'easy',
    spec: ['PPRR', 'OOBB', 'IIGG', 'PPOO', 'IIVV', 'YYGG', 'RRYY', 'VVTT', 'BBTT', '', ''] },
  { name: 'Rebis', colors: 9, difficulty: 'medium',
    spec: ['OOBO', 'OTTP', 'PPRR', 'BVRR', 'IPII', 'GGBG', 'GIYY', 'YYTB', 'VVVT', '', ''] },
  { name: 'Ouroboros', colors: 9, difficulty: 'hard',
    spec: ['TYPI', 'IOBT', 'YRVB', 'VVGP', 'TRGI', 'BYOI', 'YOBR', 'RTPP', 'VGGO', '', ''] },
  { name: 'Lapis', colors: 9, difficulty: 'easy',
    spec: ['OOII', 'BBOO', 'RRGG', 'VVBB', 'PPTT', 'IIYY', 'PPVV', 'YYTT', 'GGRR', '', ''] },
  { name: 'Magnum Opus', colors: 9, difficulty: 'hard',
    spec: ['BIVI', 'IRRG', 'IGGB', 'ROYY', 'PTTO', 'PTPR', 'GVPV', 'OYBV', 'YOBT', ''] },
  // END GENERATED LEVELS
]

export const LEVELS: readonly Level[] = RAW_LEVELS.map((raw, index) => ({
  name: raw.name,
  colors: raw.colors,
  difficulty: raw.difficulty,
  chapter: chapterOf(index),
  flasks: parseFlasks(raw.spec),
}))

/**
 * Deterministic version fingerprint of the shipped campaign so saved progress
 * ignores stale records if levels are ever reordered or edited (#141, #151).
 */
export const LEVELS_KEY = RAW_LEVELS.map(
  (level) => `${level.name}:${level.difficulty}:${level.spec.join('/')}`,
).join('|')

/**
 * How many of today's levels a saved `levelsKey` vouches for: all of them for
 * today's key, and the first N for the key of a campaign that was today's
 * first N levels exactly — the 15-level campaign before #199. Zero for any
 * other key, whose progress means nothing here.
 *
 * The key joins one entry per level with `|`, and no entry contains one, so a
 * campaign that is a prefix of this one has a key that is a prefix of this
 * key, ending where an entry ends.
 */
export function savedCampaignLength(savedKey: unknown): number {
  if (savedKey === LEVELS_KEY) return LEVELS.length
  if (typeof savedKey !== 'string' || savedKey === '') return 0
  if (!LEVELS_KEY.startsWith(`${savedKey}|`)) return 0
  return savedKey.split('|').length
}
