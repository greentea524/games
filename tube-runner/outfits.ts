// The runner's outfits (#258): colours, and what they cost in coins.
//
// Colours only. An outfit changes no shape, speed or size, so nothing about a
// run depends on which is worn. `runner_test.ts` holds each of them to rules
// taken from the outfit the game shipped with: as clear of every zone's deck and
// walls, and well away from the four colours the road already uses.
//
// Priced against the coins there are. The ten stages hold 458, 139 of them in
// the first two; `save_test.ts` holds the first price inside that and the last
// to most of a campaign.
//
// No three.js here, and none may be imported: the hub reads this game's save,
// and the save reads this list.

/**
 * What the runner wears.
 *
 * Four colours on the road already mean something, and none of these is near
 * one: red ends a run, amber is a lane, gold is a coin, and cool white is the
 * saved best. The mint is the runner's own and always was. `runner_test.ts`
 * holds each of these clear of all four.
 */
export const KIT = {
  jacket: 0x9fe8d8,
  jacketShade: 0x4fae9d,
  trousers: 0x2b3a63,
  pack: 0x5a49b8,
  packShade: 0x3c3183,
  /** Soles, socks and headphones. A green white, never the best line's blue. */
  pale: 0xe6efd9,
  skin: 0x9a6244,
  hair: 0x3d2238,
  /** The ponytail, lighter, or it is lost against the hair behind it. */
  hairLight: 0x7a4468,
  eye: 0x1c1420,
} as const

/** The parts of the figure an outfit colours. The rest is the runner's own. */
export type OutfitPart =
  | 'jacket'
  | 'jacketShade'
  | 'trousers'
  | 'pack'
  | 'packShade'
  | 'hair'
  | 'hairLight'

export type OutfitId = 'courier' | 'blossom' | 'limelight' | 'dusk' | 'meadow' | 'gala'

export interface Outfit {
  id: OutfitId
  name: string
  /** In coins. Nothing for the one everybody has. */
  price: number
  colours: Record<OutfitPart, number>
}

export const OUTFITS: readonly Outfit[] = [
  {
    id: 'courier',
    name: 'Courier',
    price: 0,
    colours: {
      jacket: KIT.jacket,
      jacketShade: KIT.jacketShade,
      trousers: KIT.trousers,
      pack: KIT.pack,
      packShade: KIT.packShade,
      hair: KIT.hair,
      hairLight: KIT.hairLight,
    },
  },
  {
    id: 'blossom',
    name: 'Blossom',
    price: 120,
    colours: {
      jacket: 0xffc8c8,
      jacketShade: 0xb8518f,
      trousers: 0x35264f,
      pack: 0x14707a,
      packShade: 0x0c464e,
      hair: 0x1c2140,
      hairLight: 0x46508c,
    },
  },
  {
    id: 'limelight',
    name: 'Limelight',
    price: 180,
    colours: {
      jacket: 0xdcf552,
      jacketShade: 0x5f8f1e,
      trousers: 0x22302c,
      pack: 0x7a37a6,
      packShade: 0x4b2069,
      hair: 0x2c1a12,
      hairLight: 0x6e4630,
    },
  },
  {
    id: 'dusk',
    name: 'Dusk',
    price: 240,
    colours: {
      jacket: 0xffafff,
      jacketShade: 0x7d5fc4,
      trousers: 0x241f3d,
      pack: 0x1d6e48,
      packShade: 0x11432c,
      hair: 0x101a2e,
      hairLight: 0x2f5a78,
    },
  },
  {
    id: 'meadow',
    name: 'Meadow',
    price: 300,
    colours: {
      jacket: 0x86f593,
      jacketShade: 0x1f8a4c,
      trousers: 0x14233f,
      pack: 0xa02c78,
      packShade: 0x651a4b,
      hair: 0x25123a,
      hairLight: 0x5d3a8c,
    },
  },
  {
    id: 'gala',
    name: 'Gala',
    price: 360,
    colours: {
      jacket: 0xf5e6b8,
      jacketShade: 0xa84f7a,
      trousers: 0x1d1a24,
      pack: 0x0f5e58,
      packShade: 0x083b38,
      hair: 0x351020,
      hairLight: 0x7d2c4c,
    },
  },
]

/** The outfit everybody starts in, and the one an unknown id falls back to. */
export const FIRST_OUTFIT = OUTFITS[0]

export const outfitById = (id: unknown): Outfit | null =>
  OUTFITS.find((outfit) => outfit.id === id) ?? null
