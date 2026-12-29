# Where Cart & Crate's levels come from

Levels 11 to 50 are puzzles 1 to 40 of **Microban**, by **David W. Skinner**
(155 puzzles, April 2000). Levels 1 to 10 are not in that set. (#246)

## The terms

From Skinner's own page about his Sokoban sets, Sasquatch and Microban:

> These sets may be freely distributed provided they remain properly credited.

- **Where it was read:** a saved copy of that page at
  <http://www.abelmartin.com/rj/sokobanJS/Skinner/David%20W.%20Skinner%20-%20Sokoban.htm>,
  on 29 December 2026. The page is written in the first person and gives his
  address and home page.
- **The original:** `http://users.bentonrea.com/~sasquatch/sokoban/`, which no
  longer answers. The Internet Archive lists a copy from 19 November 2010:
  <http://web.archive.org/web/20101119151309/http://users.bentonrea.com:80/~sasquatch/sokoban/>.
  It refused an automated request, so its wording has not been compared.

The page says nothing about changed puzzles or about commercial use. It is a
permission and not a named licence.

## The credit

The game gives it in How to play, from the pause menu: "Lvls 11-50 by D.W.
Skinner" (`scenes/UIScene.ts`). **It has to stay for as long as any of the
levels do,** in every build of the game.

## What was changed

- The importer (`import_microban.cjs`) read a copy of the set from
  <https://github.com/sebnozzi/minimicro-sokoban>, which names the page above as
  its source. Its first 40 puzzles are the same as the page's own file.
- The symbols are this game's, and the titles and pars were made up here.
  Microban's puzzles have numbers and no names.
- 38 of the 40 are Skinner's to the square. Two were cut down later (dff6e56)
  so that the solver could finish them:
  - **Level 17** is Microban 7 with two crates of its six.
  - **Level 46** is Microban 36 with three crates of its five.
