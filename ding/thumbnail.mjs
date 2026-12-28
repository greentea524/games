// How Ding! wants to be photographed.
//
// The one picture with both rules in it: a small thing has just been rung back
// on the beat, "DING!" and all, while the trunk, in its last and worst temper,
// holds a case up in each hand.
// The fight is played to that moment from a fixed seed, so a change to the
// deals moves the picture rather than the subject, and one that no longer has
// such a moment fails the capture.
import { teach } from '../qa/ding-player.mjs'

/** Near the card's own shape, and wide enough for the lobby round the trunk. */
export const viewport = { width: 900, height: 690 }

export async function pose(page) {
  await teach(page)
  const found = await page.evaluate(() => {
    const g = window.__game
    g.freeze()
    g.setLevel('hard')
    for (let seed = 1; seed <= 40; seed++) {
      g.start(seed)
      for (let i = 0; i < 60 * 80; i++) {
        window.__player.act(g.fight())
        g.advance(1 / 60)
        const f = g.fight()
        if (f.phase !== 2 || f.state !== 'fight') continue
        const lifted = f.things.filter((t) => t.kind === 'big' && !t.told && t.thrown - f.time < 0.38)
        const rung = f.things.some((t) => t.state === 'rung' && t.perfect && f.time - t.rungAt > 0.1 && f.time - t.rungAt < 0.17)
        if (lifted.length === 2 && rung) {
          g.draw()
          return { seed, at: f.time }
        }
      }
    }
    return null
  })
  if (!found) throw new Error('no deal has a ring under two lifted cases any more')
}
