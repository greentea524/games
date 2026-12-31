// Portal-only live gameplay pose for Lantern Keeper (`npm run portal:covers`).
//
// Kept separate from `thumbnail.mjs` so the hub's painted card artwork
// (`src/thumbnails_test.ts`) is never overwritten by `npm run thumbnail`.
//
// Poses the keeper beside a glowing lit lantern in The Firefly Grove — the
// signature forest biome with layered parallax trees, mossy stone ledges,
// hanging vines, ferns, warm additive light, and drifting fireflies.

export const pixelArt = true

// Trim the top and bottom 18px HUD strips from the 240x216 screen so store
// covers are full-bleed 4:3 forest art (`240x180`, scaling by an exact 8x to
// 1920x1080 when cropped to 240x135) centered on the keeper + lit lantern.
export const crop = {
  trimTopFrac: 18 / 216,
  trimBottomFrac: 18 / 216,
  focalX: 0.45,
  focalY: 0.58,
}

export async function pose(page, { withHud = false } = {}) {
  // Wait for BootScene's intro bar to hand over to MenuScene (or PlayScene on
  // a repeat pose call in the same browser session).
  await page.waitForFunction(
    () => {
      const g = window.__game
      return !!g && (g.scene.isActive('menu') || g.scene.isActive('play'))
    },
    null,
    { timeout: 15_000 },
  )

  await page.evaluate(() => {
    const g = window.__game
    const play = g.scene.getScene('play')
    const alreadyGrove = g.scene.isActive('play') && play?.levelKey === 'grove'
    if (!alreadyGrove) {
      if (g.scene.isActive('menu')) g.scene.stop('menu')
      if (g.scene.isActive('map')) g.scene.stop('map')
      g.scene.start('play', {
        levelKey: 'grove',
        hasDoubleJump: true,
        hasDash: true,
        hasWallCling: true,
        totalLanternsLit: 5,
      })
    }
  })

  await page.waitForFunction(
    () => {
      const g = window.__game
      if (!g || !g.scene.isActive('play') || !g.scene.isActive('hud')) return false
      const play = g.scene.getScene('play')
      const hud = g.scene.getScene('hud')
      return !!play?.player && !!play?.lanterns?.length && !!hud?.ready
    },
    null,
    { timeout: 15_000 },
  )

  await page.evaluate((showHud) => {
    const g = window.__game
    const play = g.scene.getScene('play')
    const hud = g.scene.getScene('hud')

    // End the entry fade immediately so screenshots never catch a dimmed frame.
    play.cameras.main.resetFX()
    play.cameras.main.stopFollow()
    // Center horizontally at x=68 (visible x=8..128) and y=99 (visible y=54..144)
    // so the keeper, lit lantern, mossy stone, ferns, and floating ledge fill the frame.
    play.cameras.main.centerOn(68, 99)

    const lamp = play.lanterns.find((l) => l.name === 'grove_lamp_a') ?? play.lanterns[0]
    if (lamp && !lamp.lit) {
      play.lightLantern(lamp)
    }

    // Place the keeper standing on the mossy stone facing the lit lantern.
    play.facing = 1
    play.player.setPosition(52, 109)
    play.player.setVelocity(0, 0)
    play.player.setFlipX(false)
    play.player.stop()
    play.player.setTexture('player_idle')
    play.fuelMs = 30000
    play.drawFuelGauge?.()

    // Strip any stage-title / lantern toasts so cover art stays text-free.
    hud.waiting = []
    const keep = new Set([hud.lanternText, hud.stageText, hud.bars, hud.gauge])
    for (const child of [...hud.children.list]) {
      if (!keep.has(child) && child.name !== 'oil') {
        child.destroy()
      }
    }

    hud.scene.setVisible(showHud)
    if (play.guidanceArrow) play.guidanceArrow.setAlpha(showHud ? 1 : 0)

    play.slideBackdrop?.()
    if (play.keeperGlow) {
      play.keeperGlow.setPosition(play.player.x, play.player.y)
    }
    play.redrawDarkness?.()
  }, withHud)

  // Let Phaser commit at least three rendered frames after the darkness redraw.
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      ),
  )
}
