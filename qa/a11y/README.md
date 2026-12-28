# The page round each game

```sh
npm run qa:a11y                  # the hub and all thirteen games
npm run qa:a11y -- hub minigolf  # some of them
```

Written after a check of the live site against WCAG 2.1 AA. Pointed at the
site as it stood then, 94 of its 190 checks fail:

```sh
QA_URL=https://greentea524.github.io/games/ npm run qa:a11y
```

## What it holds

- **Names.** Every button, link, picture and canvas has one, read from the
  browser's own accessibility tree.
- **Contrast.** Each piece of text is hidden, the page photographed, and its
  colour scored against the pixels behind it, so a gradient or a 3D scene
  counts for what it is. The score is the worst twentieth of the text's box.
  An average passed a white title that faded into pale blue at one end.
- **Keys on the page's own controls.** Phaser cancels every key it captures,
  so Enter on "< Games" and on the palette switch did nothing.
- **The on-screen buttons, clicked with no pointer,** which is how assistive
  technology presses one. And clicked with a mouse, once is still once.
- **Dialogs.** Tab stays inside one, Esc closes it, Space is the game's again
  after, and Tab goes on from the button that opened it.

## What it cannot tell you

- What a screen reader says. Nobody has listened to one here.
- Anything drawn on a canvas: the five Game Boy games' menus and words are
  pixels. The canvas has a name and that is all.
- Any screen but the first of each game, and its dialogs.
- Zoom. Every game page blocks it on purpose (`shared/noZoom.ts`), which is a
  WCAG 1.4.4 failure left standing. `qa/touch/zoom.mjs` holds the block.
