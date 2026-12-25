// What the five Phaser games switch off as Phaser starts, before any title.
//
// `disablePreFX`: Phaser compiles 20 of its 31 shaders at boot for effects on
// single sprites (glow, blur, bokeh and the rest). No game uses one. Static's
// `StaticWorldFX` is a post pipeline of its own and needs none of them.
// `disablePostFX` compiles nothing at boot, so it is left alone.
//
// Not in the config: Phaser reads every canvas back as it becomes a texture.
// `{ willReadFrequently: true }` keeps a canvas where that is cheap, but only
// the *first* `getContext('2d')` on a canvas can ask for it. Phaser asks
// second, so the code that paints the canvas has to.
//
// Do not add `audio: { noAudio: true }` for the AudioContext Phaser opens and
// no game plays through. A page's first context is usually the slow one to
// open, and Static and Windup open their own at the first press. Without
// Phaser's, that press would have to open the slow one.
import type Phaser from 'phaser'

/** Spread into each game's config. */
export const PHASER_START = {
  disablePreFX: true,
} satisfies Phaser.Types.Core.GameConfig
