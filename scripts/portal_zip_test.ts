// Pure unit checks for generic standalone web-portal packaging and cover
// preset resolution (`scripts/portal-zip.mjs` and `scripts/portal-covers.mjs`).
//
//   npx tsx scripts/portal_zip_test.ts
//
// Read-only and in-memory (no files written, no wall-clock checks), safe to
// run beside every other unit check in `qa/units/run.mjs`. Every portal rule
// has an explicit staged violation that must turn the check red.
import { readFileSync } from 'node:fs'
import {
  SDK_SCRIPT_TAG,
  SDK_URL,
  formatThirdPartyNotices,
  listBuildableGames,
} from './build-playables.mjs'
import { checkPlayablesZip, createZipBuffer } from './playables-zip.mjs'
import {
  CRAZYGAMES_MAX_TOTAL_BYTES,
  checkPortalBundle,
  parseCliArgs,
  transformPortalHtml,
} from './portal-zip.mjs'
import {
  COVER_PRESETS,
  computeFullBleedCrop,
  resolveCoverHookPath,
  resolveCoverPresets,
} from './portal-covers.mjs'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

console.log('\nscripts/portal_zip_test.ts')

// --- 1. Buildable games list excludes dist-portal -------------------------

{
  const games = listBuildableGames()
  check(
    'listBuildableGames includes ding and potion-sort, excludes dist-portal',
    games.includes('ding') &&
      games.includes('potion-sort') &&
      games.includes('lantern-keeper') &&
      !games.includes('dist-portal') &&
      !games.includes('dist') &&
      !games.includes('dist-playables'),
    games.join(', '),
  )
}

// --- 2. HTML transformation for portals (zero SDK, clean website-only) ----

{
  const SOURCE_HTML = [
    '<!doctype html>',
    '<html lang="en">',
    '  <head>',
    '    <meta charset="UTF-8" />',
    '    <meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'" />',
    '    <link rel="icon" type="image/svg+xml" href="../favicon.svg" />',
    '    <title>Ding!</title>',
    '    <script type="module" crossorigin src="./assets/index-abc.js"></script>',
    '  </head>',
    '  <body><!-- website-only --><a class="stage3d-back" href="../">← Games</a><!-- /website-only --><canvas id="game"></canvas></body>',
    '</html>',
  ].join('\n')

  const out = transformPortalHtml(SOURCE_HTML)
  check('transformPortalHtml strips meta CSP', !out.includes('Content-Security-Policy'))
  check('transformPortalHtml strips website-only hub link', !out.includes('stage3d-back') && !out.includes('← Games'))
  check('transformPortalHtml replaces ../favicon.svg with ./favicon.svg', !out.includes('../favicon.svg') && out.includes('href="./favicon.svg"'))
  check('transformPortalHtml does NOT inject YouTube Playables SDK', !out.includes(SDK_URL))
  check('transformPortalHtml preserves game canvas and module script', out.includes('<canvas id="game">') && out.includes('./assets/index-abc.js'))
}

// Verify every HTML-based back link in real game pages is cleanly stripped.
{
  const htmlBackPages = [
    ['ding/index.html', 'stage3d-back'],
    ['lantern-keeper/index.html', 'lk-back'],
    ['static/index.html', 'gb-back'],
    ['windup/index.html', 'gb-back'],
    ['cart-crate/index.html', 'gb-back'],
    ['pocket-dungeon/index.html', 'gb-back'],
  ] as const

  for (const [relPath, cls] of htmlBackPages) {
    const raw = readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8')
    const out = transformPortalHtml(raw)
    check(
      `${relPath}: portal HTML transform strips ${cls}, /games/, meta CSP, and omits SDK`,
      raw.includes(cls) &&
        !out.includes(cls) &&
        !out.includes('greentea524.github.io') &&
        !out.includes('/games/') &&
        !/<meta\b[^>]*\bhttp-equiv\s*=\s*["']Content-Security-Policy["']/i.test(out) &&
        !out.includes(SDK_URL),
    )
  }
}

// --- 3. Zero-dependency THIRD_PARTY_NOTICES.txt ---------------------------

{
  const emptyNotices = formatThirdPartyNotices({ packages: [], fonts: [] })
  check(
    'formatThirdPartyNotices handles zero-dependency games cleanly',
    emptyNotices.includes('THIRD-PARTY SOFTWARE NOTICES') &&
      emptyNotices.includes('no third-party packages or fonts'),
  )
}

// --- 4. Portal bundle rules + fail-first controls -------------------------

interface EntrySpec {
  path: string
  content?: string
  size?: number
}

function makeValidPortalEntries(): EntrySpec[] {
  return [
    {
      path: 'index.html',
      content: [
        '<!doctype html>',
        '<html lang="en">',
        '  <head>',
        '    <meta charset="UTF-8" />',
        '    <link rel="icon" type="image/svg+xml" href="./favicon.svg" />',
        '    <title>Ding!</title>',
        '    <script type="module" crossorigin src="./assets/index-123.js"></script>',
        '    <link rel="stylesheet" crossorigin href="./assets/index-123.css">',
        '  </head>',
        '  <body><canvas id="game"></canvas></body>',
        '</html>',
      ].join('\n'),
    },
    { path: 'favicon.svg', content: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' },
    {
      path: 'THIRD_PARTY_NOTICES.txt',
      content: formatThirdPartyNotices({ packages: [], fonts: [] }),
    },
    { path: 'assets/index-123.css', content: 'body { margin: 0; background: #1d1b1a; }' },
    { path: 'assets/index-123.js', content: 'console.log("ding portal ready");' },
  ]
}

const failedNames = (entries: EntrySpec[]) =>
  checkPortalBundle(entries)
    .checks.filter((c) => !c.pass)
    .map((c) => c.name)

{
  const report = checkPortalBundle(makeValidPortalEntries())
  check(
    'valid portal bundle passes every rule with zero warnings',
    report.ok && report.warnings.length === 0,
    report.ok
      ? `${report.stats.fileCount} files`
      : report.checks
          .filter((c) => !c.pass)
          .map((c) => `${c.name}: ${c.note}`)
          .join('; '),
  )

  const zipBuf = createZipBuffer(makeValidPortalEntries())
  const zipReport = checkPlayablesZip(zipBuf)
  check('valid portal zip passes Central Directory & CRC-32 checks', zipReport.ok)
}

// Control 1: YouTube Playables SDK accidentally injected into portal HTML
{
  const entries = makeValidPortalEntries()
  entries[0].content = entries[0].content!.replace(
    '<script type="module"',
    `${SDK_SCRIPT_TAG}\n    <script type="module"`,
  )
  const fails = failedNames(entries)
  check(
    'YouTube SDK tag fails both SDK-absence and external-URL portal checks',
    fails.includes('no YouTube Playables SDK script tag in index.html') &&
      fails.includes('no external URL in HTML src/href or CSS url()'),
    fails.join('; '),
  )
}

// Control 2: hub back links (stage3d-back, gb-back, lk-back) left in HTML or JS
{
  for (const snippet of [
    '<a class="stage3d-back" href="../">← Games</a>',
    '<a class="gb-back" href="https://greentea524.github.io/games/">&lt; Games</a>',
    '<a class="lk-back" href="./">&lt; Games</a>',
  ]) {
    const entries = makeValidPortalEntries()
    entries[0].content = entries[0].content!.replace('<body>', `<body>${snippet}`)
    const fails = failedNames(entries)
    check(
      `hub back link fails check (${snippet.slice(0, 32)}...)`,
      fails.includes('no hub back link (stage3d-back) in HTML or JS'),
      fails.join('; '),
    )
  }
}

// Control 3: meta CSP left in
{
  const entries = makeValidPortalEntries()
  entries[0].content = entries[0].content!.replace(
    '<meta charset="UTF-8" />',
    '<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="default-src \'none\'" />',
  )
  check(
    'meta CSP left in fails portal check',
    failedNames(entries).includes('no meta Content-Security-Policy in index.html'),
  )
}

// Control 4: /games/ or absolute path left in (while UI counter fractions pass)
{
  const entries = makeValidPortalEntries()
  entries[0].content = entries[0].content!.replace('./assets/index-123.js', '/games/assets/index-123.js')
  const fails = failedNames(entries)
  check(
    '/games/ asset path fails portal path checks',
    fails.includes('no /games/ path in HTML, CSS or JS') &&
      fails.includes('no absolute or parent-escaping path in HTML, CSS or JS'),
    fails.join('; '),
  )

  const fractionEntries = makeValidPortalEntries()
  fractionEntries[4].content = 'const label = `Round ${r}/8 (${s}/3)`;'
  check(
    'template-literal counter fractions (/8, /3) do not false-positive as absolute paths',
    checkPortalBundle(fractionEntries).ok,
  )

  const numericDirEntries = makeValidPortalEntries()
  numericDirEntries[4].content = 'fetch("/8/data.json")'
  check(
    'absolute path starting with digits (/8/data.json) still fails path check',
    failedNames(numericDirEntries).includes('no absolute or parent-escaping path in HTML, CSS or JS'),
  )
}

// Control 5: external URL in JS
{
  const entries = makeValidPortalEntries()
  entries[4].content = 'fetch("https://analytics.example.com/ping")'
  check(
    'external URL in JS fails portal check',
    failedNames(entries).includes('no unallowlisted URL literal in JS'),
  )
}

// Control 6: custom fullscreen API call in game JS (while vendor chunk is ignored)
{
  const entries = makeValidPortalEntries()
  entries[4].content = 'btn.onclick = () => document.documentElement.requestFullscreen();'
  check(
    'custom requestFullscreen() in game JS fails portal check',
    failedNames(entries).includes('no custom requestFullscreen calls in game code'),
  )

  const vendorEntries = [
    ...makeValidPortalEntries(),
    { path: 'assets/phaser-abc123.js', content: 'function enter(){el.requestFullscreen();}' },
  ]
  check(
    'vendor engine chunk mentioning requestFullscreen does not false-positive',
    checkPortalBundle(vendorEntries).ok,
  )
}

// Control 7: CrazyGames <= 50 MiB uncompressed limit & no nested .zip
{
  const nestedZipEntries = [...makeValidPortalEntries(), { path: 'extra.zip', content: 'PK', size: 2 }]
  check(
    'nested .zip archive inside folder fails portal check',
    failedNames(nestedZipEntries).includes('no nested .zip archives inside bundle folder'),
  )

  const okCg = checkPortalBundle(makeValidPortalEntries(), { crazygames: true })
  check('small bundle passes CrazyGames <= 50 MiB check', okCg.ok)

  const hugeEntries = [
    ...makeValidPortalEntries(),
    { path: 'assets/huge.bin', content: '<binary>', size: CRAZYGAMES_MAX_TOTAL_BYTES + 1 },
  ]
  const hugeFails = checkPortalBundle(hugeEntries, { crazygames: true })
    .checks.filter((c) => !c.pass)
    .map((c) => c.name)
  check(
    'bundle over 50 MiB fails CrazyGames size limit',
    hugeFails.includes('CrazyGames uncompressed bundle is under 50 MiB'),
  )

  const parsedFlat = parseCliArgs(['minigolf', '--flat', 'no-smoke'])
  const parsedCg = parseCliArgs(['minigolf', '--crazygames'])
  check(
    'parseCliArgs supports --flat and --crazygames flags',
    parsedFlat.flat && !parsedFlat.crazygames && !parsedFlat.smoke &&
      parsedCg.flat && parsedCg.crazygames && parsedCg.smoke,
  )
}

// --- 5. Cover presets -----------------------------------------------------

{
  const all = resolveCoverPresets()
  check(
    'default cover presets cover 16x9, itch (630x500), 1x1, 3x4, and CrazyGames exact sizes',
    all.length === 7 &&
      COVER_PRESETS.some((p) => p.key === '16x9' && p.width === 1280 && p.height === 720) &&
      COVER_PRESETS.some((p) => p.key === 'itch' && p.width === 630 && p.height === 500) &&
      COVER_PRESETS.some((p) => p.key === '1x1' && p.width === 1024 && p.height === 1024) &&
      COVER_PRESETS.some((p) => p.key === '3x4' && p.width === 900 && p.height === 1200) &&
      COVER_PRESETS.some((p) => p.key === 'cg-16x9' && p.width === 1920 && p.height === 1080) &&
      COVER_PRESETS.some((p) => p.key === 'cg-2x3' && p.width === 800 && p.height === 1200) &&
      COVER_PRESETS.some((p) => p.key === 'cg-1x1' && p.width === 800 && p.height === 800),
  )

  const cg = resolveCoverPresets(['crazygames'])
  check(
    'sizes=crazygames alias expands to 1920x1080, 800x1200, and 800x800',
    cg.map((p) => `${p.width}x${p.height}`).join(',') === '1920x1080,800x1200,800x800',
    cg.map((p) => `${p.key}:${p.width}x${p.height}`).join(', '),
  )

  const sub = resolveCoverPresets(['itch', '16x9', 'itch'])
  check(
    'resolveCoverPresets filters and deduplicates requested sizes',
    sub.map((p) => p.key).join(',') === 'itch,16x9',
    sub.map((p) => p.key).join(','),
  )

  let threw = false
  try {
    resolveCoverPresets(['bogus'])
  } catch {
    threw = true
  }
  check('resolveCoverPresets rejects unknown size keys', threw)

  const lkHook = resolveCoverHookPath('lantern-keeper')
  const mgHook = resolveCoverHookPath('minigolf')
  check(
    'resolveCoverHookPath picks portal-cover.mjs for lantern-keeper and thumbnail.mjs for minigolf',
    Boolean(lkHook?.endsWith('portal-cover.mjs')) && Boolean(mgHook?.endsWith('thumbnail.mjs')),
    `lk=${lkHook}, mg=${mgHook}`,
  )

  const lkCrop16x9 = computeFullBleedCrop(240, 216, 1920, 1080, {
    trimTopFrac: 18 / 216,
    trimBottomFrac: 18 / 216,
    focalX: 0.45,
    focalY: 0.58,
  })
  const lkCrop2x3 = computeFullBleedCrop(240, 216, 800, 1200, {
    trimTopFrac: 18 / 216,
    trimBottomFrac: 18 / 216,
    focalX: 0.45,
    focalY: 0.58,
  })
  check(
    'computeFullBleedCrop trims HUD bars and yields exact 240x135 (8x->1080p) and 120x180 (2:3) regions',
    lkCrop16x9.sx === 0 &&
      lkCrop16x9.sw === 240 &&
      lkCrop16x9.sh === 135 &&
      lkCrop16x9.sy >= 18 &&
      lkCrop16x9.sy + lkCrop16x9.sh <= 198 &&
      lkCrop2x3.sy === 18 &&
      lkCrop2x3.sh === 180 &&
      lkCrop2x3.sw === 120 &&
      lkCrop2x3.sx >= 0 &&
      lkCrop2x3.sx + lkCrop2x3.sw <= 240,
    `16x9=${JSON.stringify(lkCrop16x9)}, 2x3=${JSON.stringify(lkCrop2x3)}`,
  )
}

console.log(ok ? '\nALL PORTAL ZIP CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
