// Unit checks for the standalone YouTube Playables build (#222).
//
//   npx tsx scripts/playables_build_test.ts
//
// Pure and read-only (no files written, safe to run beside every other unit
// check in `qa/units/run.mjs`). Exercises HTML rewriting, bundled-package
// licence collection, and every individual rule in `checkPlayablesFiles`,
// including one failing control per rule.
import { readFileSync } from 'node:fs'
import {
  SDK_SCRIPT_TAG,
  checkPlayablesFiles,
  formatThirdPartyNotices,
  listBuildableGames,
  packagesFromModuleIds,
  readPackageNotice,
  siteFonts,
  transformPlayablesHtml,
} from './build-playables.mjs'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const failedNames = (files: Record<string, string>) =>
  checkPlayablesFiles(files)
    .filter((r) => !r.pass)
    .map((r) => r.name)

// --- 1. Buildable games discovery -----------------------------------------

{
  const games = listBuildableGames()
  check(
    'buildable game list includes potion-sort and tube-runner, excludes dist/qa/shared',
    games.includes('potion-sort') &&
      games.includes('tube-runner') &&
      !games.includes('dist') &&
      !games.includes('qa') &&
      !games.includes('shared'),
    games.join(', '),
  )
}

// --- 2. HTML transformation -----------------------------------------------

{
  const SOURCE_HTML = [
    '<!doctype html>',
    '<html lang="en">',
    '  <head>',
    '    <meta charset="UTF-8" />',
    '    <meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'" />',
    '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
    '    <link rel="icon" type="image/svg+xml" href="../favicon.svg" />',
    '    <title>Potion Sort</title>',
    '    <script type="module" crossorigin src="./assets/index-abc.js"></script>',
    '    <link rel="stylesheet" crossorigin href="./assets/index-abc.css">',
    '  </head>',
    '  <body><div id="stage"></div></body>',
    '</html>',
  ].join('\n')

  const out = transformPlayablesHtml(SOURCE_HTML)
  check('transformPlayablesHtml removes meta CSP', !out.includes('Content-Security-Policy'))
  check('transformPlayablesHtml removes ../favicon.svg', !out.includes('../favicon.svg'))
  check(
    'transformPlayablesHtml adds local ./favicon.svg link',
    out.includes('href="./favicon.svg"'),
  )
  const sdkPos = out.indexOf(SDK_SCRIPT_TAG)
  const modPos = out.indexOf('<script type="module"')
  check(
    'transformPlayablesHtml places SDK tag strictly before first module script',
    sdkPos !== -1 && modPos !== -1 && sdkPos < modPos,
    `sdk@${sdkPos} mod@${modPos}`,
  )

  const keepCsp = transformPlayablesHtml(SOURCE_HTML, { stripCsp: false })
  check('stripCsp: false leaves meta CSP intact (control support)', keepCsp.includes('Content-Security-Policy'))
}

// A shell's page names the website's font and has a way back written in it.
{
  const page = readFileSync(new URL('../lantern-keeper/index.html', import.meta.url), 'utf8')
  const fonts = siteFonts(page)
  const out = transformPlayablesHtml(page)
  check(
    'the font a shell asks the website for is found, and asked for beside the page',
    fonts.join() === 'press-start-2p-latin.woff2' && out.includes('./fonts/press-start-2p-latin.woff2') && !out.includes('/games/'),
    fonts.join(),
  )
  check(
    'what a page marks website-only is taken out, and nothing round it',
    page.includes('class="lk-back"') && !out.includes('lk-back') && !out.includes('website-only') && out.includes('LANTERN KEEPER') && out.includes('id="overlay"'),
  )
}

// --- 3. Package discovery & THIRD_PARTY_NOTICES formatting ----------------

{
  const pkgs = packagesFromModuleIds([
    'C:\\codebase\\games\\potion-sort\\main.ts',
    'C:\\codebase\\games\\node_modules\\three\\build\\three.module.js',
    '/repo/node_modules/three/examples/jsm/foo.js',
    '/repo/node_modules/@scope/pkg/index.js',
    '/repo/node_modules/.vite/deps/chunk.js',
  ])
  check(
    'packagesFromModuleIds extracts unique regular & scoped npm packages on Windows and POSIX',
    pkgs.join(',') === '@scope/pkg,three',
    `got ${pkgs.join(',')}`,
  )

  const threeNotice = readPackageNotice('three')
  check(
    'readPackageNotice reads three.js version, MIT licence and full text',
    threeNotice.name === 'three' &&
      threeNotice.license === 'MIT' &&
      /Permission is hereby granted, free of charge/i.test(threeNotice.text),
    `${threeNotice.name} ${threeNotice.version} (${threeNotice.license})`,
  )

  const noticesText = formatThirdPartyNotices({ packages: [threeNotice] })
  check(
    'formatThirdPartyNotices renders package heading and licence text',
    noticesText.includes(`three ${threeNotice.version} (MIT)`) &&
      noticesText.includes('The MIT License'),
  )
}

// --- 4. Rule checker: valid bundle passes, every staged violation fails ---

const VALID_NOTICES = formatThirdPartyNotices({ packages: [readPackageNotice('three')] })

const VALID_BUNDLE: Record<string, string> = {
  'index.html': [
    '<!doctype html>',
    '<html lang="en">',
    '  <head>',
    '    <meta charset="UTF-8" />',
    '    <link rel="icon" type="image/svg+xml" href="./favicon.svg" />',
    '    <title>Test Game</title>',
    `    ${SDK_SCRIPT_TAG}`,
    '    <script type="module" crossorigin src="./assets/index-123.js"></script>',
    '    <link rel="modulepreload" crossorigin href="./assets/three-456.js">',
    '    <link rel="stylesheet" crossorigin href="./assets/index-123.css">',
    '  </head>',
    '  <body><div id="stage"></div></body>',
    '</html>',
  ].join('\n'),
  'favicon.svg': '<svg></svg>',
  'THIRD_PARTY_NOTICES.txt': VALID_NOTICES,
  'assets/index-123.css': 'body { margin: 0; }',
  'assets/index-123.js': 'console.log("ok")',
  'assets/three-456.js': 'export const THREE = {}',
}

{
  const fails = failedNames(VALID_BUNDLE)
  check('valid Playables bundle passes every rule', fails.length === 0, fails.join('; '))
}

// Control 1: missing index.html
{
  const broken = { ...VALID_BUNDLE }
  delete broken['index.html']
  const fails = failedNames(broken)
  check(
    'missing index.html fails root check',
    fails.includes('index.html exists at root'),
    fails.join('; '),
  )
}

// Control 2: SDK script missing or after module script
{
  const missingSdk = {
    ...VALID_BUNDLE,
    'index.html': VALID_BUNDLE['index.html'].replace(SDK_SCRIPT_TAG, ''),
  }
  check(
    'missing SDK script fails SDK-order check',
    failedNames(missingSdk).includes('SDK script tag precedes the first game script'),
  )

  const lateSdk = {
    ...VALID_BUNDLE,
    'index.html': VALID_BUNDLE['index.html']
      .replace(SDK_SCRIPT_TAG, '')
      .replace('</head>', `    ${SDK_SCRIPT_TAG}\n  </head>`),
  }
  check(
    'SDK script placed after game script fails SDK-order check',
    failedNames(lateSdk).includes('SDK script tag precedes the first game script'),
  )
}

// Control 3: meta CSP left in
{
  const withCsp = {
    ...VALID_BUNDLE,
    'index.html': VALID_BUNDLE['index.html'].replace(
      '<meta charset="UTF-8" />',
      '<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="default-src \'none\'" />',
    ),
  }
  check(
    'meta CSP left in fails CSP check',
    failedNames(withCsp).includes('no meta Content-Security-Policy in index.html'),
  )
}

// Control 4: base: '/games/'
{
  const withGamesBase = {
    ...VALID_BUNDLE,
    'index.html': VALID_BUNDLE['index.html'].replace('./assets/index-123.js', '/games/assets/index-123.js'),
  }
  const fails = failedNames(withGamesBase)
  check(
    'base: /games/ fails both /games/ and absolute-path checks',
    fails.includes('no /games/ path in HTML, CSS or JS') &&
      fails.includes('no absolute or parent-escaping asset path in HTML, CSS or JS'),
    fails.join('; '),
  )
}

// Control 5: absolute / parent-escaping path in CSS or JS
{
  const absCss = {
    ...VALID_BUNDLE,
    'assets/index-123.css': "body { background: url('/assets/bg.png'); }",
  }
  check(
    'absolute CSS url() fails absolute-path check',
    failedNames(absCss).includes('no absolute or parent-escaping asset path in HTML, CSS or JS'),
  )

  const parentFavicon = {
    ...VALID_BUNDLE,
    'index.html': VALID_BUNDLE['index.html'].replace('./favicon.svg', '../favicon.svg'),
  }
  check(
    'parent-escaping ../favicon.svg fails absolute-path check',
    failedNames(parentFavicon).includes('no absolute or parent-escaping asset path in HTML, CSS or JS'),
  )
}

// Control 6: missing local asset referenced from index.html
{
  const missingFavicon = { ...VALID_BUNDLE }
  delete missingFavicon['favicon.svg']
  check(
    'missing referenced favicon.svg fails local-asset check',
    failedNames(missingFavicon).includes('every local asset referenced by index.html is present'),
  )
}

// Control 7: hub back link (stage3d-back) left in JS
{
  const withBack = {
    ...VALID_BUNDLE,
    'assets/index-123.js': 'const a = el("a", "stage3d-back", "← Games")',
  }
  check(
    'stage3d-back left in JS fails hub-back-link check',
    failedNames(withBack).includes('no hub back link (stage3d-back) in HTML or JS'),
  )
}

// Control 8: missing THIRD_PARTY_NOTICES.txt or missing three.js licence
{
  const noNotices = { ...VALID_BUNDLE }
  delete noNotices['THIRD_PARTY_NOTICES.txt']
  check(
    'missing THIRD_PARTY_NOTICES.txt fails notices check',
    failedNames(noNotices).includes('THIRD_PARTY_NOTICES.txt present with bundled package licences'),
  )

  const badNotices = { ...VALID_BUNDLE, 'THIRD_PARTY_NOTICES.txt': 'placeholder only' }
  check(
    'notices missing three.js MIT text fails notices check',
    failedNames(badNotices).includes('THIRD_PARTY_NOTICES.txt present with bundled package licences'),
  )
}

console.log(ok ? '\nALL PLAYABLES BUILD CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
