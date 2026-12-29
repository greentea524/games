// Someone who plays Ding!, for its tests, its suites and the hub's picture.
//
// `await teach(page)` puts a good one in the page as `window.__player`.
// `next(fight)` is what they would do at this moment: `{ ring: true }`,
// `{ to: lane }` or null. `act(fight)` does it, for
// `window.__game.run(seconds, __player.act)`.
//
// They know what a player can know: a thing from when its lamp lights or its
// mark shows, and never before. ding/rules_test.ts makes clumsier ones out of
// the same `stand`.
export function player() {
  const rung = new WeakSet()

  /** What is on its way and can be known about by now, soonest first. */
  const coming = (f) =>
    f.things
      .filter((t) => t.state === 'coming' && t.lane >= 0 && f.time >= (t.called ?? t.warn))
      .sort((a, b) => a.land - b.land)

  /**
   * Which spot to be on for the next landing, looking at the few after it too:
   * out from under anything big, on anything small, and with time to get there.
   */
  const stand = (f, seen) => {
    const groups = []
    for (const t of seen) {
      const last = groups.at(-1)
      if (last && t.land - last.at < 0.01) last.things.push(t)
      else if (groups.length < 6) groups.push({ at: t.land, things: [t] })
    }
    if (!groups.length) return f.goal
    const go = (from, to, time) => {
      const hops = Math.abs(from - to)
      const shut = hops && (f.blocked(to) || (hops === 2 && f.blocked(1)))
      return hops * 0.1 + (hops * 0.16 > time ? 50 : 0) + (shut ? 100 : 0)
    }
    // Steam that is up, or that is known to be coming, shuts its spot from the
    // one time until the other.
    const steam = [...f.things.filter((t) => t.kind === 'steam' && t.state === 'landed'), ...seen.filter((t) => t.kind === 'steam')]
    const shuts = (lane, from, to) => steam.some((t) => t.lane === lane && t.land < from + 0.01 && t.leave > to - 0.2)
    // Backwards from the last: what it costs to be on each spot for this one.
    let after = [0, 0, 0]
    for (let i = groups.length - 1; i >= 0; i--) {
      const { at, things } = groups[i]
      const more = i + 1 < groups.length ? groups[i + 1].at - at - 0.06 : 9
      const pass = (lane, to) => (lane !== to && steam.length && (shuts(to, at, at + more) || (Math.abs(lane - to) === 2 && shuts(1, at, at + more))) ? 100 : 0)
      const cost = [0, 0, 0]
      if (things.some((t) => t.kind === 'small')) cost.fill(10)
      for (const t of things) if (t.kind === 'small') cost[t.lane] = 0
      for (const t of things) if (t.kind !== 'small') cost[t.lane] = 100
      const now = [0, 0, 0]
      for (let lane = 0; lane < 3; lane++) {
        let best = Infinity
        for (let to = 0; to < 3; to++) best = Math.min(best, after[to] + go(lane, to, more) + pass(lane, to))
        now[lane] = cost[lane] + best
      }
      for (let lane = 0; lane < 3; lane++) if (steam.length && shuts(lane, at - 0.01, at)) now[lane] += 100
      after = now
    }
    let best = f.goal
    let least = Infinity
    for (let lane = 0; lane < 3; lane++) {
      const total = after[lane] + go(f.goal, lane, groups[0].at - f.time)
      if (total < least) [best, least] = [lane, total]
    }
    return best
  }

  const next = (f) => {
    if (f.state !== 'fight') return null
    const seen = coming(f)
    const to = stand(f, seen)
    if (to !== f.goal) return { to }
    const small = seen.find((t) => t.kind === 'small' && t.land < seen[0].land + 0.01)
    if (small && !rung.has(small) && small.lane === f.goal && f.time >= small.land - 0.02) {
      rung.add(small)
      return { ring: true }
    }
    return null
  }
  const act = (f) => {
    const what = next(f)
    if (what?.ring) f.ringBell()
    else if (what) f.press(what.to)
  }
  return { coming, stand, next, act }
}

export async function teach(page) {
  await page.evaluate(`window.__player = (${player})()`)
}
