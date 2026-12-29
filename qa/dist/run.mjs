// The site as it actually ships (#135).
//
//   npm run qa:dist          # builds, serves dist/, checks every page
//   QA_SKIP_BUILD=1 npm run qa:dist
//
// Every other browser suite in this repo runs against `npm run dev`. That is a
// problem `qa/touch/README.md` has stated since it was written:
//
//   > a missing asset only shows up against a **built** site. Both the Vite
//   > dev server and `vite preview` fall back to serving index.html for an
//   > unmatched path, so everything answers 200 there; GitHub Pages returns a
//   > real 404.
//
// …and until this file, nothing pointed anything at a built site. Grepping
// `dist/` across `qa/`, `static/qa/`, `scripts/` and `package.json` returned
// exactly one hit: that sentence, describing a thing nobody did. So the one
// defect class the repo had written down as invisible was invisible on every
// run — and it is the class that reaches production, because this repo deploys
// `main` straight to Pages.
//
// ## What can only fail here
//
//   - an asset the build did not emit, or emitted under another name;
//   - a wrong `base`, so `/games/assets/...` resolves nowhere;
//   - a filename whose case is only correct on this filesystem;
//   - a game on the hub with no built page at all — a card that 404s;
//   - a hardcoded absolute path that works in dev and not under `/games/`.
//
// Every one answers 200 against the dev server.
//
// ## Why a reachability pass rather than the full suites
//
// #135 left the choice open. This runs a load-and-listen pass over the hub and
// every locally hosted game rather than re-running `qa:touch` against `dist/`,
// for two reasons: the 404 class does not need a playthrough to show itself,
// and this way the pass covers **every page**, which no existing suite
// does — `qa:touch` drives ten games, `qa:contrast` four, `qa:painted` five,
// and `qa:static` one. The hub itself was checked by nothing at all.
//
// The listening is the same as `qa/touch/driver.mjs`'s and for the same
// reasons, including that a 404 is a `response` with a status and not a
// `requestfailed`, which is how a missing sprite used to sail through.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { ROOT, browserLaunchOptions, startStaticServer } from '../harness.mjs'
import { EXTERNAL, importedImages } from '../thumbnails.mjs'

const DIST = ROOT + 'dist'

let ok = true
const check = (name, pass, note) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

/**
 * The pages `vite.config.ts` declares, read rather than duplicated.
 *
 * Three lists have to agree for the live site to be whole — what the build is
 * told to emit, what it emitted, and what the hub links to — and no single one
 * of them is the truth. #122 was this shape: a size declared in TSX, the real
 * size in a binary header, and no check spanning the two.
 */
function declaredEntries() {
  const config = readFileSync(ROOT + 'vite.config.ts', 'utf8')
  const input = config.slice(config.indexOf('input: {'))
  return [...input.matchAll(/new URL\('\.\/([^']+)'/g)]
    .map((m) => m[1])
    .filter((p) => p.endsWith('index.html'))
    .map((p) => (p === 'index.html' ? '' : p.replace(/\/index\.html$/, '')))
    .sort()
}

/** The pages `dist/` actually contains. */
function builtPages() {
  const out = existsSync(`${DIST}/index.html`) ? [''] : []
  for (const entry of readdirSync(DIST, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    if (existsSync(`${DIST}/${entry.name}/index.html`)) out.push(entry.name)
  }
  return out.sort()
}

/** The games the hub links to on this origin — its cards, minus the offsite ones. */
function hubGames() {
  return importedImages()
    .map((f) => f.replace(/\.webp$/, ''))
    .filter((g) => !EXTERNAL.includes(g))
    .sort()
}

// --- build -----------------------------------------------------------------

if (!process.env.QA_SKIP_BUILD) {
  console.log('building...')
  // `npm` is `npm.cmd` on Windows, a shell command that Node will not spawn
  // directly, so it goes through the shell there, as the dev server does in
  // `qa/harness.mjs`. Spawned bare, it never started and had no exit status,
  // and the suite reported a failed build (#230). The arguments hold nothing
  // the shell would read, and `cwd` is passed to the process, not quoted in.
  const win = process.platform === 'win32'
  const built = spawnSync(win ? 'npm.cmd' : 'npm', ['run', 'build'], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: win,
  })
  if (built.error) {
    console.error(`\nthe build could not be started: ${built.error.message}`)
    process.exit(1)
  }
  if (built.status !== 0) {
    console.error('\nthe build failed; there is nothing to serve')
    process.exit(1)
  }
}
check('there is a built site to check', existsSync(`${DIST}/index.html`), DIST)
if (!existsSync(`${DIST}/index.html`)) {
  console.log('\nFAILURES ABOVE')
  process.exit(1)
}

console.log('\n### the built site ###\n')

// --- the three lists agree -------------------------------------------------

const declared = declaredEntries()
const built = builtPages()
const hub = hubGames()

check(
  'every page the build declares was emitted',
  declared.every((p) => built.includes(p)),
  declared.filter((p) => !built.includes(p)).join(' ') || `${declared.length} pages`,
)
check(
  'every game the hub links to has a built page',
  hub.every((g) => built.includes(g)),
  hub.filter((g) => !built.includes(g)).join(' ') || `${hub.length} local cards`,
)
// The other direction. A page that is built and linked from nowhere is dead
// weight on the deploy, and more usefully it is the signature of a card that
// was removed from the hub and a build entry that was not.
check(
  'every built game page is linked from the hub',
  built.filter((p) => p !== '').every((p) => hub.includes(p)),
  built.filter((p) => p !== '' && !hub.includes(p)).join(' ') || 'no orphans',
)

// --- the pages load --------------------------------------------------------

const server = await startStaticServer({ dir: DIST, port: process.env.QA_PORT ?? '5181' })
const browser = await chromium.launch(browserLaunchOptions())
const context = await browser.newContext({ viewport: { width: 900, height: 900 } })
const origin = new URL(server.url).origin

/**
 * The server's own control, run every time rather than once by hand.
 *
 * If this ever returns 200 the server has grown an index.html fallback, and
 * every check below is then passing for the wrong reason — the exact failure
 * CLAUDE.md warns about. It is the first thing asserted for that reason.
 */
{
  const res = await fetch(`${server.url}definitely-not-a-page/`)
  check(
    'an unmatched path 404s rather than falling back to index.html',
    res.status === 404,
    `${res.status} — a 200 here means this suite is measuring nothing`,
  )
}

/**
 * The games drawn on the shared three.js stage, read from their imports.
 *
 * Each must start every shader before it draws anything. A frame that compiles
 * one, waits for it and goes on to the next held Minigolf's start up by a
 * second. `shared/stage3d.ts` does it at the first `render`, and a game
 * that drew past the stage, or a renderer that stopped, would go back to one at
 * a time with every other check green. The shadow map's own shaders are left
 * out: three makes those as it draws the shadows, whatever it was asked for.
 */
const onStage = hub.filter((g) => {
  const game = `${ROOT}${g}/game.ts`
  return existsSync(game) && /from '\.\.\/shared\/stage3d'/.test(readFileSync(game, 'utf8'))
})
check('the games on the 3D stage were found', onStage.length >= 7, onStage.join(' '))

const countShaders = () => {
  const GL = WebGL2RenderingContext.prototype
  const seen = (window.__shaders = { made: 0, beforeDraw: null })
  const shadow = new WeakSet()
  const wrap = (name, note) => {
    const was = GL[name]
    GL[name] = function (...args) {
      note(...args)
      return was.apply(this, args)
    }
  }
  const depth = new WeakSet()
  wrap('shaderSource', (shader, source) => {
    if (source.includes('#define SHADER_TYPE MeshDepthMaterial')) depth.add(shader)
  })
  wrap('attachShader', (program, shader) => depth.has(shader) && shadow.add(program))
  wrap('linkProgram', (program) => shadow.has(program) || seen.made++)
  for (const draw of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    wrap(draw, () => (seen.beforeDraw ??= seen.made))
  }
}

/**
 * What a page's own stylesheet asks for and does not get.
 *
 * Each game imports its shared sheet first and its own after, and in dev that is
 * the order they apply in. The build links them the other way round, so where
 * both name an element equally well the shared one wins, on the live site only.
 * Ding!'s way back was the 3D games' dark pill there from its first release, and
 * cream in every suite. So the game's sheet is laid on again, last, and nothing
 * may change. It is asked with a notch at every edge, or Potion Sort's rule for
 * one would have lost without a sign: the insets are 0 on a plain screen.
 */
const lostToShared = () => {
  const shared = /\/(stage3d|shell)-[^/]*\.css$/
  const sheets = [...document.styleSheets].filter((s) => s.href)
  const own = sheets.filter((s) => !shared.test(s.href))
  const theirs = sheets.filter((s) => shared.test(s.href))
  if (!own.length || !theirs.length) return null
  const rules = (list) => list.flatMap((s) => [...s.cssRules])
  const names = rules(theirs).flatMap((r) => r.selectorText ?? [])
  const all = [...document.querySelectorAll('*')].filter((e) => names.some((n) => e.matches(n)))
  const read = () => all.map((e) => {
    const s = getComputedStyle(e)
    return new Map([...s].map((k) => [k, s.getPropertyValue(k)]))
  })
  const sheet = (text) => {
    const s = new CSSStyleSheet()
    s.replaceSync(text)
    return s
  }
  // Nothing may be part of the way through a transition when it is read.
  const still = sheet('*, *::before, *::after { transition: none !important; animation: none !important }')
  document.adoptedStyleSheets = [still]
  const was = read()
  document.adoptedStyleSheets = [sheet(rules(own).map((r) => r.cssText).join('\n')), still]
  const now = read()
  document.adoptedStyleSheets = []
  const lost = all.flatMap((e, i) => {
    const keys = [...now[i].keys()].filter((k) => was[i].get(k) !== now[i].get(k))
    return keys.length ? `${e.tagName.toLowerCase()}${e.className ? '.' + e.className : ''}: ${keys.slice(0, 5).join(', ')}` : []
  })
  return { seen: all.length, lost }
}
let compared = 0

/**
 * The way back to the hub, at the shapes of screen that crowd it.
 *
 * It must be there, whole, clear of a notch, with nothing written across it, and
 * a tap anywhere on it must reach it. Six games left it under a notch, and
 * Anomaly Room's round was written over it on a narrow phone. A page that does
 * not ask for the whole screen is kept clear by the browser, so it is given no
 * notch here.
 *
 * What takes a tap must be tall enough for a thumb, whatever is drawn: the
 * GameBoy games' words are 16 pixels, and for a long time that was all of it.
 */
const NONE = { top: 0, right: 0, bottom: 0, left: 0 }
const SHAPES = [
  ['a phone with a notch', 390, 844, { top: 47, right: 0, bottom: 34, left: 0 }],
  ['one on its side', 844, 390, { top: 0, right: 47, bottom: 21, left: 47 }],
  ['a narrow phone', 360, 740, NONE],
  ['a small one', 320, 568, NONE],
]
const wayBack = (inset) => {
  const back = [...document.querySelectorAll('a')].find((a) => /Games/.test(a.textContent))
  if (!back) return ['is not there']
  const wrong = []
  // As it is drawn. A margin under nothing is room it takes a tap in and no more.
  const all = back.getBoundingClientRect()
  const spare = Math.max(0, -parseFloat(getComputedStyle(back).marginTop))
  const box = new DOMRect(all.x + spare, all.y + spare, all.width - 2 * spare, all.height - 2 * spare)
  if (!/^\/games\/$/.test(new URL(back.href).pathname)) wrong.push(`goes to ${back.href}`)
  if (box.left < inset.left || box.top < inset.top || box.right > innerWidth - inset.right || box.bottom > innerHeight - inset.bottom) {
    wrong.push(`is at ${Math.round(box.left)}, ${Math.round(box.top)}, off the screen or under a notch`)
  }
  const spots = [[0.1, 0.2], [0.9, 0.2], [0.5, 0.5], [0.1, 0.8], [0.9, 0.8]]
  const taken = spots.map(([x, y]) => document.elementFromPoint(box.left + box.width * x, box.top + box.height * y)).filter((e) => e !== back)
  if (taken.length) wrong.push(`${taken.length} of 5 taps go to ${taken[0]?.className || taken[0]?.tagName || 'nothing'}`)
  const hits = (y) => document.elementFromPoint(box.left + box.width / 2, y) === back
  const middle = box.top + box.height / 2
  let up = 0
  let down = 0
  while (hits(middle - up - 1)) up++
  while (hits(middle + down + 1)) down++
  if (up + down < 30) wrong.push(`takes a tap over only ${up + down} pixels of height`)
  // Words over it take no taps, so they are looked for by where they are.
  for (const e of document.querySelectorAll('body *')) {
    if (e === back || e.contains(back)) continue
    const said = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join('')
    if (!said && !/^(A|BUTTON|INPUT)$/.test(e.tagName)) continue
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const o = e.getBoundingClientRect()
    if (o.right > box.left + 1 && o.left < box.right - 1 && o.bottom > box.top + 1 && o.top < box.bottom - 1) wrong.push(`has "${e.textContent.trim().slice(0, 20)}" over it`)
  }
  return wrong
}

for (const page of ['', ...hub]) {
  const label = page === '' ? 'the hub' : page
  const tab = await context.newPage()
  const trouble = []
  tab.on('pageerror', (e) => trouble.push(`pageerror: ${e.message}`))
  tab.on('console', (m) => {
    if (m.type() !== 'error') return
    // The console echo of a failed request carries no URL, so it cannot be
    // told apart from anything else here; the response handler below does that
    // properly, by status.
    if (m.text().startsWith('Failed to load resource')) return
    trouble.push(`console: ${m.text()}`)
  })
  tab.on('requestfailed', (req) => {
    const why = req.failure()?.errorText ?? 'unknown'
    if (why.includes('ERR_ABORTED')) return
    trouble.push(`requestfailed: ${req.url()} — ${why}`)
  })
  // A 404 is a response with a status, not a `requestfailed`. This is the
  // handler the whole suite exists for.
  tab.on('response', (res) => {
    if (!res.url().startsWith(origin)) return
    if (res.status() < 400) return
    trouble.push(`${res.status()} ${res.url().slice(origin.length)}`)
  })

  if (onStage.includes(page)) await tab.addInitScript(countShaders)

  const response = await tab.goto(`${server.url}${page ? page + '/' : ''}`, {
    waitUntil: 'load',
    timeout: 120_000,
  })
  check(`${label} answers 200`, response?.status() === 200, `${response?.status()}`)

  // Long enough for a Phaser boot or a three.js stage to ask for everything it
  // needs. A 404 on a lazily-fetched asset is exactly what this is here for, so
  // returning at `load` would miss the interesting half.
  await tab.waitForTimeout(3000)

  const rendered = await tab.evaluate(() =>
    Boolean(document.querySelector('canvas') || document.querySelector('.game-card-thumb')),
  )
  check(
    `and renders ${page === '' ? 'cards' : 'a canvas'}`,
    rendered,
    rendered ? 'present' : 'nothing rendered — the page loaded and the app did not start',
  )
  if (onStage.includes(page)) {
    const seen = await tab.evaluate(() => window.__shaders)
    check(
      'and starts every shader before it draws anything',
      seen.made > 2 && seen.beforeDraw === seen.made,
      `${seen.beforeDraw} of ${seen.made} before the first draw`,
    )
  }
  const whole = await tab.evaluate(() => /viewport-fit=cover/.test(document.querySelector('meta[name=viewport]')?.content ?? ''))
  const cdp = await context.newCDPSession(tab)
  const notch = (insets) => cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: whole ? insets : NONE })
  await notch({ top: 47, right: 44, bottom: 34, left: 44 })
  const styles = await tab.evaluate(lostToShared)
  if (styles) {
    compared++
    check(
      'and its own styles are the ones it is drawn in',
      styles.seen > 2 && !styles.lost.length,
      styles.lost.join('; ') || `${styles.seen} elements that both sheets reach`,
    )
  }
  if (page) {
    const wrong = []
    for (const [shape, width, height, insets] of SHAPES) {
      await notch(insets)
      await tab.setViewportSize({ width, height })
      // The GameBoy is sized once, as its page loads, so it is loaded at each.
      if (!whole) await tab.reload({ waitUntil: 'load' })
      await tab.waitForTimeout(400)
      for (const w of await tab.evaluate(wayBack, whole ? insets : NONE)) wrong.push(`on ${shape} it ${w}`)
    }
    check('and its way back is clear at every shape of screen', !wrong.length, wrong.join('; ') || `${SHAPES.length} shapes${whole ? ', two with a notch' : ''}`)
  }
  check(
    `and asks for nothing it does not get`,
    trouble.length === 0,
    trouble.length ? trouble.slice(0, 6).join('; ') : 'no failed requests or errors',
  )
  await tab.close()
}

check('the pages with a stylesheet of their own were compared', compared >= 9, `${compared} of them`)

await browser.close()
server.stop()

console.log(ok ? '\nALL BUILT-SITE CHECKS PASS' : '\nFAILURES ABOVE')
process.exit(ok ? 0 : 1)
