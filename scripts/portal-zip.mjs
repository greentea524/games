// Generic standalone web-portal bundler, checker, POSIX zip packager, and
// iframe smoke test (itch.io, Newgrounds, CrazyGames, Poki, etc.).
//
//   npm run portal:zip -- ding
//   npm run portal:zip -- ding potion-sort tube-runner
//   npm run portal:zip -- minigolf --flat           # uncompressed folder only (no .zip)
//   npm run portal:zip -- minigolf --crazygames     # flat folder + CrazyGames <=50 MiB & multi-viewport checks
//   npm run portal:zip -- ding no-smoke
//   npm run portal:zip -- all
//   npm run portal:zip -- list
//
// Emits `dist-portal/<game>/` (and `dist-portal/<game>.zip` unless `--flat` or
// `--crazygames` is passed):
//   - `index.html` at the bundle root, relative `./` paths throughout
//   - NO YouTube Playables SDK `<script>` tag and NO external URLs
//   - NO `<meta http-equiv="Content-Security-Policy">` (portals send their own)
//   - NO hub back link (`stage3d-back`, `gb-back`, `lk-back`, `← Games`)
//   - NO custom fullscreen calls (`requestFullscreen`) in game code
//   - keeps `localStorage` saves and in-game Sound/Mute controls intact
//   - bundles local `./favicon.svg`, local `./fonts/...` (for GameBoy games),
//     and `THIRD_PARTY_NOTICES.txt`
//   - writes POSIX `/` zip entry paths verified back from the Central Directory
//   - runs a fast headless Chromium iframe smoke test under a `/game/` subpath
//     to confirm 0 console/page errors, 0 404s, 0 external requests, no hub
//     back link or custom fullscreen button in DOM, load time < 20s, and a
//     visible rendered `<canvas>`.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { browserLaunchOptions } from '../qa/harness.mjs'
import {
  ROOT,
  SDK_URL,
  buildPlayables,
  listBuildableGames,
  transformPlayablesHtml,
} from './build-playables.mjs'
import {
  checkPlayablesBundle,
  checkPlayablesZip,
  createZipBuffer,
  formatBytes,
  readPlayablesEntriesFromDir,
} from './playables-zip.mjs'

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
}

export const CRAZYGAMES_MAX_TOTAL_BYTES = 50 * 1024 * 1024
export const CRAZYGAMES_SMOKE_VIEWPORTS = [
  { name: '800x450', width: 800, height: 450 },
  { name: '960x600', width: 960, height: 600 },
  { name: '390x844', width: 390, height: 844 },
  { name: '844x390', width: 844, height: 390 },
]
const DEFAULT_SMOKE_VIEWPORTS = [{ name: '1024x768', width: 1024, height: 768 }]
const VENDOR_CHUNK_RE = /(?:^|\/)(?:three|phaser|cannon)-[^/]+\.js$/i
const FULLSCREEN_CALL_RE = /\b(?:webkit|moz|ms)?[Rr]equestFullscreen\s*\(/

function toPortalEntryList(input) {
  if (Array.isArray(input)) {
    return input.map((e) => ({
      path: e.path,
      content:
        typeof e.content === 'string'
          ? e.content
          : e.data instanceof Uint8Array
            ? Buffer.from(e.data).toString('utf8')
            : '',
    }))
  }
  return Object.entries(input).map(([path, val]) => ({
    path,
    content: typeof val === 'string' ? val : val instanceof Uint8Array ? Buffer.from(val).toString('utf8') : '',
  }))
}

/**
 * Rewrites a game's built `index.html` for standalone web portals:
 * strips meta CSP, strips `<!-- website-only -->` markup, rewrites `/games/fonts/`
 * to `./fonts/`, adds `./favicon.svg`, and does NOT inject the YouTube SDK.
 */
export function transformPortalHtml(html, { stripCsp = true, hasFavicon = true } = {}) {
  return transformPlayablesHtml(html, { stripCsp, hasFavicon, injectSdk: false })
}

/**
 * Runs every standalone web-portal bundle check over an in-memory entry list
 * or path map (same size, filename, relative-path, back-link, notices, and
 * zero-external-URL guarantees as Playables, with the YouTube SDK forbidden,
 * no custom fullscreen calls in game code, and optional CrazyGames Basic Launch
 * <= 50 MiB / no-nested-zip checks).
 */
export function checkPortalBundle(input, { crazygames = false, ...opts } = {}) {
  const report = checkPlayablesBundle(input, { ...opts, requireSdk: false })
  const entries = toPortalEntryList(input)
  const extraChecks = []
  const rule = (name, pass, note) => extraChecks.push({ name, pass, note })

  const fullscreenHits = entries
    .filter((e) => /\.(html|js|mjs)$/i.test(e.path) && !VENDOR_CHUNK_RE.test(e.path))
    .filter((e) => FULLSCREEN_CALL_RE.test(e.content))
    .map((e) => e.path)
  rule(
    'no custom requestFullscreen calls in game code',
    fullscreenHits.length === 0,
    fullscreenHits.length ? `found in ${fullscreenHits.join(', ')}` : undefined,
  )

  const nestedZips = entries.filter((e) => /\.zip$/i.test(e.path)).map((e) => e.path)
  rule(
    'no nested .zip archives inside bundle folder',
    nestedZips.length === 0,
    nestedZips.length ? nestedZips.join(', ') : undefined,
  )

  if (crazygames) {
    rule(
      'CrazyGames uncompressed bundle is under 50 MiB',
      report.stats.totalBytes <= CRAZYGAMES_MAX_TOTAL_BYTES,
      `${formatBytes(report.stats.totalBytes)} / ${formatBytes(CRAZYGAMES_MAX_TOTAL_BYTES)}`,
    )
  }

  const checks = [...report.checks, ...extraChecks]
  return {
    ...report,
    checks,
    ok: checks.every((c) => c.pass),
  }
}

/**
 * Builds one game for standalone web portals, validates all bundle rules,
 * optionally writes `dist-portal/<game>.zip` with POSIX paths (skipped when
 * `flat` or `crazygames` is true), and verifies the archive Central Directory
 * from disk.
 */
export async function packPortal(
  game,
  {
    root = ROOT,
    outDir = join(root, 'dist-portal', game),
    zipPath = join(root, 'dist-portal', `${game}.zip`),
    flat = false,
    crazygames = false,
    buildOptions = {},
  } = {},
) {
  const emitZip = !flat && !crazygames
  const resolvedOutDir = resolve(outDir)
  const resolvedZipPath = emitZip ? resolve(zipPath) : null

  await buildPlayables(game, {
    root,
    outDir: resolvedOutDir,
    playables: false,
    standalone: true,
    injectSdk: false,
    ...buildOptions,
  })

  if (!existsSync(resolvedOutDir)) {
    throw new Error(`Build output directory missing: ${resolvedOutDir}`)
  }

  const entries = readPlayablesEntriesFromDir(resolvedOutDir)
  const bundleReport = checkPortalBundle(entries, { crazygames })
  if (!bundleReport.ok) {
    if (resolvedZipPath) rmSync(resolvedZipPath, { force: true })
    return {
      ok: false,
      outDir: resolvedOutDir,
      zipPath: resolvedZipPath,
      bundleReport,
      zipReport: null,
      zipBytes: 0,
    }
  }

  if (!resolvedZipPath) {
    return {
      ok: bundleReport.ok,
      outDir: resolvedOutDir,
      zipPath: null,
      bundleReport,
      zipReport: null,
      zipBytes: 0,
    }
  }

  const zipBuf = createZipBuffer(entries)
  writeFileSync(resolvedZipPath, zipBuf)

  const verifiedBuf = readFileSync(resolvedZipPath)
  const zipReport = checkPlayablesZip(verifiedBuf)

  return {
    ok: bundleReport.ok && zipReport.ok,
    outDir: resolvedOutDir,
    zipPath: resolvedZipPath,
    bundleReport,
    zipReport,
    zipBytes: verifiedBuf.byteLength,
  }
}

// -------------------------------------------------- iframe smoke check

const HOST_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" href="data:," />
    <title>Portal Embed Smoke Host</title>
    <style>
      html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #111; }
      iframe { display: block; width: 100%; height: 100%; border: 0; }
    </style>
  </head>
  <body>
    <iframe id="game-frame" src="/game/index.html" allow="autoplay; fullscreen; gamepad" allowfullscreen></iframe>
  </body>
</html>
`

async function startPortalSmokeServer(dir) {
  const baseDir = normalize(resolve(dir))
  const server = createServer((req, res) => {
    const send = (code, body = '', type = 'text/plain; charset=utf-8') => {
      res.writeHead(code, { 'content-type': type })
      res.end(body)
    }
    let pathname
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname)
    } catch {
      return send(400, 'bad request')
    }
    if (pathname === '/' || pathname === '/host.html') {
      return send(200, HOST_HTML, 'text/html; charset=utf-8')
    }
    if (!pathname.startsWith('/game/')) {
      return send(404, 'not found')
    }
    let rel = pathname.slice('/game/'.length)
    if (rel === '' || rel.endsWith('/')) rel += 'index.html'
    const full = normalize(join(baseDir, rel))
    if (!full.startsWith(baseDir)) {
      return send(403, 'forbidden')
    }
    try {
      const body = readFileSync(full)
      return send(200, body, MIME_TYPES[extname(full).toLowerCase()] ?? 'application/octet-stream')
    } catch {
      return send(404, 'not found')
    }
  })

  await new Promise((resolveListen, rejectListen) => {
    server.on('error', rejectListen)
    server.listen(0, '127.0.0.1', resolveListen)
  })
  const addr = server.address()
  const port = typeof addr === 'object' && addr ? addr.port : 0
  return {
    origin: `http://127.0.0.1:${port}`,
    url: `http://127.0.0.1:${port}/host.html`,
    stop() {
      return new Promise((done) => server.close(() => done()))
    },
  }
}

/**
 * Loads the built portal folder inside an iframe hosted under `/game/` on an
 * ephemeral strict static server (no SPA fallback) and verifies clean boot.
 */
export async function smokeTestPortalDir(
  outDir,
  { browser: sharedBrowser = null, crazygames = false, viewports = null } = {},
) {
  const server = await startPortalSmokeServer(outDir)
  let ownBrowser = null
  const checks = []
  const rule = (name, pass, note) => checks.push({ name, pass, note })
  const shapes = viewports ?? (crazygames ? CRAZYGAMES_SMOKE_VIEWPORTS : DEFAULT_SMOKE_VIEWPORTS)

  try {
    const browser = sharedBrowser ?? (ownBrowser = await chromium.launch(browserLaunchOptions()))
    const pageErrors = []
    const consoleErrors = []
    const failedRequests = []
    const httpErrors = []
    const externalRequests = []

    for (let i = 0; i < shapes.length; i++) {
      const vp = shapes[i]
      const prefix = shapes.length > 1 ? `[${vp.name}] ` : ''
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } })
      try {
        const page = await context.newPage()
        page.on('pageerror', (err) => pageErrors.push(`${prefix}${String(err.message ?? err)}`))
        page.on('console', (msg) => {
          if (msg.type() === 'error') consoleErrors.push(`${prefix}${msg.text()}`)
        })
        page.on('request', (req) => {
          const url = req.url()
          if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:')) return
          try {
            if (new URL(url).origin !== server.origin) {
              externalRequests.push(`${prefix}${url}`)
            }
          } catch {
            externalRequests.push(`${prefix}${url}`)
          }
        })
        page.on('requestfailed', (req) => {
          failedRequests.push(`${prefix}${req.url()} (${req.failure()?.errorText ?? 'failed'})`)
        })
        page.on('response', (res) => {
          if (res.status() >= 400) {
            httpErrors.push(`${prefix}${res.status()} ${res.url()}`)
          }
        })

        const t0 = Date.now()
        await page.goto(server.url, { waitUntil: 'load', timeout: 30_000 })
        const frameHandle = await page.waitForSelector('#game-frame', { timeout: 10_000 })
        const frame = await frameHandle.contentFrame()
        if (!frame) {
          throw new Error('portal smoke iframe has no contentFrame')
        }

        await frame.waitForSelector('canvas', { timeout: 20_000 })
        await frame.waitForFunction(
          () => {
            const c = document.querySelector('#game canvas') ?? document.querySelector('canvas')
            if (!c) return false
            const r = c.getBoundingClientRect()
            return r.width >= 100 && r.height >= 100
          },
          null,
          { timeout: 15_000 },
        )
        const loadMs = Date.now() - t0
        // Give the game loop and async startup hooks a brief moment to settle.
        await page.waitForTimeout(i === 0 ? 800 : 350)

        const domState = await frame.evaluate((sdkUrl) => {
          const c = document.querySelector('#game canvas') ?? document.querySelector('canvas')
          const r = c ? c.getBoundingClientRect() : { width: 0, height: 0 }
          const backEls = [...document.querySelectorAll('.stage3d-back, .gb-back, .lk-back')]
          const hubLinks = [...document.querySelectorAll('a[href]')].filter((a) => {
            const href = a.getAttribute('href') ?? ''
            const text = a.textContent ?? ''
            return (
              /greentea524\.github\.io/i.test(href) ||
              /(?:←|<)\s*Games/i.test(text) ||
              href === '../' ||
              href === '/games/'
            )
          })
          const fsButtons = [...document.querySelectorAll('button, a')].filter((el) => {
            const txt = `${el.textContent ?? ''} ${el.getAttribute('aria-label') ?? ''} ${el.getAttribute('title') ?? ''}`
            return /\bfull\s*-?\s*screen\b/i.test(txt)
          })
          const hasSdkTag = [...document.querySelectorAll('script[src]')].some((s) =>
            (s.getAttribute('src') ?? '').includes(sdkUrl),
          )
          let localStorageOk = false
          try {
            const probe = '__portal_smoke_probe__'
            window.localStorage.setItem(probe, '1')
            localStorageOk = window.localStorage.getItem(probe) === '1'
            window.localStorage.removeItem(probe)
          } catch {
            localStorageOk = false
          }
          return {
            canvasW: Math.round(r.width),
            canvasH: Math.round(r.height),
            backCount: backEls.length + hubLinks.length,
            fsBtnCount: fsButtons.length,
            hasSdkTag,
            localStorageOk,
          }
        }, SDK_URL)

        rule(
          `${prefix}iframe renders a visible canvas under /game/ subpath`,
          domState.canvasW >= 100 && domState.canvasH >= 100,
          `${domState.canvasW}x${domState.canvasH} (${loadMs} ms)`,
        )
        if (crazygames) {
          rule(
            `${prefix}loads and renders within 20s`,
            loadMs < 20_000,
            `${loadMs} ms`,
          )
        }
        if (i === 0) {
          rule(
            'iframe DOM has no hub back link',
            domState.backCount === 0,
            domState.backCount ? `${domState.backCount} link(s) found` : undefined,
          )
          rule(
            'iframe DOM has no custom fullscreen button',
            domState.fsBtnCount === 0,
            domState.fsBtnCount ? `${domState.fsBtnCount} button(s) found` : undefined,
          )
          rule('iframe DOM has no YouTube Playables SDK script', !domState.hasSdkTag)
          rule('localStorage is available in iframe', domState.localStorageOk)
        }
      } finally {
        await context.close()
      }
    }

    rule(
      'zero uncaught page errors',
      pageErrors.length === 0,
      pageErrors.length ? pageErrors.slice(0, 4).join('; ') : undefined,
    )
    rule(
      'zero console errors',
      consoleErrors.length === 0,
      consoleErrors.length ? consoleErrors.slice(0, 4).join('; ') : undefined,
    )
    rule(
      'zero failed requests or HTTP 4xx/5xx responses',
      failedRequests.length === 0 && httpErrors.length === 0,
      [...failedRequests, ...httpErrors].slice(0, 4).join('; ') || undefined,
    )
    rule(
      'zero external network requests',
      externalRequests.length === 0,
      externalRequests.length ? externalRequests.slice(0, 4).join('; ') : undefined,
    )
  } finally {
    await ownBrowser?.close()
    await server.stop()
  }

  return { ok: checks.every((c) => c.pass), checks }
}

// ---------------------------------------------------------------------- CLI

export function parseCliArgs(argv) {
  const games = []
  let smoke = true
  let listOnly = false
  let flat = false
  let crazygames = false

  for (const raw of argv) {
    if (raw === '--') continue
    if (raw === '--no-smoke' || raw === 'no-smoke') {
      smoke = false
    } else if (raw === '--list' || raw === 'list') {
      listOnly = true
    } else if (raw === '--flat' || raw === 'flat') {
      flat = true
    } else if (raw === '--crazygames' || raw === 'crazygames' || raw === '--cg') {
      crazygames = true
      flat = true
    } else if (raw.startsWith('-')) {
      throw new Error(`Unknown flag "${raw}"`)
    } else {
      games.push(raw)
    }
  }

  return { games, smoke, listOnly, flat, crazygames }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  const available = listBuildableGames()
  let parsed
  try {
    parsed = parseCliArgs(process.argv.slice(2))
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    process.exit(1)
  }

  if (parsed.listOnly) {
    console.log(available.join('\n'))
    process.exit(0)
  }

  const targets =
    parsed.games.length === 1 && parsed.games[0] === 'all' ? available : parsed.games

  if (targets.length === 0) {
    console.error('Usage: npm run portal:zip -- <game> [<game2> ...] [--flat|--crazygames] [no-smoke]')
    console.error('       npm run portal:zip -- all [--flat|--crazygames] [no-smoke]')
    console.error(`Available: ${available.join(', ')}`)
    process.exit(1)
  }

  let sharedBrowser = null
  let allOk = true

  try {
    if (parsed.smoke && targets.length > 0) {
      sharedBrowser = await chromium.launch(browserLaunchOptions())
    }

    for (const game of targets) {
      const result = await packPortal(game, {
        flat: parsed.flat,
        crazygames: parsed.crazygames,
      })
      const relOut = relative(ROOT, result.outDir).replaceAll('\\', '/')
      const relZip = result.zipPath ? relative(ROOT, result.zipPath).replaceAll('\\', '/') : null

      console.log(`\nChecked ${relOut}:`)
      for (const c of result.bundleReport.checks) {
        console.log(`  ${c.pass ? 'ok  ' : 'FAIL'} ${c.name}${c.note ? ' — ' + c.note : ''}`)
      }
      for (const w of result.bundleReport.warnings) {
        console.log(`  WARN ${w.name} — ${w.note}`)
      }

      if (result.zipReport && relZip) {
        console.log(`\nWrote ${relZip} (${formatBytes(result.zipBytes)}):`)
        for (const c of result.zipReport.checks) {
          console.log(`  ${c.pass ? 'ok  ' : 'FAIL'} ${c.name}${c.note ? ' — ' + c.note : ''}`)
        }
      } else if (parsed.flat) {
        console.log(
          `\nUncompressed folder ready (${formatBytes(result.bundleReport.stats.totalBytes)} across ${result.bundleReport.stats.fileCount} files): ${relOut}/`,
        )
      }

      if (!result.ok) {
        allOk = false
        continue
      }

      if (parsed.smoke) {
        const smokeReport = await smokeTestPortalDir(result.outDir, {
          browser: sharedBrowser,
          crazygames: parsed.crazygames,
        })
        console.log(`\nIframe smoke check (${relOut}):`)
        for (const c of smokeReport.checks) {
          console.log(`  ${c.pass ? 'ok  ' : 'FAIL'} ${c.name}${c.note ? ' — ' + c.note : ''}`)
        }
        if (!smokeReport.ok) allOk = false
      }
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    allOk = false
  } finally {
    await sharedBrowser?.close()
  }

  if (!allOk) process.exit(1)
}
