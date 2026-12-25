// The five Phaser games start without what none of them uses.
//
//   npx tsx shared/phaserStart_test.ts
//
// `phaserStart.ts` says what the costs are. They are silent when they come
// back: the game looks and plays the same, and only starts later. So this
// reads the source, and each rule is run on the shipped mistake first.
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { ROOT } from '../qa/harness.mjs'
import { PHASER_START } from './phaserStart'

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

/** Comments out, so a mention is not taken for a use (#139). */
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

/** The 2D contexts asked for without a word on the option. One that must not have it says `false`. */
const slowContexts = (src: string) =>
  [...code(src).matchAll(/getContext\(\s*['"]2d['"]([^)]*)\)/g)].filter((m) => !/willReadFrequently:/.test(m[1]))

const startsPhaser = (src: string) => /new Phaser\.Game\(/.test(code(src))
const spreadsStart = (src: string) => /\.\.\.PHASER_START\b/.test(code(src))

/** Uses of what `PHASER_START` switches off: a sprite's own effects. */
const switchedOff = (src: string) => code(src).match(/\.preFX\b/g) ?? []

const OLD = "const ctx = canvas.getContext('2d')\nnew Phaser.Game({ pixelArt: true }) // not ...PHASER_START"
check('the rules catch the code as it was', slowContexts(OLD).length === 1 && startsPhaser(OLD) && !spreadsStart(OLD))
check('and a use of what is switched off', switchedOff('sprite.preFX?.addGlow() // not .preFX').length === 1)

check('no shaders for effects on single sprites', PHASER_START.disablePreFX)

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /(?<!_test|\.d)\.ts$/.test(e.name) ? [join(dir, e.name)] : [],
  )
const read = (file: string) => readFileSync(file, 'utf8')
const name = (file: string) => relative(ROOT, file).replaceAll('\\', '/')

const games = readdirSync(ROOT, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules')
  .map((e) => join(ROOT, e.name))
  .filter((dir) => readdirSync(dir).includes('main.ts') && startsPhaser(read(join(dir, 'main.ts'))))
check('the five Phaser games are found', games.length === 5, games.map(name).join(', '))
for (const dir of games) {
  check(`${name(dir)} starts with PHASER_START`, spreadsStart(read(join(dir, 'main.ts'))))
}

const sources = [...games, join(ROOT, 'shared')].flatMap(files)
const slow = sources.filter((f) => slowContexts(read(f)).length)
check('every canvas they paint says whether Phaser can read it cheaply', slow.length === 0, slow.map(name).join(', '))
const off = sources.filter((f) => switchedOff(read(f)).length)
check('and none uses what is switched off', off.length === 0, off.map(name).join(', '))

process.exit(ok ? 0 : 1)
