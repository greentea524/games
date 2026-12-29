import { useMemo } from 'react'
import { readStatuses, type GameStatus } from '../shared/completion'
import reactLogo from './assets/react.svg'
import viteLogo from './assets/vite.svg'
import heroImg from './assets/hero.png'
import './App.css'

import thumbStatic from './assets/images/static.webp'
import thumbCartCrate from './assets/images/cart-crate.webp'
import thumbPocketDungeon from './assets/images/pocket-dungeon.webp'
import thumbWindup from './assets/images/windup.webp'
import thumbLanternKeeper from './assets/images/lantern-keeper.webp'
import thumbTowerStacker from './assets/images/tower-stacker.webp'
import thumbTubeRunner from './assets/images/tube-runner.webp'
import thumbTiltMaze from './assets/images/tilt-maze.webp'
import thumbMinigolf from './assets/images/minigolf.webp'
import thumbAnomalyRoom from './assets/images/anomaly-room.webp'
import thumbVoxelDigger from './assets/images/voxel-digger.webp'
import thumbPotionSort from './assets/images/potion-sort.webp'
import thumbDing from './assets/images/ding.webp'
import thumbInvasion from './assets/images/invasion.webp'
import thumbPlatformer from './assets/images/platformer.webp'
import thumbBig2 from './assets/images/big2.webp'
import thumbLumibug from './assets/images/lumibug.webp'
import thumbBoxing from './assets/images/boxing.webp'

interface HubGame {
  title: string
  /**
   * Set for games hosted here, and the key `shared/completion.ts` files their
   * progress under. Games hosted elsewhere have no id, because the hub cannot
   * read another origin's storage — which is why the third section says so
   * rather than leaving their missing badges to be puzzled over.
   */
  id?: string
  image: string
  href: string
  description: string
}

interface GameSection {
  id: string
  title: string
  blurb: string
  games: HubGame[]
}

/**
 * The hub's games, grouped rather than listed flat.
 *
 * One grid was fine at five games. It is not fine at fourteen: three columns
 * of undifferentiated cards is five rows with no structure, and the families
 * sitting interleaved reads as inconsistency where separated they read as
 * range.
 *
 * Grouped by what kind of game it is, not by where it is hosted. Hosting is
 * the maintainer's concern; a player choosing something to play cares that a
 * Game Boy puzzler and a 3D runner are different evenings. The split happens
 * to line up anyway, since only the games hosted here can carry progress.
 *
 * The sections carry the category, which is why a card has no category badge.
 * There is exactly one badge slot and progress owns it — a second pill saying
 * "3D" next to one saying "Best 12" would be two different kinds of claim
 * competing for the same corner.
 *
 * Adding a game means adding it to a section's `games`. Nothing in the
 * rendering below needs to change, which is the point of the shape.
 */
const GAME_SECTIONS: GameSection[] = [
  {
    id: 'gameboy',
    title: 'Game Boy',
    blurb: 'GBC-styled games sharing one shell. Progress saves as you play.',
    games: [
      {
        title: "Static",
        id: 'static',
        image: thumbStatic,
        href: `${import.meta.env.BASE_URL}static/`,
        description: "A GBC-style top-down mystery/adventure game. Explore a small town where an old TV works like a portal.",
      },
      {
        title: "Cart & Crate",
        id: 'cart-crate',
        image: thumbCartCrate,
        href: `${import.meta.env.BASE_URL}cart-crate/`,
        description:
          "A GBC-style Sokoban puzzle game. Help the courier animal push delivery carts and crates onto target tiles.",
      },
      {
        title: "Pocket Dungeon",
        id: 'pocket-dungeon',
        image: thumbPocketDungeon,
        href: `${import.meta.env.BASE_URL}pocket-dungeon/`,
        description:
          "A GBC-style turn-based roguelite dungeon crawler. Explore floors, fight monsters, and survive the depth.",
      },
      {
        title: "Windup",
        id: 'windup',
        image: thumbWindup,
        href: `${import.meta.env.BASE_URL}windup/`,
        description:
          "A GBC-style energy platformer. Guide the windup toy across platforms before its key runs out of power.",
      },
      {
        title: "Lantern Keeper",
        id: 'lantern-keeper',
        image: thumbLanternKeeper,
        href: `${import.meta.env.BASE_URL}lantern-keeper/`,
        description:
          "Light lanterns in a dark forest in this GBC-style puzzle-platformer. Double jump, dash, and wall-cling your way to the Crown.",
      },
    ],
  },
  {
    id: 'three-d',
    title: '3D',
    blurb: 'Built with three.js.',
    games: [
      {
        title: "Tower Stacker",
        id: 'tower-stacker',
        image: thumbTowerStacker,
        href: `${import.meta.env.BASE_URL}tower-stacker/`,
        description:
          "Drop each slab on the one below, watch the overhang get sliced away, and climb. A clean drop keeps the slab whole.",
      },
      {
        title: "Minigolf",
        id: 'minigolf',
        image: thumbMinigolf,
        href: `${import.meta.env.BASE_URL}minigolf/`,
        description:
          "Three low-poly courses: parkland, Alpine ice and snow, and desert sand. Drag back from the ball to aim and set power, and keep the card under par.",
      },
      {
        title: "Deep Signal",
        id: 'voxel-digger',
        image: thumbVoxelDigger,
        href: `${import.meta.env.BASE_URL}voxel-digger/`,
        description:
          "Three caches are buried in the backyard. Every dig of your spade reads how far the nearest one is: line the readings up and dig the treasure out.",
      },
      {
        title: "Anomaly Room",
        id: 'anomaly-room',
        image: thumbAnomalyRoom,
        href: `${import.meta.env.BASE_URL}anomaly-room/`,
        description:
          "You are alone in a room. Walk around in 1st- or 3rd-person view and spot subtle changes in the furniture — or leave through the exit door when nothing changed.",
      },
      {
        title: "Tilt Maze",
        id: 'tilt-maze',
        image: thumbTiltMaze,
        href: `${import.meta.env.BASE_URL}tilt-maze/`,
        description:
          "Lean the whole board and roll a marble to the goal, past holes that will happily swallow it. Sixteen boards in three chapters, with ice that will not let go and snow that will not let you hurry. Drag or arrow keys.",
      },
      {
        title: "Deck Runner",
        id: 'tube-runner',
        image: thumbTubeRunner,
        href: `${import.meta.env.BASE_URL}tube-runner/`,
        description:
          "Run a three-lane deck inside a lit tunnel, through ten stages in five places, or with no finish in Endless. Tap a side — or use the arrow keys — to change lane; swipe up or down, or Space and ↓, to jump hurdles and pits and slide arches. Dodge the barrels and take the open fork.",
      },
      {
        title: "Potion Sort",
        id: 'potion-sort',
        image: thumbPotionSort,
        href: `${import.meta.env.BASE_URL}potion-sort/`,
        description:
          "Sort layered colored potions across glass flasks until every vial holds one pure color. A hundred levels in five chapters, touch or keyboard.",
      },
    ],
  },
  {
    id: 'cartoon',
    title: 'Cartoon',
    blurb: 'Drawn in code, in the style of a 1930s cartoon.',
    games: [
      {
        title: "Ding!",
        id: 'ding',
        image: thumbDing,
        href: `${import.meta.env.BASE_URL}ding/`,
        description:
          "You are a hotel desk bell, and the hotel has turned on you: a steamer trunk, a lift, a chandelier and the bill, and then everything below stairs, each with its own tune. Ring small things back and hop away from big ones, on the beat.",
      },
    ],
  },
  {
    id: 'more',
    title: 'More Games',
    blurb: 'Earlier browser games, hosted separately — progress is not tracked here.',
    games: [
      {
        title: "Invasion",
        image: thumbInvasion,
        href: "https://greentea524.github.io/vite-project/space/",
        description: "Defend against waves of alien invaders. Features a multiplayer mode!",
      },
      {
        title: "Platformer",
        image: thumbPlatformer,
        href: "https://greentea524.github.io/vite-project/platformer/",
        description:
          "A 2D side-scrolling adventure featuring a multiplayer 'Race a friend' mode.",
      },
      {
        title: "Big 2",
        image: thumbBig2,
        href: "https://greentea524.github.io/vite-project/big2/",
        description: "Shed all 13 cards first in this classic climbing card game.",
      },
      {
        title: "Lumibug",
        image: thumbLumibug,
        href: "https://greentea524.github.io/vite-project/lumibug/",
        description:
          "Guide a firefly through glowing 3D mazes, gather sparks, and dodge the bats.",
      },
      {
        title: "Boxing RPG",
        image: thumbBoxing,
        href: "https://greentea524.github.io/vite-project/boxing/",
        description: "A role-playing boxing game where you train and fight opponents.",
      },
    ],
  },
]

function GameCard({ game, status }: { game: HubGame; status?: GameStatus }) {
  return (
    <div className="game-card">
      {game.image && (
        <a
          href={game.href}
          target="_blank"
          rel="noopener noreferrer"
          className="game-thumb-link"
        >
          <img
            src={game.image}
            alt={game.title}
            className="game-card-thumb"
            loading="lazy"
            decoding="async"
            width="640"
            height="478"
          />
        </a>
      )}
      <a
        className="game-link"
        href={game.href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${game.title} (opens in a new tab)`}
      >
        <span className="game-link-title-row">
          🎮 {game.title}
        </span>
        <span>↗</span>
      </a>
      {status?.progress && (
        <span className={status.completed ? 'game-badge is-complete' : 'game-badge'}>
          {status.completed ? `\u2714 ${status.progress}` : status.progress}
        </span>
      )}
      <p className="game-link-description">{game.description}</p>
    </div>
  )
}

function App() {
  // Read once per mount. Saves only change while a game is open, and the games
  // open in their own tab, so there is nothing to subscribe to here.
  const statuses = useMemo(() => readStatuses(), [])

  return (
    <>
      <section id="center">
        <div className="hero">
          <img src={heroImg} className="base" width="170" height="179" alt="" />
          <img src={reactLogo} className="framework" alt="React logo" />
          <img src={viteLogo} className="vite" alt="Vite logo" />
        </div>
        <div>
          <h1>Web Games</h1>
          <p>Play retro GBC games and web arcade titles</p>
        </div>
      </section>

      <div className="ticks"></div>

      <section id="web-games" style={{ padding: '36px 0 48px' }}>
        {GAME_SECTIONS.map((section) => (
          <div className="games-section" key={section.id}>
            <div className="games-section-head">
              <h2>{section.title}</h2>
              <p className="games-section-blurb">{section.blurb}</p>
            </div>
            <div className="games-grid">
              {section.games.map((game) => (
                <GameCard
                  key={game.title}
                  game={game}
                  status={game.id ? statuses[game.id] : undefined}
                />
              ))}
            </div>
          </div>
        ))}
      </section>

      <div className="ticks"></div>

      <section id="elsewhere">
        <a
          className="github-btn"
          href="https://greentea524.github.io/"
          target="_blank"
          rel="noopener noreferrer"
        >
          <svg
            aria-hidden="true"
            className="button-icon"
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="currentColor"
            style={{ marginRight: '8px', verticalAlign: 'middle', display: 'inline-block' }}
          >
            <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z"/>
          </svg>
          Visit greentea524.github.io ↗
        </a>
        <a
          className="github-btn itch-btn"
          href="https://greentea524.itch.io/"
          target="_blank"
          rel="noopener noreferrer"
        >
          <svg
            aria-hidden="true"
            className="button-icon"
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="currentColor"
            fillRule="evenodd"
            style={{ marginRight: '8px', verticalAlign: 'middle', display: 'inline-block' }}
          >
            <path d="M7 6h10a6 6 0 0 1 5.9 5l1 5.2a2.7 2.7 0 0 1-4.7 2.3L16.8 16H7.2l-2.4 2.5a2.7 2.7 0 0 1-4.7-2.3l1-5.2A6 6 0 0 1 7 6zM6 8.5V10H4.5v2H6v1.5h2V12h1.5v-2H8V8.5zM15 11.2a1.3 1.3 0 1 0 0 2.6a1.3 1.3 0 0 0 0-2.6zM18 8.4a1.3 1.3 0 1 0 0 2.6a1.3 1.3 0 0 0 0-2.6z"/>
          </svg>
          Visit greentea524.itch.io ↗
        </a>
      </section>

      <section id="spacer"></section>
    </>
  )
}

export default App
