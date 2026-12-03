/**
 * Hub thumbnail pose hook for Potion Sort (#191).
 */
export const viewport = { width: 900, height: 690 }

export async function pose(page) {
  await page.evaluate(async () => {
    const g = window.__game
    g.goTo(7) // Vial: 6 colorful flasks + 2 empty helper flasks
    await new Promise((r) => setTimeout(r, 120))
    g.selectOrPour(0)
    g.selectOrPour(6)
    const start = performance.now()
    while (g.isAnimating() && performance.now() - start < 2000) {
      await new Promise((r) => requestAnimationFrame(r))
    }
    g.selectOrPour(1)
    await new Promise((r) => setTimeout(r, 180))
  })
}
