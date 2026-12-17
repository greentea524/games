// Unit checks for the shared YouTube Playables SDK adapter (#231).
//
//   npx tsx shared/playables_test.ts
//
// Exercises ready-signal ordering, outside-Playables no-ops, score validation
// and rejection safety, error reporting hooks, and the repo-wide invariant that
// no other game or shared source file names `ytgame`.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { ROOT } from '../qa/harness.mjs'
import {
  firstFrame,
  inPlayables,
  installErrorReporting,
  isAudioEnabled,
  isValidScore,
  loadData,
  logError,
  logWarning,
  onAudioEnabledChange,
  onGameReady,
  onPause,
  onResume,
  ready,
  resetPlayablesForTest,
  saveData,
  sendScore,
  type Score,
  type YtGameSdk,
} from './playables'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const globals = globalThis as {
  __PLAYABLES__?: boolean
  ytgame?: YtGameSdk
  window?: unknown
}

function setBuildFlag(value: boolean | undefined): void {
  if (value === undefined) delete globals.__PLAYABLES__
  else globals.__PLAYABLES__ = value
}

interface MockControls {
  sdk: YtGameSdk
  calls: string[]
  savedPayloads: string[]
  sentScores: number[]
  setAudio(enabled: boolean): void
  firePause(): void
  fireResume(): void
  setLoadResult(next: () => Promise<string>): void
  setSendScoreImpl(next: (score: Score) => Promise<void>): void
}

function makeMockSdk(inEnv = true): MockControls {
  const calls: string[] = []
  const savedPayloads: string[] = []
  const sentScores: number[] = []
  let audioEnabled = true
  const pauseListeners = new Set<() => void>()
  const resumeListeners = new Set<() => void>()
  const audioListeners = new Set<(enabled: boolean) => void>()
  let loadImpl: () => Promise<string> = () => Promise.resolve('{"v":1,"keys":{}}')
  let sendScoreImpl: (score: Score) => Promise<void> = (score) => {
    sentScores.push(score.value)
    return Promise.resolve()
  }

  const sdk: YtGameSdk = {
    IN_PLAYABLES_ENV: inEnv,
    game: {
      firstFrameReady() {
        calls.push('firstFrameReady')
      },
      gameReady() {
        calls.push('gameReady')
      },
      loadData() {
        calls.push('loadData')
        return loadImpl()
      },
      saveData(data: string) {
        calls.push('saveData')
        savedPayloads.push(data)
        return Promise.resolve()
      },
    },
    system: {
      isAudioEnabled() {
        calls.push('isAudioEnabled')
        return audioEnabled
      },
      onAudioEnabledChange(cb) {
        calls.push('onAudioEnabledChange')
        audioListeners.add(cb)
        return () => {
          calls.push('unset:onAudioEnabledChange')
          audioListeners.delete(cb)
        }
      },
      onPause(cb) {
        calls.push('onPause')
        pauseListeners.add(cb)
        return () => {
          calls.push('unset:onPause')
          pauseListeners.delete(cb)
        }
      },
      onResume(cb) {
        calls.push('onResume')
        resumeListeners.add(cb)
        return () => {
          calls.push('unset:onResume')
          resumeListeners.delete(cb)
        }
      },
    },
    engagement: {
      sendScore(score) {
        calls.push('sendScore')
        return sendScoreImpl(score)
      },
    },
    health: {
      logError() {
        calls.push('logError')
      },
      logWarning() {
        calls.push('logWarning')
      },
    },
  }

  return {
    sdk,
    calls,
    savedPayloads,
    sentScores,
    setAudio(enabled) {
      audioEnabled = enabled
      for (const cb of audioListeners) cb(enabled)
    },
    firePause() {
      for (const cb of pauseListeners) cb()
    },
    fireResume() {
      for (const cb of resumeListeners) cb()
    },
    setLoadResult(next) {
      loadImpl = next
    },
    setSendScoreImpl(next) {
      sendScoreImpl = next
    },
  }
}

async function exerciseAllOutside(): Promise<{ loaded: string; audio: boolean }> {
  firstFrame()
  ready()
  const loaded = await loadData()
  await saveData('{"v":1,"keys":{}}')
  const audio = isAudioEnabled()
  const u1 = onPause(() => {})
  const u2 = onResume(() => {})
  const u3 = onAudioEnabledChange(() => {})
  const u4 = installErrorReporting()
  const u5 = onGameReady(() => {})
  u1()
  u2()
  u3()
  u4()
  u5()
  await sendScore({ value: 123 })
  logError()
  logWarning()
  return { loaded, audio }
}

// --- 1. Outside Playables: no-ops, no SDK calls, no throws ----------------

{
  // (a) Website build (__PLAYABLES__ undefined) with a live ytgame global.
  resetPlayablesForTest()
  const mock = makeMockSdk(true)
  setBuildFlag(undefined)
  globals.ytgame = mock.sdk
  const res = await exerciseAllOutside()
  check('with __PLAYABLES__ unset, inPlayables() is false', !inPlayables())
  check(
    'with __PLAYABLES__ unset, nothing touches ytgame and defaults hold',
    mock.calls.length === 0 && res.loaded === '' && res.audio === true,
    `calls=${mock.calls.join(',')}`,
  )

  // (b) Website build (__PLAYABLES__ = false) with a live ytgame global.
  resetPlayablesForTest()
  setBuildFlag(false)
  await exerciseAllOutside()
  check('with __PLAYABLES__ false, nothing touches ytgame', mock.calls.length === 0)

  // (c) Playables build (__PLAYABLES__ = true), ytgame absent.
  resetPlayablesForTest()
  setBuildFlag(true)
  delete globals.ytgame
  let threw = false
  let absentRes = { loaded: 'unset', audio: false }
  try {
    absentRes = await exerciseAllOutside()
  } catch {
    threw = true
  }
  check(
    'with ytgame absent, nothing throws and defaults hold',
    !threw && !inPlayables() && absentRes.loaded === '' && absentRes.audio === true,
  )

  // (d) Playables build (__PLAYABLES__ = true), ytgame.IN_PLAYABLES_ENV = false.
  resetPlayablesForTest()
  const localMock = makeMockSdk(false)
  globals.ytgame = localMock.sdk
  const localRes = await exerciseAllOutside()
  check(
    'with IN_PLAYABLES_ENV false, nothing calls ytgame and defaults hold',
    !inPlayables() && localMock.calls.length === 0 && localRes.loaded === '' && localRes.audio === true,
    `calls=${localMock.calls.join(',')}`,
  )
}

// --- 2. Ready-signal order & once-only guarantees -------------------------

{
  resetPlayablesForTest()
  setBuildFlag(true)
  const mock = makeMockSdk(true)
  globals.ytgame = mock.sdk

  check('in Playables build with IN_PLAYABLES_ENV true, inPlayables() is true', inPlayables())

  firstFrame()
  firstFrame()
  ready()
  ready()
  firstFrame()
  check(
    'firstFrame then ready sends each once, in order',
    mock.calls.join(',') === 'firstFrameReady,gameReady',
    `got ${mock.calls.join(',')}`,
  )

  // Calling ready() first must still emit firstFrameReady before gameReady.
  resetPlayablesForTest()
  mock.calls.length = 0
  ready()
  ready()
  firstFrame()
  check(
    'ready() called first emits firstFrameReady before gameReady, each once',
    mock.calls.join(',') === 'firstFrameReady,gameReady',
    `got ${mock.calls.join(',')}`,
  )

  // onGameReady fires once on ready(), supports unsubscribe, immediate call
  // after ready(), and isolates listener throws.
  resetPlayablesForTest()
  mock.calls.length = 0
  let readyHits = 0
  let unsubHits = 0
  let afterThrowHits = 0
  onGameReady(() => {
    readyHits++
  })
  const cancelReady = onGameReady(() => {
    unsubHits++
  })
  onGameReady(() => {
    throw new Error('listener boom')
  })
  onGameReady(() => {
    afterThrowHits++
  })
  cancelReady()
  firstFrame()
  check('onGameReady does not fire on firstFrame()', readyHits === 0 && afterThrowHits === 0)
  ready()
  ready()
  check(
    'onGameReady fires once on ready(), respects unset, and isolates throws',
    readyHits === 1 && unsubHits === 0 && afterThrowHits === 1,
    `readyHits=${readyHits}, unsubHits=${unsubHits}, afterThrowHits=${afterThrowHits}`,
  )
  let lateHits = 0
  onGameReady(() => {
    lateHits++
  })
  check('onGameReady registered after ready() fires immediately once', lateHits === 1)
}

// --- 3. Pass-throughs inside Playables ------------------------------------

{
  resetPlayablesForTest()
  setBuildFlag(true)
  const mock = makeMockSdk(true)
  globals.ytgame = mock.sdk

  const loaded = await loadData()
  check('loadData returns SDK payload', loaded === '{"v":1,"keys":{}}', `got ${loaded}`)

  mock.setLoadResult(() => Promise.reject(new Error('network')))
  let loadRejected = false
  try {
    await loadData()
  } catch {
    loadRejected = true
  }
  check('loadData propagates SDK rejection so storage can retry', loadRejected)

  await saveData('{"v":1,"keys":{"k":"v"}}')
  check(
    'saveData forwards payload unchanged',
    mock.savedPayloads.length === 1 && mock.savedPayloads[0] === '{"v":1,"keys":{"k":"v"}}',
  )

  let pauses = 0
  let resumes = 0
  const audioEvents: boolean[] = []
  const unPause = onPause(() => {
    pauses++
  })
  const unResume = onResume(() => {
    resumes++
  })
  const unAudio = onAudioEnabledChange((enabled) => {
    audioEvents.push(enabled)
  })
  check('isAudioEnabled reads initial SDK state (true)', isAudioEnabled() === true)
  mock.setAudio(false)
  check('isAudioEnabled reflects updated SDK state (false)', isAudioEnabled() === false)
  mock.firePause()
  mock.fireResume()
  unPause()
  unResume()
  unAudio()
  mock.firePause()
  mock.fireResume()
  mock.setAudio(true)
  check(
    'pause, resume and audio listeners fire and clean up via UnsetCallback',
    pauses === 1 && resumes === 1 && audioEvents.join(',') === 'false',
    `pauses=${pauses}, resumes=${resumes}, audio=${audioEvents.join(',')}`,
  )

  mock.calls.length = 0
  logError()
  logWarning()
  check(
    'logError and logWarning pass through to ytgame.health',
    mock.calls.join(',') === 'logError,logWarning',
    `got ${mock.calls.join(',')}`,
  )
}

// --- 4. sendScore validation & rejection safety ---------------------------

{
  resetPlayablesForTest()
  setBuildFlag(true)
  const mock = makeMockSdk(true)
  globals.ytgame = mock.sdk

  const valid = [0, -0, 1, 42, Number.MAX_SAFE_INTEGER]
  for (const value of valid) {
    await sendScore({ value })
  }
  check(
    'sendScore forwards valid non-negative safe integers and normalizes -0 to +0',
    mock.sentScores.length === 5 &&
      mock.sentScores[0] === 0 &&
      Object.is(mock.sentScores[1], 0) &&
      mock.sentScores[4] === Number.MAX_SAFE_INTEGER,
    `sent=${mock.sentScores.join(',')}`,
  )

  mock.calls.length = 0
  mock.sentScores.length = 0
  const invalid: unknown[] = [
    -1,
    -100,
    0.5,
    1.25,
    NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    '10',
    null,
    undefined,
  ]
  for (const value of invalid) {
    check(`isValidScore rejects ${String(value)}`, !isValidScore(value))
    await sendScore({ value: value as number })
  }
  await sendScore(null as unknown as Score)
  check(
    'sendScore refuses every invalid value without calling SDK',
    mock.calls.length === 0 && mock.sentScores.length === 0,
    `calls=${mock.calls.join(',')}`,
  )

  // Rejected SDK sendScore promise must not leak as an unhandled rejection.
  let unhandled = 0
  const onUnhandled = () => {
    unhandled++
  }
  process.on('unhandledRejection', onUnhandled)
  mock.calls.length = 0
  mock.setSendScoreImpl(() => Promise.reject(new Error('quota')))
  await sendScore({ value: 500 })
  await new Promise((r) => setImmediate(r))
  process.off('unhandledRejection', onUnhandled)
  check(
    'rejected SDK sendScore resolves cleanly, logs error, and emits no unhandledRejection',
    unhandled === 0 && mock.calls.join(',') === 'sendScore,logError',
    `unhandled=${unhandled}, calls=${mock.calls.join(',')}`,
  )

  // Synchronously throwing SDK sendScore is also caught and logged.
  mock.calls.length = 0
  mock.setSendScoreImpl(() => {
    throw new Error('sync boom')
  })
  await sendScore({ value: 600 })
  check(
    'synchronously throwing SDK sendScore resolves cleanly and logs error',
    mock.calls.join(',') === 'sendScore,logError',
    `calls=${mock.calls.join(',')}`,
  )
}

// --- 5. installErrorReporting ---------------------------------------------

{
  resetPlayablesForTest()
  setBuildFlag(true)
  const mock = makeMockSdk(true)
  globals.ytgame = mock.sdk

  const handlers = new Map<string, Set<(ev: { defaultPrevented: boolean; preventDefault(): void }) => void>>()
  const fakeWindow = {
    addEventListener(type: string, fn: (ev: { defaultPrevented: boolean; preventDefault(): void }) => void) {
      let set = handlers.get(type)
      if (!set) {
        set = new Set()
        handlers.set(type, set)
      }
      set.add(fn)
    },
    removeEventListener(type: string, fn: (ev: { defaultPrevented: boolean; preventDefault(): void }) => void) {
      handlers.get(type)?.delete(fn)
    },
  }
  const prevWindow = globals.window
  globals.window = fakeWindow

  const dispatch = (type: string) => {
    const ev = {
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true
      },
    }
    for (const fn of handlers.get(type) ?? []) fn(ev)
    return ev
  }

  const un1 = installErrorReporting()
  const un2 = installErrorReporting()
  mock.calls.length = 0
  const e1 = dispatch('error')
  const e2 = dispatch('unhandledrejection')
  check(
    'installErrorReporting logs error & unhandledrejection once without preventDefault',
    un1 === un2 &&
      mock.calls.join(',') === 'logError,logError' &&
      !e1.defaultPrevented &&
      !e2.defaultPrevented,
    `calls=${mock.calls.join(',')}`,
  )

  un1()
  mock.calls.length = 0
  dispatch('error')
  dispatch('unhandledrejection')
  check('unset removes error reporting listeners', mock.calls.length === 0)

  if (prevWindow === undefined) delete globals.window
  else globals.window = prevWindow
}

// Clean up globals before the source scan.
resetPlayablesForTest()
setBuildFlag(undefined)
delete globals.ytgame

// --- 6. Source scan: only shared/playables.ts may name `ytgame` -----------

/**
 * Blanks `//` and `/*` comments while keeping strings and line numbers intact
 * (same shape as `shared/stage3d_test.ts`, #139).
 */
function stripComments(src: string): string {
  let out = ''
  let i = 0
  const blank = (text: string) => text.replace(/[^\n]/g, ' ')
  while (i < src.length) {
    const two = src.slice(i, i + 2)
    if (two === '//') {
      const end = src.indexOf('\n', i)
      const stop = end === -1 ? src.length : end
      out += blank(src.slice(i, stop))
      i = stop
    } else if (two === '/*') {
      const end = src.indexOf('*/', i + 2)
      const stop = end === -1 ? src.length : end + 2
      out += blank(src.slice(i, stop))
      i = stop
    } else if (src[i] === "'" || src[i] === '"' || src[i] === '`') {
      const quote = src[i]
      let j = i + 1
      while (j < src.length && src[j] !== quote) {
        if (src[j] === '\\') j++
        j++
      }
      out += src.slice(i, Math.min(j + 1, src.length))
      i = j + 1
    } else {
      out += src[i]
      i++
    }
  }
  return out
}

function findYtGameMentions(src: string): number[] {
  const code = stripComments(src)
  const lines: number[] = []
  const re = /\bytgame\b/g
  let m: RegExpExecArray | null
  while ((m = re.exec(code))) {
    lines.push(code.slice(0, m.index).split('\n').length)
  }
  return lines
}

// Prove the scanner works on fixtures before trusting it on the repo (#139).
{
  const COMMENT_ONLY = [
    '// Never call ytgame directly; use shared/playables.ts.',
    '/* ytgame.game.gameReady() in a block comment */',
    "const url = 'https://example.com/a//b'",
    'const myytgameHelper = 1',
  ].join('\n')
  check(
    'scanner ignores ytgame inside comments and compound identifiers',
    findYtGameMentions(COMMENT_ONLY).length === 0,
    `lines=${findYtGameMentions(COMMENT_ONLY).join(',')}`,
  )

  const REAL_USAGE = [
    '// comment',
    'const x = window.ytgame?.IN_PLAYABLES_ENV',
    'ytgame.game.gameReady()',
  ].join('\n')
  check(
    'scanner catches real ytgame references with accurate line numbers',
    findYtGameMentions(REAL_USAGE).join(',') === '2,3',
    `lines=${findYtGameMentions(REAL_USAGE).join(',')}`,
  )
}

const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-playables',
  'public',
  'qa',
  'scripts',
  'prototypes',
])

function collectAppSources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith('.') || SKIP_DIRS.has(entry)) continue
    const full = join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      collectAppSources(full, out)
    } else if (
      (entry.endsWith('.ts') || entry.endsWith('.tsx')) &&
      !entry.endsWith('.d.ts') &&
      !entry.endsWith('_test.ts')
    ) {
      out.push(full)
    }
  }
  return out
}

{
  const files = collectAppSources(ROOT)
  const rels = files.map((f) => relative(ROOT, f).replaceAll('\\', '/'))
  check(
    'source scan excludes qa/ and covers game & shared files',
    rels.length > 20 && rels.includes('shared/playables.ts') && rels.every((r) => !r.startsWith('qa/')),
    `scanned ${rels.length} files`,
  )

  const playablesSrc = readFileSync(join(ROOT, 'shared/playables.ts'), 'utf8')
  check(
    'control: scanner finds ytgame in shared/playables.ts itself',
    findYtGameMentions(playablesSrc).length > 0,
  )

  const offenders: string[] = []
  for (const file of files) {
    const rel = relative(ROOT, file).replaceAll('\\', '/')
    if (rel === 'shared/playables.ts') continue
    const lines = findYtGameMentions(readFileSync(file, 'utf8'))
    if (lines.length > 0) offenders.push(`${rel}:${lines.join(',')}`)
  }
  check(
    'no other game or shared source file names ytgame',
    offenders.length === 0,
    offenders.length ? `found in ${offenders.join(' ')}` : undefined,
  )
}

console.log(ok ? '\nALL PLAYABLES ADAPTER CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
