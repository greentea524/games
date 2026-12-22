# Deck Runner: YouTube Playables readiness

What YouTube asks of a Playable, and what shows that Deck Runner (`tube-runner/`)
does it. Every row names the check or the measurement behind it, or says
**untested**. What is untested is for the manual pass, #245.

## Build, check and package

```sh
npm run build:playables -- tube-runner   # dist-playables/tube-runner/
npm run qa:playables -- tube-runner      # 23 generic checks, then Deck Runner's own 28
npm run playables:zip -- tube-runner     # 15 bundle checks, the zip, then 6 zip checks
```

Deck Runner's own checks are `qa/playables/tube-runner.mjs`. They play the
built bundle in a cross-origin frame, under YouTube's CSP and a mocked SDK. A
mouse alone and a finger alone each play stage 1 to its finish, a run of
Endless, and stage 10 on to the end screen and an outfit bought. The game's frames are stopped
while a gesture is made, so a slow machine cannot turn a good drag into a miss.
How fast a player has to be is `stages_test.ts`'s and `course_test.ts`'s.

## Bundle

From `npm run playables:zip -- tube-runner`:

| File | Raw | Gzipped | Notes |
| --- | ---: | ---: | --- |
| `index.html` | 1.7 kB | 0.9 kB | The SDK's script comes before the game's |
| `favicon.svg` | 0.9 kB | 0.4 kB | Drawn in this repo |
| `THIRD_PARTY_NOTICES.txt` | 1.3 kB | 0.8 kB | three's MIT licence |
| `assets/index-*.css` | 14.9 kB | 3.6 kB | The HUD and `shared/stage3d.css` |
| `assets/index-*.js` | 103.5 kB | 38.2 kB | The game, its two tracks, its music |
| `assets/three-*.js` | 500.8 kB | 123.0 kB | **489.1 KiB**, the largest file |
| **All 6 files** | **608.5 KiB** | 167 kB | |
| `dist-playables/tube-runner.zip` | **163.9 KiB** | | |

The three.js file is 23 KiB under the 512 KiB YouTube recommends for one file.
Using more of three could take it over, which `playables:zip` warns about.

## Technical requirements

"Generic" is a check every game gets. "Own" is one of Deck Runner's.

| Requirement | Status | Evidence |
| --- | --- | --- |
| The SDK loads before the first game script | Verified | `playables:zip`: the SDK's tag precedes the game's |
| `firstFrameReady`, then `gameReady`, once each | Verified | Generic: `order=firstFrameReady,gameReady`, and the same when `loadData` fails |
| Ready to play in under 5 s | Partly: **untested** on a phone or a mobile network | 0.5 to 0.7 s from the page starting to load to `gameReady`, over 4 loads on a laptop with an Intel UHD GPU, the files served locally and the browser's graphics already running. A browser that has only just opened takes about 1.5 s more to start those. With the processor slowed four times it took 1.9 to 3.6 s over 6 loads, and over 5 in some earlier ones, so time a slow phone first (#245). Own: every shader is started before the first thing is drawn |
| First download under 30 MiB, 15 recommended | Verified | `playables:zip`: 608.5 KiB, counting every file |
| Bundle under 250 MiB, any file under 30 MiB, 512 KiB recommended | Verified | `playables:zip`: 608.5 KiB, largest 489.1 KiB, no warning |
| At most 8,000 files, with plain names and relative paths | Verified | `playables:zip`: 6 files, 6 valid paths |
| `index.html` at the zip's root, readable entries | Verified | `playables:zip`: 6 of 6 zip checks |
| Runs under YouTube's CSP | Verified | `playables:zip`: no CSP of its own. Generic and own: no violation in any session |
| No request to another origin, no `window.open`, no link out | Verified | `playables:zip`: no such URL. Generic: none made, and no link or button leaves. Own: none in 5 sessions |
| `onPause` stops frames, timers and sound | Verified | Generic: the canvas is unchanged for 1 s, no frame or timer runs, and the audio is suspended |
| Input during a pause does nothing | Verified | Generic: a button's click is ignored. Own: a drag sideways and one up, made while paused, do nothing then or after the resume |
| `onResume` starts them again | Verified | Generic: frames and audio run. Own: the run goes on from the metre it stood at |
| YouTube's mute is the only one | Verified | Generic: silent when muted, M included, and heard again when unmuted. The sound button is not built (`hud.ts`) |
| Saves through `saveData` and never the browser's storage | Verified | Generic: no Storage call, and nothing saved before `loadData` answers. Own: no Storage call in 5 sessions |
| The save holds what the player won | Verified | Own: stage 1's score, stars and clear, then the Endless best, coins and track, read out of `saveData`. Opened again from that save, the game is on stage 2 with the same bests. An outfit bought is in `saveData` within the second, with its price gone from the purse |
| The save is under 3 MiB | Verified | 782 bytes with every stage cleared, both tracks played and every outfit bought. It holds a fixed number of records and does not grow with play |
| `sendScore` sends the one score, as a whole number | Verified | Own: stage 1 sends its score once, stage 10 sends the campaign's total once, and Endless sends none |
| Errors reach `ytgame.health` | Verified in a unit test | `main.ts` calls `installErrorReporting()`; `shared/playables_test.ts` |
| Recovers from a lost WebGL context | Verified in a unit test, **untested** on a device | `shared/pausable_test.ts` |
| No personal data and no trackers | Verified | No request to another origin. The save holds scores, stars, bests, a track, coins and outfits |
| YouTube's Test Suite | **Untested** | Needs the Developer Portal (#245) |
| Runs well in the YouTube app on Android and iOS | **Untested** | Needs the phones (#245) |

## Design requirements

| Requirement | Status | Evidence |
| --- | --- | --- |
| Starts in a frame of no size | Verified | Generic: no error at 0 by 0 |
| Every aspect ratio | Verified | Generic: the canvas matches 390×844, 844×390, 700×700, 225×800 and 1600×450. Own: the stage picker, stage 10's card and the end screen fit all five with nothing over anything else. `qa:touch`: so does the HUD in a run, clear of the runner and the finish, on the website's build |
| Resizing in the middle of play | Verified | Own: from upright to wide in a run, the distance, the lane and the lives are kept |
| Playable by mouse alone | Verified | Own, in a browser with no touch: stage 1, Endless and stage 10 are played by dragging and clicking, with both pickers |
| Playable by touch alone | Verified | Own, in a browser with touch: the same, by finger |
| Esc is left to YouTube | Verified | Generic: Esc is never cancelled. `qa:touch` holds the website's build to it too |
| Says when there is no more | Verified | Own: clearing stage 10 leads to "Every zone cleared", which says there are no more stages and offers Endless. `qa:touch`: the picker stays marked finished |
| No way out of the game inside it | Verified | Generic: no link or button leaves the bundle |
| Clear of a notch and a home bar | Verified with staged insets, **untested** on a notched phone | `qa:touch`: "a notch and a home bar push the edge controls in" |
| Sharp on every screen | **Untested** on a 3× phone | The picture is drawn at 2× at most (`MAX_PIXEL_RATIO` in `shared/stage3d.ts`), and the text is the page's own |
| Haptics can be turned off | Does not apply | Nothing calls `navigator.vibrate` |
| Not too like another Playable | **Untested** | YouTube's to judge at review. Lane runners are a common kind |
| Title, description, pictures and age rating | **Untested** | Entered in the Developer Portal (#245) |

## Language

English only. `index.html` says `lang="en"`, nothing reads
`navigator.language`, and there is no language picker. Submit it as English.

## Licences

- **three 0.180.0**, MIT. Its text ships in `THIRD_PARTY_NOTICES.txt`.
- **Fonts:** none shipped. The text is in the system's own.
- **Sound:** none shipped. The music and effects are made in `audio.ts`.
- **Pictures:** only `favicon.svg`. The road, the runner and the rest are built
  in code.

## Where a break falls naturally

No ads are built in. If they are ever added:

1. A stage's result card, cleared or not.
2. The card after the last crash in Endless.

A crash with a life left is not a break: the runner gets up and the run goes on.

## Left for #245

- The upload, YouTube's Test Suite, the age rating and the review.
- Android and iOS in the YouTube app: the time to start first, since a slow
  processor is what stretches it; then the frame rate, how sharp it is on a 3× screen, a notch, YouTube's mute, and leaving the app and
  coming back.
