// `prefers-reduced-motion` is honoured, and checked (#138).
//
//   npm run qa:motion
//
// `shared/motion.ts` is read at six sites across four games (five since #179,
// which added Static), and until this
// file nothing checked any of them. The call being present in the source is a
// data structure; whether the motion stops is the effect, and the effect was
// unmeasured — the same shape as #134 and #136.
//
// ## Paired, deliberately
//
// Every game is loaded twice, once normally and once with the media preference
// emulated, and both halves are asserted. "Nothing moves under the preference"
// is half a claim: a game that never moved, or one broken in a way that stills
// it, satisfies it. The check is that the motion **is there by default and gone
// under the preference**, which only a pair can say.
//
// The preference is emulated on the browser context rather than switched after
// load, because two of the four read it during `create()` and a preference
// applied later would arrive after the decision.
//
// ## Tube Runner's first two entries were written for the ring game
//
// The lane course has no `nextGapAngle`, `angle` or `steer`, and the suite
// called all three. It aborted on its first check, so nothing after it ran
// either — the whole file was one stale entry away from measuring nothing.
// They read the current game now: the coins' spin and the runner's bob are
// game objects, and the saved-best pulse is CSS, which only the DOM can see.
//
// ## The three games that do not call it are correct
//
// #138 asked whether Minigolf, Tilt Maze, Anomaly Room and Voxel Digger were
// omissions. (Since then Tilt Maze's chapters, #198, Minigolf's Alpine course,
// #197, Minigolf's turf grass clippings, and Anomaly Room's first-person
// walking head-bob added decorative motion; all have pairs below.) Voxel
// Digger, Deep Signal now, had none until #215 gave its digger a spade that
// tosses clods; that has a pair below too.
//
// So the four below are the whole population, and a fifth game joining them is
// a question for whoever writes it rather than a gap here.
import { launchTouch, gameUrl, controls, canvasPoint, checker, PAD, ACT } from '../touch/driver.mjs'
import { startDevServer } from '../harness.mjs'
import { teach } from '../ding-player.mjs'

const { check, finish } = checker()

/**
 * What each game does that is decoration, and how to see it.
 *
 * `measure` returns a number that should be positive with motion and zero
 * without. One number rather than a boolean so the failure message can say how
 * much moved, which is the difference between "this regressed" and "this is
 * measuring nothing".
 */
const GAMES = [
  {
    game: 'tube-runner',
    what: 'the coins spin above the deck',
    async measure({ page }) {
      await page.waitForSelector('#stage canvas')
      await page.waitForTimeout(1200)
      // Coins are hidden on the title, so a run has to be going.
      await page.evaluate(() => window.__game.press())
      const out = await page.evaluate(async () => {
        const g = window.__game
        let spins = 0
        let bobs = 0
        let coins = 0
        let last = g.motionSample()
        const t0 = performance.now()
        while (performance.now() - t0 < 900) {
          await new Promise((r) => requestAnimationFrame(r))
          const now = g.motionSample()
          // Exact comparisons: each is a number the frame writes, and under
          // the preference each is a constant (the coin 0.35 rad, the bob 0).
          if (now.coin !== last.coin) spins++
          if (now.bob !== last.bob) bobs++
          coins = Math.max(coins, now.coins)
          last = now
        }
        return { spins, bobs, coins, screen: g.screen(), distance: g.distance() }
      })
      return {
        value: out.spins,
        note: `${out.spins} spin changes over ${out.coins} coin(s), run ${out.screen} at ${out.distance.toFixed(1)} m`,
        // The coins on the deck are the denominator: zero spins is a held coin
        // only if there was one on the deck to see.
        busy: out.coins,
        bobs: out.bobs,
      }
    },
    also(moving, still) {
      return [
        ['tube-runner: the runner bobs as they run', moving.bobs > 0, `${moving.bobs} bob changes`],
        [
          'tube-runner: and stands still under the preference',
          still.busy > 0 && still.bobs === 0,
          `${still.bobs} changes over ${still.busy} coin(s)`,
        ],
      ]
    },
  },
  {
    // The saved-best crossing is the HUD's one celebration, and its motion is
    // CSS: the score pill pulses and a tint crosses the frame. The stylesheet
    // swaps both for a static ring under the preference, so this is a pair the
    // game's own objects cannot show. A save is read at load, so seeding one
    // means a reload.
    game: 'tube-runner',
    what: 'the score pill pulses when the saved best is crossed',
    async measure({ page }) {
      await page.waitForSelector('#stage canvas')
      await page.evaluate(() => {
        localStorage.setItem('tube_runner_save', JSON.stringify({ v: 2, d: { best: 5, runs: 1 } }))
      })
      await page.reload()
      await page.waitForSelector('#stage canvas')
      await page.waitForTimeout(900)
      // The saved best is Endless's, and the game opens on its stages.
      await page.evaluate(() => {
        window.__game.setStage(null)
        window.__game.press()
      })
      const out = await page.evaluate(async () => {
        let pulsing = 0
        let crossed = 0
        let tint = null
        const t0 = performance.now()
        // The crossing lands at 5 m, inside the first second of the run, and
        // the class stays for 650 ms afterwards.
        while (performance.now() - t0 < 4000) {
          await new Promise((r) => requestAnimationFrame(r))
          const score = document.querySelector('.tr-score')
          const flash = document.querySelector('.tr-flash')
          if (score?.classList.contains('hit')) {
            crossed++
            if (getComputedStyle(score).animationName.includes('tr-score-hit')) pulsing++
          }
          if (tint === null && flash?.classList.contains('on')) {
            tint = getComputedStyle(flash).display !== 'none'
          }
        }
        return { pulsing, crossed, tint, best: window.__game.best() }
      })
      return {
        value: out.pulsing,
        note: `${out.pulsing} pulsing frame(s) over a ${out.best} m best`,
        // The class alone is the denominator: it is set either way, so a
        // crossing that never happened cannot pass the second half.
        busy: out.crossed,
        tint: out.tint,
      }
    },
    also(moving, still) {
      return [
        [
          'tube-runner: and the full-frame tint is skipped under the preference',
          moving.tint === true && still.tint === false,
          `tint shown ${moving.tint} vs ${still.tint}`,
        ],
      ]
    },
  },
  {
    // What a coin is worth goes up as a stage's streak grows (#257), and the
    // number pulses as it does. Stage 1 is played as far as its eighth demand,
    // which is where that first happens.
    game: 'tube-runner',
    what: 'the multiplier pulses as a streak raises it',
    async measure({ page }) {
      await page.waitForSelector('#stage canvas')
      await page.waitForTimeout(1200)
      const out = await page.evaluate(async (path) => {
        const m = await import(path)
        const g = window.__game
        const course = m.stageCourse(m.STAGES[0])
        const obstacles = Array.from({ length: 6 }, (_, i) => course.obstacleAt(i))
        g.setStage(1)
        g.press()
        const pill = document.querySelector('.tr-worth')
        const until = g.clock() + 30
        let next = 0
        let shown = 0
        let pulsing = 0
        while (g.screen() === 'run' && shown < 20 && g.clock() < until) {
          const o = obstacles[next]
          const ahead = o ? o.s - g.position() : Infinity
          const lead = o?.kind === 'arch' ? g.speed() * 0.3 : o?.kind === 'barrel' ? 6 : 2.2
          if (ahead <= lead) {
            if (o.kind === 'arch') g.slide()
            else if (o.kind !== 'barrel') g.jump()
            else if (o.lane === 0) g.move(-1)
            next++
          } else if (g.lane() !== 0 && next > 0 && g.position() > obstacles[next - 1].s + 1.5) {
            g.move(-g.lane())
          }
          await new Promise((r) => requestAnimationFrame(r))
          if (pill.getBoundingClientRect().width > 0) {
            shown++
            if (getComputedStyle(pill).animationName.includes('tr-worth-up')) pulsing++
          }
        }
        return { shown, pulsing, text: pill.textContent, lives: g.lives() }
      }, '/games/tube-runner/stages.ts')
      return {
        value: out.pulsing,
        note: `${out.pulsing} pulsing frame(s) of ${out.shown} with "${out.text}" shown, ${out.lives} lives`,
        // The number is there either way, so one that never came cannot pass.
        busy: out.shown,
      }
    },
  },
  {
    // Coins fly out of the backpack in a crash (#259). The first hurdle is
    // jumped, for the coins after it, and the next is not.
    game: 'tube-runner',
    what: 'coins fly out of a crash',
    async measure({ page }) {
      await page.waitForSelector('#stage canvas')
      await page.waitForTimeout(900)
      const out = await page.evaluate(async (path) => {
        const m = await import(path)
        const g = window.__game
        const hurdle = m.createCourse(m.OPENING).obstacleAt(0).s
        g.setStage(null)
        g.press()
        const until = g.clock() + 20
        let jumped = false
        let flew = 0
        let held = 0
        while (g.clock() < until && g.lives() === 3) {
          if (!jumped && g.position() > hurdle - 2.2) {
            g.jump()
            jumped = true
          }
          held = g.coins()
          await new Promise((r) => requestAnimationFrame(r))
        }
        const end = g.clock() + 0.7
        while (g.clock() < end) {
          flew = Math.max(flew, g.spill().live)
          await new Promise((r) => requestAnimationFrame(r))
        }
        return { flew, held, lives: g.lives() }
      }, '/games/tube-runner/course.ts')
      return {
        value: out.flew,
        note: `${out.flew} flew of ${out.held} held, ${out.lives} lives left`,
        // A crash with nothing in the backpack throws nothing either way.
        busy: out.lives === 2 ? out.held : 0,
      }
    },
  },
  {
    game: 'tower-stacker',
    what: 'a landing shakes the camera',
    async measure({ page, hand }) {
      await page.waitForSelector('#stage canvas')
      await page.waitForTimeout(1400)
      const spot = await canvasPoint(page, 0.5, 0.5, '#stage canvas')
      await hand.tap(PAD, spot.x, spot.y)
      await page.waitForTimeout(700)
      let peak = 0
      for (let drop = 0; drop < 4; drop++) {
        await hand.tap(PAD, spot.x, spot.y)
        // Sampled across the frames right after the tap: shake is set on the
        // landing and decays, so a single read lands wherever it lands.
        peak = Math.max(
          peak,
          await page.evaluate(async () => {
            let most = 0
            for (let i = 0; i < 20; i++) {
              await new Promise((r) => requestAnimationFrame(r))
              most = Math.max(most, window.__game.shake())
            }
            return most
          }),
        )
        await page.waitForTimeout(200)
      }
      const height = await page.evaluate(() => window.__game.height())
      return { value: peak, note: `peak shake ${peak.toFixed(4)} over ${height} block(s)`, busy: height }
    },
  },
  {
    game: 'windup',
    what: 'the steam vents emit',
    advance: 2,
    async measure({ page }) {
      return page.evaluate(() => {
        const scene = window.__game.scene.getScene('platformer')
        let emitters = 0
        const walk = (list) => {
          for (const o of list ?? []) {
            if (o.constructor?.name === 'ParticleEmitter') emitters++
            if (o.list) walk(o.list)
          }
        }
        walk(scene?.children?.list)
        return {
          value: emitters,
          note: `${emitters} particle emitter(s)`,
          busy: scene?.scene?.isActive() ? 1 : 0,
        }
      })
    },
  },
  {
    // #167. The gears turned under reduced motion for the life of #52's
    // backdrop: only the steam was measured, and the gears were a rotation in
    // `update()` that nothing read. They step through drawn frames now.
    game: 'windup',
    what: 'the backdrop gears turn',
    advance: 2,
    async measure({ page }) {
      return page.evaluate(async () => {
        const scene = window.__game.scene.getScene('platformer')
        if (!scene?.scene?.isActive()) return { value: 0, note: 'the platformer is not running', busy: 0 }
        const frames = () => scene.children.list
          .flatMap((o) => o.list ?? [])
          .filter((o) => /^gear(big|small)_/.test(o.texture?.key ?? ''))
          .map((o) => String(o.frame.name))
        const before = frames()
        const changed = new Set()
        const t0 = performance.now()
        while (performance.now() - t0 < 1500) {
          await new Promise((r) => setTimeout(r, 50))
          frames().forEach((f, i) => { if (f !== before[i]) changed.add(i) })
        }
        return { value: changed.size, note: `${changed.size} of ${before.length} gear(s) turned`, busy: before.length }
      })
    },
  },
  {
    // Impact feedback . A landing squashes the toy , which is motion
    // added for how it feels and not for anything it tells the player, so the
    // preference has to remove it. The jump is the denominator: the toy has to
    // leave the ground both times, or a still toy would pass the second half
    // for the wrong reason.
    game: 'windup',
    what: 'a landing squashes the toy',
    advance: 2,
    async measure({ page, hand }) {
      const c = await controls(page)
      await page.waitForTimeout(1200)
      await hand.tap(ACT, c.A.x, c.A.y, 140)
      const out = await page.evaluate(async () => {
        const scene = window.__game.scene.getScene('platformer')
        let most = 0
        let airborne = false
        const t0 = performance.now()
        while (performance.now() - t0 < 2600) {
          await new Promise((r) => requestAnimationFrame(r))
          most = Math.max(most, scene.squash())
          if (!scene.player.body.blocked.down) airborne = true
        }
        return { most, airborne }
      })
      return {
        value: Math.round(out.most * 1000) / 1000,
        note: `peak squash ${out.most.toFixed(3)}`,
        busy: out.airborne ? 1 : 0,
      }
    },
  },
  {
    // The other half of Windup's impact work: the landing squash is above,
    // and the spike is here. Hit-stop, jolt and flash, and only the flash
    // survives the preference.
    game: 'windup',
    what: 'a spike holds the world and jolts the camera',
    advance: 2,
    async measure({ page }) {
      await page.waitForTimeout(600)
      const out = await page.evaluate(() => {
        const scene = window.__game.scene.getScene('platformer')
        if (!scene?.scene.isActive()) return null
        return scene.takeHitForQA()
      })
      if (!out) return { value: 0, note: 'the platformer is not running', busy: 0 }
      return {
        value: out.hold + Math.round(out.shake * 1000),
        note: `a ${out.hold} ms hit-stop and a shake of ${out.shake.toFixed(3)}`,
        busy: out.flash,
      }
    },
  },
  {
    // The same effect in the other platformer, because they are separate
    // implementations of the same landing — one being gated says nothing about
    // the other, which is how the four BRDF bugs happened.
    game: 'lantern-keeper',
    what: 'a landing squashes the keeper',
    advance: 3,
    async measure({ page, hand }) {
      const c = await controls(page)
      await page.waitForTimeout(1200)
      await hand.tap(ACT, c.A.x, c.A.y, 140)
      const out = await page.evaluate(async () => {
        const scene = window.__game.scene.getScene('play')
        let most = 0
        let airborne = false
        const t0 = performance.now()
        while (performance.now() - t0 < 2600) {
          await new Promise((r) => requestAnimationFrame(r))
          most = Math.max(most, scene.squash())
          if (!scene.player.body.blocked.down) airborne = true
        }
        return { most, airborne }
      })
      return {
        value: Math.round(out.most * 1000) / 1000,
        note: `peak squash ${out.most.toFixed(3)}`,
        busy: out.airborne ? 1 : 0,
      }
    },
  },
  {
    // The keeper's only damage is the dark, and a respawn is the whole of
    // what a death does. The landing squash above says nothing about this
    // path, which is a shake and a hold of its own.
    game: 'lantern-keeper',
    what: 'a fall into the dark holds the world and jolts the camera',
    advance: 3,
    async measure({ page }) {
      await page.waitForTimeout(600)
      const out = await page.evaluate(() => {
        const scene = window.__game.scene.getScene('play')
        if (!scene?.scene.isActive()) return null
        return scene.takeRespawnForQA()
      })
      if (!out) return { value: 0, note: 'the play scene is not running', busy: 0 }
      return {
        value: out.hold + Math.round(out.shake * 1000),
        note: `a ${out.hold} ms hit-stop and a shake of ${out.shake.toFixed(3)}`,
        busy: out.flash,
      }
    },
  },
  {
    game: 'lantern-keeper',
    what: 'the fireflies drift',
    advance: 3,
    async measure({ page }) {
      return page.evaluate(async () => {
        const scene = window.__game.scene.scenes.find((s) => s.scene.isActive() && s.fireflies)
        if (!scene) return { value: 0, note: 'no scene with fireflies is running', busy: 0 }
        const at = () => scene.fireflies.map((f) => `${f.sprite.x.toFixed(3)},${f.sprite.y.toFixed(3)}`)
        // The hanging vines sway (#172): each is a chain turned about where
        // it is rooted, so its angle is the thing to watch.
        const lean = () => scene.vines.map((v) => v.angle.toFixed(3))
        const before = at()
        const leanBefore = lean()
        await new Promise((r) => setTimeout(r, 900))
        const after = at()
        const leanAfter = lean()
        const swayed = leanBefore.filter((a, i) => a !== leanAfter[i]).length
        let moved = 0
        for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) moved++
        // Their alpha still tracks whether a lantern is lit either way — the
        // scene's own comment is explicit that only the movement is decoration,
        // so the fireflies must still be *there* under the preference.
        return { value: moved, note: `${moved} of ${before.length} moved`, busy: before.length, swayed, vines: leanBefore.length }
      })
    },
    also(moving, still) {
      return [
        ['lantern-keeper: the vines sway', moving.swayed > 0, `${moving.swayed} of ${moving.vines} turned`],
        // The vines must still be hanging there, or nothing was measured.
        ['lantern-keeper: and hang still under the preference', still.vines > 0 && still.swayed === 0, `${still.swayed} of ${still.vines} turned`],
      ]
    },
  },
  {
    // #179. Static's namesake is noise, and it had two kinds: patches that
    // crackle on a tile, and noise thrown over the whole screen at a crossing.
    // The second is a full-screen flash and is not shown under the preference.
    // The first is kept, slowed — `also` holds it to that.
    game: 'static',
    what: 'noise flashes over the whole screen at a crossing',
    advance: 3,
    async measure({ page }) {
      return page.evaluate(async () => {
        const world = () => window.__game.scene.getScene('world')
        const wait = (ms) => new Promise((r) => setTimeout(r, ms))
        world().enterDoor('town', 18, 15)
        await wait(1500)
        // How often a patch changes its picture, counted over two seconds.
        const patch = world().children.list.find((o) => o.texture?.key?.startsWith('corruption_'))
        if (!patch) return { value: 0, note: 'no patch of static in the town', busy: 0 }
        let swaps = 0
        let last = patch.texture.key
        const until = performance.now() + 2000
        while (performance.now() < until) {
          await new Promise((r) => requestAnimationFrame(r))
          if (patch.texture.key !== last) { swaps++; last = patch.texture.key }
        }
        const sealed = last.includes('sealed')
        // The crossing. The overlay lives for a few hundred milliseconds, so
        // it is looked for every frame from the moment it is asked for.
        world().switchWorld()
        let frames = 0
        const end = performance.now() + 240
        while (performance.now() < end) {
          if (world().children.list.some((o) => o.texture?.key === 'noise' && o.visible)) frames++
          await new Promise((r) => requestAnimationFrame(r))
        }
        await wait(1500)
        const now = world().children.list.find((o) => o.texture?.key?.startsWith('corruption_'))
        const crossed = sealed && !!now && now.texture.key.includes('open')
        return {
          value: frames,
          note: `the overlay was up for ${frames} frames`,
          // The crossing itself must still happen, or nothing was measured.
          busy: crossed ? 1 : 0,
          swaps,
        }
      })
    },
    also(moving, still) {
      return [
        ['static: a patch crackles', moving.swaps >= 8, `${moving.swaps} changes in two seconds`],
        [
          'static: and still changes under reduced motion, under three times a second',
          still.swaps >= 1 && still.swaps <= 5,
          `${still.swaps} changes in two seconds`,
        ],
      ]
    },
  },
  {
    // Impact feedback in a turn-based game: a blow is resolved on one frame,
    // so the hit-stop, the jolt and the flash are the whole of it. All three
    // live in `tookDamage`, which the scene hands out as `takeDamageForQA`
    // because a check cannot take a turn.
    game: 'pocket-dungeon',
    what: 'a blow holds the turn and jolts the camera',
    advance: 1,
    async measure({ page }) {
      await page.waitForTimeout(1200)
      const out = await page.evaluate(() => {
        const scene = window.__game.scene.getScene('dungeon')
        if (!scene?.scene.isActive() || !scene.player) return null
        return scene.takeDamageForQA()
      })
      if (!out) return { value: 0, note: 'the dungeon is not running', busy: 0 }
      return {
        value: out.hold + Math.round(out.shake * 1000),
        note: `a ${out.hold} ms hit-stop and a shake of ${out.shake.toFixed(3)}`,
        // The flash is colour and is never gated, so it proves the blow landed
        // both times even when nothing moved.
        busy: out.flash,
      }
    },
  },
  {
    // Cart & Crate's one impact: a crate coming down on its target. Level 1
    // starts with the crate three tiles from its pad, so three moves dock it.
    // The moves are the board's own, not held arrows: this reads `isDown`, so
    // a held key repeats once a frame and on a slow renderer pushes the crate
    // past its pad between two samples.
    game: 'cart-crate',
    what: 'a crate docking jolts the camera',
    advance: 2,
    async measure({ page }) {
      await page.waitForFunction(() => window.__game.scene.getScene('board')?.scene.isActive(), null, {
        timeout: 15_000,
      })
      await page.waitForTimeout(900)
      let peak = 0
      let docked = 0
      for (let move = 0; move < 4; move++) {
        const out = await page.evaluate(async () => {
          const scene = window.__game.scene.getScene('board')
          if (!scene?.scene.isActive()) return { most: 0, docked: 0 }
          scene.tryMovePlayer(1, 0)
          let most = 0
          // The jolt is fired when the crate's 140 ms slide ends, so the
          // window covers the tween and the 110 ms shake behind it. Thirty
          // frames as well: on a busy machine half a second can be four, and
          // the next move is refused while this one is still sliding.
          const end = performance.now() + 500
          for (let frame = 0; frame < 30 || performance.now() < end; frame++) {
            await new Promise((r) => requestAnimationFrame(r))
            const shake = scene.cameras.main.shakeEffect
            if (shake.isRunning) most = Math.max(most, shake.intensity.x)
          }
          return { most, docked: scene.crates.filter((c) => !c.destroyed && c.docked).length }
        })
        peak = Math.max(peak, out.most)
        docked = out.docked
        if (docked > 0) break
      }
      return {
        value: peak,
        note: `peak shake ${peak.toFixed(4)} with ${docked} crate(s) docked`,
        busy: docked,
      }
    },
  },
  {
    // #198. Snow drifts down over the Alpine bench, and dust across the
    // Desert's. Decoration, so it holds still under the preference: the
    // specks are there, which is the denominator, and none of them moves.
    game: 'tilt-maze',
    what: 'snow drifts over the Alpine bench',
    async measure({ page }) {
      await page.waitForSelector('#stage canvas')
      await page.waitForTimeout(1200)
      await page.evaluate(() => window.__game.goTo(8))
      const out = await page.evaluate(async () => {
        const g = window.__game
        let changes = 0
        let last = g.motes().sample
        const t0 = performance.now()
        while (performance.now() - t0 < 900) {
          await new Promise((r) => requestAnimationFrame(r))
          const now = g.motes().sample
          if (now !== last) changes++
          last = now
        }
        return { changes, count: g.motes().count, theme: g.theme() }
      })
      return {
        value: out.changes,
        note: `${out.changes} frame(s) with snow moving, ${out.count} flakes on the ${out.theme} bench`,
        busy: out.count,
      }
    },
  },
  {
    // #197. Snow falls over Minigolf's Alpine course. The flakes are there
    // either way, which is the denominator, and under the preference none of
    // them moves; the putt and the ball are the game and are not touched.
    game: 'minigolf',
    what: 'snow falls over the Alpine course',
    async measure({ page }) {
      await page.waitForSelector('#stage canvas')
      await page.waitForTimeout(1200)
      await page.evaluate(() => window.__game.selectCourse('alpine'))
      const out = await page.evaluate(async () => {
        const g = window.__game
        let changes = 0
        let last = g.snow().first?.y
        const t0 = performance.now()
        while (performance.now() - t0 < 900) {
          await new Promise((r) => requestAnimationFrame(r))
          const now = g.snow().first?.y
          if (now !== last) changes++
          last = now
        }
        return { changes, flakes: g.snow().flakes, course: g.course().name }
      })
      return {
        value: out.changes,
        note: `${out.changes} frame(s) with snow moving, ${out.flakes} flakes on the ${out.course}`,
        busy: out.flakes,
      }
    },
  },
  {
    // A ball rolling on Minigolf's turf kicks up grass clippings. Decoration,
    // so under the preference none is kicked up. The frames the ball spent
    // rolling on turf are the denominator: the putt is the game, and it has to
    // have rolled as far in both halves.
    //
    // The game's account is one half. The pixels are the other: the same
    // frame drawn with the clippings and without them must differ by default,
    // and not at all under the preference.
    game: 'minigolf',
    what: 'a ball rolling on turf kicks up grass clippings',
    async measure({ page }) {
      await page.waitForSelector('#stage canvas')
      await page.waitForTimeout(1200)
      await page.evaluate(() => window.__game.goTo(0))
      await page.waitForFunction(() => window.__game.canPutt(), null, { timeout: 10_000 })
      const out = await page.evaluate(async () => {
        const g = window.__game
        const frame = () => new Promise((r) => requestAnimationFrame(r))
        /** How many pixels the clippings change in the frame as it stands. */
        const drawn = () => {
          const a = g.readWithClippings(true).data
          const b = g.readWithClippings(false).data
          let n = 0
          for (let i = 0; i < a.length; i += 4) {
            if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) n++
          }
          return n
        }
        // Up the Opener toward the cup, firmly enough to roll for a while.
        g.setAim(0, -1, 0.6)
        g.strike()
        let changes = 0
        let most = 0
        let pixels = 0
        let reads = 0
        let last = g.clippings().sample
        const t0 = performance.now()
        while (performance.now() - t0 < 2000) {
          await frame()
          const s = g.clippings()
          if (s.sample !== last) changes++
          last = s.sample
          most = Math.max(most, s.live)
          // Read the screen at the same moments in both halves, while the
          // ball is still rolling hard: two reads, since the spray thins.
          const at = performance.now() - t0
          if (reads < 2 && at > 400 + reads * 400) {
            pixels = Math.max(pixels, drawn())
            reads++
          }
        }
        const s = g.clippings()
        return { changes, most, pixels, turf: s.frames.turf ?? 0, emitted: s.emitted }
      })
      return {
        value: out.changes,
        note: `${out.changes} frame(s) with clippings moving, ${out.emitted} kicked up, ${out.most} at once, over ${out.turf} frame(s) rolling on turf`,
        busy: out.turf,
        pixels: out.pixels,
        emitted: out.emitted,
      }
    },
    also(moving, still) {
      return [
        ['minigolf: the clippings are on the screen', moving.pixels > 0, `${moving.pixels} pixel(s) differ with them hidden`],
        ['minigolf: and none is kicked up or drawn under the preference', still.emitted === 0 && still.pixels === 0, `${still.emitted} kicked, ${still.pixels} pixel(s)`],
      ]
    },
  },
  {
    // Potion Sort's liquid sloshes when a flask is lifted, and bubbles rise
    // through it. Both are decoration: under the preference the surface is
    // level and there are no bubbles. The flasks with liquid in them are the
    // denominator, and the lift has to have happened in both halves.
    //
    // The sample is the game's own account. The pixels are the effect: the
    // flasks nobody touched are read inside their liquid frame by frame, and by
    // default their bubbles change them, where under the preference nothing does.
    game: 'potion-sort',
    what: 'a lifted flask’s liquid sloshes',
    async measure({ page }) {
      await page.waitForSelector('#stage canvas')
      await page.waitForTimeout(1200)
      const out = await page.evaluate(async () => {
        const g = window.__game
        g.goTo(0)
        const frame = () => new Promise((r) => requestAnimationFrame(r))
        for (let i = 0; i < 6; i++) await frame()
        const lengths = g.state().flasks.map((f) => f.length)
        const lift = lengths.findIndex((l) => l > 0)
        const watch = lengths.flatMap((l, i) => (l > 0 && i !== lift ? [i] : []))
        // Inside each watched flask's liquid: a strip down its middle, in the
        // drawing buffer's pixels, whose rows run bottom-up.
        const canvas = document.querySelector('#stage canvas')
        const crop = () => {
          const { data, width, height } = g.stage.readPixels()
          const k = width / canvas.clientWidth
          let sum = 0
          for (const i of watch) {
            const c = g.flaskScreenPos(i)
            const x0 = Math.round((c.x - 14) * k)
            const x1 = Math.round((c.x + 14) * k)
            const yTop = Math.round(height - (c.y - 40) * k)
            const yBot = Math.round(height - (c.y + 45) * k)
            for (let y = yBot; y < yTop; y++) {
              for (let x = x0; x < x1; x++) {
                const p = (y * width + x) * 4
                sum = (sum * 31 + data[p] * 7 + data[p + 1] * 3 + data[p + 2]) % 1000000007
              }
            }
          }
          return sum
        }
        g.selectOrPour(lift)
        let lean = 0
        let bubbles = 0
        let changed = 0
        let last = crop()
        const t0 = performance.now()
        while (performance.now() - t0 < 2500) {
          await frame()
          const s = g.liquidSample()
          lean = Math.max(lean, s.lean)
          bubbles = Math.max(bubbles, s.bubbles)
          const now = crop()
          if (now !== last) changed++
          last = now
        }
        return { lean, bubbles, changed, filled: g.liquidSample().filled, lifted: g.selected() === lift }
      })
      return {
        value: out.lean,
        note: `surface leaned ${out.lean.toFixed(3)} with ${out.filled} flask(s) of liquid, lifted ${out.lifted}`,
        busy: out.lifted ? out.filled : 0,
        bubbles: out.bubbles,
        changed: out.changed,
      }
    },
    also(moving, still) {
      return [
        ['potion-sort: bubbles rise in the potions', moving.bubbles > 0, `${moving.bubbles} at most`],
        ['potion-sort: and there are none under the preference', still.bubbles === 0, `${still.bubbles}`],
        [
          'potion-sort: the flasks nobody touched change on screen as their bubbles rise',
          moving.changed > 0,
          `${moving.changed} frame(s) changed`,
        ],
        ['potion-sort: and hold still under the preference', still.changed === 0, `${still.changed} frame(s) changed`],
      ]
    },
  },
  {
    // Deep Signal's digger tosses clods of soil as it digs, and its swing is
    // the spade going in, levering and throwing (#215). Under the preference
    // there are no clods and the swing is a short dip. The digs made are the
    // denominator: the same three in both halves, from the same places.
    //
    // The game's count is one half. The pixels are the other: the same frame,
    // two frames after the first scoop lands, drawn with the clods and
    // without them, which must differ by default and not at all under it.
    // The moment is the scoop's and not a time: the clods fly at 0.28 s of
    // the game's clock, which a slow renderer reaches well after 250 ms.
    game: 'voxel-digger',
    what: 'a dig tosses clods of soil',
    async measure({ page }) {
      await page.waitForSelector('#stage canvas')
      await page.waitForTimeout(1200)
      const out = await page.evaluate(async () => {
        const g = window.__game
        const frame = () => new Promise((r) => requestAnimationFrame(r))
        g.restart(7)
        let scene = null
        const render = g.stage.render
        g.stage.render = (s, c) => {
          scene = s
          render(s, c)
        }
        await frame()
        await frame()
        g.stage.render = render
        const clods = scene.getObjectByName('clods')
        const drawn = () => {
          const shown = clods.visible
          const a = g.stage.readPixels().data.slice()
          clods.visible = false
          const b = g.stage.readPixels().data
          clods.visible = shown
          let n = 0
          for (let i = 0; i < a.length; i += 4) {
            if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) n++
          }
          return n
        }
        const lawn = g.world().height - 0.5
        let frames = 0
        let most = 0
        let swing = 0
        let pixels = -1
        for (const [x, z] of [
          [9, 9],
          [3, 9],
          [9, 3],
        ]) {
          g.setDigger({ x, y: lawn, z, yaw: 0.35, pitch: -0.95 })
          await frame()
          await frame()
          const before = g.motionSample().digs
          if (!g.dig()) continue
          let landed = -1
          const t0 = performance.now()
          while (performance.now() - t0 < 1500) {
            await frame()
            const s = g.motionSample()
            if (s.clods > 0) frames++
            most = Math.max(most, s.clods)
            swing = Math.max(swing, s.swing)
            if (landed < 0 && s.digs > before) landed = 0
            else if (landed >= 0) landed++
            if (pixels < 0 && landed === 2) pixels = drawn()
          }
        }
        return { frames, most, swing, pixels, digs: g.motionSample().digs }
      })
      return {
        value: out.frames,
        note: `${out.frames} frame(s) with clods, ${out.most} at once, the spade ${out.swing.toFixed(2)} from rest at most, over ${out.digs} dig(s)`,
        busy: out.digs,
        swing: out.swing,
        pixels: out.pixels,
        digs: out.digs,
      }
    },
    also(moving, still) {
      return [
        ['voxel-digger: the clods are on the screen', moving.pixels > 0, `${moving.pixels} pixel(s) differ with them hidden`],
        ['voxel-digger: and none is drawn under the preference', still.pixels === 0, `${still.pixels} pixel(s)`],
        ['voxel-digger: the same digs are made both ways', moving.digs === 3 && still.digs === 3, `${moving.digs} and ${still.digs}`],
        [
          'voxel-digger: and under the preference the swing is a short dip, not the full one',
          still.swing > 0 && still.swing < moving.swing / 2,
          `${still.swing.toFixed(2)} against ${moving.swing.toFixed(2)}`,
        ],
      ]
    },
  },
  {
    // Through Deep Signal's digger's own eyes the spade in its hands rides a
    // little with each step. The view itself never does. Under the preference
    // the spade is held still, over the same walk; and a scoop is still seen,
    // as a short dip toward the face and back.
    game: 'voxel-digger',
    what: 'in first person the spade rides with each step',
    async measure({ page }) {
      await page.waitForSelector('#stage canvas')
      await page.waitForTimeout(1200)
      const out = await page.evaluate(async () => {
        const g = window.__game
        const frame = () => new Promise((r) => requestAnimationFrame(r))
        g.restart(7)
        g.setEyes(true)
        g.setDigger({ x: 6, y: g.world().height - 0.5, z: 13, yaw: 0, pitch: -0.4 })
        for (let i = 0; i < 4; i++) await frame()
        const from = g.digger()
        const high = g.camera().y
        let sway = 0
        let nod = 0
        const t0 = performance.now()
        while (performance.now() - t0 < 1200) {
          g.steer({ forward: 1, strafe: 0, jump: false })
          await frame()
          sway = Math.max(sway, g.motionSample().held)
          nod = Math.max(nod, Math.abs(g.camera().y - high))
        }
        g.steer({ forward: 0, strafe: 0, jump: false })
        const to = g.digger()
        g.setDigger({ x: 9, y: g.world().height - 0.5, z: 9, yaw: 0.35, pitch: -0.95 })
        await frame()
        await frame()
        let swing = 0
        if (g.dig()) while (g.digging()) {
          await frame()
          swing = Math.max(swing, g.motionSample().held)
        }
        return { sway, nod, swing, walked: Math.hypot(to.x - from.x, to.z - from.z), digs: g.digs() }
      })
      return {
        value: out.sway,
        note: `the spade up to ${out.sway.toFixed(3)} from where it is carried over ${out.walked.toFixed(1)} cubes`,
        busy: out.walked,
        ...out,
      }
    },
    also(moving, still) {
      return [
        ['voxel-digger: the view does not nod, either way', moving.nod < 1e-6 && still.nod < 1e-6, `${moving.nod.toFixed(4)} and ${still.nod.toFixed(4)}`],
        [
          'voxel-digger: and in first person a scoop is a short dip under the preference, not the full swing',
          moving.digs === 1 && still.digs === 1 && still.swing > 0.05 && still.swing < moving.swing * 0.6,
          `${still.swing.toFixed(2)} against ${moving.swing.toFixed(2)}`,
        ],
      ]
    },
  },
  {
    // Anomaly Room's first-person walking head-bob is decorative motion: under
    // the preference the player walks the exact same distance with a level
    // camera. Distance walked is the denominator so a player that never moved
    // cannot pass the second half.
    game: 'anomaly-room',
    what: 'walking in first-person bobs the camera',
    async measure({ page }) {
      await page.waitForSelector('#stage canvas')
      await page.waitForTimeout(800)
      const out = await page.evaluate(async () => {
        const g = window.__game
        // Walk south across the open rug (4.68 m unobstructed floor).
        g.setMove(-1, 0)
        let peak = 0
        const t0 = performance.now()
        while (performance.now() - t0 < 900) {
          await new Promise((r) => requestAnimationFrame(r))
          peak = Math.max(peak, Math.abs(g.motionSample().bobY))
        }
        g.setMove(0, 0)
        const s = g.motionSample()
        return { peak, distance: s.distance }
      })
      return {
        value: out.peak,
        note: `peak bob ${(out.peak * 1000).toFixed(1)} mm over ${out.distance.toFixed(2)} m walked`,
        busy: out.distance,
      }
    },
  },
  {
    // Everything on Ding!'s title is for show: the letters rock, the bell waves,
    // and the ink of every line is drawn afresh nine times a second. Read off the
    // canvas, so anything left moving is seen. The page's clock is the
    // denominator: it runs under the preference too.
    game: 'ding',
    what: 'the title is alive, drawn nine times a second',
    async measure({ page }) {
      await page.waitForFunction(() => window.__game)
      const out = await page.evaluate(async () => {
        const g = window.__game
        const canvas = document.querySelector('#game')
        const small = Object.assign(document.createElement('canvas'), { width: 130, height: 280 })
        const c = small.getContext('2d', { willReadFrequently: true })
        const look = () => {
          g.draw()
          c.drawImage(canvas, 0, 0, 130, 280)
          return c.getImageData(0, 0, 130, 280).data
        }
        const grain = document.querySelector('#grain')
        // The picture opens from black first, which it does either way.
        while (g.motionSample().clock < 1.2) await new Promise((r) => requestAnimationFrame(r))
        const from = g.motionSample().clock
        const first = look()
        const places = new Set([grain.style.transform])
        let changed = 0
        for (let i = 0; i < 12; i++) {
          await new Promise((r) => setTimeout(r, 110))
          const now = look()
          let n = 0
          for (let p = 0; p < now.length; p += 4) if (Math.abs(now[p] - first[p]) > 12) n++
          changed = Math.max(changed, n)
          places.add(grain.style.transform)
        }
        return { changed, grain: places.size - 1, ran: g.motionSample().clock - from }
      })
      return {
        value: out.changed,
        note: `${out.changed} of 36400 pixels changed in ${out.ran.toFixed(1)} s`,
        busy: out.ran,
        grain: out.grain,
      }
    },
    also: (moving, still) => [
      ['ding: the grain over it moves', moving.grain > 0, `${moving.grain} places`],
      ['ding: and holds still under the preference', still.grain === 0, `${still.grain} places`],
    ],
  },
  {
    // A whole fight in each room, played by the same hand from the same seed
    // both times. The picture is shaken as things land, and a beaten boss throws
    // up what it was full of.
    game: 'ding',
    what: 'what lands shakes the picture',
    async measure({ page }) {
      await page.waitForFunction(() => window.__game)
      await teach(page)
      const out = await page.evaluate(() => {
        const g = window.__game
        g.freeze()
        return ['trunk', 'lift', 'chandelier', 'bill', 'laundry', 'switchboard', 'boiler', 'firebell'].map((id) => {
          g.start(3, id)
          let jolt = 0
          let cloths = 0
          for (let i = 0; i < 60 * 90 && g.mode() === 'play'; i++) {
            window.__player.act(g.fight())
            g.advance(1 / 60)
            const s = g.motionSample()
            jolt = Math.max(jolt, s.jolt)
            cloths = Math.max(cloths, s.cloths)
          }
          const f = g.fight()
          return { id, jolt, cloths, rings: f.state === 'won' ? f.rings : 0 }
        })
      })
      return {
        value: Math.max(...out.map((o) => o.jolt)),
        note: out.map((o) => `${o.id} ${o.jolt.toFixed(1)} units over ${o.rings} rings`).join(', '),
        busy: Math.min(...out.map((o) => o.rings)),
        each: out,
      }
    },
    also: (moving, still) => [
      ['ding: in every one of the eight rooms', moving.each.every((o) => o.jolt > 0), moving.each.map((o) => o.jolt.toFixed(1)).join(', ')],
      ['ding: each boss beaten throws up what it was full of', moving.each.every((o) => o.cloths > 0), moving.each.map((o) => `${o.cloths} pieces`).join(', ')],
      ['ding: and none of it under the preference', still.each.every((o) => o.cloths === 0), still.each.map((o) => `${o.cloths} pieces`).join(', ')],
    ],
  },
]

const server = await startDevServer({ port: process.env.QA_PORT ?? '5178' })

console.log('\n### reduced motion ###\n')

// `npm run qa:motion -- voxel-digger` runs that game's pairs alone.
const only = process.argv.slice(2)
const unknown = only.filter((name) => !GAMES.some((g) => g.game === name))
if (unknown.length) {
  console.error(`no motion pair for ${unknown.join(', ')}`)
  process.exit(2)
}

const games = only.length ? GAMES.filter((g) => only.includes(g.game)) : GAMES

// Two games at a time. A pair's own two runs stay one after the other, so both
// halves meet the same machine, and the results are told in the list's order.
const AT_ONCE = Number(process.env.QA_JOBS ?? 2)

async function pair(entry) {
  const run = async (reducedMotion) => {
    const t = await launchTouch(gameUrl(entry.game), reducedMotion ? { reducedMotion } : {})
    try {
      if (entry.advance) {
        await t.page.waitForSelector('canvas')
        await t.page.waitForTimeout(2600)
        try {
          const c = await controls(t.page)
          for (let i = 0; i < entry.advance; i++) {
            await t.hand.tap(ACT, c.A.x, c.A.y, 130)
            await t.page.waitForTimeout(900)
          }
        } catch {
          // no A button on the first screen; the measure below says so
        }
      }
      return await entry.measure(t)
    } finally {
      await t.browser.close()
    }
  }

  const moving = await run(undefined)
  const still = await run('reduce')
  return { moving, still }
}

const pairs = []
const queue = games.map((_, i) => i)
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let i = queue.shift(); i !== undefined; i = queue.shift()) pairs[i] = await pair(games[i])
  }),
)

for (const [i, entry] of games.entries()) {
  const { moving, still } = pairs[i]

  check(
    `${entry.game}: ${entry.what}`,
    moving.value > 0,
    `${moving.note} — with no preference set`,
  )
  // The denominator. Without it, "nothing moved" could mean the game never
  // started, and the pair below would agree for the wrong reason.
  check(
    `${entry.game}: and the same run happens under the preference`,
    still.busy > 0,
    `${still.busy} vs ${moving.busy} — if this is 0 the game did not get going`,
  )
  check(
    `${entry.game}: but it holds still`,
    still.value === 0,
    `${still.note} — under prefers-reduced-motion: reduce`,
  )
  // Motion a game keeps under the preference, but changes: both halves again.
  for (const [name, ok, detail] of entry.also?.(moving, still) ?? []) check(name, ok, detail)
}

server.stop()
process.exit(finish([]) ? 0 : 1)
