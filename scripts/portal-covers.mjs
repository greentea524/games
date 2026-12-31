// Generates clean, back-link-free portal cover PNGs from each running game.
//
//   npm run portal:covers -- ding
//   npm run portal:covers -- ding potion-sort tube-runner
//   npm run portal:covers -- ding sizes=16x9,itch
//   npm run portal:covers -- minigolf sizes=crazygames
//   npm run portal:covers -- all
//   npm run portal:covers -- list
//
// Writes `dist-portal/<game>-covers/` containing standard portal aspect ratios:
//   - `cover-16x9.png`         1280x720   (itch.io banner / Playables 16:9)
//   - `cover-itch.png`         630x500    (itch.io exact recommended cover image)
//   - `cover-1x1.png`          1024x1024  (Newgrounds / Poki square icon)
//   - `cover-3x4.png`          900x1200   (Playables portrait card)
//   - `cover-cg-16x9.png`      1920x1080  (CrazyGames 16:9 landscape cover)
//   - `cover-cg-2x3.png`       800x1200   (CrazyGames 2:3 portrait cover)
//   - `cover-cg-1x1.png`       800x800    (CrazyGames 1:1 square cover)
//   - `screenshot-16x9.png`    1280x720   (gameplay screenshot with HUD, no hub back link)
//   - `screenshot-cg-16x9.png` 1920x1080  (CrazyGames 1080p gameplay screenshot with HUD)
//
// For responsive full-viewport games (all 3D games + Ding!), each cover preset
// is rendered natively at that exact viewport using the game's `portal-cover.mjs`
// or `thumbnail.mjs` `pose(page)` hook with DOM overlay buttons (`.stage3d-overlay`)
// hidden for clean store cover art, while `screenshot-16x9.png` preserves the live
// HUD (hiding only the hub back link). For fixed pixel-art GameBoy games with a
// `pixelArt: true` `portal-cover.mjs` hook, the posed live canvas is cropped
// full-bleed with nearest-neighbor scaling (`imageSmoothingEnabled = false`) for
// crisp edge-to-edge store covers plus integer-scaled HUD screenshots. Games
// without any hook fall back to an integer-scaled bezel frame of their boot screen.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import { browserLaunchOptions, startDevServer } from '../qa/harness.mjs'
import { ROOT, listBuildableGames, stripWebsiteOnly } from './build-playables.mjs'

export const COVER_PRESETS = [
  { key: '16x9', file: 'cover-16x9.png', width: 1280, height: 720, label: '16:9 landscape' },
  { key: 'itch', file: 'cover-itch.png', width: 630, height: 500, label: 'itch.io cover' },
  { key: '1x1', file: 'cover-1x1.png', width: 1024, height: 1024, label: '1:1 square icon' },
  { key: '3x4', file: 'cover-3x4.png', width: 900, height: 1200, label: '3:4 portrait' },
  { key: 'cg-16x9', file: 'cover-cg-16x9.png', width: 1920, height: 1080, label: 'CrazyGames 16:9 landscape' },
  { key: 'cg-2x3', file: 'cover-cg-2x3.png', width: 800, height: 1200, label: 'CrazyGames 2:3 portrait' },
  { key: 'cg-1x1', file: 'cover-cg-1x1.png', width: 800, height: 800, label: 'CrazyGames 1:1 square' },
]

export const COVER_PRESET_ALIASES = {
  crazygames: ['cg-16x9', 'cg-2x3', 'cg-1x1'],
  cg: ['cg-16x9', 'cg-2x3', 'cg-1x1'],
  all: COVER_PRESETS.map((p) => p.key),
}

const GAMEBOY_VIEWPORT = { width: 520, height: 900 }
const BLANK_RANGE = 0.05

/**
 * Resolves a game's cover pose hook, preferring `portal-cover.mjs` (used by
 * painted-card games whose hub artwork must stay untouched) over `thumbnail.mjs`.
 */
export function resolveCoverHookPath(game) {
  const portalHook = join(ROOT, game, 'portal-cover.mjs')
  if (existsSync(portalHook)) return portalHook
  const thumbHook = join(ROOT, game, 'thumbnail.mjs')
  if (existsSync(thumbHook)) return thumbHook
  return null
}

/**
 * Computes a full-bleed nearest-neighbor crop rectangle within a pixel-art
 * source image after optionally trimming top/bottom HUD strips.
 */
export function computeFullBleedCrop(
  srcW,
  srcH,
  dstW,
  dstH,
  { trimTopFrac = 0, trimBottomFrac = 0, focalX = 0.5, focalY = 0.5 } = {},
) {
  const trimTop = Math.round(srcH * trimTopFrac)
  const trimBottom = Math.round(srcH * trimBottomFrac)
  const baseW = srcW
  const baseH = Math.max(1, srcH - trimTop - trimBottom)
  const targetAspect = dstW / dstH
  const baseAspect = baseW / baseH

  let sx = 0
  let sy = trimTop
  let sw = baseW
  let sh = baseH

  if (targetAspect > baseAspect) {
    sh = Math.max(1, Math.min(baseH, Math.round(baseW / targetAspect)))
    const maxOffset = baseH - sh
    sy = trimTop + Math.round(Math.max(0, Math.min(maxOffset, baseH * focalY - sh / 2)))
  } else if (targetAspect < baseAspect) {
    sw = Math.max(1, Math.min(baseW, Math.round(baseH * targetAspect)))
    const maxOffset = baseW - sw
    sx = Math.round(Math.max(0, Math.min(maxOffset, baseW * focalX - sw / 2)))
  }

  return { sx, sy, sw, sh }
}

/** Resolves a comma-separated preset list (e.g. `16x9,itch` or `crazygames`) into preset specs. */
export function resolveCoverPresets(keys = null) {
  if (!keys || keys.length === 0) return COVER_PRESETS
  const byKey = new Map(COVER_PRESETS.map((p) => [p.key, p]))
  const expanded = keys.flatMap((key) => COVER_PRESET_ALIASES[key] ?? [key])
  const out = []
  for (const key of expanded) {
    const preset = byKey.get(key)
    if (!preset) {
      throw new Error(
        `Unknown cover size "${key}". Available: ${[...COVER_PRESETS.map((p) => p.key), ...Object.keys(COVER_PRESET_ALIASES)].join(', ')}`,
      )
    }
    if (!out.includes(preset)) out.push(preset)
  }
  return out
}

async function measurePngLuminanceRange(page, pngBuf) {
  return page.evaluate(async (dataUrl) => {
    const img = new Image()
    img.src = dataUrl
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const ctx = c.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const d = ctx.getImageData(0, 0, c.width, c.height).data
    let lo = 1
    let hi = 0
    for (let i = 0; i < d.length; i += 4 * 37) {
      const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255
      if (l < lo) lo = l
      if (l > hi) hi = l
    }
    return { width: img.width, height: img.height, range: hi - lo }
  }, `data:image/png;base64,${pngBuf.toString('base64')}`)
}

async function composePixelArtCover(page, sourcePngBuf, width, height) {
  const result = await page.evaluate(
    async ([dataUrl, W, H]) => {
      const img = new Image()
      img.src = dataUrl
      await img.decode()

      // Sample top-left corner of the pixel-art screen to derive a cohesive bezel tone.
      const probe = document.createElement('canvas')
      probe.width = img.width
      probe.height = img.height
      const pctx = probe.getContext('2d')
      pctx.drawImage(img, 0, 0)
      const px = pctx.getImageData(2, 2, 1, 1).data
      const bgR = Math.round(px[0] * 0.35)
      const bgG = Math.round(px[1] * 0.35)
      const bgB = Math.round(px[2] * 0.35)

      const out = document.createElement('canvas')
      out.width = W
      out.height = H
      const ctx = out.getContext('2d')
      ctx.fillStyle = `rgb(${bgR}, ${bgG}, ${bgB})`
      ctx.fillRect(0, 0, W, H)

      // Fit the pixel-art canvas cleanly with nearest-neighbor scaling and subtle padding.
      const padX = Math.round(W * 0.05)
      const padY = Math.round(H * 0.05)
      const fitScale = Math.min((W - padX * 2) / img.width, (H - padY * 2) / img.height)
      const scale = fitScale >= 1 ? Math.floor(fitScale) || fitScale : fitScale
      const drawW = Math.round(img.width * scale)
      const drawH = Math.round(img.height * scale)
      const dx = Math.round((W - drawW) / 2)
      const dy = Math.round((H - drawH) / 2)

      ctx.imageSmoothingEnabled = false
      ctx.drawImage(img, 0, 0, img.width, img.height, dx, dy, drawW, drawH)

      const d = ctx.getImageData(0, 0, W, H).data
      let lo = 1
      let hi = 0
      for (let i = 0; i < d.length; i += 4 * 37) {
        const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255
        if (l < lo) lo = l
        if (l > hi) hi = l
      }
      return {
        dataUrl: out.toDataURL('image/png'),
        width: W,
        height: H,
        range: hi - lo,
      }
    },
    [`data:image/png;base64,${sourcePngBuf.toString('base64')}`, width, height],
  )
  return {
    buf: Buffer.from(result.dataUrl.split(',')[1], 'base64'),
    width: result.width,
    height: result.height,
    range: result.range,
  }
}

async function composeFullBleedPixelArtCover(page, sourcePngBuf, width, height, cropOpts = {}) {
  const result = await page.evaluate(
    async ([dataUrl, W, H, opts]) => {
      const img = new Image()
      img.src = dataUrl
      await img.decode()

      const trimTop = Math.round(img.height * (opts.trimTopFrac ?? 0))
      const trimBottom = Math.round(img.height * (opts.trimBottomFrac ?? 0))
      const baseW = img.width
      const baseH = Math.max(1, img.height - trimTop - trimBottom)
      const targetAspect = W / H
      const baseAspect = baseW / baseH

      let sx = 0
      let sy = trimTop
      let sw = baseW
      let sh = baseH

      if (targetAspect > baseAspect) {
        sh = Math.max(1, Math.min(baseH, Math.round(baseW / targetAspect)))
        const maxOffset = baseH - sh
        sy = trimTop + Math.round(Math.max(0, Math.min(maxOffset, baseH * (opts.focalY ?? 0.5) - sh / 2)))
      } else if (targetAspect < baseAspect) {
        sw = Math.max(1, Math.min(baseW, Math.round(baseH * targetAspect)))
        const maxOffset = baseW - sw
        sx = Math.round(Math.max(0, Math.min(maxOffset, baseW * (opts.focalX ?? 0.5) - sw / 2)))
      }

      const out = document.createElement('canvas')
      out.width = W
      out.height = H
      const ctx = out.getContext('2d')
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H)

      const d = ctx.getImageData(0, 0, W, H).data
      let lo = 1
      let hi = 0
      for (let i = 0; i < d.length; i += 4 * 37) {
        const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255
        if (l < lo) lo = l
        if (l > hi) hi = l
      }
      return {
        dataUrl: out.toDataURL('image/png'),
        width: W,
        height: H,
        range: hi - lo,
      }
    },
    [`data:image/png;base64,${sourcePngBuf.toString('base64')}`, width, height, cropOpts],
  )
  return {
    buf: Buffer.from(result.dataUrl.split(',')[1], 'base64'),
    width: result.width,
    height: result.height,
    range: result.range,
  }
}

async function openStandalonePage(context, game, baseUrl, viewport) {
  const page = await context.newPage()
  await page.setViewportSize(viewport)
  const errors = []
  page.on('pageerror', (err) => errors.push(String(err.message ?? err)))

  // Strip `<!-- website-only -->` markup from the game's HTML so games whose
  // layout reacts to `.stage3d-back` (like `ding`) render their true standalone
  // portal layout without leaving an empty top-left gap.
  const gameUrl = new URL(`${game}/`, baseUrl)
  await page.route(
    (url) =>
      url.origin === gameUrl.origin &&
      (url.pathname === gameUrl.pathname || url.pathname === `${gameUrl.pathname}index.html`),
    async (route) => {
      const response = await route.fetch()
      const contentType = response.headers()['content-type'] ?? ''
      if (!contentType.includes('text/html')) {
        await route.fulfill({ response })
        return
      }
      const html = stripWebsiteOnly(await response.text())
      await route.fulfill({ response, body: html })
    },
  )

  gameUrl.searchParams.set('qa', '1')
  await page.goto(gameUrl.toString(), { waitUntil: 'load', timeout: 30_000 })
  await page.waitForSelector('#game canvas, canvas', { timeout: 20_000 })
  await page.waitForTimeout(1200)
  return { page, errors }
}

async function hideHubBackLinks(page) {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('.stage3d-back, .gb-back, .lk-back')) {
      el.style.display = 'none'
    }
    // Mirror standalone portal builds so 3D left-column buttons shift up cleanly.
    document.getElementById('stage')?.classList.add('stage3d-standalone')
  })
}

async function hideOverlayHud(page) {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('.stage3d-overlay')) {
      el.style.visibility = 'hidden'
    }
  })
}

async function captureGameCovers(game, { browser, baseUrl, presets, outDir, withHud = false }) {
  mkdirSync(outDir, { recursive: true })
  const hookPath = resolveCoverHookPath(game)
  const hook = hookPath ? await import(pathToFileURL(hookPath).href) : null

  const written = []

  // Games with a responsive `thumbnail.mjs` / `portal-cover.mjs` hook render
  // each cover preset natively at its exact resolution for crisp art & layout.
  if (hook && typeof hook.pose === 'function' && !hook.pixelArt) {
    for (const preset of presets) {
      const context = await browser.newContext({
        viewport: { width: preset.width, height: preset.height },
        deviceScaleFactor: 1,
      })
      try {
        const { page, errors } = await openStandalonePage(context, game, baseUrl, {
          width: preset.width,
          height: preset.height,
        })
        await hook.pose(page)
        await hideHubBackLinks(page)
        await page.waitForTimeout(100)

        // Capture a real gameplay screenshot (with in-game HUD, no hub back
        // link) alongside the clean 16:9 covers in the same browser load.
        if (preset.key === '16x9' || preset.key === 'cg-16x9') {
          const shotFile = preset.key === 'cg-16x9' ? 'screenshot-cg-16x9.png' : 'screenshot-16x9.png'
          const shotBuf = await page.screenshot({ type: 'png' })
          const shotStats = await measurePngLuminanceRange(page, shotBuf)
          if (errors.length > 0) {
            throw new Error(`${game} (screenshot) had page errors: ${errors.join('; ')}`)
          }
          if (shotStats.range < BLANK_RANGE) {
            throw new Error(
              `${game} (screenshot) capture is blank (luminance range ${shotStats.range.toFixed(3)})`,
            )
          }
          const shotPath = join(outDir, shotFile)
          writeFileSync(shotPath, shotBuf)
          written.push({
            preset: { key: preset.key === 'cg-16x9' ? 'cg-shot' : 'shot', file: shotFile, width: preset.width, height: preset.height },
            outPath: shotPath,
            bytes: shotBuf.byteLength,
            range: shotStats.range,
          })
        }

        if (!withHud) {
          await hideOverlayHud(page)
          await page.waitForTimeout(50)
        }

        const pngBuf = await page.screenshot({ type: 'png' })
        const stats = await measurePngLuminanceRange(page, pngBuf)
        if (errors.length > 0) {
          throw new Error(`${game} (${preset.key}) had page errors: ${errors.join('; ')}`)
        }
        if (stats.range < BLANK_RANGE) {
          throw new Error(
            `${game} (${preset.key}) capture is blank (luminance range ${stats.range.toFixed(3)})`,
          )
        }
        if (stats.width !== preset.width || stats.height !== preset.height) {
          throw new Error(
            `${game} (${preset.key}) expected ${preset.width}x${preset.height}, got ${stats.width}x${stats.height}`,
          )
        }

        const outPath = join(outDir, preset.file)
        writeFileSync(outPath, pngBuf)
        written.push({
          preset,
          outPath,
          bytes: pngBuf.byteLength,
          range: stats.range,
        })
      } finally {
        await context.close()
      }
    }
    return written
  }

  // Fixed pixel-art GameBoy games: either posed live via a `pixelArt: true`
  // `portal-cover.mjs` hook (full-bleed nearest-neighbor cover crops + HUD
  // gameplay screenshots), or fallback integer-scaled bezel capture.
  const context = await browser.newContext({
    viewport: GAMEBOY_VIEWPORT,
    deviceScaleFactor: 1,
  })
  try {
    const { page, errors } = await openStandalonePage(context, game, baseUrl, GAMEBOY_VIEWPORT)
    await hideHubBackLinks(page)

    const clipCanvas = async () => {
      const rect = await page.evaluate(() => {
        const host = document.getElementById('game')
        if (host) host.style.borderRadius = '0'
        const c = document.querySelector('#game canvas') ?? document.querySelector('canvas')
        const r = c.getBoundingClientRect()
        return { x: r.x, y: r.y, width: r.width, height: r.height }
      })
      return page.screenshot({
        type: 'png',
        clip: {
          x: Math.max(0, rect.x),
          y: Math.max(0, rect.y),
          width: Math.min(rect.width, GAMEBOY_VIEWPORT.width - Math.max(0, rect.x)),
          height: Math.min(rect.height, GAMEBOY_VIEWPORT.height - Math.max(0, rect.y)),
        },
      })
    }

    if (hook && typeof hook.pose === 'function' && hook.pixelArt) {
      // Capture gameplay screenshots with live HUD for any requested 16:9 size.
      const shotPresets = presets.filter((p) => p.key === '16x9' || p.key === 'cg-16x9')
      if (shotPresets.length > 0) {
        await hook.pose(page, { withHud: true })
        await page.waitForTimeout(100)
        const hudShot = await clipCanvas()
        for (const preset of shotPresets) {
          const shotFile = preset.key === 'cg-16x9' ? 'screenshot-cg-16x9.png' : 'screenshot-16x9.png'
          const composed = await composePixelArtCover(page, hudShot, preset.width, preset.height)
          if (errors.length > 0) {
            throw new Error(`${game} (${shotFile}) had page errors: ${errors.join('; ')}`)
          }
          if (composed.range < BLANK_RANGE) {
            throw new Error(
              `${game} (${shotFile}) capture is blank (luminance range ${composed.range.toFixed(3)})`,
            )
          }
          const shotPath = join(outDir, shotFile)
          writeFileSync(shotPath, composed.buf)
          written.push({
            preset: {
              key: preset.key === 'cg-16x9' ? 'cg-shot' : 'shot',
              file: shotFile,
              width: preset.width,
              height: preset.height,
            },
            outPath: shotPath,
            bytes: composed.buf.byteLength,
            range: composed.range,
          })
        }
      }

      // Pose the clean gameplay cover (HUD off unless `--with-hud` was requested).
      await hook.pose(page, { withHud })
      await page.waitForTimeout(100)
      const coverShot = await clipCanvas()
      const cropOpts = !withHud ? (hook.crop ?? {}) : {}

      for (const preset of presets) {
        const composed =
          hook.fullBleed === false
            ? await composePixelArtCover(page, coverShot, preset.width, preset.height)
            : await composeFullBleedPixelArtCover(page, coverShot, preset.width, preset.height, cropOpts)
        if (errors.length > 0) {
          throw new Error(`${game} (${preset.key}) had page errors: ${errors.join('; ')}`)
        }
        if (composed.range < BLANK_RANGE) {
          throw new Error(
            `${game} (${preset.key}) capture is blank (luminance range ${composed.range.toFixed(3)})`,
          )
        }
        if (composed.width !== preset.width || composed.height !== preset.height) {
          throw new Error(
            `${game} (${preset.key}) expected ${preset.width}x${preset.height}, got ${composed.width}x${composed.height}`,
          )
        }
        const outPath = join(outDir, preset.file)
        writeFileSync(outPath, composed.buf)
        written.push({
          preset,
          outPath,
          bytes: composed.buf.byteLength,
          range: composed.range,
        })
      }
      return written
    }

    await page.waitForTimeout(300)
    const sourceShot = await clipCanvas()

    for (const preset of presets) {
      const composed = await composePixelArtCover(page, sourceShot, preset.width, preset.height)
      if (errors.length > 0) {
        throw new Error(`${game} (${preset.key}) had page errors: ${errors.join('; ')}`)
      }
      if (composed.range < BLANK_RANGE) {
        throw new Error(
          `${game} (${preset.key}) capture is blank (luminance range ${composed.range.toFixed(3)})`,
        )
      }
      const outPath = join(outDir, preset.file)
      writeFileSync(outPath, composed.buf)
      written.push({
        preset,
        outPath,
        bytes: composed.buf.byteLength,
        range: composed.range,
      })
    }
  } finally {
    await context.close()
  }

  return written
}

// ---------------------------------------------------------------------- CLI

function parseCliArgs(argv) {
  const games = []
  let sizeKeys = null
  let listOnly = false
  let withHud = false

  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i]
    if (raw === '--') continue
    if (raw === '--list' || raw === 'list') {
      listOnly = true
    } else if (raw === '--with-hud' || raw === 'with-hud') {
      withHud = true
    } else if (raw.startsWith('sizes=')) {
      sizeKeys = raw
        .slice('sizes='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    } else if (raw === '--sizes') {
      const next = argv[++i]
      if (!next) throw new Error('--sizes requires a comma-separated list (e.g. 16x9,itch)')
      sizeKeys = next
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    } else if (raw.startsWith('-')) {
      throw new Error(`Unknown flag "${raw}"`)
    } else {
      games.push(raw)
    }
  }

  return { games, sizeKeys, listOnly, withHud }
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
    console.log('Games:', available.join(', '))
    console.log(
      'Sizes:',
      COVER_PRESETS.map((p) => `${p.key} (${p.width}x${p.height})`).join(', '),
    )
    console.log(
      'Aliases:',
      Object.entries(COVER_PRESET_ALIASES)
        .map(([k, v]) => `${k}=${v.join(',')}`)
        .join(' | '),
    )
    process.exit(0)
  }

  let presets
  try {
    presets = resolveCoverPresets(parsed.sizeKeys)
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err))
    process.exit(1)
  }

  const targets =
    parsed.games.length === 1 && parsed.games[0] === 'all' ? available : parsed.games

  if (targets.length === 0) {
    console.error('Usage: npm run portal:covers -- <game> [<game2> ...] [sizes=16x9,itch,1x1,3x4]')
    console.error('       npm run portal:covers -- all')
    console.error(`Available: ${available.join(', ')}`)
    process.exit(1)
  }

  for (const game of targets) {
    if (!available.includes(game)) {
      console.error(`Unknown game "${game}". Available: ${available.join(', ')}`)
      process.exit(1)
    }
  }

  const server = await startDevServer({ port: process.env.QA_PORT ?? '5179' })
  let browser = null
  let failed = 0

  try {
    browser = await chromium.launch(browserLaunchOptions())
    for (const game of targets) {
      const outDir = join(ROOT, 'dist-portal', `${game}-covers`)
      console.log(`\nCapturing covers for ${game} -> ${relative(ROOT, outDir).replaceAll('\\', '/')}/:`)
      try {
        const written = await captureGameCovers(game, {
          browser,
          baseUrl: server.url,
          presets,
          outDir,
          withHud: parsed.withHud,
        })
        for (const item of written) {
          const rel = relative(ROOT, item.outPath).replaceAll('\\', '/')
          console.log(
            `  ok   ${item.preset.key.padEnd(4)} ${item.preset.width}x${item.preset.height} -> ${rel} (${Math.round(item.bytes / 1024)} KiB)`,
          )
        }
      } catch (err) {
        console.error(`  FAIL ${game} — ${err instanceof Error ? err.message : String(err)}`)
        failed++
      }
    }
  } finally {
    await browser?.close()
    server.stop()
  }

  if (failed > 0) process.exit(1)
}
