// Deck Runner's own YouTube Playables checks (#244).
//
// Run by `npm run qa:playables -- tube-runner` after the generic ones (#235):
// the shipped bundle, in a cross-origin frame, under YouTube's CSP and the
// mocked SDK. A mouse alone and a finger alone each play stage 1 to its finish,
// a run of Endless, and stage 10 on to the end screen. The four play side by
// side, in browsers of their own.
//
// Every verb is a real press, drag and release at a point on the screen. The
// game's frames are stopped while one is made and started again after it, so
// what is checked is whether the game reads the gesture and not how fast this
// machine sends one.
import { tsImport } from 'tsx/esm/api'
import { PLAYABLES_VIEWPORTS, launchPlayables, startPlayablesServers } from './harness.mjs'

/** How far a drag travels, in CSS pixels. The game's threshold is 26. */
const DRAG = 90
const PORTRAIT = { width: 390, height: 844 }
const WIDE = { width: 844, height: 390 }

const none = { best: 0, bestCoins: 0, runs: 0 }
/** What each cleared stage of a staged save scored. */
const STAGED_SCORE = 1300

/** The cloud save as `shared/storage.ts` writes it, holding this game's data. */
const cloudSave = (data) =>
  JSON.stringify({ v: 1, keys: { tube_runner_save: JSON.stringify({ v: 4, d: data }) } })
const clearedTo = (count) => ({
  tracks: { opening: none, alt: none },
  stages: Array.from({ length: 10 }, (_, i) =>
    i < count
      ? { score: STAGED_SCORE, stars: 2, cleared: true }
      : { score: 0, stars: 0, cleared: false },
  ),
})
const readSave = (blob) => {
  try {
    return JSON.parse(JSON.parse(blob).keys.tube_runner_save).d
  } catch {
    return null
  }
}

/** Every demand of a course up to `upTo`, in distance order. */
function demands(course, upTo) {
  const events = []
  for (let i = 0; i < (course.obstacleCount ?? Infinity); i++) {
    const o = course.obstacleAt(i)
    if (o.s > upTo) break
    const verb = o.kind === 'arch' ? 'slide' : o.kind === 'barrel' ? 'barrel' : 'jump'
    events.push({ s: o.s, verb, lane: o.lane })
  }
  for (let i = 0; i <= course.chunkAt(upTo).index; i++) {
    const ref = course.chunkFrom(i)
    const fork = course.forkAt(ref)
    if (fork) events.push({ s: fork.entry, verb: 'fork', lane: fork.open })
    else if (course.gateAt(ref)) events.push({ s: ref.start, verb: 'gate', lane: 0 })
  }
  return events.sort((a, b) => a.s - b.s)
}

/** One session, answered by one kind of input and no other. */
async function player(servers, mode, initialData, frameSize = PORTRAIT) {
  const byTouch = mode === 'touch'
  const session = await launchPlayables({
    servers,
    frameSize,
    hasTouch: byTouch,
    isMobile: byTouch,
    sdkOptions: { initialAudioEnabled: true, loadDataMode: 'resolve', initialData },
    gameQuery: 'qa=1',
  })
  const { frame, page } = session
  await session.waitForGameReady(8000)
  await page.waitForTimeout(250)

  const read = () =>
    frame.evaluate(() => {
      const g = window.__game
      const text = (s) => {
        const node = document.querySelector(s)
        return node && node.getBoundingClientRect().width > 0 ? node.textContent : ''
      }
      return {
        screen: g.screen(),
        stage: g.stageNumber(),
        track: g.track(),
        at: g.position(),
        lane: g.lane(),
        height: g.height(),
        lives: g.lives(),
        best: g.best(),
        bestCoins: g.bestCoins(),
        result: g.result(),
        title: text('.tr-panel-title'),
        body: text('.tr-panel-body'),
        score: text('dd.tr-row-score').replace(',', ''),
        ending: text('.tr-ending-score').replace(',', ''),
        buttons: [...document.querySelectorAll('.tr-actions .tr-btn')]
          .filter((b) => b.getBoundingClientRect().width > 0)
          .map((b) => b.textContent),
      }
    })

  const hit = (x, y) => (byTouch ? session.touch.tap(x, y, 60) : session.mouse.click(x, y))
  /** Presses the middle of a control, by this session's own input. */
  const press = async (selector, wait = 550) => {
    const at = await frame.evaluate((s) => {
      const node = document.querySelector(s)
      const r = node?.getBoundingClientRect()
      return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null
    }, selector)
    if (!at) throw new Error(`nothing to press: ${selector}`)
    await hit(at.x, at.y)
    // Past the moment in which a panel that has just come up takes nothing.
    await page.waitForTimeout(wait)
  }

  const size = () => frame.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }))
  /** Drags from the middle of the road, by `dx` and `dy` pixels. */
  const drag = async (dx, dy) => {
    const { w, h } = await size()
    const x = w / 2 - dx / 2
    const y = h * 0.6 - dy / 2
    if (byTouch) await session.touch.drag(x, y, x + dx, y + dy)
    else await session.mouse.drag(x, y, x + dx, y + dy)
  }
  const gestures = {
    jump: () => drag(0, -DRAG),
    slide: () => drag(0, DRAG),
    left: () => drag(-DRAG, 0),
    right: () => drag(DRAG, 0),
  }

  /** Waits for a place on the road and stops the game's frames there. */
  const holdAt = (s, seconds = 0) =>
    frame.evaluate(
      async ([at, lead]) => {
        const g = window.__game
        window.__raf ??= window.requestAnimationFrame.bind(window)
        while (g.screen() === 'run' && g.position() < at - g.speed() * lead) {
          await new Promise((r) => window.__raf(r))
        }
        window.__held = null
        window.requestAnimationFrame = (fn) => {
          window.__held = fn
          return 0
        }
        return { running: g.screen() === 'run', lane: g.lane() }
      },
      [s, seconds],
    )
  const letGo = () =>
    frame.evaluate(() => {
      window.requestAnimationFrame = window.__raf
      if (window.__held) window.__raf(window.__held)
    })
  /** Whether what a gesture asks for is seen to happen, within a second. */
  const seen = (what, lane) =>
    frame.evaluate(
      async ([verb, to]) => {
        const g = window.__game
        const end = g.clock() + 1
        const did = () =>
          verb === 'jump' ? g.height() > 0.1 : verb === 'slide' ? g.sliding() : g.lane() === to
        while (g.screen() === 'run' && !did() && g.clock() < end) {
          await new Promise((r) => requestAnimationFrame(r))
        }
        return did()
      },
      [what, lane],
    )

  /**
   * Answers a list of demands and counts what each verb did. The leads are the
   * touch suite's: 2.2 u for a jump, 0.3 s for a slide, 10 u for a fork.
   */
  const play = async (events) => {
    const done = { jump: 0, slide: 0, lane: 0, missed: [] }
    for (const e of events) {
      const held =
        e.verb === 'jump'
          ? await holdAt(e.s - 2.2)
          : e.verb === 'slide'
            ? await holdAt(e.s, 0.3)
            : await holdAt(e.s - (e.verb === 'fork' ? 10 : 6))
      let to = held.lane
      if (held.running) {
        if (e.verb === 'jump' || e.verb === 'slide') await gestures[e.verb]()
        else {
          // The middle is safe for every gate, and a middle barrel is passed on the left.
          to = e.verb === 'fork' ? e.lane : e.verb === 'barrel' && e.lane === 0 ? -1 : 0
          for (let i = held.lane; i !== to; i += Math.sign(to - i)) {
            await gestures[to > i ? 'right' : 'left']()
          }
        }
      }
      await letGo()
      if (!held.running) break
      const verb = e.verb === 'jump' || e.verb === 'slide' ? e.verb : 'lane'
      if (verb === 'lane' && to === held.lane) continue
      if (await seen(verb, to)) done[verb]++
      else done.missed.push(`${verb} at ${e.s.toFixed(0)}`)
    }
    return done
  }
  /** Runs on, answering nothing, until the run is over and its card is up. */
  const toTheEnd = async () => {
    await frame.evaluate(async () => {
      const g = window.__game
      const end = g.clock() + 60
      while (g.screen() === 'run' && g.clock() < end) await new Promise((r) => requestAnimationFrame(r))
    })
    await page.waitForTimeout(700)
    return read()
  }
  const saved = async () => readSave((await session.savedData()).last)
  const scores = async () => (await session.sdk.snapshot()).sendScoreCalls.map((c) => c.value)

  return { ...session, mode, read, press, hit, size, gestures, play, holdAt, letGo, seen, toTheEnd, saved, scores }
}

/** What is off the screen, or over something else, among the visible controls. */
const layoutFaults = (frame) =>
  frame.evaluate(() => {
    const names = [
      '.tr-panel-title', '.tr-panel-body', '.tr-stage', '.tr-result-stars', '.tr-result-rows',
      '.tr-ending-score', '.tr-ending-stars', '.tr-campaign', '.tr-tracks', '.tr-actions .tr-btn',
      '.tr-score', '.tr-lives', '.tr-route', '.tr-speedo', '.tr-hint',
    ]
    const boxes = names.flatMap((name) =>
      [...document.querySelectorAll(name)].flatMap((node) => {
        const r = node.getBoundingClientRect()
        if (r.width === 0 || getComputedStyle(node).visibility === 'hidden') return []
        return [{ name: `${name} "${node.textContent.slice(0, 14)}"`, l: r.left, r: r.right, t: r.top, b: r.bottom }]
      }),
    )
    const faults = []
    boxes.forEach((a, i) => {
      if (a.l < -0.5 || a.t < -0.5 || a.r > innerWidth + 0.5 || a.b > innerHeight + 0.5) {
        faults.push(`${a.name} off the screen`)
      }
      for (const b of boxes.slice(i + 1)) {
        if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) {
          faults.push(`${a.name} over ${b.name}`)
        }
      }
    })
    return { faults, measured: boxes.length }
  })
async function faultsAtEveryShape(p) {
  const out = []
  let measured = Infinity
  for (const shape of PLAYABLES_VIEWPORTS) {
    await p.resizeFrame(shape.width, shape.height)
    const at = await layoutFaults(p.frame)
    measured = Math.min(measured, at.measured)
    out.push(...at.faults.map((f) => `${shape.width}x${shape.height}: ${f}`))
  }
  await p.resizeFrame(PORTRAIT.width, PORTRAIT.height)
  return { faults: out, measured }
}

/** What is played, the last four at once. A shorter list plays only those, to try one again. */
const SESSIONS = ['starting', 'mouse: a new player', 'mouse: the ending', 'touch: a new player', 'touch: the ending']

export async function runGamePlayablesChecks({ dir, quiet = false, sessions = SESSIONS }) {
  if (!quiet) console.log('\n### qa:playables: tube-runner (game-specific) ###\n')
  const checks = []
  // The sessions play at once, so each keeps its lines together.
  const reporter = () => {
    const lines = []
    return {
      check(label, pass, note = '') {
        checks.push({ label, pass: Boolean(pass), note })
        lines.push(`  ${pass ? 'ok  ' : 'FAIL'} ${label}${note ? ` — ${note}` : ''}`)
      },
      print: () => !quiet && lines.length && console.log(lines.splice(0).join('\n')),
    }
  }

  // The rules, from the source the bundle was built from: where each demand is,
  // and what a card should come to.
  const rules = await tsImport('../../tube-runner/stages.ts', import.meta.url)
  const { ALT, createCourse } = await tsImport('../../tube-runner/course.ts', import.meta.url)
  const stageDemands = (number) => {
    const course = rules.stageCourse(rules.STAGES[number - 1])
    return demands(course, course.finish)
  }

  const servers = await startPlayablesServers({ dir })
  const unclean = []
  const health = async (label, p) => {
    const probes = await p.probes.snapshot()
    const found = [
      ...p.log.pageErrors, ...p.log.consoleErrors, ...p.log.badStatuses, ...p.log.requestFailures,
      ...p.log.externalRequests,
      ...(probes.cspViolations.length ? [`${probes.cspViolations.length} CSP violations`] : []),
      ...(probes.storageOps.length ? [`${probes.storageOps.length} Storage ops`] : []),
    ]
    unclean.push(...found.map((f) => `${label}: ${f}`))
  }

  /** Stage 1 from an empty save, then the pickers and a run of Endless. */
  const fresh = async (mode, check) => {
    const p = await player(servers, mode, '')
    try {
      const opened = await p.read()
      const picker = await faultsAtEveryShape(p)
      check(
        `${mode}: a new player opens on stage 1, in a picker that fits all 5 shapes`,
        opened.screen === 'title' && opened.stage === 1 && picker.faults.length === 0 && picker.measured >= 13,
        picker.faults.slice(0, 3).join('; ') || `stage ${opened.stage}, ${picker.measured} controls clear`,
      )

      await p.press('.tr-btn-primary')
      const did = await p.play(stageDemands(1))
      const card = await p.toTheEnd()
      const save = await p.saved()
      const sent = await p.scores()
      const owed = card.result ? rules.stageScore(card.result) : -1
      check(
        `${mode} alone plays stage 1 to its finish: jumps, slides and lane changes, all by dragging`,
        card.title === 'Stage 1 cleared' && card.lives === 3 && did.missed.length === 0 &&
          did.jump > 0 && did.slide > 0 && did.lane > 0,
        `"${card.title}", ${card.lives} lives, ${did.jump} jumps, ${did.slide} slides, ${did.lane} lane changes` +
          (did.missed.length ? `, missed ${did.missed.join(', ')}` : ''),
      )
      check(
        `${mode}: the card, saveData and sendScore all have the stage's score`,
        owed > 0 && card.score === String(owed) && save?.stages[0]?.score === owed &&
          save.stages[0].cleared && save.stages[0].stars === card.result.stars && sent.join() === String(owed),
        `card ${card.score}, saved ${JSON.stringify(save?.stages[0])}, sent [${sent.join()}], owed ${owed}`,
      )

      // The pickers. Stage 2 is open now, and stage 3 is not.
      await p.press('.tr-to-stages')
      await p.press('.tr-stage[data-stage="2"]')
      const chosen = await p.read()
      await p.press('.tr-stage[data-stage="3"]')
      const locked = await p.read()
      await p.press('.tr-stage[data-stage="1"]')
      const first = await p.read()
      await p.press('.tr-to-endless')
      const endless = await p.read()
      await p.press('.tr-track:last-child')
      const alt = await p.read()
      check(
        `${mode}: the stage picker takes an open stage and no locked one, and the track picker switches`,
        chosen.stage === 2 && locked.stage === 2 && first.stage === 1 && first.screen === 'title' &&
          endless.stage === null && endless.track === 'opening' && alt.track === 'alt',
        `stage ${chosen.stage}, still ${locked.stage} after a locked one, then ${first.stage}; ${endless.track}, then ${alt.track}`,
      )

      // Endless. A lane out by a drag, the frame turned on its side in the
      // middle of the run, and the lane back by a press on that side. All of it
      // is done before the first hurdle, at 15 m, so the frames are stopped for
      // both gestures and the first comes as soon as the run does.
      await p.press('.tr-btn-primary', 0)
      await p.holdAt(0)
      await p.gestures.right()
      await p.letGo()
      const out = await p.seen('lane', 1)
      const before = await p.read()
      const began = Date.now()
      await p.resizeFrame(WIDE.width, WIDE.height)
      const after = await p.read()
      const longest = ((Date.now() - began) / 1000) * 14 + 1
      const now = await p.size()
      const onScreen = await p.frame.evaluate(() => window.__game.runnerScreen())
      check(
        `${mode}: turning the screen in the middle of a run keeps the distance, the lane and the lives`,
        out && before.screen === 'run' && after.screen === 'run' && now.w === WIDE.width &&
          after.at >= before.at && after.at - before.at < longest && after.lane === 1 && after.lives === 3 &&
          Math.abs(onScreen.x) < 1 && Math.abs(onScreen.y) < 1,
        `${before.at.toFixed(1)} to ${after.at.toFixed(1)} m, lane ${before.lane} to ${after.lane}, ${after.lives} lives`,
      )
      await p.holdAt(0)
      await p.hit(now.w * 0.25, now.h * 0.6)
      await p.letGo()
      const turned = await p.read()
      const back = await p.seen('lane', 0)
      const course = createCourse(ALT)
      const events = demands(course, 95).filter((e) => e.verb !== 'gate')
      const ran = await p.play(events)
      check(
        `${mode} alone plays Endless: a lane out by a drag and back by a press, jumps and a slide`,
        out && back && turned.at < 12.8 && ran.jump === 2 && ran.slide === 1 && ran.missed.length === 0,
        `out ${out}, back ${back} from ${turned.at.toFixed(1)} m, ${ran.jump} jumps, ${ran.slide} slide${ran.missed.map((m) => `, missed ${m}`).join('')}`,
      )

      // Paused by YouTube: a drag made then is not acted on after the resume.
      await p.sdk.firePause()
      await p.page.waitForTimeout(150)
      const stopped = await p.read()
      await p.gestures.right()
      await p.gestures.jump()
      await p.page.waitForTimeout(400)
      const still = await p.read()
      const moved = p.frame.evaluate(async () => {
        const g = window.__game
        const end = g.clock() + 0.6
        let top = 0
        let lane = 0
        while (g.clock() < end) {
          await new Promise((r) => requestAnimationFrame(r))
          top = Math.max(top, g.height())
          lane = lane || g.lane()
        }
        return { top, lane, at: g.position() }
      })
      await p.sdk.fireResume()
      const resumed = await moved
      check(
        `${mode}: a drag while YouTube has it paused does nothing, then or after the resume`,
        stopped.screen === 'run' && still.at === stopped.at && still.lane === 0 && still.height === 0 &&
          resumed.at > still.at && resumed.top < 0.02 && resumed.lane === 0,
        `held at ${still.at.toFixed(1)} m, then on to ${resumed.at.toFixed(1)}, lane ${resumed.lane}`,
      )

      const over = await p.toTheEnd()
      const kept = await p.saved()
      check(
        `${mode}: the Endless bests and track reach saveData, the stage's record stays, and no score is sent`,
        over.screen === 'over' && kept?.track === 'alt' && kept.tracks.alt.best > 90 &&
          kept.tracks.alt.best === over.best && kept.tracks.alt.bestCoins === over.bestCoins && over.bestCoins > 0 &&
          kept.stages[0]?.score === owed && (await p.scores()).length === 1,
        `${JSON.stringify(kept?.tracks.alt)} on ${kept?.track}, stage 1 at ${kept?.stages[0]?.score}, ${(await p.scores()).length} score sent`,
      )
      await health(`${mode}, new player`, p)
      return (await p.savedData()).last
    } finally {
      await p.close()
    }
  }

  /** What one player left in the cloud, opened again. */
  const reload = async (mode, blob, check) => {
    const p = await player(servers, mode, blob)
    try {
      const opened = await p.read()
      const was = readSave(blob)
      await p.press('.tr-to-endless')
      const endless = await p.read()
      check(
        `${mode}: opened again from that save, it is on stage 2 and keeps the track and its bests`,
        opened.stage === 2 && endless.track === 'alt' && endless.best === was?.tracks.alt.best &&
          endless.bestCoins === was.tracks.alt.bestCoins,
        `stage ${opened.stage}, ${endless.track}, best ${endless.best} m and ${endless.bestCoins} coins`,
      )
      await health(`${mode}, reload`, p)
    } finally {
      await p.close()
    }
  }

  /** Stage 10 from a save with nine cleared, and on to the end screen. */
  const ending = async (mode, check) => {
    const p = await player(servers, mode, cloudSave({ ...clearedTo(9), purse: 200 }))
    try {
      const opened = await p.read()
      await p.press('.tr-btn-primary')
      const did = await p.play(stageDemands(10))
      const card = await p.toTheEnd()
      const cardFits = await faultsAtEveryShape(p)
      check(
        `${mode} alone clears stage 10, and its card fits all 5 shapes`,
        opened.stage === 10 && card.title === 'Stage 10 cleared' && did.missed.length === 0 &&
          cardFits.faults.length === 0 && cardFits.measured >= 6,
        cardFits.faults.slice(0, 3).join('; ') ||
          `"${card.title}", ${did.lane} lane changes${did.missed.map((m) => `, missed ${m}`).join('')}`,
      )
      const total = 9 * STAGED_SCORE + rules.stageScore(card.result ?? { cleared: false })
      await p.press('.tr-btn-primary')
      const end = await p.read()
      const endFits = await faultsAtEveryShape(p)
      const sent = await p.scores()
      check(
        `${mode}: then it says there are no more stages, with the campaign's score, and fits all 5 shapes`,
        end.title === 'Every zone cleared' && /no more/.test(end.body) && end.buttons.join() === 'Endless,Stages' &&
          end.ending === String(total) && sent.join() === String(total) &&
          endFits.faults.length === 0 && endFits.measured >= 6,
        endFits.faults.slice(0, 3).join('; ') || `"${end.body}", ${end.ending} shown, sent [${sent.join()}], owed ${total}`,
      )
      await p.press('.tr-btn-primary')
      const endless = await p.read()
      check(
        `${mode}: and leads to Endless`,
        endless.stage === null && endless.buttons.join() === 'Run,Stages,Outfits',
        endless.buttons.join(' / '),
      )
      // Bought from stage 10's coins and the 200 staged, and sent at once.
      const before = await p.saved()
      await p.press('.tr-to-outfits')
      await p.press('[data-outfit="blossom"]')
      await p.press('.tr-btn-primary')
      const after = await p.saved()
      check(
        `${mode} alone buys an outfit, and it is in the save YouTube gets`,
        before.purse === 200 + card.result.coins && after.purse === before.purse - 120 &&
          after.outfit === 'blossom' && (await p.scores()).length === 1,
        `${before.purse} coins, then ${after.purse} in ${after.outfit}`,
      )
      await health(`${mode}, the ending`, p)
    } finally {
      await p.close()
    }
  }

  /**
   * The order the first frame's shaders are made in. A frame that compiles one,
   * waits for it and goes on to the next holds the start up for all of them in
   * turn; started together, the driver works on them side by side.
   */
  const starting = async (check) => {
    const p = await player(servers, 'mouse', '')
    try {
      await p.page.addInitScript(() => {
        const GL = WebGL2RenderingContext.prototype
        const seen = (window.__shaders = { linked: 0, beforeDraw: null })
        const before = (name, note) => {
          const was = GL[name]
          GL[name] = function (...args) {
            note()
            return was.apply(this, args)
          }
        }
        before('linkProgram', () => seen.linked++)
        for (const draw of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
          before(draw, () => (seen.beforeDraw ??= seen.linked))
        }
      })
      await p.frame.goto(p.frame.url())
      await p.waitForGameReady(8000)
      const seen = await p.frame.evaluate(() => window.__shaders)
      check(
        'every shader is started before the first thing is drawn, and none after it',
        seen.linked > 5 && seen.beforeDraw === seen.linked,
        `${seen.beforeDraw} of ${seen.linked} before the first draw`,
      )
      await health('starting', p)
    } finally {
      await p.close()
    }
  }

  try {
    // A part that throws is a failed check, and the others still run.
    const part = async (name, run) => {
      const { check, print } = reporter()
      try {
        await run(check)
      } catch (err) {
        check(`${name} ran to its end`, false, err.message.split('\n')[0])
      }
      print()
    }
    // The start-up is quick and goes first, so there are never more than four browsers.
    if (sessions.includes('starting')) await part('starting', starting)
    await Promise.all(
      sessions.filter((name) => name !== 'starting').map((name) => {
        const mode = name.split(':')[0]
        return part(name, async (check) => {
          if (name.endsWith('the ending')) await ending(mode, check)
          else await reload(mode, await fresh(mode, check), check)
        })
      }),
    )
    const { check, print } = reporter()
    check(
      'every session ran with no error, no CSP violation, no other origin and no Storage op',
      unclean.length === 0,
      unclean.slice(0, 4).join(' | ') || `${sessions.length} sessions`,
    )
    print()
  } finally {
    await servers.stop()
  }

  const passed = checks.filter((c) => c.pass).length
  const total = checks.length
  if (!quiet) console.log(`\n${passed} of ${total} Deck Runner Playables checks passed`)
  return { ok: passed === total && total > 0, passed, total, checks }
}
