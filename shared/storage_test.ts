// Storage checks (#104, #232): website localStorage rules + Playables cloud saves.
//
//   npx tsx shared/storage_test.ts
//
// Renaming a storage key on a deployed site is the kind of change that looks
// free and silently destroys every existing save. And on YouTube Playables
// (#232), this same synchronous API runs over an in-memory map backed by
// `ytgame.game.loadData()` / `saveData()`, never touching `localStorage` and
// never writing before load resolves.
import {
  MAX_SAVE_BYTES,
  WARN_SAVE_BYTES,
  clearSave,
  flushSaves,
  isWellFormedUtf16,
  loadSave,
  migrateKey,
  readSetting,
  resetStorageForTest,
  saveSave,
  storageReady,
  writeSetting,
} from './storage'
import { resetPlayablesForTest, type YtGameSdk } from './playables'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const globals = globalThis as {
  __PLAYABLES__?: boolean
  ytgame?: YtGameSdk
  localStorage?: unknown
  setTimeout: typeof setTimeout
  clearTimeout: typeof clearTimeout
}

/** Minimal localStorage stand-in. `failWrites` models a full or disabled store. */
function stubStorage(initial: Record<string, string> = {}, failWrites = false) {
  const map = new Map(Object.entries(initial))
  const store = {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      if (failWrites) throw new DOMException('QuotaExceededError')
      map.set(k, v)
    },
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size
    },
  }
  globals.localStorage = store
  return map
}

// ===========================================================================
// PART 1: Website (localStorage) rules — byte-for-byte unchanged
// ===========================================================================

delete globals.__PLAYABLES__
delete globals.ytgame
resetPlayablesForTest()
resetStorageForTest()

// --- the happy path -------------------------------------------------------

let map = stubStorage({ old_key: 'seven' })
migrateKey('old_key', 'new_key')
check('the new key holds it', map.get('new_key') === 'seven', `got ${map.get('new_key')}`)
check('the old key is removed', !map.has('old_key'))

// --- the rules that stop it destroying data -------------------------------

map = stubStorage({ old_key: 'stale', new_key: 'current' })
migrateKey('old_key', 'new_key')
check('the newer value survives', map.get('new_key') === 'current', `got ${map.get('new_key')}`)

map = stubStorage({})
migrateKey('old_key', 'new_key')
check('and no empty value is written', !map.has('new_key'))

map = stubStorage({ old_key: 'v' })
migrateKey('old_key', 'old_key')
check('and leaves the value alone', map.get('old_key') === 'v')

// A failed write must leave the original in place, so the next startup can
// retry rather than the save being lost between the two operations.
map = stubStorage({ old_key: 'precious' }, true)
migrateKey('old_key', 'new_key')
check('and does not delete the original', map.get('old_key') === 'precious')

// --- a migrated pre-envelope value is still readable -----------------------
//
// The old cart-crate-level was a bare "7", not an envelope. It arrives at
// loadSave with a null version, which is exactly the case a revive handles.
stubStorage({ legacy: '7' })
const revived = loadSave('legacy', 1, 0, (payload) => {
  const n = typeof payload === 'number' ? payload : Number(payload)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null
})
check('a migrated pre-envelope value still reads', revived === 7, `got ${revived}`)

stubStorage({ legacy: 'not-a-number' })
const junk = loadSave('legacy', 1, 0, (payload) => {
  const n = typeof payload === 'number' ? payload : Number(payload)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null
})
check('a malformed value falls back rather than yielding NaN', junk === 0, `got ${junk}`)

// --- website raw string pinned byte-for-byte ------------------------------

map = stubStorage({})
globals.__PLAYABLES__ = false
await storageReady()
saveSave('potion_sort_save', 1, { reached: 4, completed: false })
await flushSaves()
const PINNED_WEBSITE_RAW = '{"v":1,"d":{"reached":4,"completed":false}}'
check(
  'on the website, the raw string written under a game key is byte-for-byte unchanged',
  map.get('potion_sort_save') === PINNED_WEBSITE_RAW,
  `got ${map.get('potion_sort_save')}`,
)
delete globals.__PLAYABLES__

// --- writes never throw ---------------------------------------------------

stubStorage({}, true)
check('a write to a full store reports failure instead of throwing', saveSave('k', 1, {}) === false)

// --- storage that is denied outright ------------------------------------
//
// In a frame from another origin with third-party cookies blocked, reading
// the `localStorage` property itself throws. Lantern Keeper read its mute flag
// that way as it loaded and never started.
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  get() {
    throw new DOMException('Access is denied for this document.', 'SecurityError')
  },
})
let threw = false
try {
  void globals.localStorage
} catch {
  threw = true
}
check('control: with storage denied, reading it throws', threw)
let setting: string | null | 'threw' = 'threw'
try {
  setting = readSetting('lantern_keeper_muted')
} catch {
  setting = 'threw'
}
check('a setting read from denied storage is null, not a throw', setting === null, String(setting))
let wrote: boolean | 'threw' = 'threw'
try {
  wrote = writeSetting('lantern_keeper_muted', '1')
} catch {
  wrote = 'threw'
}
check('and a setting written to it reports failure, not a throw', wrote === false, String(wrote))
let loaded: unknown = 'threw'
try {
  loaded = loadSave('k', 1, 'fallback', (d) => d)
} catch {
  loaded = 'threw'
}
check('and a save loaded from it is the fallback', loaded === 'fallback', String(loaded))
delete globals.localStorage

// ===========================================================================
// PART 2: Playables cloud saves (#232) — deterministic fake timers, mocked SDK
// ===========================================================================

interface FakeClock {
  pending(): number
  fireAll(): void
  restore(): void
}

/** Deterministic setTimeout/clearTimeout stub so tests never read wall clock. */
function installFakeTimers(): FakeClock {
  const origSet = globals.setTimeout
  const origClear = globals.clearTimeout
  let nextId = 1
  const scheduled = new Map<number, () => void>()

  globals.setTimeout = ((fn: () => void) => {
    const id = nextId++
    scheduled.set(id, fn)
    return id as unknown as ReturnType<typeof setTimeout>
  }) as typeof setTimeout

  globals.clearTimeout = ((id: ReturnType<typeof setTimeout>) => {
    scheduled.delete(id as unknown as number)
  }) as typeof clearTimeout

  return {
    pending: () => scheduled.size,
    fireAll() {
      const entries = [...scheduled.entries()]
      scheduled.clear()
      for (const [, fn] of entries) fn()
    },
    restore() {
      scheduled.clear()
      globals.setTimeout = origSet
      globals.clearTimeout = origClear
    },
  }
}

interface CloudMock {
  sdk: YtGameSdk
  loadCalls: number
  saved: string[]
  errors: number
  warnings: number
  setLoadImpl(fn: () => Promise<string>): void
  setSaveImpl(fn: (data: string) => Promise<void>): void
  firePause(): void
  fireResume(): void
}

function makeCloudMock(initialLoad: () => Promise<string>): CloudMock {
  let loadImpl = initialLoad
  let saveImpl: (data: string) => Promise<void> = (data) => {
    mock.saved.push(data)
    return Promise.resolve()
  }
  const pauseListeners = new Set<() => void>()
  const resumeListeners = new Set<() => void>()

  const mock: CloudMock = {
    loadCalls: 0,
    saved: [],
    errors: 0,
    warnings: 0,
    setLoadImpl(fn) {
      loadImpl = fn
    },
    setSaveImpl(fn) {
      saveImpl = fn
    },
    firePause() {
      for (const fn of pauseListeners) fn()
    },
    fireResume() {
      for (const fn of resumeListeners) fn()
    },
    sdk: {
      IN_PLAYABLES_ENV: true,
      game: {
        firstFrameReady() {},
        gameReady() {},
        loadData() {
          mock.loadCalls++
          return loadImpl()
        },
        saveData(data: string) {
          return saveImpl(data)
        },
      },
      system: {
        isAudioEnabled: () => true,
        onAudioEnabledChange: () => () => {},
        onPause(cb) {
          pauseListeners.add(cb)
          return () => pauseListeners.delete(cb)
        },
        onResume(cb) {
          resumeListeners.add(cb)
          return () => resumeListeners.delete(cb)
        },
      },
      engagement: {
        sendScore: () => Promise.resolve(),
      },
      health: {
        logError() {
          mock.errors++
        },
        logWarning() {
          mock.warnings++
        },
      },
    },
  }
  return mock
}

/** Installs a throwing localStorage trap and returns how many times it was touched. */
function trapLocalStorage(): () => number {
  let touches = 0
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      touches++
      throw new Error('localStorage must never be touched in Playables')
    },
  })
  return () => touches
}

const timers = installFakeTimers()
const flushMicrotasks = () => Promise.resolve().then(() => Promise.resolve())

try {
  // --- 2a. No saveData before loadData resolves, even after saveSave first ---
  {
    resetPlayablesForTest()
    resetStorageForTest()
    const touches = trapLocalStorage()
    let resolveLoad!: (val: string) => void
    const mock = makeCloudMock(
      () =>
        new Promise<string>((resolve) => {
          resolveLoad = resolve
        }),
    )
    globals.__PLAYABLES__ = true
    globals.ytgame = mock.sdk

    // Write BEFORE storageReady() even starts.
    saveSave('early_key', 1, { score: 7 })
    await flushSaves()
    timers.fireAll()
    check('no saveData before storageReady() is called', mock.saved.length === 0)

    const readyP = storageReady()
    // Write & flush while loadData() is still pending.
    writeSetting('early_setting', 'on')
    await flushSaves()
    timers.fireAll()
    check(
      'no saveData before loadData resolves, even after saveSave and flushSaves',
      mock.saved.length === 0 && mock.loadCalls === 1,
      `saved=${mock.saved.length}, loads=${mock.loadCalls}`,
    )

    // Resolve loadData with an existing key; early in-memory keys must survive merge.
    resolveLoad('{"v":1,"keys":{"existing_key":"{\\"v\\":1,\\"d\\":{\\"level\\":5}}"}}')
    await readyP
    check(
      'existing cloud key loads alongside in-memory writes made before load resolved',
      loadSave('existing_key', 1, { level: 0 }).level === 5 &&
        loadSave('early_key', 1, { score: 0 }).score === 7 &&
        readSetting('early_setting') === 'on',
    )
    // Debounce was scheduled after load resolved; firing it sends the merged blob.
    check('debounce scheduled for dirty writes after load resolves', timers.pending() === 1)
    timers.fireAll()
    await flushMicrotasks()
    check(
      'merged blob is sent once loadData has resolved',
      mock.saved.length === 1 &&
        mock.saved[0].includes('existing_key') &&
        mock.saved[0].includes('early_key'),
    )
    check('localStorage was never touched during pre-load/load/save', touches() === 0)
  }

  // --- 2b. Pinned v1 blob format, empty string, malformed string ------------
  {
    // Pinned v1 blob by value: a future format change that cannot read this fails.
    const PINNED_V1_BLOB =
      '{"v":1,"keys":{"potion_sort_save":"{\\"v\\":1,\\"d\\":{\\"reached\\":12,\\"completed\\":false}}","sound_pref":"1"}}'

    resetPlayablesForTest()
    resetStorageForTest()
    const touches = trapLocalStorage()
    const mock = makeCloudMock(() => Promise.resolve(PINNED_V1_BLOB))
    globals.__PLAYABLES__ = true
    globals.ytgame = mock.sdk

    await storageReady()
    const ps = loadSave('potion_sort_save', 1, { reached: 0, completed: false })
    check(
      'pinned v1 blob hydrates game save and settings unchanged',
      ps.reached === 12 && ps.completed === false && readSetting('sound_pref') === '1',
    )

    // Writing the exact same values produces the pinned v1 string byte-for-byte.
    resetPlayablesForTest()
    resetStorageForTest()
    const writerMock = makeCloudMock(() => Promise.resolve(''))
    globals.ytgame = writerMock.sdk
    await storageReady()
    saveSave('potion_sort_save', 1, { reached: 12, completed: false })
    writeSetting('sound_pref', '1')
    await flushSaves()
    check(
      'v1 blob written by storage matches pinned format byte-for-byte',
      writerMock.saved.length === 1 && writerMock.saved[0] === PINNED_V1_BLOB,
      `got ${writerMock.saved[0]}`,
    )

    // Malformed string loads without throwing, logs error, and is NEVER overwritten.
    resetPlayablesForTest()
    resetStorageForTest()
    const corruptMock = makeCloudMock(() => Promise.resolve('{corrupt json!!!'))
    globals.ytgame = corruptMock.sdk
    await storageReady()
    check(
      'malformed cloud blob loads without throwing and reports via logError',
      corruptMock.errors === 1 && loadSave('potion_sort_save', 1, 'fallback') === 'fallback',
    )
    saveSave('potion_sort_save', 1, { reached: 1 })
    await flushSaves()
    timers.fireAll()
    await flushMicrotasks()
    check(
      'malformed cloud blob is never overwritten by subsequent writes',
      corruptMock.saved.length === 0 && loadSave('potion_sort_save', 1, { reached: 0 }).reached === 1,
    )

    // Unknown cloud blob version is treated as unreadable and never overwritten.
    resetPlayablesForTest()
    resetStorageForTest()
    const futureMock = makeCloudMock(() => Promise.resolve('{"v":99,"keys":{}}'))
    globals.ytgame = futureMock.sdk
    await storageReady()
    saveSave('k', 1, { a: 1 })
    await flushSaves()
    timers.fireAll()
    await flushMicrotasks()
    check(
      'unknown cloud blob version logs error and is never overwritten',
      futureMock.errors === 1 && futureMock.saved.length === 0,
    )
    check('localStorage was never touched across empty/v1/corrupt cases', touches() === 0)
  }

  // --- 2c. Failed loadData: storageReady resolves, no saveData until retry succeeds ---
  {
    resetPlayablesForTest()
    resetStorageForTest()
    trapLocalStorage()
    let shouldFail = true
    const mock = makeCloudMock(() =>
      shouldFail
        ? Promise.reject(new Error('offline'))
        : Promise.resolve('{"v":1,"keys":{"older":"{\\"v\\":1,\\"d\\":99}"}}'),
    )
    globals.__PLAYABLES__ = true
    globals.ytgame = mock.sdk

    let resolved = false
    await storageReady().then(() => {
      resolved = true
    })
    check(
      'after a failed loadData, storageReady() still resolves and logs error',
      resolved && mock.errors === 1,
      `resolved=${resolved}, errors=${mock.errors}`,
    )

    // Writing while load is still failing keeps state in memory and never sends saveData.
    saveSave('active_run', 1, { level: 3 })
    await flushSaves()
    timers.fireAll()
    await flushMicrotasks()
    check(
      'while loadData retries keep failing, no saveData is sent',
      mock.saved.length === 0 && loadSave('active_run', 1, { level: 0 }).level === 3,
      `saved=${mock.saved.length}`,
    )

    // Now the network recovers; onResume triggers retry, merges without clobbering
    // active_run, and persists cleanly.
    shouldFail = false
    mock.firePause()
    check('no timers left running while paused after failed load', timers.pending() === 0)
    const loadsBeforeResume = mock.loadCalls
    saveSave('active_run', 1, { level: 4 })
    await flushSaves()
    check(
      'while paused in failed state, no retry or debounce timer starts',
      mock.loadCalls === loadsBeforeResume && timers.pending() === 0 && mock.saved.length === 0,
    )

    mock.fireResume()
    await flushMicrotasks()
    timers.fireAll()
    await flushMicrotasks()
    check(
      'after retry succeeds on resume, cloud keys merge with active play and saveData sends',
      loadSave('older', 1, 0) === 99 &&
        loadSave('active_run', 1, { level: 0 }).level === 4 &&
        mock.saved.length === 1,
      `saved=${mock.saved.length}, older=${loadSave('older', 1, 0)}, active=${loadSave('active_run', 1, { level: 0 }).level}`,
    )
  }

  // --- 2d. flushSaves cancels debounce, onPause stops all timers ------------
  {
    resetPlayablesForTest()
    resetStorageForTest()
    const touches = trapLocalStorage()
    const mock = makeCloudMock(() => Promise.resolve(''))
    globals.__PLAYABLES__ = true
    globals.ytgame = mock.sdk

    await storageReady()
    saveSave('a', 1, { n: 1 })
    saveSave('b', 1, { n: 2 })
    check('writes schedule one debounced timer', timers.pending() === 1 && mock.saved.length === 0)

    await flushSaves()
    check(
      'flushSaves cancels pending debounce timer and sends current map once',
      timers.pending() === 0 && mock.saved.length === 1,
      `pending=${timers.pending()}, saved=${mock.saved.length}`,
    )
    timers.fireAll()
    await flushMicrotasks()
    check('firing after flushSaves sends nothing extra', mock.saved.length === 1)

    // Pause with a pending debounce: cancels debounce, flushes once, and
    // schedules no timer even if a save fails or another write lands while paused.
    mock.saved.length = 0
    saveSave('a', 1, { n: 3 })
    check('new write schedules debounce before pause', timers.pending() === 1)
    mock.firePause()
    await flushMicrotasks()
    check(
      'onPause cancels debounce timer and flushes dirty state immediately',
      timers.pending() === 0 && mock.saved.length === 1,
      `pending=${timers.pending()}, saved=${mock.saved.length}`,
    )

    mock.setSaveImpl(() => Promise.reject(new Error('save failed')))
    saveSave('a', 1, { n: 4 })
    await flushSaves()
    await flushMicrotasks()
    check(
      'failed saveData logs error and schedules zero timers while paused',
      mock.errors >= 1 && timers.pending() === 0,
      `errors=${mock.errors}, pending=${timers.pending()}`,
    )

    // Clear and migrateKey work cleanly over the cloud map without localStorage.
    mock.setSaveImpl((data) => {
      mock.saved.push(data)
      return Promise.resolve()
    })
    mock.fireResume()
    await flushMicrotasks()
    clearSave('b')
    writeSetting('old_m', '1')
    migrateKey('old_m', 'new_m')
    await flushSaves()
    check(
      'clearSave and migrateKey work in Playables without touching localStorage',
      loadSave('b', 1, null) === null &&
        readSetting('old_m') === null &&
        readSetting('new_m') === '1' &&
        touches() === 0,
    )
  }

  // --- 2e. Size limits (500 KiB warn, 3 MiB block) & UTF-16 well-formed -----
  {
    resetPlayablesForTest()
    resetStorageForTest()
    trapLocalStorage()
    const mock = makeCloudMock(() => Promise.resolve(''))
    globals.__PLAYABLES__ = true
    globals.ytgame = mock.sdk
    await storageReady()

    // > 500 KiB: warns via logWarning, still sends saveData.
    writeSetting('big', 'x'.repeat(WARN_SAVE_BYTES + 100))
    await flushSaves()
    check(
      'blob over 500 KiB calls logWarning and still sends saveData',
      mock.warnings === 1 && mock.saved.length === 1,
      `warnings=${mock.warnings}, saved=${mock.saved.length}`,
    )

    // > 3 MiB: logs error and refuses to send saveData.
    mock.saved.length = 0
    mock.errors = 0
    writeSetting('huge', 'y'.repeat(MAX_SAVE_BYTES + 100))
    await flushSaves()
    check(
      'blob over 3 MiB logs error and is not sent',
      mock.errors === 1 && mock.saved.length === 0,
      `errors=${mock.errors}, saved=${mock.saved.length}`,
    )

    // Ill-formed UTF-16 (lone surrogate): rejected by isWellFormedUtf16 and not sent.
    clearSave('big')
    clearSave('huge')
    await flushSaves()
    mock.saved.length = 0
    mock.errors = 0
    const loneHigh = '\uD800'
    check('isWellFormedUtf16 rejects lone surrogate and accepts emoji pair', !isWellFormedUtf16(loneHigh) && isWellFormedUtf16('🧪'))
    writeSetting('bad_utf16', loneHigh)
    await flushSaves()
    check(
      'ill-formed UTF-16 payload logs error and is not sent',
      mock.errors === 1 && mock.saved.length === 0,
      `errors=${mock.errors}, saved=${mock.saved.length}`,
    )
  }
} finally {
  timers.restore()
  resetStorageForTest()
  resetPlayablesForTest()
  delete globals.__PLAYABLES__
  delete globals.ytgame
  delete globals.localStorage
}

console.log(ok ? '\nALL STORAGE CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
