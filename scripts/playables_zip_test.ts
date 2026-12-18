// Pure unit checks for the YouTube Playables bundle checker and POSIX zip
// packager (`scripts/playables-zip.mjs`, #225).
//
//   npx tsx scripts/playables_zip_test.ts
//
// Read-only and in-memory (no files written, no wall-clock checks), safe to
// run beside every other unit check in `qa/units/run.mjs`. Every #225 rule has
// an explicit staged violation that must turn the check red.
import {
  SDK_SCRIPT_TAG,
  SDK_URL,
  formatThirdPartyNotices,
  readPackageNotice,
} from './build-playables.mjs'
import {
  KIB,
  MAX_FILE_BYTES,
  MAX_FILE_COUNT,
  MAX_INITIAL_BYTES,
  MAX_TOTAL_BYTES,
  MIB,
  WARN_FILE_BYTES,
  WARN_INITIAL_BYTES,
  checkPlayablesBundle,
  checkPlayablesZip,
  createZipBuffer,
  extractJsStringLiterals,
  readZipCentralDirectory,
} from './playables-zip.mjs'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

console.log('\nscripts/playables_zip_test.ts')

const VALID_NOTICES = formatThirdPartyNotices({ packages: [readPackageNotice('three')] })

interface EntrySpec {
  path: string
  content?: string
  data?: Uint8Array
  size?: number
}

function makeValidEntries(): EntrySpec[] {
  return [
    {
      path: 'index.html',
      content: [
        '<!doctype html>',
        '<html lang="en">',
        '  <head>',
        '    <meta charset="UTF-8" />',
        '    <link rel="icon" type="image/svg+xml" href="./favicon.svg" />',
        '    <title>Test Playable</title>',
        `    ${SDK_SCRIPT_TAG}`,
        '    <script type="module" crossorigin src="./assets/index-123.js"></script>',
        '    <link rel="modulepreload" crossorigin href="./assets/three-456.js">',
        '    <link rel="stylesheet" crossorigin href="./assets/index-123.css">',
        '  </head>',
        '  <body><div id="stage"></div></body>',
        '</html>',
      ].join('\n'),
    },
    { path: 'favicon.svg', content: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' },
    { path: 'THIRD_PARTY_NOTICES.txt', content: VALID_NOTICES },
    { path: 'assets/index-123.css', content: 'body { margin: 0; background: #111; }' },
    {
      path: 'assets/index-123.js',
      content: [
        '// comment mentioning https://example.com and /assets/ignored.png must be ignored',
        'const label = "Level 1/100";',
        'const re = /https:\\/\\/example\\.com\\/["\']/g;',
        'const svgNs = "http://www.w3.org/2000/svg";',
        'console.log(label, re, svgNs);',
      ].join('\n'),
    },
    {
      path: 'assets/three-456.js',
      content: 'export const NS = "http://www.w3.org/1999/xhtml";',
      size: 496_507,
    },
  ]
}

const failedNames = (entries: EntrySpec[], opts?: { initialFiles?: string[] }) =>
  checkPlayablesBundle(entries, opts)
    .checks.filter((c) => !c.pass)
    .map((c) => c.name)

// --- 1. Baseline valid bundle ---------------------------------------------

{
  const report = checkPlayablesBundle(makeValidEntries())
  check(
    'valid Playables bundle passes every #225 rule with zero warnings',
    report.ok && report.warnings.length === 0,
    report.ok
      ? `${report.stats.fileCount} files, ${report.stats.totalBytes} B`
      : report.checks
          .filter((c) => !c.pass)
          .map((c) => `${c.name}: ${c.note}`)
          .join('; '),
  )
}

// --- 2. JS lexer ignores comments & regexes, extracts strings & templates -

{
  const lits = extractJsStringLiterals([
    '// "https://ignored-line.example"',
    '/* "https://ignored-block.example" */',
    'const r = /"https:\\/\\/ignored-regex\\.example"/g;',
    'const a = "https://real-one.example";',
    "const b = '/assets/bad.png';",
    'const c = `https://real-tpl.example/${"nested"}`;',
  ].join('\n'))
  check(
    'JS string extractor skips comments and regexes while capturing strings and templates',
    lits.includes('https://real-one.example') &&
      lits.includes('/assets/bad.png') &&
      lits.includes('https://real-tpl.example/') &&
      lits.includes('nested') &&
      !lits.some((s) => s.includes('ignored')),
    JSON.stringify(lits),
  )
}

// --- 3. File size, total size, initial download, and file count rules -----

// 512 KiB warning (e.g. a 537,564-byte three.js chunk) warns without failing.
{
  const entries = makeValidEntries()
  const three = entries.find((e) => e.path === 'assets/three-456.js')!
  three.size = 537_564
  const report = checkPlayablesBundle(entries)
  check(
    'file over 512 KiB (537,564 B three.js chunk) passes with named warning',
    report.ok &&
      report.warnings.some(
        (w) => w.name.includes('512 KiB') && w.note.includes('assets/three-456.js'),
      ),
    report.warnings.map((w) => `${w.name}: ${w.note}`).join('; '),
  )
}

// Boundary: exact 512 KiB does not warn.
{
  const entries = makeValidEntries()
  entries.find((e) => e.path === 'assets/three-456.js')!.size = WARN_FILE_BYTES
  const report = checkPlayablesBundle(entries)
  check('file at exact 512 KiB boundary emits no warning', report.ok && report.warnings.length === 0)
}

// Staged violation: single file over 30 MiB fails.
{
  const entries = makeValidEntries()
  entries.push({ path: 'assets/huge.bin', size: MAX_FILE_BYTES + 1 })
  const fails = failedNames(entries)
  check(
    'staged violation: single file over 30 MiB fails',
    fails.includes('no file exceeds 30 MiB'),
    fails.join('; '),
  )
}

// Staged violation: total bundle over 250 MiB fails.
{
  const entries = makeValidEntries()
  for (let i = 0; i < 10; i++) {
    entries.push({ path: `assets/pack_${i}.bin`, size: 26 * MIB })
  }
  const fails = failedNames(entries, { initialFiles: ['index.html', 'assets/index-123.js'] })
  check(
    'staged violation: total bundle over 250 MiB fails',
    fails.includes('total bundle size is at most 250 MiB') &&
      !fails.includes('no file exceeds 30 MiB') &&
      !fails.includes('initial download is at most 30 MiB'),
    fails.join('; '),
  )
}

// Initial download over 15 MiB warns without failing; over 30 MiB fails.
{
  const warnEntries = makeValidEntries()
  warnEntries.push({ path: 'assets/level_a.bin', size: WARN_INITIAL_BYTES + KIB })
  const warnReport = checkPlayablesBundle(warnEntries)
  check(
    'initial download over 15 MiB passes with warning',
    warnReport.ok && warnReport.warnings.some((w) => w.name.includes('15 MiB')),
    warnReport.warnings.map((w) => `${w.name}: ${w.note}`).join('; '),
  )

  const failEntries = makeValidEntries()
  failEntries.push({ path: 'assets/part1.bin', size: 16 * MIB })
  failEntries.push({ path: 'assets/part2.bin', size: 15 * MIB })
  const failReport = checkPlayablesBundle(failEntries)
  check(
    'staged violation: initial download over 30 MiB fails (while individual files <= 30 MiB)',
    !failReport.ok &&
      failReport.checks.some((c) => c.name === 'initial download is at most 30 MiB' && !c.pass) &&
      failReport.checks.some((c) => c.name === 'no file exceeds 30 MiB' && c.pass),
    `initial=${failReport.stats.initialBytes}, max=${MAX_INITIAL_BYTES}`,
  )

  // With explicit `initialFiles` excluding lazy packs, initial download passes.
  const lazyReport = checkPlayablesBundle(failEntries, {
    initialFiles: ['index.html', 'assets/index-123.js', 'assets/three-456.js'],
  })
  check(
    'explicit initialFiles scopes initial download check to pre-gameReady assets',
    lazyReport.ok && lazyReport.stats.initialBytes < 1 * MIB,
  )
}

// Staged violation: over 8,000 files fails.
{
  const entries = makeValidEntries()
  const extra = MAX_FILE_COUNT + 1 - entries.length
  for (let i = 0; i < extra; i++) {
    entries.push({ path: `assets/f_${i}.txt`, size: 1 })
  }
  const fails = failedNames(entries)
  check(
    'staged violation: more than 8,000 files fails',
    fails.includes('bundle has at most 8,000 files'),
    `count=${entries.length}, totalMax=${MAX_TOTAL_BYTES}`,
  )
}

// --- 4. Filename character rules ------------------------------------------

for (const badPath of [
  'assets/my file.js',
  'assets/café.png',
  'assets/icon(1).svg',
  'assets/@scope.js',
  'bad dir/file.txt',
]) {
  const entries = makeValidEntries()
  entries.push({ path: badPath, content: 'x' })
  const fails = failedNames(entries)
  check(
    `staged violation: disallowed file name "${badPath}" fails`,
    fails.includes('every file name uses only letters, digits, _, - and .'),
  )
}

// --- 5. Root index.html ---------------------------------------------------

{
  const entries = makeValidEntries().filter((e) => e.path !== 'index.html')
  check(
    'staged violation: missing root index.html fails',
    failedNames(entries).includes('index.html exists at root'),
  )
}

// --- 6. Absolute and parent-escaping paths in HTML, CSS, and JS -----------

{
  // HTML absolute src
  const htmlAbs = makeValidEntries()
  htmlAbs[0].content = htmlAbs[0].content!.replace('./assets/index-123.js', '/assets/index-123.js')
  check(
    'staged violation: absolute path in HTML fails',
    failedNames(htmlAbs).includes('no absolute or parent-escaping path in HTML, CSS or JS'),
  )

  // CSS absolute url() and @import
  const cssAbs = makeValidEntries()
  cssAbs.find((e) => e.path.endsWith('.css'))!.content = 'body { background: url("/img/bg.png"); }'
  check(
    'staged violation: absolute CSS url() fails',
    failedNames(cssAbs).includes('no absolute or parent-escaping path in HTML, CSS or JS'),
  )

  const cssImportAbs = makeValidEntries()
  cssImportAbs.find((e) => e.path.endsWith('.css'))!.content = '@import "/theme/base.css";'
  check(
    'staged violation: absolute CSS @import fails',
    failedNames(cssImportAbs).includes('no absolute or parent-escaping path in HTML, CSS or JS'),
  )

  // JS absolute path literal and parent-escaping literal
  const jsAbs = makeValidEntries()
  jsAbs.find((e) => e.path === 'assets/index-123.js')!.content = 'fetch("/api/leaderboard")'
  check(
    'staged violation: absolute path literal in JS fails',
    failedNames(jsAbs).includes('no absolute or parent-escaping path in HTML, CSS or JS'),
  )

  const jsParent = makeValidEntries()
  jsParent.find((e) => e.path === 'assets/index-123.js')!.content = 'const p = "../favicon.svg"'
  check(
    'staged violation: parent-escaping path literal in JS fails',
    failedNames(jsParent).includes('no absolute or parent-escaping path in HTML, CSS or JS'),
  )
}

// --- 7. External URLs in HTML src/href and CSS url() ----------------------

{
  // HTML external script src (non-SDK)
  const extScript = makeValidEntries()
  extScript[0].content = extScript[0].content!.replace(
    '</head>',
    '    <script src="https://cdn.example.com/lib.js"></script>\n  </head>',
  )
  check(
    'staged violation: external HTML <script src> fails',
    failedNames(extScript).includes('no URL in HTML src/href or CSS url() other than the YouTube SDK'),
  )

  // HTML external stylesheet href
  const extHref = makeValidEntries()
  extHref[0].content = extHref[0].content!.replace(
    '</head>',
    '    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter" />\n  </head>',
  )
  check(
    'staged violation: external HTML <link href> fails',
    failedNames(extHref).includes('no URL in HTML src/href or CSS url() other than the YouTube SDK'),
  )

  // HTML protocol-relative URL
  const protoRel = makeValidEntries()
  protoRel[0].content = protoRel[0].content!.replace(
    '</body>',
    '  <img src="//cdn.example.com/a.png" /></body>',
  )
  check(
    'staged violation: protocol-relative HTML src fails',
    failedNames(protoRel).includes('no URL in HTML src/href or CSS url() other than the YouTube SDK'),
  )

  // HTML SDK URL used in wrong tag/attribute (<a href=...>)
  const sdkInAnchor = makeValidEntries()
  sdkInAnchor[0].content = sdkInAnchor[0].content!.replace(
    '</body>',
    `  <a href="${SDK_URL}">link</a></body>`,
  )
  check(
    'staged violation: SDK URL inside <a href> (not <script src>) fails',
    failedNames(sdkInAnchor).includes('no URL in HTML src/href or CSS url() other than the YouTube SDK'),
  )

  // CSS external url() and @import
  const cssUrl = makeValidEntries()
  cssUrl.find((e) => e.path.endsWith('.css'))!.content =
    'body { background: url("https://cdn.example.com/bg.webp"); }'
  check(
    'staged violation: external CSS url() fails',
    failedNames(cssUrl).includes('no URL in HTML src/href or CSS url() other than the YouTube SDK'),
  )

  const cssImportUrl = makeValidEntries()
  cssImportUrl.find((e) => e.path.endsWith('.css'))!.content =
    `@import url("${SDK_URL}");`
  check(
    'staged violation: external CSS @import (even SDK URL) fails',
    failedNames(cssImportUrl).includes('no URL in HTML src/href or CSS url() other than the YouTube SDK'),
  )
}

// --- 8. Unallowlisted URL literals in JS ----------------------------------

for (const [label, snippet] of [
  ['https literal', 'const u = "https://api.example.com/scores";'],
  ['http literal', "const u = 'http://tracker.example.test/ping';"],
  ['wss template literal', 'const u = `wss://live.example.com/${id}`;'],
  ['protocol-relative literal', 'const u = "//cdn.example.com/analytics.js";'],
]) {
  const entries = makeValidEntries()
  entries.find((e) => e.path === 'assets/index-123.js')!.content = snippet
  check(
    `staged violation: JS ${label} fails`,
    failedNames(entries).includes('no unallowlisted URL literal in JS'),
  )
}

// --- 9. POSIX ZIP builder and Central Directory verification --------------

{
  const binaryPayload = new Uint8Array(2048)
  for (let i = 0; i < binaryPayload.length; i++) binaryPayload[i] = (i * 37) & 0xff

  const zipInputs = [
    ...makeValidEntries().map((e) => ({
      path: e.path,
      data: Buffer.from(e.content ?? '', 'utf8'),
    })),
    { path: 'assets/blob.bin', data: binaryPayload },
  ]

  const zipBuf = createZipBuffer(zipInputs)
  const zipReport = checkPlayablesZip(zipBuf)
  check(
    'valid ZIP passes all Central Directory checks (root index.html, POSIX /, CRC-32)',
    zipReport.ok && zipReport.entries.length === zipInputs.length,
    zipReport.checks
      .filter((c) => !c.pass)
      .map((c) => `${c.name}: ${c.note}`)
      .join('; '),
  )

  // Round-trip byte-for-byte extraction check on binary & text entries.
  const extracted = new Map(readZipCentralDirectory(zipBuf).map((e) => [e.name, e.extract()]))
  const binBack = extracted.get('assets/blob.bin')
  const htmlBack = extracted.get('index.html')?.toString('utf8')
  check(
    'ZIP round-trip extracts binary and UTF-8 entries byte-for-byte identically',
    !!binBack &&
      Buffer.compare(binBack, Buffer.from(binaryPayload)) === 0 &&
      htmlBack === makeValidEntries()[0].content,
  )

  // createZipBuffer refuses backslash paths by default.
  let refusedBackslash = false
  try {
    createZipBuffer([{ path: 'assets\\index-123.js', data: Buffer.from('1') }])
  } catch {
    refusedBackslash = true
  }
  check('createZipBuffer refuses backslash entry paths by default', refusedBackslash)

  // Staged violation: Windows backslash entry in Central Directory fails.
  const winZip = createZipBuffer(
    [
      { path: 'index.html', data: Buffer.from('<html></html>') },
      { path: 'assets\\index-123.js', data: Buffer.from('console.log(1)') },
    ],
    { allowUnsafePaths: true },
  )
  const winReport = checkPlayablesZip(winZip)
  check(
    'staged violation: ZIP entry with Windows backslash (\\) fails Central Directory check',
    !winReport.ok &&
      winReport.checks.some(
        (c) => c.name === 'every zip entry uses POSIX forward slashes (/)' && !c.pass,
      ),
  )

  // Staged violation: files wrapped inside a top-level subdirectory fail.
  const wrappedZip = createZipBuffer(
    [
      { path: 'potion-sort/index.html', data: Buffer.from('<html></html>') },
      { path: 'potion-sort/assets/index-123.js', data: Buffer.from('console.log(1)') },
    ],
    { allowUnsafePaths: true },
  )
  const wrappedReport = checkPlayablesZip(wrappedZip)
  const rootCheck = wrappedReport.checks.find((c) => c.name.includes('index.html sits at the zip root'))
  check(
    'staged violation: ZIP wrapped in top-level folder fails root index.html check with diagnosis',
    !wrappedReport.ok && !!rootCheck && !rootCheck.pass && !!rootCheck.note?.includes('potion-sort/index.html'),
    rootCheck?.note,
  )

  // Staged violation: unsafe leading slash / parent-escaping entry fails.
  const unsafeZip = createZipBuffer(
    [
      { path: 'index.html', data: Buffer.from('<html></html>') },
      { path: '../escape.js', data: Buffer.from('1') },
    ],
    { allowUnsafePaths: true },
  )
  const unsafeReport = checkPlayablesZip(unsafeZip)
  check(
    'staged violation: ZIP entry with parent-escaping .. fails',
    !unsafeReport.ok &&
      unsafeReport.checks.some((c) => c.name.includes('leading slash, drive prefix, or parent') && !c.pass),
  )

  // Staged violation: duplicate zip entries fail.
  const dupeZip = createZipBuffer(
    [
      { path: 'index.html', data: Buffer.from('<html>1</html>') },
      { path: 'index.html', data: Buffer.from('<html>2</html>') },
    ],
    { allowUnsafePaths: true },
  )
  check(
    'staged violation: duplicate ZIP entries fail',
    checkPlayablesZip(dupeZip).checks.some((c) => c.name === 'no duplicate zip entry paths' && !c.pass),
  )

  // Staged violation: corrupted payload fails CRC-32 extraction check.
  const corruptBuf = Buffer.from(zipBuf)
  // Flip one byte inside the first entry's Local File Header CRC field.
  corruptBuf[14] ^= 0xff
  // Actually flip inside Central Directory expected CRC so readZipCentralDirectory detects mismatch.
  const cdSigPos = corruptBuf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]))
  corruptBuf[cdSigPos + 16] ^= 0xff
  const corruptReport = checkPlayablesZip(corruptBuf)
  check(
    'staged violation: corrupted ZIP fails CRC-32 extraction verification',
    !corruptReport.ok &&
      corruptReport.checks.some((c) => c.name.includes('matching CRC-32') && !c.pass),
  )
}

console.log(ok ? '\nALL PLAYABLES ZIP CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
