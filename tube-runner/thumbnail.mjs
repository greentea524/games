// How Tube Runner wants to be photographed (#124, #120, #189).
//
// The card is the split: the runner in the open outside branch of the first
// fork, the middle lane's gap and the dead branch's wall ahead. The card used
// to be the first hurdle's jump, which showed the game's oldest verb and said
// nothing about the fork it is built around. This pose answers every demand on
// the way from the course's own schedule, so the run arrives at 184 u alive,
// then stops a little way into the bend with the gap's pale lip, the gap and
// the wall all in frame.
export const viewport = { width: 900, height: 690 }

export async function pose(page) {
  await page.evaluate(async () => {
    const g = window.__game
    // The course's schedule, from the page's own module, not a copy of the
    // distances kept here. A relative specifier resolves against the document,
    // which is the game's page whether the tool runs on a dev server or a
    // built site.
    const course = await import(new URL('course.ts', window.location.href).pathname)

    /** Every demand up to the far side of the first fork, in distance order. */
    const events = []
    for (let i = 0; course.obstacleAt(i).s < 320; i++) {
      const o = course.obstacleAt(i)
      events.push({
        s: o.s,
        verb:
          o.kind === 'hurdle' || o.kind === 'pit' ? 'jump' : o.kind === 'arch' ? 'slide' : 'barrel',
        lane: o.lane,
      })
    }
    for (let cycle = 0; cycle <= 2; cycle++) {
      for (const bend of course.BENDS) {
        const s = bend.start + cycle * course.PERIOD
        // A hair inside the bend: the exact boundary can land on the straight
        // by floating point, which is `chunkAt`'s business, not the fork's.
        const fork = course.forkAt(course.chunkAt(s + 1e-6))
        if (fork) events.push({ s: fork.entry, verb: 'fork', lane: fork.open })
        else events.push({ s, verb: 'gate', lane: bend.outside })
      }
    }
    events.sort((a, b) => a.s - b.s)
    const fork = events.find((e) => e.verb === 'fork')
    if (!fork) throw new Error('the course has no fork to photograph')

    const lead = (event) =>
      event.verb === 'jump'
        ? 2.2
        : event.verb === 'slide'
          ? g.speed() * 0.3
          : event.verb === 'fork'
            ? 10
            : 6

    // The card is Endless's opening track, whose schedule the events above are.
    g.setStage(null)
    g.press()
    let next = 0
    // Two units into the bend: far enough past the entry that the gap and the
    // dead branch are both laid out ahead, and short of the wall, which the
    // runner is not in the lane to hit.
    const stopAt = fork.s + 4
    while (g.screen() === 'run' && g.distance() < stopAt) {
      const event = events[next]
      if (event && g.distance() >= event.s - lead(event)) {
        if (event.verb === 'jump') g.jump()
        else if (event.verb === 'slide') g.slide()
        else if (event.verb === 'fork') {
          // The open branch is an outer lane. From the lane on the other side
          // that is two lanes of travel, so both requests are made here and the
          // body crosses them at LANE_RATE, as the touch suite does.
          const moves = event.lane - g.lane()
          for (let i = 0; i < Math.abs(moves); i++) g.move(Math.sign(moves))
        } else {
          // The middle is safe for every gate, and a barrel in an outer lane
          // leaves it open. A middle barrel is answered with the left lane.
          const target = event.verb === 'barrel' && event.lane === 0 ? -1 : 0
          const here = g.lane()
          if (here !== target) g.move(Math.sign(target - here))
        }
        next++
      }
      await new Promise((r) => requestAnimationFrame(r))
    }
    // Freeze the frame. The tool returns from `pose` and only then screenshots,
    // which is several frames of game time later; at 14 u/s that is past the
    // bend and into the wall. Replacing rAF lets the frame already queued
    // render, then stops the loop.
    window.requestAnimationFrame = () => 0
  })
}
