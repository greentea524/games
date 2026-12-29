// Standalone YouTube Playables build for any game in this repo (#222).
//
//   npm run build:playables -- potion-sort
//   npm run build:playables -- tube-runner
//
// Emits `dist-playables/<game>/` as a self-contained folder ready for
// `qa:playables` (#235) and `playables:zip` (#225):
//   - `index.html` at the root, relative paths throughout (`base: './'`)
//   - `<script src="https://www.youtube.com/game_api/v1"></script>` before any
//     game script
//   - no meta Content-Security-Policy (YouTube sends its own header)
//   - `__PLAYABLES__` defined `true` so hub back-links (`stage3d-back`) and
//     website-only UI are stripped by the bundler
//   - local `./favicon.svg` bundled beside `index.html`
//   - `THIRD_PARTY_NOTICES.txt` generated from the packages and font files
//     actually present in the emitted bundle
//
// The website's `npm run build` (`vite.config.ts` -> `dist/`) is untouched.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

export const ROOT = fileURLToPath(new URL('../', import.meta.url))
export const SDK_URL = 'https://www.youtube.com/game_api/v1'
export const SDK_SCRIPT_TAG = `<script src="${SDK_URL}"></script>`

const LICENSE_FILENAMES = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENCE', 'LICENCE.md', 'LICENCE.txt']
const FONT_EXT_RE = /\.(woff2?|ttf|otf)$/i

/** Known bundled font licences, keyed by basename. */
const FONT_NOTICES = {
  // From github.com/google/fonts, ofl/pressstart2p/OFL.txt.
  'press-start-2p-latin.woff2': { license: 'OFL-1.1', textFile: 'scripts/OFL-press-start-2p.txt' },
}

/**
 * The shells name their font by the website's own path, `/games/fonts/...`,
 * which Vite leaves alone (`shared/shell.css` says why). In a bundle it is a
 * file beside the page.
 */
const SITE_FONT_RE = /\/games\/fonts\/([A-Za-z0-9_.-]+)/g

/** The font files a page asks the website for. */
export function siteFonts(html) {
  return [...new Set([...html.matchAll(SITE_FONT_RE)].map((m) => m[1]))]
}

/**
 * Takes out what a page marks `<!-- website-only -->`, such as a way back to
 * the hub written in its HTML. Playables forbids a link out.
 */
export function stripWebsiteOnly(html) {
  return html.replace(/<!-- website-only -->[\s\S]*?<!-- \/website-only -->/g, '')
}

const RESERVED_DIRS = new Set([
  'dist',
  'dist-playables',
  'dist-portal',
  'node_modules',
  'public',
  'qa',
  'scripts',
  'shared',
  'src',
  'prototypes',
])

/** Lists game directories at the repo root that can be built standalone. */
export function listBuildableGames(root = ROOT) {
  return readdirSync(root, { withFileTypes: true })
    .filter(
      (d) =>
        d.isDirectory() &&
        !d.name.startsWith('.') &&
        !RESERVED_DIRS.has(d.name) &&
        existsSync(join(root, d.name, 'index.html')),
    )
    .map((d) => d.name)
    .sort()
}

/** Strips `<link rel="icon" ...>` before Vite tries to resolve `../favicon.svg`. */
export function stripIconLinks(html) {
  return html.replace(/^[ \t]*<link\b[^>]*\brel\s*=\s*["'][^"']*\bicon\b[^"']*["'][^>]*>\r?\n?/gim, '')
}

/**
 * Rewrites a game's built `index.html` for standalone hosting (YouTube
 * Playables or generic web portals):
 *   - removes any `<meta http-equiv="Content-Security-Policy" ...>` tag;
 *   - strips `<!-- website-only -->...<!-- /website-only -->` markup and
 *     rewrites `/games/fonts/...` URLs to `./fonts/...`;
 *   - adds `<link rel="icon" type="image/svg+xml" href="./favicon.svg" />`
 *     when a local favicon was emitted beside `index.html`;
 *   - when `injectSdk` is `true`, injects the YouTube Playables SDK `<script>`
 *     strictly before the first game `<script>` tag.
 */
export function transformPlayablesHtml(
  html,
  { stripCsp = true, hasFavicon = true, injectSdk = true } = {},
) {
  let out = html

  if (stripCsp) {
    out = out.replace(
      /^[ \t]*<meta\b[^>]*\bhttp-equiv\s*=\s*["']Content-Security-Policy["'][^>]*>\r?\n?/gim,
      '',
    )
  }

  out = stripWebsiteOnly(out).replace(SITE_FONT_RE, './fonts/$1')

  // Remove any pre-existing icon link so only the local `./favicon.svg` remains.
  out = stripIconLinks(out)

  if (hasFavicon) {
    const iconTag = '    <link rel="icon" type="image/svg+xml" href="./favicon.svg" />\n'
    if (/<title\b/i.test(out)) {
      out = out.replace(/(?=[ \t]*<title\b)/i, iconTag)
    } else {
      out = out.replace(/<\/head>/i, `${iconTag}  </head>`)
    }
  }

  // Place the SDK tag immediately before the first `<script` tag (or before
  // `</head>` if a fixture has none), never duplicating if already present.
  if (injectSdk && !out.includes(SDK_URL)) {
    const sdkLine = `    ${SDK_SCRIPT_TAG}\n`
    if (/<script\b/i.test(out)) {
      out = out.replace(/(?=[ \t]*<script\b)/i, sdkLine)
    } else {
      out = out.replace(/<\/head>/i, `${sdkLine}  </head>`)
    }
  }

  return out
}

/** Extracts unique npm package names referenced by bundled module IDs. */
export function packagesFromModuleIds(moduleIds) {
  const pkgs = new Set()
  for (const rawId of moduleIds) {
    const id = String(rawId).replaceAll('\\', '/')
    const idx = id.lastIndexOf('/node_modules/')
    if (idx === -1) continue
    const rest = id.slice(idx + '/node_modules/'.length)
    const parts = rest.split('/')
    const name = parts[0].startsWith('@') && parts.length >= 2 ? `${parts[0]}/${parts[1]}` : parts[0]
    if (name && !name.startsWith('.')) pkgs.add(name)
  }
  return [...pkgs].sort()
}

/** Reads licence metadata and text for one installed npm package. */
export function readPackageNotice(pkgName, root = ROOT) {
  const pkgDir = join(root, 'node_modules', ...pkgName.split('/'))
  const pkgJsonPath = join(pkgDir, 'package.json')
  if (!existsSync(pkgJsonPath)) {
    throw new Error(`Bundled package "${pkgName}" has no package.json at ${pkgJsonPath}`)
  }
  const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'))
  const licenceFile = LICENSE_FILENAMES.find((f) => existsSync(join(pkgDir, f)))
  if (!licenceFile) {
    throw new Error(`Bundled package "${pkgName}" has no LICENSE file in ${pkgDir}`)
  }
  const text = readFileSync(join(pkgDir, licenceFile), 'utf8').trim()
  return {
    name: pkg.name ?? pkgName,
    version: pkg.version ?? 'unknown',
    license: typeof pkg.license === 'string' ? pkg.license : 'see licence text',
    text,
  }
}

/** Formats `THIRD_PARTY_NOTICES.txt` for bundled packages and font files. */
export function formatThirdPartyNotices({ packages, fonts = [] }) {
  const lines = [
    'THIRD-PARTY SOFTWARE NOTICES',
    '============================',
    '',
  ]

  if (packages.length === 0 && fonts.length === 0) {
    lines.push('None. This bundle contains no third-party packages or fonts.')
    lines.push('')
    return lines.join('\n')
  }

  lines.push('This bundle includes the following third-party components.')
  lines.push('')

  for (const pkg of packages) {
    lines.push(`${pkg.name} ${pkg.version} (${pkg.license})`)
    lines.push('-'.repeat(72))
    lines.push(pkg.text)
    lines.push('')
  }

  for (const font of fonts) {
    lines.push(`Font: ${font.file} (${font.license})`)
    lines.push('-'.repeat(72))
    lines.push(font.text)
    lines.push('')
  }

  return lines.join('\n')
}

/**
 * Checks an in-memory map of relative bundle paths (`index.html`,
 * `assets/...`, `THIRD_PARTY_NOTICES.txt`) against every standalone bundle rule.
 *
 * When `requireSdk` is `true` (default, YouTube Playables), verifies the
 * YouTube Playables SDK script tag precedes the first game script. When
 * `false` (generic web portals like itch.io / Newgrounds / CrazyGames),
 * verifies the YouTube SDK tag is absent.
 *
 * Pure and read-only so unit tests can run it without touching the filesystem.
 */
export function checkPlayablesFiles(files, { requireSdk = true } = {}) {
  const paths = Object.keys(files).sort()
  const results = []
  const rule = (name, pass, note) => results.push({ name, pass, note })

  const html = files['index.html']
  rule('index.html exists at root', typeof html === 'string' && html.length > 0)

  if (typeof html === 'string') {
    const sdkIdx = html.indexOf(SDK_SCRIPT_TAG)
    const scripts = [...html.matchAll(/<script\b[^>]*>/gi)]
    const gameScripts = scripts.filter((m) => !m[0].includes(SDK_URL))
    const firstGameIdx = gameScripts.length ? gameScripts[0].index : -1
    if (requireSdk) {
      rule(
        'SDK script tag precedes the first game script',
        sdkIdx !== -1 && firstGameIdx !== -1 && sdkIdx < firstGameIdx,
        sdkIdx === -1
          ? 'SDK script tag missing'
          : firstGameIdx === -1
            ? 'no game script found'
            : `sdk@${sdkIdx} game@${firstGameIdx}`,
      )
    } else {
      rule(
        'no YouTube Playables SDK script tag in index.html',
        !html.includes(SDK_URL),
        html.includes(SDK_URL) ? 'unexpected YouTube Playables SDK tag present' : undefined,
      )
    }

    const hasCsp = /<meta\b[^>]*\bhttp-equiv\s*=\s*["']Content-Security-Policy["']/i.test(html)
    rule('no meta Content-Security-Policy in index.html', !hasCsp)

    // Verify every local relative `./...` asset referenced in index.html exists.
    const refs = [...html.matchAll(/\b(?:src|href)\s*=\s*["'](\.\/[^"'?#]+)["']/gi)].map((m) =>
      m[1].slice(2),
    )
    const missing = refs.filter((r) => !(r in files))
    rule(
      'every local asset referenced by index.html is present',
      missing.length === 0,
      missing.length ? `missing: ${missing.join(', ')}` : `${refs.length} local ref(s)`,
    )
  }

  const textPaths = paths.filter((p) => /\.(html|css|js|mjs)$/i.test(p))

  const gamesHits = textPaths.filter((p) => files[p].includes('/games/'))
  rule(
    'no /games/ path in HTML, CSS or JS',
    gamesHits.length === 0,
    gamesHits.length ? `found in ${gamesHits.join(', ')}` : undefined,
  )

  const absHits = []
  for (const p of textPaths) {
    const body = files[p]
    if (/\.html$/i.test(p)) {
      if (/\b(?:src|href)\s*=\s*["'](?:\/(?!\/)|\.\.\/)/i.test(body)) absHits.push(p)
    } else if (/\.css$/i.test(p)) {
      if (/url\(\s*["']?(?:\/(?!\/)|\.\.\/)/i.test(body)) absHits.push(p)
    } else {
      if (/["'](?:\/(?:games|assets|fonts)\/|\/games["']|\.\.\/favicon\.svg)/.test(body)) {
        absHits.push(p)
      }
    }
  }
  rule(
    'no absolute or parent-escaping asset path in HTML, CSS or JS',
    absHits.length === 0,
    absHits.length ? `found in ${absHits.join(', ')}` : undefined,
  )

  const backHits = paths
    .filter((p) => /\.(html|js|mjs)$/i.test(p))
    .filter((p) => /stage3d-back|gb-back|lk-back|← Games|greentea524\.github\.io/.test(files[p]))
  rule(
    'no hub back link (stage3d-back) in HTML or JS',
    backHits.length === 0,
    backHits.length ? `found in ${backHits.join(', ')}` : undefined,
  )

  const notices = files['THIRD_PARTY_NOTICES.txt']
  const hasThreeChunk = paths.some((p) => /(^|\/)three-[^/]+\.js$/i.test(p))
  const noticesOk =
    typeof notices === 'string' &&
    notices.trim().length > 0 &&
    (!hasThreeChunk || (/\bthree\b/i.test(notices) && /MIT License/i.test(notices)))
  rule(
    'THIRD_PARTY_NOTICES.txt present with bundled package licences',
    noticesOk,
    typeof notices !== 'string'
      ? 'missing THIRD_PARTY_NOTICES.txt'
      : hasThreeChunk && !/MIT License/i.test(notices)
        ? 'missing three.js MIT licence text'
        : undefined,
  )

  return results
}

/** Reads every file under `dir` into a POSIX-relative path map. */
export function readDirFiles(dir, base = dir, out = {}) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      readDirFiles(full, base, out)
    } else {
      const rel = relative(base, full).replaceAll('\\', '/')
      const ext = extname(entry).toLowerCase()
      out[rel] = /\.(html|css|js|mjs|txt|svg|json|map)$/i.test(ext)
        ? readFileSync(full, 'utf8')
        : '<binary>'
    }
  }
  return out
}

/** Runs every #222 rule over an emitted `dist-playables/<game>/` folder. */
export function checkPlayablesDir(dir) {
  if (!existsSync(dir)) {
    return [{ name: 'output folder exists', pass: false, note: `missing ${dir}` }]
  }
  return checkPlayablesFiles(readDirFiles(dir))
}

/**
 * Builds one game as a standalone bundle (YouTube Playables by default, or
 * generic web-portal standalone when `playables: false, standalone: true,
 * injectSdk: false`).
 *
 * Override options (`base`, `stripCsp`, `playables`, `standalone`, `injectSdk`,
 * `outDir`) exist so portal packaging and tests can control the output without
 * mutating source files.
 */
export async function buildPlayables(
  game,
  {
    root = ROOT,
    outDir = join(root, 'dist-playables', game),
    base = './',
    stripCsp = true,
    playables = true,
    standalone = playables,
    injectSdk = true,
    logLevel = 'info',
  } = {},
) {
  const games = listBuildableGames(root)
  if (!games.includes(game)) {
    throw new Error(`Unknown game "${game}". Buildable games: ${games.join(', ')}`)
  }

  const resolvedOutDir = resolve(outDir)
  const gameRoot = join(root, game)
  const gameFavicon = join(gameRoot, 'favicon.svg')
  const rootFavicon = join(root, 'public', 'favicon.svg')
  const faviconPath = existsSync(gameFavicon)
    ? gameFavicon
    : existsSync(rootFavicon)
      ? rootFavicon
      : null

  const playablesPlugin = {
    name: 'playables-standalone',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return stripIconLinks(html)
      },
    },
    generateBundle(_options, bundle) {
      if (faviconPath) {
        this.emitFile({
          type: 'asset',
          fileName: 'favicon.svg',
          source: readFileSync(faviconPath),
        })
      }

      const moduleIds = []
      const fontFiles = []
      for (const [fileName, item] of Object.entries(bundle)) {
        if (item.type === 'chunk') {
          moduleIds.push(...item.moduleIds)
        } else if (FONT_EXT_RE.test(fileName)) {
          fontFiles.push(fileName)
        }
      }
      for (const name of siteFonts(readFileSync(join(gameRoot, 'index.html'), 'utf8'))) {
        const fileName = `fonts/${name}`
        this.emitFile({ type: 'asset', fileName, source: readFileSync(join(root, 'public', 'fonts', name)) })
        fontFiles.push(fileName)
      }

      const pkgNames = packagesFromModuleIds(moduleIds)
      const packages = pkgNames.map((name) => readPackageNotice(name, root))
      const fonts = fontFiles.map((file) => {
        const baseName = file.split('/').pop()
        const entry = FONT_NOTICES[baseName]
        if (!entry) {
          throw new Error(
            `Bundled font "${file}" has no licence registered in scripts/build-playables.mjs`,
          )
        }
        return { file, license: entry.license, text: readFileSync(join(root, entry.textFile), 'utf8').trim() }
      })

      this.emitFile({
        type: 'asset',
        fileName: 'THIRD_PARTY_NOTICES.txt',
        source: formatThirdPartyNotices({ packages, fonts }),
      })
    },
  }

  const htmlPostPlugin = {
    name: 'playables-html-post',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return transformPlayablesHtml(html, {
          stripCsp,
          hasFavicon: faviconPath !== null,
          injectSdk,
        })
      },
    },
  }

  await build({
    configFile: false,
    root: gameRoot,
    base,
    publicDir: false,
    logLevel,
    define: {
      __PLAYABLES__: playables,
      __STANDALONE__: standalone,
    },
    plugins: [playablesPlugin, htmlPostPlugin],
    build: {
      outDir: resolvedOutDir,
      emptyOutDir: true,
      chunkSizeWarningLimit: 1500,
      rollupOptions: {
        input: join(gameRoot, 'index.html'),
        output: {
          manualChunks(id) {
            const norm = id.replaceAll('\\', '/')
            if (norm.includes('node_modules/phaser')) return 'phaser'
            if (norm.includes('node_modules/three')) return 'three'
            if (norm.includes('node_modules/cannon-es')) return 'cannon'
          },
        },
      },
    },
  })

  return { outDir: resolvedOutDir }
}

// ---------------------------------------------------------------------- CLI

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  const args = process.argv.slice(2).filter((a) => a !== '--')
  const game = args[0]
  if (!game) {
    console.error(`Usage: npm run build:playables -- <game>`)
    console.error(`Available: ${listBuildableGames().join(', ')}`)
    process.exit(1)
  }

  try {
    const { outDir } = await buildPlayables(game)
    const checks = checkPlayablesDir(outDir)
    const failed = checks.filter((c) => !c.pass)
    console.log(`\nBuilt ${relative(ROOT, outDir).replaceAll('\\', '/')}:`)
    for (const c of checks) {
      console.log(`  ${c.pass ? 'ok  ' : 'FAIL'} ${c.name}${c.note ? ' — ' + c.note : ''}`)
    }
    if (failed.length) process.exit(1)
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    process.exit(1)
  }
}
