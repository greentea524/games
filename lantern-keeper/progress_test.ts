// Lantern Keeper's save (#220).
//
//   npx tsx lantern-keeper/progress_test.ts
//
// A run that reached the Heart Tree is over: Continue shows the end, not The
// Hollow again. New Game starts a run without losing that the game was
// finished. And every save written before this must still load.

// A localStorage for node, installed before the module that reads it loads.
const store = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
}
const { defaultProgress, hasProgress, loadProgress, saveProgress, startOver } = await import('./progress')

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}
const KEY = 'lantern_keeper_save'
const write = (raw: string) => store.set(KEY, raw)

// Saves as earlier versions wrote them.
const atTree = { levelKey: 'level4', hasDoubleJump: true, hasDash: true, hasWallCling: true, totalLanternsLit: 41, elapsedMs: 900000, deaths: 3, completed: true }
write(JSON.stringify({ v: 1, d: atTree }))
check('a save written at the Heart Tree before #220 is a finished run', loadProgress().runOver === true)
write(JSON.stringify({ v: 1, d: { ...atTree, levelKey: 'level3', completed: false } }))
check('a save in the middle of a run is not', loadProgress().runOver === false)
write(JSON.stringify({ v: 1, d: { levelKey: 'level2', hasDoubleJump: true, hasDash: true, hasWallCling: false, totalLanternsLit: 9 } }))
const pre66 = loadProgress()
check('a save from before #66 still loads, where it was', pre66.levelKey === 'level2' && pre66.elapsedMs === 0 && pre66.runOver === false)
for (const [name, raw] of [['an empty string', ''], ['broken JSON', '{"v":1,"d":'], ['a stage that does not exist', JSON.stringify({ v: 1, d: { levelKey: 'level9' } })], ['a number', '7']] as const) {
  write(raw)
  let p
  try {
    p = loadProgress()
  } catch (e) {
    p = String(e)
  }
  check(`${name} loads as a run from the start`, typeof p === 'object' && p.levelKey === 'level1' && p.runOver === false, typeof p === 'object' ? p.levelKey : p)
}

// New Game after the end.
saveProgress({ ...defaultProgress(), ...atTree, runOver: true })
const fresh = startOver()
const back = loadProgress()
check('New Game starts at the first stage with nothing earned', back.levelKey === 'level1' && !back.hasDoubleJump && back.totalLanternsLit === 0 && back.deaths === 0)
check('and the run is not over', back.runOver === false && fresh.runOver === false)
check('and the game is still finished, for the hub', back.completed === true)
check('and there is a run to continue', hasProgress())

// Control: the old New Game cleared the save, and the badge with it.
store.delete(KEY)
check('control: clearing the save, as New Game did, loses the finish', loadProgress().completed === false)

console.log(ok ? '\nALL PASSED' : '\nFAILURES')
process.exit(ok ? 0 : 1)
