// The clock a run is timed by, which stands still while YouTube has the
// Playable paused (#224).
//
// The run's time is a difference of two `Date.now()` readings (#66), so a
// pause between them was counted as play: put the phone down for an hour and
// the run was an hour longer. On the website nothing pauses it and this is
// `Date.now()`.
import { onPauseChange } from '../shared/pausable'

let pausedFor = 0
let pausedAt: number | null = null

onPauseChange((paused) => {
  if (paused) pausedAt = Date.now()
  else if (pausedAt !== null) {
    pausedFor += Date.now() - pausedAt
    pausedAt = null
  }
})

/** Milliseconds, less any the host had the game paused for. */
export const playNow = (): number => (pausedAt ?? Date.now()) - pausedFor
