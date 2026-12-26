// Lantern Keeper's own checks on its Playables bundle (#223, #224).
//
// Run by `npm run qa:playables -- lantern-keeper` after the generic ones, in
// the same cross-origin frame, under YouTube's policy and the mocked SDK. What
// is here is what the generic checks cannot know: that the title waits for the
// save, that a stage cleared is sent and comes back, and that a pause in the
// middle of a stage stops the keeper, the keys and the run's clock.
//
// Stages are reached and lanterns lit through the game's own methods, by the
// `?qa=1` handle, because playing five stages takes minutes. The pause and the
// presses under it are real input.
import { launchPlayables, startPlayablesServers } from './harness.mjs'

/** The picture keeps its shape, so the generic resize check allows bars. */
export const genericOptions = { letterboxed: true }

const PHONE = { width: 390, height: 844 }
const SAVE_KEY = 'lantern_keeper_save'

/** The cloud's string for one raw value of the game's save. */
const cloud = (raw) => JSON.stringify({ v: 1, keys: { [SAVE_KEY]: raw } })
const envelope = (d) => JSON.stringify({ v: 1, d })

/** The run inside the last string given to `saveData`, or null. */
function runIn(blob) {
  try {
    return JSON.parse(JSON.parse(blob).keys[SAVE_KEY]).d
  } catch {
    return null
  }
}

/** Polls the page until `fn` is true there; false if it never is. */
async function until(s, fn, arg, ms = 8000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await s.frame.evaluate(fn, arg)) return true
    await s.page.waitForTimeout(50)
  }
  return false
}
const active = (s, key, ms) => until(s, (k) => window.__game?.scene.isActive(k) === true, key, ms)

/** The title's choices as they are written, less the marker. */
const choices = (s) =>
  s.frame.evaluate(() => window.__game.scene.getScene('menu').options.map((o) => o.text.replace('> ', '')))

/** The middle of an element of the shell, in the frame's own pixels. */
const middle = (s, selector) =>
  s.frame.evaluate((q) => {
    const r = document.querySelector(q).getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }, selector)

/**
 * Clicks an empty corner of the title, then moves its marker down and up by
 * key. A frame has no keyboard until a press in it takes it, and a key sent
 * before that goes to the page round it: the first M and Enter here did, and
 * the checks on them passed having tested nothing.
 */
async function takeKeys(s) {
  await s.page.waitForTimeout(300)
  const c = await s.frame.evaluate(() => {
    const r = document.querySelector('canvas').getBoundingClientRect()
    return { x: r.left + 6, y: r.top + r.height - 6 }
  })
  await s.mouse.click(c.x, c.y)
  const marker = (at) => until(s, (i) => window.__game.scene.getScene('menu').options[i].text.startsWith('>'), at, 2000)
  await s.page.keyboard.press('ArrowDown', { delay: 60 })
  const down = await marker(1)
  await s.page.keyboard.press('ArrowUp', { delay: 60 })
  return down && (await marker(0))
}

/** Chooses the title's first item with the A button, and waits for the stage. */
async function play(s) {
  const a = await middle(s, '.a-btn[data-key="KeyZ"]')
  // The title takes no key for its first moments.
  await s.page.waitForTimeout(300)
  await s.touch.tap(a.x, a.y)
  if (!(await active(s, 'play'))) return false
  return until(s, () => window.__game.scene.getScene('play').player?.body?.blocked.down === true)
}

const keeper = (s) =>
  s.frame.evaluate(() => {
    const p = window.__game.scene.getScene('play')
    return { x: p.player.x, vx: p.player.body.velocity.x, frame: window.__game.loop.frame }
  })

/** The run's time so far, banked by the game itself. */
const runTime = (s) =>
  s.frame.evaluate(() => {
    const p = window.__game.scene.getScene('play')
    p.persist()
    return p.runElapsedMs
  })

export async function runGamePlayablesChecks({ dir, quiet = false }) {
  const checks = []
  const check = (label, pass, note) => {
    checks.push({ label, pass: Boolean(pass), note })
    if (!quiet) console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${label}${note ? ' — ' + note : ''}`)
  }
  if (!quiet) console.log('\n### qa:playables: lantern-keeper (game-specific) ###\n')

  const servers = await startPlayablesServers({ dir })
  const unclean = []

  /** One browser; whatever throws in it fails a check and stops only itself. */
  const session = async (name, sdkOptions, run) => {
    let s = null
    try {
      s = await launchPlayables({
        servers,
        frameSize: PHONE,
        sdkOptions: { initialAudioEnabled: true, loadDataMode: 'resolve', initialData: '', ...sdkOptions },
        gameQuery: 'qa=1',
      })
      await run(s)
      const probes = await s.probes.snapshot()
      const bad = [
        ...s.log.pageErrors, ...s.log.consoleErrors, ...s.log.badStatuses, ...s.log.requestFailures,
        ...(probes?.cspViolations ?? []).map((v) => `CSP ${v.blockedURI}`),
        ...(probes?.storageOps ?? []).map((o) => `${o.storage}.${o.method}`),
      ]
      if (bad.length) unclean.push(`${name}: ${bad.join('; ')}`)
    } catch (e) {
      check(`${name}: ran to its end`, false, e instanceof Error ? e.message.split('\n')[0] : String(e))
    } finally {
      await s?.close()
    }
  }

  const loading = () =>
    session('a slow load', { loadDataMode: 'hold' }, async (s) => {
      // The bar takes a second and its fade 0.3, so by now an unwaiting title
      // is long up.
      await until(s, () => window.__ytMock.snapshot().firstFrameReadyCount === 1)
      await s.page.waitForTimeout(2500)
      const held = await s.sdk.snapshot()
      check(
        'while the save is loading: the loading screen is drawn and said to be, and the title is not up',
        held.firstFrameReadyCount === 1 && held.gameReadyCount === 0 &&
          (await s.frame.evaluate(() => window.__game.scene.isActive('boot') && !window.__game.scene.isActive('menu'))),
        held.readyOrder.join(',') || 'nothing sent',
      )
      // Paused as it arrives: the title must wait for the resume too.
      await s.sdk.firePause()
      await s.sdk.resolveLoad(cloud(envelope({ levelKey: 'level2', hasDoubleJump: true, totalLanternsLit: 5 })))
      await s.page.waitForTimeout(1200)
      check('paused while loading: the game is not said to be ready', (await s.sdk.snapshot()).gameReadyCount === 0)
      await s.sdk.fireResume()
      await s.waitForGameReady()
      const labels = await choices(s)
      check('then the title offers the run that was loaded', labels[0] === 'Continue', labels.join(', '))
    })

  // Paused as its scripts finish, before Phaser has started its loop.
  const pausedFirst = () =>
    session('a pause before the start', {}, async (s) => {
      await s.context.addInitScript(() => {
        if (window !== window.top) addEventListener('DOMContentLoaded', () => window.__ytMock?.firePause())
      })
      await s.frame.evaluate(() => location.reload())
      await s.page.waitForTimeout(2500)
      const at = () => s.frame.evaluate(() => window.__game?.loop.frame ?? 0)
      const frames = await at()
      const said = (await s.sdk.snapshot()).gameReadyCount
      await s.sdk.fireResume()
      const ready = await s.waitForGameReady()
      check(
        'paused before Phaser starts: no frame follows its first, and a resume opens the title',
        frames <= 1 && said === 0 && ready.gameReadyCount === 1 && (await active(s, 'menu')),
        `${frames} frames while paused, ${await at()} after`,
      )
    })

  const saves = () =>
    session('clearing a stage', {}, async (s) => {
      await s.waitForGameReady()
      const page = await s.frame.evaluate(() => {
        const menu = window.__game.scene.getScene('menu')
        const lines = menu.controlsView.list.map((o) => o.text ?? '').join('\n')
        return { lines, back: document.querySelectorAll('a[href]').length, own: window.__sound.muted() }
      })
      check('a click on the picture gives the game the keyboard', await takeKeys(s))
      await s.page.keyboard.press('KeyM', { delay: 60 })
      check(
        'no mute of the game’s own: M does nothing and the controls do not name it',
        !page.lines.includes('sound') && page.lines.includes('jump') && !page.own &&
          !(await s.frame.evaluate(() => window.__sound.muted())),
      )
      check('and no link in the page', page.back === 0)

      check('A starts the first stage', await play(s))
      const start = await middle(s, '#btn-start')
      await s.touch.tap(start.x, start.y, 150)
      await until(s, () => !document.getElementById('overlay').classList.contains('hidden'), null, 2000)
      const items = await s.frame.evaluate(() => [...document.querySelectorAll('.overlay-btn')].map((b) => b.innerText.replace('> ', '')))
      check('the pause menu has no Sound item', items.join() === 'Resume,Controls,Main Menu', items.join(', '))
      await s.touch.tap(start.x, start.y, 150)
      if (!(await until(s, () => document.getElementById('overlay').classList.contains('hidden'), null, 1000))) {
        const resume = await middle(s, '#btn-pause-resume')
        await s.touch.tap(resume.x, resume.y)
      }

      // In one task, so the 250 ms the shared layer gathers changes for has
      // not passed: only a save that is sent at once is seen.
      const sent = await s.frame.evaluate(() => {
        const p = window.__game.scene.getScene('play')
        const before = window.__ytMock.snapshot().saveDataCalls.length
        p.hasDoubleJump = true
        p.advanceTo('grove')
        const calls = window.__ytMock.snapshot().saveDataCalls
        return calls.length > before ? calls.at(-1).data : null
      })
      const run = runIn(sent)
      check('a stage cleared is sent to YouTube at once', run?.levelKey === 'grove' && run?.hasDoubleJump === true, `${run?.levelKey ?? 'nothing sent'}`)

      await active(s, 'play')
      await until(s, () => window.__game.scene.getScene('play').levelKey === 'grove')
      const last = (await s.savedData()).last

      await session('reopening the game', { initialData: last }, async (again) => {
        await again.waitForGameReady()
        const labels = await choices(again)
        await play(again)
        const back = await again.frame.evaluate(() => {
          const p = window.__game.scene.getScene('play')
          return { level: p.levelKey, jump: p.hasDoubleJump }
        })
        check('opened again with that save, Continue is the same run', labels[0] === 'Continue' && back.level === 'grove' && back.jump === true, `${labels[0]}, ${back.level}`)
      })
    })

  const ending = () =>
    session('the ending', { initialData: cloud(envelope({ levelKey: 'level4', hasDoubleJump: true, hasDash: true, hasWallCling: true })) }, async (s) => {
      await s.waitForGameReady()
      check('the last stage opens', await play(s))
      const sent = await s.frame.evaluate(() => {
        const p = window.__game.scene.getScene('play')
        const before = window.__ytMock.snapshot().saveDataCalls.length
        p.lightLantern(p.lanterns.find((l) => l.name === 'heart_tree'))
        const calls = window.__ytMock.snapshot().saveDataCalls
        return calls.length > before ? calls.at(-1).data : null
      })
      const run = runIn(sent)
      check('the ending is sent to YouTube at once', run?.runOver === true && run?.completed === true)
    })

  const pausing = () =>
    session('a pause in a stage', {}, async (s) => {
      await s.waitForGameReady()
      const a = await middle(s, '.a-btn[data-key="KeyZ"]')
      const start = await middle(s, '#btn-start')

      // On the title first: a scene's key handler runs without a frame.
      const keys = await takeKeys(s)
      await s.sdk.firePause()
      await s.page.keyboard.press('Enter', { delay: 60 })
      await s.touch.tap(a.x, a.y)
      const choice = await s.frame.evaluate(() => {
        const o = window.__game.scene.getScene('menu').options[0]
        const c = document.querySelector('canvas').getBoundingClientRect()
        return { x: c.left + (o.x / 240) * c.width, y: c.top + ((o.y + 4) / 216) * c.height }
      })
      await s.touch.tap(choice.x, choice.y)
      await s.sdk.fireResume()
      await s.page.waitForTimeout(700)
      check('on the title under a pause, a key, A and a tap on Start Game choose nothing', keys && await s.frame.evaluate(() => window.__game.scene.isActive('menu')))
      // The same press, to show that it was the pause that stopped it.
      check('and after it the same A starts the game', await play(s))

      const pad = await middle(s, '.d-right')
      await s.touch.down(7, pad.x, pad.y)
      const ran = await until(s, () => window.__game.scene.getScene('play').player.body.velocity.x > 0, null, 3000)
      // The thumb is lifted under a pause, with nothing else sent: a blur
      // makes Phaser let go of every key, and would hide one still held.
      await s.sdk.firePause()
      await s.touch.up(7)
      await s.sdk.fireResume()
      await s.page.waitForTimeout(300)
      const lifted = await keeper(s)
      check('a thumb lifted under a pause is not still held after it', ran && lifted.vx === 0, `speed ${lifted.vx}`)

      await s.touch.down(7, pad.x, pad.y)
      const again = await until(s, () => window.__game.scene.getScene('play').player.body.velocity.x > 0, null, 3000)
      const timeBefore = await runTime(s)
      const wallBefore = Date.now()
      await s.sdk.firePause()
      const held = await keeper(s)
      const PAUSE_MS = 3000
      await s.frame.evaluate(() => {
        window.dispatchEvent(new Event('blur'))
        window.dispatchEvent(new Event('focus'))
      })
      await s.probes.fireVisibility(true)
      await s.probes.fireVisibility(false)
      await s.touch.up(7)
      await s.touch.tap(start.x, start.y, 150)
      await s.page.keyboard.press('Escape', { delay: 60 })
      await s.page.waitForTimeout(PAUSE_MS)
      const still = await keeper(s)
      const overlay = await s.frame.evaluate(() => document.getElementById('overlay').classList.contains('hidden'))
      check(
        'paused as the keeper runs: they stop where they are, through a blur, a focus and the page being shown',
        again && held.vx > 0 && still.x === held.x && still.frame === held.frame,
        `${still.frame - held.frame} frames, ${(still.x - held.x).toFixed(2)} moved`,
      )
      await s.sdk.fireResume()
      await s.page.waitForTimeout(500)
      const after = await keeper(s)
      check('and resumed, frames run again', after.frame > still.frame)
      check('and START and Esc pressed under it opened nothing', overlay && (await s.frame.evaluate(() => document.getElementById('overlay').classList.contains('hidden'))))
      const timed = (await runTime(s)) - timeBefore
      const wall = Date.now() - wallBefore
      check('the run’s clock stood still for the pause', timed > 0 && timed < wall - PAUSE_MS, `${timed} ms counted of ${wall}`)
      await s.touch.down(7, pad.x, pad.y)
      check('and the pad still works', await until(s, () => window.__game.scene.getScene('play').player.body.velocity.x > 0, null, 3000))
      await s.touch.up(7)
    })

  // Saves nobody should have, and one from before #66 added the run's time.
  const old = { levelKey: 'level2', hasDoubleJump: true, hasDash: false, hasWallCling: false, totalLanternsLit: 4 }
  const odd = [
    ['an empty save', '', 'Start Game'],
    ['a string that is not JSON', '{"v":1,"keys":', 'Start Game'],
    ['a run that is not JSON', cloud('{{{'), 'Start Game'],
    ['a stage that does not exist', cloud(envelope({ levelKey: 'nowhere' })), 'Start Game'],
    ['a save from before #66', cloud(envelope(old)), 'Continue'],
  ]
  const oddSaves = async () => {
    const got = []
    for (const [name, initialData, first] of odd) {
      await session(name, { initialData }, async (s) => {
        const ready = await s.waitForGameReady()
        const labels = ready.gameReadyCount === 1 ? await choices(s) : []
        if (labels[0] !== first) got.push(`${name}: ${labels[0] ?? 'no title'}`)
      })
    }
    check(`${odd.length} odd or old saves each open the title, and only the old one has a run to continue`, got.length === 0, got.join('; '))
  }

  try {
    // Two at a time: each is a browser of its own, waiting more than working.
    await Promise.all([
      (async () => { await loading(); await pausedFirst(); await saves(); await ending() })(),
      (async () => { await pausing(); await oddSaves() })(),
    ])
    check('every session was clean: no error, no refused request, no Storage', unclean.length === 0, unclean.join(' | '))
  } finally {
    await servers.stop()
  }

  const passed = checks.filter((c) => c.pass).length
  const total = checks.length
  if (!quiet) console.log(`\n${passed} of ${total} Lantern Keeper Playables checks passed`)
  return { ok: passed === total && total > 0, passed, total, checks }
}
