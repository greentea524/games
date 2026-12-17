// One read/write path for every game's saved state (#67, #232).
//
// Before #67, four games each hand-rolled localStorage access and only one
// checked a version, so a malformed or stale value failed differently in each.
// The rules here are the same everywhere:
//
//   - reads never throw and never return a half-parsed value
//   - a missing, unreadable, or wrong-version payload yields the fallback
//   - writes never throw, so a full or disabled localStorage cannot kill a run
//
// Payloads are wrapped in a small envelope so the version travels with the
// data instead of being mixed into it:
//
//   { "v": 2, "d": { ...game state... } }
//
// On YouTube Playables (#232), this same synchronous API is backed by an
// in-memory map hydrated once from `ytgame.game.loadData()` (via
// `storageReady()`) and persisted as one JSON blob via `ytgame.game.saveData()`:
//
//   { "v": 1, "keys": { "<key>": "<raw string>" } }
//
// Storing the exact raw strings `localStorage` holds means every game's
// envelope and reviver runs unchanged, while `localStorage` is never touched
// inside Playables. Behind `__PLAYABLES__`, the website build drops the entire
// cloud backend.
import {
  inPlayables,
  loadData,
  logError,
  logWarning,
  onPause,
  onResume,
  saveData,
  type UnsetCallback,
} from './playables'

/** The envelope written by `saveSave`. */
interface Envelope {
  v: number
  d: unknown
}

const CLOUD_BLOB_VERSION = 1
const SAVE_DEBOUNCE_MS = 250

/** Warn above 500 KiB; refuse to send above 3 MiB (YouTube Playables limits). */
export const WARN_SAVE_BYTES = 500 * 1024
export const MAX_SAVE_BYTES = 3 * 1024 * 1024

function isEnvelope(value: unknown): value is Envelope {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Envelope).v === 'number' &&
    'd' in (value as Envelope)
  )
}

/** True when `str` contains no lone UTF-16 surrogates. */
export function isWellFormedUtf16(str: string): boolean {
  const native = (str as string & { isWellFormed?: () => boolean }).isWellFormed
  if (typeof native === 'function') return native.call(str)
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = str.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) i++
      else return false
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false
    }
  }
  return true
}

function utf8ByteLength(str: string): number {
  return new TextEncoder().encode(str).byteLength
}

// ------------------------------------------------ Playables cloud backend

type CloudState = 'idle' | 'loading' | 'loaded' | 'failed' | 'corrupt'

const cloudMap = new Map<string, string>()
/** Keys modified or deleted in memory before a cloud load/retry settles. */
const localModifiedKeys = new Set<string>()
const localDeletedKeys = new Set<string>()

let cloudState: CloudState = 'idle'
let cloudDirty = false
let cloudPaused = false
let readyPromise: Promise<void> | null = null
let retryPromise: Promise<void> | null = null
let inFlightSave: Promise<void> | null = null
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let lifecycleBound = false
let unsetPause: UnsetCallback | null = null
let unsetResume: UnsetCallback | null = null

function isCloudBackend(): boolean {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return false
  return inPlayables()
}

function parseCloudBlob(raw: string): { ok: true; keys: Map<string, string> } | { ok: false } {
  if (raw === '') return { ok: true, keys: new Map() }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { ok: false }
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false }
  }
  const obj = parsed as { v?: unknown; keys?: unknown }
  if (obj.v !== CLOUD_BLOB_VERSION) return { ok: false }
  if (typeof obj.keys !== 'object' || obj.keys === null || Array.isArray(obj.keys)) {
    return { ok: false }
  }
  const keys = new Map<string, string>()
  for (const [k, v] of Object.entries(obj.keys as Record<string, unknown>)) {
    if (typeof v !== 'string') return { ok: false }
    keys.set(k, v)
  }
  return { ok: true, keys }
}

function serializeCloudBlob(map: Map<string, string>): string {
  const keys: Record<string, string> = {}
  for (const k of [...map.keys()].sort()) {
    keys[k] = map.get(k)!
  }
  return JSON.stringify({ v: CLOUD_BLOB_VERSION, keys })
}

function clearDebounceTimer(): void {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
}

function bindCloudLifecycle(): void {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return
  if (lifecycleBound || !inPlayables()) return
  lifecycleBound = true
  unsetPause = onPause(() => {
    cloudPaused = true
    clearDebounceTimer()
    if (cloudState === 'loaded' && cloudDirty) {
      void sendCloudSave()
    }
  })
  unsetResume = onResume(() => {
    cloudPaused = false
    if (cloudState === 'failed') {
      void retryCloudLoad()
    } else if (cloudState === 'loaded' && cloudDirty) {
      scheduleCloudSave()
    }
  })
}

function applyLoadedCloudKeys(loadedKeys: Map<string, string>): void {
  for (const [k, v] of loadedKeys) {
    // Preserve keys already modified or deleted in memory while waiting on a
    // slow load or failed-load retry so active play is never clobbered.
    if (localModifiedKeys.has(k) || localDeletedKeys.has(k)) continue
    cloudMap.set(k, v)
  }
  localModifiedKeys.clear()
  localDeletedKeys.clear()
}

function sendCloudSave(): Promise<void> {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return Promise.resolve()
  if (!inPlayables() || cloudState !== 'loaded' || !cloudDirty) return Promise.resolve()

  clearDebounceTimer()

  if (inFlightSave) {
    return inFlightSave.then(() => {
      if (cloudState === 'loaded' && cloudDirty) return sendCloudSave()
    })
  }

  for (const [k, v] of cloudMap) {
    if (!isWellFormedUtf16(k) || !isWellFormedUtf16(v)) {
      cloudDirty = false
      logError()
      return Promise.resolve()
    }
  }

  const blob = serializeCloudBlob(cloudMap)
  if (!isWellFormedUtf16(blob)) {
    cloudDirty = false
    logError()
    return Promise.resolve()
  }

  const bytes = utf8ByteLength(blob)
  if (bytes > MAX_SAVE_BYTES) {
    cloudDirty = false
    logError()
    return Promise.resolve()
  }
  if (bytes > WARN_SAVE_BYTES) {
    logWarning()
  }

  cloudDirty = false
  const pending = Promise.resolve(saveData(blob))
    .catch(() => {
      // Restore dirty so a subsequent write or flush retries cleanly.
      cloudDirty = true
      logError()
    })
    .finally(() => {
      if (inFlightSave === pending) inFlightSave = null
      if (cloudState === 'loaded' && cloudDirty && !cloudPaused) {
        scheduleCloudSave()
      }
    })
  inFlightSave = pending
  return pending
}

function scheduleCloudSave(): void {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return
  if (!inPlayables() || cloudPaused || cloudState !== 'loaded' || !cloudDirty) return
  if (debounceTimer !== null) return
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    if (!cloudPaused) void sendCloudSave()
  }, SAVE_DEBOUNCE_MS)
}

function retryCloudLoad(): Promise<void> {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return Promise.resolve()
  if (!inPlayables() || cloudPaused || cloudState !== 'failed') return Promise.resolve()
  if (retryPromise) return retryPromise

  const pending = Promise.resolve(loadData())
    .then((raw) => {
      const parsed = parseCloudBlob(typeof raw === 'string' ? raw : '')
      if (!parsed.ok) {
        cloudState = 'corrupt'
        logError()
        return
      }
      applyLoadedCloudKeys(parsed.keys)
      cloudState = 'loaded'
      if (cloudDirty && !cloudPaused) scheduleCloudSave()
    })
    .catch(() => {
      cloudState = 'failed'
      logError()
    })
    .finally(() => {
      if (retryPromise === pending) retryPromise = null
    })
  retryPromise = pending
  return pending
}

/**
 * Hydrates the Playables cloud save once at startup.
 *
 * On the website this resolves immediately. In Playables it awaits the first
 * `loadData()` attempt and resolves whether that attempt succeeded, rejected,
 * or returned a malformed string — so game startup and `gameReady()` never
 * hang on a failed cloud load.
 */
export function storageReady(): Promise<void> {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return Promise.resolve()
  if (!inPlayables()) return Promise.resolve()
  bindCloudLifecycle()
  if (cloudState === 'loaded' || cloudState === 'corrupt') return Promise.resolve()
  if (readyPromise) return readyPromise

  cloudState = 'loading'
  const pending = Promise.resolve(loadData())
    .then((raw) => {
      const parsed = parseCloudBlob(typeof raw === 'string' ? raw : '')
      if (!parsed.ok) {
        cloudState = 'corrupt'
        logError()
        return
      }
      applyLoadedCloudKeys(parsed.keys)
      cloudState = 'loaded'
      if (cloudDirty && !cloudPaused) scheduleCloudSave()
    })
    .catch(() => {
      cloudState = 'failed'
      logError()
    })
    .finally(() => {
      if (readyPromise === pending) readyPromise = null
    })
  readyPromise = pending
  return pending
}

/**
 * Cancels any pending debounce timer and persists the current cloud save map
 * immediately (for milestones and `onPause`). No-op outside Playables, or while
 * cloud load has not succeeded.
 */
export function flushSaves(): Promise<void> {
  if (typeof __PLAYABLES__ === 'undefined' || !__PLAYABLES__) return Promise.resolve()
  if (!inPlayables()) return Promise.resolve()
  clearDebounceTimer()
  if (cloudState === 'failed' && !cloudPaused) {
    return retryCloudLoad().then(() => {
      if (cloudState === 'loaded' && cloudDirty) return sendCloudSave()
    })
  }
  if (cloudState !== 'loaded') return Promise.resolve()
  return sendCloudSave()
}

function markCloudMutation(key: string, kind: 'set' | 'delete'): void {
  if (cloudState !== 'loaded') {
    if (kind === 'set') {
      localModifiedKeys.add(key)
      localDeletedKeys.delete(key)
    } else {
      localDeletedKeys.add(key)
      localModifiedKeys.delete(key)
    }
  }
  cloudDirty = true
  if (cloudState === 'loaded') {
    scheduleCloudSave()
  } else if (cloudState === 'failed' && !cloudPaused) {
    void retryCloudLoad()
  }
}

// --------------------------------------------------- raw backend operations

/**
 * Reads a raw stored string without letting storage throw.
 *
 * On the website: Safari's private mode and some embedded webviews raise on
 * `localStorage` property access rather than returning null.
 * In Playables: reads the in-memory cloud map without touching `localStorage`.
 */
function readRaw(key: string): string | null {
  if (typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__ && isCloudBackend()) {
    return cloudMap.has(key) ? cloudMap.get(key)! : null
  }
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeRaw(key: string, raw: string): boolean {
  if (typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__ && isCloudBackend()) {
    bindCloudLifecycle()
    cloudMap.set(key, raw)
    markCloudMutation(key, 'set')
    return true
  }
  try {
    localStorage.setItem(key, raw)
    return true
  } catch {
    return false
  }
}

function removeRaw(key: string): boolean {
  if (typeof __PLAYABLES__ !== 'undefined' && __PLAYABLES__ && isCloudBackend()) {
    bindCloudLifecycle()
    if (cloudMap.delete(key)) {
      markCloudMutation(key, 'delete')
    }
    return true
  }
  try {
    localStorage.removeItem(key)
    return true
  } catch {
    return false
  }
}

// --------------------------------------------------------------- public API

/**
 * Loads saved state, or `fallback` if there is nothing usable there.
 *
 * `revive` is where a caller validates its own shape and handles its own older
 * formats — this module cannot know either. It receives the payload and the
 * version that was stored (`null` when the value predates versioning), and
 * returns the state to use, or `null` to fall back.
 *
 * Without `revive`, the payload is returned only when its version matches
 * exactly. That is the strict default: a value this code does not recognise is
 * treated as absent rather than trusted.
 */
export function loadSave<T>(
  key: string,
  version: number,
  fallback: T,
  revive?: (payload: unknown, storedVersion: number | null) => T | null,
): T {
  const raw = readRaw(key)
  if (raw === null) return fallback

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return fallback
  }

  let payload: unknown
  let storedVersion: number | null

  if (isEnvelope(parsed)) {
    payload = parsed.d
    storedVersion = parsed.v
  } else {
    // Pre-envelope value. Some of these carried an inline `version` field;
    // honour it so a caller can tell "old format" from "unknown format".
    payload = parsed
    const inline =
      typeof parsed === 'object' && parsed !== null
        ? (parsed as { version?: unknown }).version
        : undefined
    storedVersion = typeof inline === 'number' ? inline : null
  }

  if (revive) {
    const revived = revive(payload, storedVersion)
    return revived === null ? fallback : revived
  }

  return storedVersion === version ? (payload as T) : fallback
}

/**
 * Writes saved state. Returns whether it landed, for the rare caller that
 * wants to know; ignoring it is fine, which is the point — a failed write
 * must not interrupt play.
 */
export function saveSave(key: string, version: number, data: unknown): boolean {
  let raw: string
  try {
    const envelope: Envelope = { v: version, d: data }
    raw = JSON.stringify(envelope)
  } catch {
    return false
  }
  return writeRaw(key, raw)
}

/**
 * A plain string setting, such as a mute flag, read without letting storage
 * throw: `null` if there is none or storage is denied.
 *
 * In a frame from another origin, a player who blocks third-party cookies is
 * denied storage, and then reading `localStorage` at all throws. Lantern
 * Keeper read its mute flag directly as it loaded, and so did not start.
 */
export function readSetting(key: string): string | null {
  return readRaw(key)
}

/** Writes a plain string setting; a denied or full storage is ignored. */
export function writeSetting(key: string, value: string): boolean {
  return writeRaw(key, value)
}

/** Removes saved state. Safe to call when there is none. */
export function clearSave(key: string): boolean {
  return removeRaw(key)
}

/**
 * Moves a value from an old key to a new one, once (#104).
 *
 * Renaming a storage key on a deployed site silently orphans every existing
 * save: the old key is simply never read again, and the player's progress
 * appears to vanish. This copies the raw string across the first time the new
 * key is found empty, then removes the old one.
 *
 * Raw, not parsed, so it works for envelopes and for the plain `'1'`/`'0'`
 * flags the mute settings use.
 *
 * Safe to call on every startup: once the new key exists this does nothing,
 * and a player who never had the old key is unaffected.
 *
 * @returns whether anything was moved.
 */
export function migrateKey(oldKey: string, newKey: string): boolean {
  if (oldKey === newKey) return false
  // Never clobber a newer value with a stale one.
  if (readRaw(newKey) !== null) return false
  const legacy = readRaw(oldKey)
  if (legacy === null) return false
  if (!writeRaw(newKey, legacy)) {
    // Storage full or disabled. Leaving the old key in place is the right
    // failure: the next startup tries again rather than losing the save.
    return false
  }
  removeRaw(oldKey)
  return true
}

/** Resets Playables cloud state and timers between unit-test cases. */
export function resetStorageForTest(): void {
  clearDebounceTimer()
  cloudMap.clear()
  localModifiedKeys.clear()
  localDeletedKeys.clear()
  cloudState = 'idle'
  cloudDirty = false
  cloudPaused = false
  readyPromise = null
  retryPromise = null
  inFlightSave = null
  unsetPause?.()
  unsetResume?.()
  unsetPause = null
  unsetResume = null
  lifecycleBound = false
}
