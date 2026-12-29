// Ding!'s options, as they are kept and as they are heard.
//
//   npx tsx ding/options_test.ts
const store = new Map<string, string>()
;(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => void store.set(key, value),
  removeItem: (key: string) => void store.delete(key),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage
const { DEFAULTS, STEPS, loadOptions, loudness, saveOptions } = await import('./options')

let ok = true
const check = (name: string, pass: boolean, note = '') => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ` — ${note}` : ''}`)
}
const say = (o: unknown) => JSON.stringify(o)
const SHIPPED = '{"music":5,"sounds":5,"film":true,"shake":true}'

check('a player who has chosen nothing has the game as it shipped', say(loadOptions()) === SHIPPED, say(loadOptions()))
check('which is as loud as it was mixed', loudness(DEFAULTS.music) === 1 && loudness(DEFAULTS.sounds) === 1)
const steps = Array.from({ length: STEPS + 1 }, (_, i) => loudness(i))
check('the bottom of a volume is silence, and each step is louder than the last', steps[0] === 0 && steps.every((v, i) => !i || v > steps[i - 1] * 1.15), steps.map((v) => v.toFixed(2)).join(' '))
check('and the first of them can still be heard', steps[1] > 0.06, `${(20 * Math.log10(steps[1])).toFixed(0)} dB`)

saveOptions({ music: 0, sounds: 3, film: false, shake: false })
check('what is chosen is kept, off and silent too', say(loadOptions()) === '{"music":0,"sounds":3,"film":false,"shake":false}', say(loadOptions()))
for (const [what, raw, want] of [
  ['nonsense', 'not a save', SHIPPED],
  ['a later version', '{"v":9,"d":{"music":1,"echo":true}}', '{"music":1,"sounds":5,"film":true,"shake":true}'],
  ['a volume off the end', '{"v":1,"d":{"music":50,"sounds":-1,"film":false,"shake":true}}', '{"music":5,"sounds":5,"film":false,"shake":true}'],
  ['the wrong kind of thing', '{"v":1,"d":{"music":"2","sounds":2.5,"film":"no","shake":0}}', SHIPPED],
  ['only some of it', '{"v":1,"d":{"sounds":2}}', '{"music":5,"sounds":2,"film":true,"shake":true}'],
]) {
  store.set('ding_options', raw)
  check(`${what} is read as far as it makes sense`, say(loadOptions()) === want, say(loadOptions()))
}

console.log(ok ? '\nall passed' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
