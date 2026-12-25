# Unit checks

```sh
npm run qa:units                                 # every file, side by side
npm run qa:units -- minigolf/cup_test.ts         # some of them
npm run qa:units -- --jobs 1                     # one at a time
```

Each `*_test.ts` is a standalone tsx script that prints its checks and exits
non-zero if one failed. `run.mjs` holds the list and runs them with one fewer
at a time than the machine has CPUs, prints each file's output whole when it
finishes, and ends with the files that failed and their `FAIL` lines.

It used to be one `tsx a && tsx b && ...` chain in `package.json`, which
stopped at the first failure. The runner runs every file whatever fails
before it, so one run names every broken file.

## Why they can run together

Read before adding a test here.

- **No test reads the clock into a pass or a fail.** Four print how long they
  took (`voxel-digger`'s `solve`, `walk`, `generate` and `camera` tests), and
  only print it. `qa/touch/README.md` has what a timed check does under load.
- **A physics world reads the clock too.** cannon-es drops a frame's remaining
  substeps once they have run longer than the frame. Tilt Maze's tests import
  `steady_clock.ts`, which stops it. Before that, `tilt_test.ts` failed one
  full run in eight on a loaded machine, and fails every time if the clock
  jumps 30 ms a reading. Minigolf takes one substep a call, so it never drops
  one.
- **No test writes a file.** Some read the repo's maps, sources and images.
- **Each frame rate a test talks about is simulated.** Tilt Maze's levels play
  "at 60 and 20 frames a second" by stepping a fixed `dt`, not by waiting.
- **The one shared thing is tsx's transform cache**, in the system temp
  folder, written by every process. Two writers of one entry write the same
  bytes, and tsx reads a half-written entry as a miss and compiles again, so
  the cost of a collision is time.

A test that times itself, or writes anything, does not belong in the list.
Run it after the runner in `package.json` instead.

## Timings

On a 4-core, 8-thread laptop (i7-10510U, on mains), so seven at a time. Under
load is with two shell busy-loops spinning throughout, as CLAUDE.md asks of
anything timed; the old chain ran between the new runs, under the same load.

| run                               | wall  | result |
| --------------------------------- | ----- | ------ |
| old `&&` chain, under load        | 709 s | 80/80  |
| runner, under load, three runs    | 419 s, 402 s, 382 s | 80/80 each |
| runner, idle                      | 270 s | 80/80  |

**`minigolf/course_test.ts` is the floor.** In every run above the other 79
files were done in about two minutes and it ran alone for the rest, so the
wall time is its time. It solves every hole of the three courses, and a sealed
copy of most of them, one after another in one process. Nothing this runner
does gets under that; splitting that file would.

The four slowest, timed one at a time (other sessions were running on the
machine, so they are rough: `course_test` took 420 s here and 269 s idle):

| file                            | alone   |
| ------------------------------- | ------- |
| `minigolf/course_test.ts`       | 420 s   |
| `voxel-digger/solve_test.ts`    | 152 s   |
| `voxel-digger/generate_test.ts` | 107 s   |
| `anomaly-room/anomaly_test.ts`  | 104 s   |

The next two are `voxel-digger`'s `walk` and `faces` tests at about 45 s each.
The rest are under 13 s, and 57 of those 80 under one.

`tube-runner/pace_test.ts` joined the list after these runs. It had never been
in `qa:units`. It takes half a second and reads no clock and writes no file.
