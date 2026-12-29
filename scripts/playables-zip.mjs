// YouTube Playables bundle checker and POSIX-path zip packager (#225).
//
//   npm run playables:zip -- potion-sort
//   npm run playables:zip -- tube-runner
//
// Builds `dist-playables/<game>/` via #222 (`scripts/build-playables.mjs`),
// enforces every YouTube Playables Stability and Privacy file rule (sizes,
// file count, allowed filename characters, root `index.html`, relative paths,
// external URLs in HTML/CSS/JS), writes `dist-playables/<game>.zip` with
// guaranteed POSIX `/` entry paths (even on Windows), and verifies the
// generated zip by reading its Central Directory back from disk.
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import {
  ROOT,
  SDK_URL,
  buildPlayables,
  checkPlayablesFiles,
  listBuildableGames,
} from './build-playables.mjs'

export const KIB = 1024
export const MIB = 1024 * 1024

export const WARN_FILE_BYTES = 512 * KIB
export const MAX_FILE_BYTES = 30 * MIB
export const MAX_TOTAL_BYTES = 250 * MIB
export const WARN_INITIAL_BYTES = 15 * MIB
export const MAX_INITIAL_BYTES = 30 * MIB
export const MAX_FILE_COUNT = 8000

/**
 * Short allowlist of non-network URL literals permitted inside bundled JS
 * (XML/SVG DOM namespaces and known engine console banners).
 */
export const JS_URL_ALLOWLIST = new Set([
  'http://www.w3.org/1999/xhtml',
  'http://www.w3.org/2000/svg',
  'http://www.w3.org/1999/xlink',
  'http://www.w3.org/XML/1998/namespace',
  'https://phaser.io',
  // The default for the link in Phaser's console banner. Nothing requests it.
  'https://phaser.io/',
])

/**
 * Strings in bundled JS that look like an absolute path and are not one: the
 * middle of a 1x1 image Phaser builds from base64 to test the canvas.
 */
const JS_NOT_A_PATH = new Set(['/wCKxvRF'])

const ALLOWED_SEGMENT_RE = /^[A-Za-z0-9_.-]+$/
const TEXT_EXT_RE = /\.(html|css|js|mjs|txt|svg|json|map)$/i
const EXTERNAL_SCHEME_RE = /^(?:https?:|wss?:|ftp:|\/\/)/i
const JS_SCHEME_URL_RE = /(?:https?|wss?|ftp):\/\/[^\s"'`<>)]+/gi
const JS_PROTO_REL_URL_RE = /^\/\/[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?:[/:?#]|$)/
const JS_ABS_PATH_RE = /^\/[A-Za-z0-9_.-]/
// Template-literal counter suffixes such as `${round}/8` or `${stars}/3)`.
const JS_FRACTION_SUFFIX_RE = /^\/\d+(?:[\s),:;!?]|$)/
const JS_PARENT_PATH_RE = /(?:^|\/)\.\.\/[A-Za-z0-9_.-]/

/** Formats a byte count cleanly in B, KiB, or MiB for CLI diagnostics. */
export function formatBytes(bytes) {
  if (bytes >= MIB) return `${(bytes / MIB).toFixed(2)} MiB`
  if (bytes >= KIB) return `${(bytes / KIB).toFixed(1)} KiB`
  return `${bytes} B`
}

// --------------------------------------------------------------- JS lexer

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return',
  'case',
  'throw',
  'in',
  'of',
  'instanceof',
  'typeof',
  'void',
  'delete',
  'new',
  'else',
  'do',
  'yield',
  'await',
])

const REGEX_PRECEDING_PUNCT = new Set([
  '(',
  '[',
  '{',
  ',',
  ';',
  ':',
  '?',
  '=',
  '!',
  '&',
  '|',
  '^',
  '~',
  '+',
  '-',
  '*',
  '%',
  '<',
  '>',
  '',
])

/**
 * Extracts string and template-literal text chunks from JavaScript source,
 * skipping `//` comments, `/* ... *\/` comments, and regex literals so scans
 * inspect only real string literals.
 */
export function extractJsStringLiterals(src) {
  const literals = []
  let i = 0
  const n = src.length
  let lastTokenKind = 'punct'
  let lastToken = ''

  const canStartRegex = () =>
    (lastTokenKind === 'punct' && REGEX_PRECEDING_PUNCT.has(lastToken)) ||
    (lastTokenKind === 'ident' && REGEX_PRECEDING_KEYWORDS.has(lastToken))

  while (i < n) {
    const ch = src[i]

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++
      continue
    }

    // Comments
    if (ch === '/' && src[i + 1] === '/') {
      i += 2
      while (i < n && src[i] !== '\n') i++
      continue
    }
    if (ch === '/' && src[i + 1] === '*') {
      i += 2
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++
      i = Math.min(n, i + 2)
      continue
    }

    // Regex literal
    if (ch === '/' && canStartRegex()) {
      i++
      let inClass = false
      while (i < n) {
        const c = src[i]
        if (c === '\\') {
          i += 2
          continue
        }
        if (c === '[') inClass = true
        else if (c === ']') inClass = false
        else if (c === '/' && !inClass) {
          i++
          while (i < n && /[a-z]/i.test(src[i])) i++
          break
        } else if (c === '\n') {
          break
        }
        i++
      }
      lastTokenKind = 'value'
      lastToken = 'regex'
      continue
    }

    // Single or double quoted string literal
    if (ch === '"' || ch === "'") {
      const quote = ch
      i++
      let value = ''
      while (i < n && src[i] !== quote) {
        if (src[i] === '\\' && i + 1 < n) {
          const next = src[i + 1]
          if (next === 'n') value += '\n'
          else if (next === 'r') value += '\r'
          else if (next === 't') value += '\t'
          else value += next
          i += 2
          continue
        }
        value += src[i]
        i++
      }
      if (i < n) i++
      literals.push(value)
      lastTokenKind = 'value'
      lastToken = 'string'
      continue
    }

    // Template literal (collect each static chunk; skip `${...}` expressions into normal scan)
    if (ch === '`') {
      i++
      let chunk = ''
      while (i < n && src[i] !== '`') {
        if (src[i] === '\\' && i + 1 < n) {
          chunk += src[i + 1]
          i += 2
          continue
        }
        if (src[i] === '$' && src[i + 1] === '{') {
          if (chunk) literals.push(chunk)
          chunk = ''
          i += 2
          // Recursively scan expression until matching `}`
          let depth = 1
          const start = i
          while (i < n && depth > 0) {
            const c = src[i]
            if (c === '"' || c === "'" || c === '`') {
              const q = c
              i++
              while (i < n && src[i] !== q) {
                if (src[i] === '\\') i++
                i++
              }
              if (i < n) i++
              continue
            }
            if (c === '{') depth++
            else if (c === '}') {
              depth--
              if (depth === 0) break
            }
            i++
          }
          for (const inner of extractJsStringLiterals(src.slice(start, i))) {
            literals.push(inner)
          }
          if (i < n && src[i] === '}') i++
          continue
        }
        chunk += src[i]
        i++
      }
      if (chunk) literals.push(chunk)
      if (i < n) i++
      lastTokenKind = 'value'
      lastToken = 'template'
      continue
    }

    // Identifiers & keywords
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i
      i++
      while (i < n && /[A-Za-z0-9_$]/.test(src[i])) i++
      lastTokenKind = 'ident'
      lastToken = src.slice(start, i)
      continue
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      i++
      while (i < n && /[0-9a-fA-FxXoObBn._eE]/.test(src[i])) i++
      lastTokenKind = 'value'
      lastToken = 'number'
      continue
    }

    // Punctuation
    lastTokenKind = 'punct'
    lastToken = ch
    i++
  }

  return literals
}

// ------------------------------------------------------------ bundle checks

function normalizeEntries(input) {
  if (Array.isArray(input)) {
    return input.map((entry) => {
      const hasData = entry.data instanceof Uint8Array
      const hasContent = typeof entry.content === 'string' || entry.content instanceof Uint8Array
      const content =
        typeof entry.content === 'string'
          ? entry.content
          : entry.content instanceof Uint8Array
            ? TEXT_EXT_RE.test(entry.path)
              ? Buffer.from(entry.content).toString('utf8')
              : '<binary>'
            : hasData && TEXT_EXT_RE.test(entry.path)
              ? Buffer.from(entry.data).toString('utf8')
              : hasData
                ? '<binary>'
                : ''
      const size =
        typeof entry.size === 'number'
          ? entry.size
          : hasData
            ? entry.data.byteLength
            : hasContent
              ? typeof entry.content === 'string'
                ? Buffer.byteLength(entry.content, 'utf8')
                : entry.content.byteLength
              : 0
      return { path: entry.path, size, content }
    })
  }
  return Object.entries(input).map(([path, value]) => {
    const content =
      typeof value === 'string'
        ? value
        : TEXT_EXT_RE.test(path)
          ? Buffer.from(value).toString('utf8')
          : '<binary>'
    const size =
      typeof value === 'string' ? Buffer.byteLength(value, 'utf8') : value.byteLength
    return { path, size, content }
  })
}

function stripHtmlComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, '')
}

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

function findHtmlExternalUrls(html, { allowSdk = true } = {}) {
  const clean = stripHtmlComments(html)
  const bad = []
  const tagRe = /<([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g
  let tagMatch
  while ((tagMatch = tagRe.exec(clean))) {
    const tagName = tagMatch[1].toLowerCase()
    const attrs = tagMatch[2]
    const attrRe = /\b(src|href|poster|action|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi
    let attrMatch
    while ((attrMatch = attrRe.exec(attrs))) {
      const attrName = attrMatch[1].toLowerCase()
      const rawValue = (attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? '').trim()
      const candidates =
        attrName === 'srcset'
          ? rawValue
              .split(',')
              .map((part) => part.trim().split(/\s+/)[0] ?? '')
              .filter(Boolean)
          : [rawValue]
      for (const val of candidates) {
        if (!EXTERNAL_SCHEME_RE.test(val)) continue
        const isSdkScript = allowSdk && tagName === 'script' && attrName === 'src' && val === SDK_URL
        if (!isSdkScript) {
          bad.push(`<${tagName} ${attrName}="${val}">`)
        }
      }
    }
  }
  return bad
}

function findCssExternalUrls(css) {
  const clean = stripCssComments(css)
  const bad = []
  const urlRe = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s"']+))\s*\)/gi
  let m
  while ((m = urlRe.exec(clean))) {
    const val = (m[1] ?? m[2] ?? m[3] ?? '').trim()
    if (EXTERNAL_SCHEME_RE.test(val)) bad.push(val)
  }
  const importRe = /@import\s+(?:url\(\s*)?(?:"([^"]*)"|'([^']*)')/gi
  while ((m = importRe.exec(clean))) {
    const val = (m[1] ?? m[2] ?? '').trim()
    if (EXTERNAL_SCHEME_RE.test(val)) bad.push(`@import ${val}`)
  }
  return bad
}

function findAbsolutePaths(entries) {
  const hits = []
  for (const { path, content } of entries) {
    if (typeof content !== 'string') continue
    if (/\.html$/i.test(path)) {
      const clean = stripHtmlComments(content)
      const attrRe = /\b(?:src|href|poster|action|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi
      let m
      while ((m = attrRe.exec(clean))) {
        const val = (m[1] ?? m[2] ?? '').trim()
        if (/^\/(?!\/)|\.\.\//.test(val)) {
          hits.push(`${path}: ${val}`)
        }
      }
    } else if (/\.css$/i.test(path)) {
      const clean = stripCssComments(content)
      const urlRe = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s"']+))\s*\)/gi
      let m
      while ((m = urlRe.exec(clean))) {
        const val = (m[1] ?? m[2] ?? m[3] ?? '').trim()
        if (/^\/(?!\/)|\.\.\//.test(val)) {
          hits.push(`${path}: url(${val})`)
        }
      }
      const importRe = /@import\s+(?:url\(\s*)?(?:"([^"]*)"|'([^']*)')/gi
      while ((m = importRe.exec(clean))) {
        const val = (m[1] ?? m[2] ?? '').trim()
        if (/^\/(?!\/)|\.\.\//.test(val)) {
          hits.push(`${path}: @import ${val}`)
        }
      }
    } else if (/\.(js|mjs)$/i.test(path)) {
      for (const lit of extractJsStringLiterals(content)) {
        const trimmed = lit.trim()
        if (JS_NOT_A_PATH.has(trimmed) || JS_FRACTION_SUFFIX_RE.test(trimmed)) continue
        if (JS_ABS_PATH_RE.test(trimmed) || JS_PARENT_PATH_RE.test(trimmed)) {
          hits.push(`${path}: ${JSON.stringify(trimmed.slice(0, 60))}`)
        }
      }
    }
  }
  return hits
}

function findDisallowedJsUrls(entries, allowlist = JS_URL_ALLOWLIST) {
  const bad = []
  for (const { path, content } of entries) {
    if (!/\.(js|mjs)$/i.test(path) || typeof content !== 'string') continue
    for (const lit of extractJsStringLiterals(content)) {
      for (const m of lit.matchAll(JS_SCHEME_URL_RE)) {
        const url = m[0].replace(/[.,;]+$/, '')
        if (!allowlist.has(url)) {
          bad.push(`${path}: ${url}`)
        }
      }
      const trimmed = lit.trim()
      if (JS_PROTO_REL_URL_RE.test(trimmed)) {
        bad.push(`${path}: ${trimmed}`)
      }
    }
  }
  return bad
}

function findBadFilenames(entries) {
  const bad = []
  for (const { path } of entries) {
    if (path.includes('\\') || path.startsWith('/') || path.endsWith('/')) {
      bad.push(path)
      continue
    }
    const segments = path.split('/')
    const invalid = segments.some(
      (seg) => seg.length === 0 || seg === '.' || seg === '..' || !ALLOWED_SEGMENT_RE.test(seg),
    )
    if (invalid) bad.push(path)
  }
  return bad
}

/**
 * Runs every standalone bundle check over an in-memory list (or path map) of
 * bundle files. Pure and read-only for unit tests.
 *
 * When `requireSdk` is `true` (default, YouTube Playables), allows and requires
 * the YouTube Playables SDK script tag. When `false` (generic web portals),
 * rejects the SDK tag and any other external URL in HTML.
 */
export function checkPlayablesBundle(
  input,
  { initialFiles, jsUrlAllowlist = JS_URL_ALLOWLIST, requireSdk = true } = {},
) {
  const entries = normalizeEntries(input).sort((a, b) => a.path.localeCompare(b.path))
  const fileMap = Object.fromEntries(entries.map((e) => [e.path, e.content]))

  // Reuse #222's structural HTML/SDK/CSP/local-ref/back-link/notices checks,
  // replacing its basic absolute-path check with #225's stricter check below.
  const baseChecks = checkPlayablesFiles(fileMap, { requireSdk }).filter(
    (c) => c.name !== 'no absolute or parent-escaping asset path in HTML, CSS or JS',
  )

  const checks = [...baseChecks]
  const warnings = []
  const rule = (name, pass, note) => checks.push({ name, pass, note })

  // 1. Sizes & counts
  let totalBytes = 0
  let largestFile = null
  const overMaxFiles = []
  const overWarnFiles = []

  for (const entry of entries) {
    totalBytes += entry.size
    if (!largestFile || entry.size > largestFile.size) {
      largestFile = { path: entry.path, size: entry.size }
    }
    if (entry.size > MAX_FILE_BYTES) {
      overMaxFiles.push(`${entry.path} (${formatBytes(entry.size)})`)
    } else if (entry.size > WARN_FILE_BYTES) {
      overWarnFiles.push(`${entry.path} (${formatBytes(entry.size)} > 512 KiB)`)
    }
  }

  rule(
    'no file exceeds 30 MiB',
    overMaxFiles.length === 0,
    overMaxFiles.length
      ? overMaxFiles.join(', ')
      : largestFile
        ? `largest ${largestFile.path} (${formatBytes(largestFile.size)})`
        : '0 files',
  )
  for (const w of overWarnFiles) {
    warnings.push({ name: 'file over 512 KiB guideline', note: w })
  }

  rule(
    'total bundle size is at most 250 MiB',
    totalBytes <= MAX_TOTAL_BYTES,
    formatBytes(totalBytes),
  )

  const initialSet = initialFiles ? new Set(initialFiles) : null
  const initialBytes = initialSet
    ? entries.filter((e) => initialSet.has(e.path)).reduce((sum, e) => sum + e.size, 0)
    : totalBytes

  rule(
    'initial download is at most 30 MiB',
    initialBytes <= MAX_INITIAL_BYTES,
    `${formatBytes(initialBytes)}${initialSet ? ` across ${initialSet.size} file(s)` : ' (all bundle files)'}`,
  )
  if (initialBytes > WARN_INITIAL_BYTES && initialBytes <= MAX_INITIAL_BYTES) {
    warnings.push({
      name: 'initial download over 15 MiB guideline',
      note: `${formatBytes(initialBytes)} > 15 MiB`,
    })
  }

  rule(
    'bundle has at most 8,000 files',
    entries.length <= MAX_FILE_COUNT,
    `${entries.length} file(s)`,
  )

  // 2. Allowed filename characters
  const badNames = findBadFilenames(entries)
  rule(
    'every file name uses only letters, digits, _, - and .',
    badNames.length === 0,
    badNames.length ? badNames.slice(0, 8).join(', ') : `${entries.length} valid path(s)`,
  )

  // 3. Absolute or parent-escaping paths in HTML, CSS or JS
  const absHits = findAbsolutePaths(entries)
  rule(
    'no absolute or parent-escaping path in HTML, CSS or JS',
    absHits.length === 0,
    absHits.length ? absHits.slice(0, 8).join('; ') : undefined,
  )

  // 4. External URLs in HTML src/href and CSS url()/@import
  const externalAssetUrls = []
  for (const { path, content } of entries) {
    if (typeof content !== 'string') continue
    if (/\.html$/i.test(path)) {
      for (const hit of findHtmlExternalUrls(content, { allowSdk: requireSdk })) {
        externalAssetUrls.push(`${path}: ${hit}`)
      }
    } else if (/\.css$/i.test(path)) {
      for (const hit of findCssExternalUrls(content)) externalAssetUrls.push(`${path}: ${hit}`)
    }
  }
  rule(
    requireSdk
      ? 'no URL in HTML src/href or CSS url() other than the YouTube SDK'
      : 'no external URL in HTML src/href or CSS url()',
    externalAssetUrls.length === 0,
    externalAssetUrls.length ? externalAssetUrls.slice(0, 8).join('; ') : undefined,
  )

  // 5. External URL literals in JS outside allowlist
  const badJsUrls = findDisallowedJsUrls(entries, jsUrlAllowlist)
  rule(
    'no unallowlisted URL literal in JS',
    badJsUrls.length === 0,
    badJsUrls.length ? badJsUrls.slice(0, 8).join('; ') : undefined,
  )

  return {
    ok: checks.every((c) => c.pass),
    checks,
    warnings,
    stats: {
      fileCount: entries.length,
      totalBytes,
      initialBytes,
      largestFile,
    },
  }
}

// --------------------------------------------------- pure POSIX ZIP codec

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

export function crc32(data) {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

/**
 * Builds a standard PKZIP archive in memory using guaranteed POSIX `/` paths
 * and UTF-8 filenames (`flags = 0x0800`), avoiding Windows `Compress-Archive`
 * backslash bugs.
 *
 * `allowUnsafePaths` is strictly for unit tests crafting broken archives to
 * prove `checkPlayablesZip` rejects them.
 */
export function createZipBuffer(entries, { allowUnsafePaths = false } = {}) {
  const sorted = [...entries].sort((a, b) => a.path.localeCompare(b.path))
  const localParts = []
  const centralParts = []
  let offset = 0

  // Deterministic DOS timestamp (2026-01-01 00:00:00) for reproducible zips.
  const dosTime = 0
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1

  for (const entry of sorted) {
    const name = entry.path
    if (!allowUnsafePaths) {
      if (name.includes('\\') || name.startsWith('/') || name.split('/').includes('..')) {
        throw new Error(`Refusing to zip unsafe entry path: "${name}"`)
      }
    }

    const raw =
      entry.data instanceof Uint8Array
        ? Buffer.from(entry.data)
        : Buffer.from(String(entry.content ?? ''), 'utf8')
    const nameBuf = Buffer.from(name, 'utf8')
    const checksum = crc32(raw)
    const deflated = deflateRawSync(raw, { level: 9 })
    const useDeflate = deflated.length < raw.length
    const method = useDeflate ? 8 : 0
    const payload = useDeflate ? deflated : raw
    const flags = 0x0800 // UTF-8 filename encoding

    // Local File Header (30 bytes + name)
    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4) // version needed: 2.0
    localHeader.writeUInt16LE(flags, 6)
    localHeader.writeUInt16LE(method, 8)
    localHeader.writeUInt16LE(dosTime, 10)
    localHeader.writeUInt16LE(dosDate, 12)
    localHeader.writeUInt32LE(checksum, 14)
    localHeader.writeUInt32LE(payload.length, 18)
    localHeader.writeUInt32LE(raw.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28) // extra length

    localParts.push(localHeader, nameBuf, payload)

    // Central Directory Header (46 bytes + name)
    const cdHeader = Buffer.alloc(46)
    cdHeader.writeUInt32LE(0x02014b50, 0)
    cdHeader.writeUInt16LE((3 << 8) | 20, 4) // version made by: UNIX (3), 2.0
    cdHeader.writeUInt16LE(20, 6) // version needed: 2.0
    cdHeader.writeUInt16LE(flags, 8)
    cdHeader.writeUInt16LE(method, 10)
    cdHeader.writeUInt16LE(dosTime, 12)
    cdHeader.writeUInt16LE(dosDate, 14)
    cdHeader.writeUInt32LE(checksum, 16)
    cdHeader.writeUInt32LE(payload.length, 20)
    cdHeader.writeUInt32LE(raw.length, 24)
    cdHeader.writeUInt16LE(nameBuf.length, 28)
    cdHeader.writeUInt16LE(0, 30) // extra length
    cdHeader.writeUInt16LE(0, 32) // comment length
    cdHeader.writeUInt16LE(0, 34) // disk number
    cdHeader.writeUInt16LE(0, 36) // internal attrs
    cdHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38) // external POSIX mode -rw-r--r--
    cdHeader.writeUInt32LE(offset, 42)

    centralParts.push(cdHeader, nameBuf)
    offset += localHeader.length + nameBuf.length + payload.length
  }

  const centralDir = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4) // disk number
  eocd.writeUInt16LE(0, 6) // CD start disk
  eocd.writeUInt16LE(sorted.length, 8)
  eocd.writeUInt16LE(sorted.length, 10)
  eocd.writeUInt32LE(centralDir.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20) // comment length

  return Buffer.concat([...localParts, centralDir, eocd])
}

/**
 * Parses a ZIP buffer's Central Directory directly (preserving raw entry names
 * without rewriting `\` to `/`) and returns entry metadata plus an `extract()`
 * helper that verifies CRC-32 and uncompressed length.
 */
export function readZipCentralDirectory(zipInput) {
  const buf = Buffer.from(zipInput)
  if (buf.length < 22) throw new Error('zip too small to contain EOCD')

  const minEocdPos = Math.max(0, buf.length - 22 - 0xffff)
  let eocdPos = -1
  for (let i = buf.length - 22; i >= minEocdPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      const commentLen = buf.readUInt16LE(i + 20)
      if (i + 22 + commentLen === buf.length) {
        eocdPos = i
        break
      }
    }
  }
  if (eocdPos === -1) throw new Error('missing zip End of Central Directory signature')

  const totalEntries = buf.readUInt16LE(eocdPos + 10)
  const cdSize = buf.readUInt32LE(eocdPos + 12)
  const cdOffset = buf.readUInt32LE(eocdPos + 16)
  if (cdOffset + cdSize > eocdPos) {
    throw new Error('zip Central Directory extends past EOCD')
  }

  const entries = []
  let pos = cdOffset
  for (let idx = 0; idx < totalEntries; idx++) {
    if (pos + 46 > cdOffset + cdSize || buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error(`corrupt Central Directory header at entry ${idx}`)
    }
    const method = buf.readUInt16LE(pos + 10)
    const expectedCrc = buf.readUInt32LE(pos + 16)
    const compressedSize = buf.readUInt32LE(pos + 20)
    const uncompressedSize = buf.readUInt32LE(pos + 24)
    const nameLen = buf.readUInt16LE(pos + 28)
    const extraLen = buf.readUInt16LE(pos + 30)
    const commentLen = buf.readUInt16LE(pos + 32)
    const localHeaderOffset = buf.readUInt32LE(pos + 42)
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8')

    entries.push({
      name,
      method,
      crc32: expectedCrc,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      extract() {
        if (
          localHeaderOffset + 30 > buf.length ||
          buf.readUInt32LE(localHeaderOffset) !== 0x04034b50
        ) {
          throw new Error(`missing Local File Header for "${name}"`)
        }
        const localNameLen = buf.readUInt16LE(localHeaderOffset + 26)
        const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28)
        const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen
        const dataEnd = dataStart + compressedSize
        if (dataEnd > buf.length) {
          throw new Error(`truncated entry payload for "${name}"`)
        }
        const payload = buf.subarray(dataStart, dataEnd)
        let raw
        if (method === 0) raw = Buffer.from(payload)
        else if (method === 8) raw = inflateRawSync(payload)
        else throw new Error(`unsupported zip compression method ${method} for "${name}"`)

        if (raw.length !== uncompressedSize) {
          throw new Error(
            `size mismatch for "${name}": got ${raw.length}, expected ${uncompressedSize}`,
          )
        }
        const actualCrc = crc32(raw)
        if (actualCrc !== expectedCrc) {
          throw new Error(
            `CRC-32 mismatch for "${name}": got ${actualCrc.toString(16)}, expected ${expectedCrc.toString(16)}`,
          )
        }
        return raw
      },
    })

    pos += 46 + nameLen + extraLen + commentLen
  }

  return entries
}

/**
 * Verifies a generated Playables zip archive directly via its Central
 * Directory: POSIX `/` paths, root `index.html` (no top-level wrapper folder),
 * no unsafe or duplicate paths, and clean CRC-verified extraction.
 */
export function checkPlayablesZip(zipBuf) {
  const checks = []
  const rule = (name, pass, note) => checks.push({ name, pass, note })

  let entries
  try {
    entries = readZipCentralDirectory(zipBuf)
    rule('zip archive is readable', entries.length > 0, `${entries.length} entry(ies)`)
  } catch (err) {
    rule('zip archive is readable', false, err instanceof Error ? err.message : String(err))
    return { ok: false, checks, entries: [] }
  }

  const names = entries.map((e) => e.name)

  const backslashHits = names.filter((n) => n.includes('\\'))
  rule(
    'every zip entry uses POSIX forward slashes (/)',
    backslashHits.length === 0,
    backslashHits.length ? backslashHits.slice(0, 8).join(', ') : `${names.length} POSIX path(s)`,
  )

  const unsafeHits = names.filter(
    (n) => n.startsWith('/') || /^[A-Za-z]:/.test(n) || n.split(/[\\/]/).includes('..'),
  )
  rule(
    'no zip entry has a leading slash, drive prefix, or parent segment',
    unsafeHits.length === 0,
    unsafeHits.length ? unsafeHits.slice(0, 8).join(', ') : undefined,
  )

  const hasRootIndex = names.includes('index.html')
  const nestedIndex = names.find((n) => /(?:^|\/)index\.html$/i.test(n) && n !== 'index.html')
  rule(
    'index.html sits at the zip root (not inside a top-level folder)',
    hasRootIndex,
    hasRootIndex
      ? 'index.html at root'
      : nestedIndex
        ? `found "${nestedIndex}" inside a subdirectory instead of root "index.html"`
        : 'missing index.html',
  )

  const seen = new Set()
  const dupes = []
  for (const n of names) {
    if (seen.has(n)) dupes.push(n)
    seen.add(n)
  }
  rule(
    'no duplicate zip entry paths',
    dupes.length === 0,
    dupes.length ? dupes.join(', ') : undefined,
  )

  const corrupt = []
  for (const entry of entries) {
    try {
      entry.extract()
    } catch (err) {
      corrupt.push(`${entry.name}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  rule(
    'every zip entry extracts cleanly with matching CRC-32',
    corrupt.length === 0,
    corrupt.length ? corrupt.slice(0, 5).join('; ') : `${entries.length} verified`,
  )

  return {
    ok: checks.every((c) => c.pass),
    checks,
    entries,
  }
}

// --------------------------------------------------- filesystem & packaging

/** Reads every file under `dir` with exact raw bytes and POSIX relative paths. */
export function readPlayablesEntriesFromDir(dir, base = dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      readPlayablesEntriesFromDir(full, base, out)
    } else {
      const path = relative(base, full).replaceAll('\\', '/')
      const data = readFileSync(full)
      const ext = extname(entry).toLowerCase()
      const content = TEXT_EXT_RE.test(ext) ? data.toString('utf8') : '<binary>'
      out.push({ path, size: data.byteLength, data, content })
    }
  }
  return out.sort((a, b) => a.path.localeCompare(b.path))
}

/**
 * Runs #222's Playables build, enforces all #225 bundle checks, writes
 * `dist-playables/<game>.zip`, and verifies the generated zip's Central
 * Directory from disk.
 */
export async function packPlayables(
  game,
  {
    root = ROOT,
    outDir = join(root, 'dist-playables', game),
    zipPath = join(root, 'dist-playables', `${game}.zip`),
    buildOptions = {},
  } = {},
) {
  await buildPlayables(game, { root, outDir, ...buildOptions })
  if (!existsSync(outDir)) {
    throw new Error(`Build output directory missing: ${outDir}`)
  }

  const entries = readPlayablesEntriesFromDir(outDir)
  const bundleReport = checkPlayablesBundle(entries)
  if (!bundleReport.ok) {
    rmSync(zipPath, { force: true })
    return { ok: false, outDir, zipPath, bundleReport, zipReport: null, zipBytes: 0 }
  }

  const zipBuf = createZipBuffer(entries)
  writeFileSync(zipPath, zipBuf)

  const verifiedBuf = readFileSync(zipPath)
  const zipReport = checkPlayablesZip(verifiedBuf)

  return {
    ok: bundleReport.ok && zipReport.ok,
    outDir,
    zipPath,
    bundleReport,
    zipReport,
    zipBytes: verifiedBuf.byteLength,
  }
}

// ---------------------------------------------------------------------- CLI

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  const args = process.argv.slice(2).filter((a) => a !== '--')
  const game = args[0]
  if (!game) {
    console.error('Usage: npm run playables:zip -- <game>')
    console.error(`Available: ${listBuildableGames().join(', ')}`)
    process.exit(1)
  }

  try {
    const result = await packPlayables(game)
    const relOut = relative(ROOT, result.outDir).replaceAll('\\', '/')
    const relZip = relative(ROOT, result.zipPath).replaceAll('\\', '/')

    console.log(`\nChecked ${relOut}:`)
    for (const c of result.bundleReport.checks) {
      console.log(`  ${c.pass ? 'ok  ' : 'FAIL'} ${c.name}${c.note ? ' — ' + c.note : ''}`)
    }
    for (const w of result.bundleReport.warnings) {
      console.log(`  WARN ${w.name} — ${w.note}`)
    }

    if (result.zipReport) {
      console.log(`\nWrote ${relZip} (${formatBytes(result.zipBytes)}):`)
      for (const c of result.zipReport.checks) {
        console.log(`  ${c.pass ? 'ok  ' : 'FAIL'} ${c.name}${c.note ? ' — ' + c.note : ''}`)
      }
    }

    if (!result.ok) process.exit(1)
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    process.exit(1)
  }
}
