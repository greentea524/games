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

Those runs were of the list as it was then, with `minigolf/course_test.ts` as
one file. It was the floor: everything else was done in about two minutes and
it ran alone for the rest. It is on the list as four parts now, each playing
some of the holes, and together they play the 115 checks the whole file did.

With it split, the 98 files took 189 s inside a full `npm run qa` (25 Dec
2026), which runs nothing else beside them. Ten runs of the
list before the split took 93 to 580 s, median 214 s, on the same laptop under
whatever else it was doing.
