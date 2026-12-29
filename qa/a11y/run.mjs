// What a player who does not see well, or does not use a mouse, needs from
// the page round each game.
//
//   npm run qa:a11y                  # the hub and all thirteen games
//   npm run qa:a11y -- hub minigolf  # some of them
//   QA_SHOTS=folder npm run qa:a11y  # and a picture of each page
//
// It reads the page and not the game: what is drawn on a canvas is named here
// and no more. README.md says what each check is for and what none of them can
// tell you.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { browserLaunchOptions, startDevServer } from '../harness.mjs'

const SHELL = ['static', 'cart-crate', 'pocket-dungeon', 'windup', 'lantern-keeper']
const STAGE = ['tower-stacker', 'minigolf', 'voxel-digger', 'anomaly-room', 'tilt-maze', 'tube-runner', 'potion-sort', 'ding']
const PALETTE = { static: '#palette-toggle', 'cart-crate': '#palette-toggle', 'pocket-dungeon': '#palette-toggle', windup: '#btn-palette' }
const DIALOGS = [
  ['minigolf', '.mg-help-btn'],
  ['minigolf', '.mg-courses-btn'],
  ['voxel-digger', '.vd-help-btn'],
  ['potion-sort', '.ps-help-btn'],
  ['potion-sort', '.ps-status'],
  ['ding', '#story'],
  ['ding', '#options'],
]
const VIEWS = {
  desktop: { viewport: { width: 1280, height: 800 } },
  phone: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
}
const SHOTS = process.env.QA_SHOTS
if (SHOTS) mkdirSync(SHOTS, { recursive: true })

const only = process.argv.slice(2)
const wanted = (name) => !only.length || only.includes(name)

const server = await startDevServer({ port: '5196' })
const browser = await chromium.launch(browserLaunchOptions())
let failed = 0
let ran = 0

/** Opens a page, runs `job` on it, and says what it found under one heading. */
async function onPage(name, title, options, job) {
  const lines = []
  const check = (what, pass, note) => {
    ran++
    if (!pass) failed++
    lines.push(`  ${pass ? 'ok  ' : 'FAIL'} ${what}${note && !pass ? ' — ' + note : ''}`)
  }
  const context = await browser.newContext(options)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.goto(server.url + (name === 'hub' ? '' : name + '/'), { waitUntil: 'load', timeout: 90_000 })
    if (name !== 'hub') await page.waitForSelector('canvas', { timeout: 60_000 })
    await page.waitForTimeout(name === 'hub' ? 500 : 2500)
    await job(page, check)
    check('no page errors', errors.length === 0, errors.join(' | '))
  } catch (e) {
    check('ran to the end', false, e.message.split('\n')[0])
  }
  await context.close()
  console.log(`${title}\n${lines.join('\n')}`)
}

/**
 * Every piece of text on the page against the pixels behind it.
 *
 * The words are made invisible and the page photographed, so a gradient, a
 * blur or a 3D scene behind them counts for what it is. The score is the
 * worst twentieth of the text's own box, not its average: a title that fades
 * into a bright patch at one end is hard to read there.
 */
async function lowContrast(page) {
  const items = await page.evaluate(() => {
    const out = []
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walk.nextNode()) {
      const node = walk.currentNode
      const el = node.parentElement
      const text = node.textContent.trim()
      if (!text || el.closest('script,style,:disabled,[aria-disabled=true]')) continue
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      const r = range.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) continue
      const s = getComputedStyle(el)
      let alpha = 1
      for (let p = el; p; p = p.parentElement) alpha *= Number(getComputedStyle(p).opacity)
      const c = s.color.match(/[\d.]+/g).map(Number)
      const px = parseFloat(s.fontSize)
      out.push({
        text: text.slice(0, 30),
        x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height,
        rgb: c.slice(0, 3),
        alpha: (c[3] ?? 1) * alpha,
        // A star or an arrow is a mark, not words, and is held as one.
        need: !/[\p{L}\p{N}]/u.test(text) || px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5,
      })
    }
    return out
  })
  // Constructed, because the pages' policy says nothing against it.
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync('*{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;transition:none!important}')
    document.adoptedStyleSheets = [sheet]
  })
  await page.waitForTimeout(100)
  const png = (await page.screenshot({ fullPage: true, scale: 'css' })).toString('base64')
  await page.evaluate(() => { document.adoptedStyleSheets = [] })
  const helper = await browser.newPage()
  const scored = await helper.evaluate(async ({ png, items }) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + png
    await img.decode()
    const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d', { willReadFrequently: true })
    ctx.drawImage(img, 0, 0)
    const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
    return items.map((i) => {
      const x = Math.max(0, Math.floor(i.x))
      const y = Math.max(0, Math.floor(i.y))
      const w = Math.min(img.width - x, Math.ceil(i.w))
      const h = Math.min(img.height - y, Math.ceil(i.h))
      if (w < 1 || h < 1) return null
      const d = ctx.getImageData(x, y, w, h).data
      const ratios = []
      for (let k = 0; k < d.length; k += 4) {
        const under = [d[k], d[k + 1], d[k + 2]]
        const a = lum(i.rgb.map((v, n) => v * i.alpha + under[n] * (1 - i.alpha)))
        const b = lum(under)
        ratios.push((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05))
      }
      ratios.sort((p, q) => p - q)
      return { text: i.text, need: i.need, ratio: ratios[Math.floor(ratios.length / 20)] }
    }).filter(Boolean)
  }, { png, items })
  await helper.close()
  return { count: scored.length, low: scored.filter((s) => s.ratio < s.need).map((s) => `"${s.text}" ${s.ratio.toFixed(2)} of ${s.need}`) }
}

async function look(name, view, page, check) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${view}.png` })
  const cdp = await page.context().newCDPSession(page)
  const { nodes } = await cdp.send('Accessibility.getFullAXTree')
  const seen = nodes.filter((n) => !n.ignored)
  const roles = ['button', 'link', 'image', 'dialog', 'meter', 'progressbar', 'tab']
  const nameless = seen.filter((n) => roles.includes(n.role?.value) && !n.name?.value?.trim())
  check('everything with a role has a name', nameless.length === 0, nameless.map((n) => n.role.value).join(', '))
  if (name !== 'hub') {
    const canvases = await page.evaluate(() => [...document.querySelectorAll('canvas')].map((c) => c.getAttribute('aria-label') ?? ''))
    check('the picture is named', canvases.length > 0 && canvases.every((c) => c.length > 10), JSON.stringify(canvases))
  }
  if (SHELL.includes(name)) {
    const buttons = seen.filter((n) => n.role?.value === 'button').map((n) => n.name?.value ?? '')
    const want = ['Up', 'Down', 'Left', 'Right', 'A button', 'B button', ...(view === 'phone' ? ['Start'] : [])]
    const missing = want.filter((w) => !buttons.some((b) => b.startsWith(w)))
    check('the pad and buttons are buttons', missing.length === 0, `no ${missing.join(', ')}`)
  }
  const { count, low } = await lowContrast(page)
  check(`all ${count} pieces of text stand out from what is behind them`, count > 0 && low.length === 0, low.slice(0, 8).join('; '))
}

/** The keyboard on the page's own controls, with a Phaser game listening. */
async function shellKeys(name, page, check) {
  await page.evaluate(() => {
    window.__clicks = []
    window.__keys = []
    document.addEventListener('click', (e) => {
      const el = e.target.closest('a[href], button')
      window.__clicks.push(el?.id || el?.className || el?.textContent)
      if (el?.tagName === 'A') e.preventDefault() // stay to be asked
    }, true)
    for (const type of ['keydown', 'keyup']) {
      window.addEventListener(type, (e) => window.__keys.push([type, e.code, performance.now()]))
    }
  })
  const reset = () => page.evaluate(() => { window.__clicks = []; window.__keys = [] })
  const read = () => page.evaluate(() => ({ clicks: window.__clicks.length, keys: window.__keys, focus: document.activeElement === document.body }))

  for (const [what, selector, keys] of [
    ['"< Games"', 'a[href]', ['Enter']],
    ...(PALETTE[name] ? [['the palette switch', PALETTE[name], ['Enter', 'Space']]] : []),
  ]) {
    for (const key of keys) {
      await reset()
      await page.focus(selector)
      await page.keyboard.press(key, { delay: 80 })
      await page.waitForTimeout(150)
      const r = await read()
      check(`${key} on ${what} presses it once, and the game does not hear it`, r.clicks === 1 && r.keys.length === 0, JSON.stringify(r))
    }
  }
  if (PALETTE[name]) {
    await page.click(PALETTE[name])
    check('a palette switch clicked with a mouse lets go of focus', (await read()).focus)
  }

  // Assistive technology clicks, with no pointer. Long enough to be read by a
  // game that looks at its keys once a frame.
  for (const [what, selector, code] of [['A', '.a-btn[data-key="KeyZ"]', 'KeyZ'], ['Up', '.d-up', 'ArrowUp']]) {
    await reset()
    await page.evaluate((s) => document.querySelector(s).click(), selector)
    await page.waitForTimeout(350)
    const { keys } = await read()
    const held = keys.length === 2 ? keys[1][2] - keys[0][2] : 0
    check(`${what} works for a click no pointer made`, keys.map((k) => k[0] + k[1]).join() === `keydown${code},keyup${code}` && held > 60, JSON.stringify(keys))
    await reset()
    await page.click(selector)
    await page.waitForTimeout(350)
    const mouse = (await read()).keys.filter((k) => k[0] === 'keydown').length
    check(`${what} clicked with a mouse is one press`, mouse === 1, `${mouse} presses`)
  }
}

const OPEN = () => [...document.querySelectorAll('[role=dialog]')].filter((d) => d.checkVisibility()).length

async function dialog(opener, page, check) {
  const at = () => page.evaluate(() => {
    const e = document.activeElement
    if (!e || e === document.body) return 'page'
    return e.closest('[role=dialog]') ? 'dialog' : 'behind: ' + (e.getAttribute('aria-label') || e.textContent).slice(0, 24)
  })
  // The control Tab reaches from the opener with nothing open.
  await page.focus(opener)
  await page.keyboard.press('Tab')
  const next = await at()

  await page.focus(opener)
  await page.keyboard.press('Enter', { delay: 60 })
  await page.waitForTimeout(300)
  check('it opens with focus inside it', (await page.evaluate(OPEN)) === 1 && (await at()) === 'dialog', await at())
  const stops = []
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab')
    stops.push(await at())
  }
  check('Tab never reaches what is behind it', !stops.some((s) => s.startsWith('behind')) && stops.includes('dialog'), stops.join(', '))
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  check('Esc closes it', (await page.evaluate(OPEN)) === 0)
  await page.keyboard.press('Tab')
  const after = await at()
  check('Tab goes on from where it was opened', after === next, `${after}, not ${next}`)
  // Closed afresh, and last: in Ding! Space goes in, and the title's buttons with it.
  await page.focus(opener)
  await page.keyboard.press('Enter', { delay: 60 })
  await page.waitForTimeout(300)
  const again = await page.evaluate(OPEN)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  await page.keyboard.press('Space', { delay: 60 })
  await page.waitForTimeout(200)
  check('Space is the game\'s again, and does not open it', again === 1 && (await page.evaluate(OPEN)) === 0)
}

const jobs = []
for (const name of ['hub', ...SHELL, ...STAGE].filter(wanted)) {
  for (const [view, options] of Object.entries(VIEWS)) {
    for (const colorScheme of name === 'hub' ? ['light', 'dark'] : ['light']) {
      const label = view + (name === 'hub' ? '-' + colorScheme : '')
      jobs.push(() => onPage(name, `${name}, ${label}`, { ...options, colorScheme }, (p, c) => look(name, label.split('-')[0], p, c)))
    }
  }
  if (SHELL.includes(name)) jobs.push(() => onPage(name, `${name}, keys`, VIEWS.desktop, (p, c) => shellKeys(name, p, c)))
}
for (const [name, opener] of DIALOGS) {
  if (wanted(name)) jobs.push(() => onPage(name, `${name}, ${opener}`, VIEWS.desktop, (p, c) => dialog(opener, p, c)))
}

// Three at a time: nothing here is timed against a frame.
await Promise.all([1, 2, 3].map(async () => { while (jobs.length) await jobs.shift()() }))
await browser.close()
server.stop()
console.log(failed ? `\n${failed} of ${ran} checks failed` : `\nall ${ran} checks passed`)
process.exit(failed || !ran ? 1 : 0)
