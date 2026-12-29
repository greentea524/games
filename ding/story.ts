// The story: how the night began, what is in each room, and how it ends.
//
// Every page can be read from the start. Its picture is covered until its stage
// is open, as the stage is on the title, and an end's until its boss is beaten.
// What a boss does is told as its stage's table in `stages.ts` has it.
//
// There is no page in here, so a test can read it.
import { isOpen, type DingSave } from './save'
import { A_FLOOR, STAGES, floorOf, type StageId } from './stages'

export interface Page {
  /** What its button says. */
  tab: string
  /** Which floor of the hotel it is on: the story has a beginning, and each floor an end. */
  floor: number
  /** In the letters of the picture, which has only capitals. */
  title: string
  stage: StageId | null
  text: string
  /** What to look out for, on a page that has a fight. */
  tip: string | null
  /** What has to be done to see its picture, or null if it can be. */
  covered: string | null
}

const STORIES: Record<StageId, { title: string; text: string; tip: string }> = {
  trunk: {
    title: 'THE LOBBY',
    text: "The steamer trunk has stood by the door since 1911, waiting for a porter who never came. It had only just got to sleep. Now it is unpacking in a temper: alarm clocks, rolled socks, somebody's teeth, and then the cases.",
    tip: 'It throws one thing at a time, and then two cases at once. When it turns red, it jumps at you.',
  },
  lift: {
    title: 'THE LIFT HALL',
    text: 'The lift has lovely manners. It always calls a floor before it goes there, and it sees no reason to stop now. It has a rubber duck, the morning paper, a bathtub and an upright piano to deliver, and all of it is for you.',
    tip: 'Its lamps light in order, and then it throws in that order. When its cable slips, the whole cage comes down.',
  },
  chandelier: {
    title: 'THE BALLROOM',
    text: 'The last waltz ended years ago, and nobody told the chandelier. She has hung there ever since, waiting for a partner, and you are the first to come in. She leads. Mind the crystals, the candles, and the ceiling she brings down with her.',
    tip: 'She swings across the floor, one spot to a beat. Hop past her as she lifts.',
  },
  bill: {
    title: 'THE CHECKOUT',
    text: 'One case, one bath, one ceiling. Somebody has been adding up the damage, and now the total has put on an eyeshade and come to collect. The bill has a rubber stamp and no time for excuses. It also charges interest.',
    tip: 'What you ring at it comes back two beats later. If it is still small, ring it again. If it has grown, hop.',
  },
  laundry: {
    title: 'THE LAUNDRY',
    text: "That ding went down the back stairs as well. The washing machine has done the whole hotel's sheets for years, and nobody has ever said thank you. It has pegged out the socks, the soap and the flat iron, and now it means to hang you out to dry.",
    tip: 'It all rides in on the line, and drops when it reaches you. At the end the machine comes down the line itself.',
  },
  switchboard: {
    title: 'THE PHONE ROOM',
    text: 'Every room has been ringing down to ask what the noise is. The switchboard has forty lines, a headset, and nobody on duty. It has put the baker through to the fire brigade, and now it is putting itself through to you. Please hold.',
    tip: 'It plugs in over the spot it will throw at, and it may change its mind. The last plug counts.',
  },
  boiler: {
    title: 'THE BOILER ROOM',
    text: 'The boiler has been keeping it in since 1904: the cold baths, the slammed taps, and all that knocking on the pipes. The needle has been creeping up the whole night long, and you are standing on the only way out for the steam.',
    tip: 'Steam shuts a spot for a few beats, so get off it and stay off. When the lid blows, hop past it as it bounces.',
  },
  firebell: {
    title: 'THE FIRE DOOR',
    text: 'By the back door hangs the biggest bell in the hotel. It is ten times as loud as you, and in thirty years nobody has rung it once. Everybody rings you. It has been listening to you go ding all night, and it would like a word.',
    tip: 'It clangs a rhythm, and then it throws in the same one. Once it is off the wall, it rolls at you.',
  },
}

const capital = (words: string) => words[0].toUpperCase() + words.slice(1)
/** What uncovers a stage's picture, which is what opens the stage. */
function opens(i: number): string {
  const before = STAGES[i - 1]
  return `${capital(`reach round ${before.phases.length} in ${before.place}`)} to see the picture.`
}

/** Every page, in order, for a player who has got this far. */
export function storyPages(save: DingSave): Page[] {
  const stages = STAGES.map(({ id }, i): Page => ({ tab: String(i + 1), floor: floorOf(i), stage: id, ...STORIES[id], covered: isOpen(save, id) ? null : opens(i) }))
  return [
    {
      tab: 'Start',
      floor: 0,
      title: 'MIDNIGHT',
      stage: null,
      text: 'For thirty years the little brass bell on the front desk has been slapped, thumped and leaned on, and has never once complained. Tonight, on the stroke of twelve, it rang all by itself. It woke the whole hotel, and the whole hotel is cross about it.',
      tip: 'You are the bell. Ring small things back, and hop away from big ones.',
      covered: null,
    },
    ...stages.slice(0, A_FLOOR),
    {
      tab: 'End',
      floor: 0,
      title: 'MORNING',
      stage: null,
      text: 'The trunk is back by the door. The lift is back at its floors, and the chandelier is back on her chain. By the time the sun is up, there is not a scratch on the place. A guest comes down, finds nobody at the desk, and puts out one finger. Ding!',
      tip: null,
      covered: save.bill.won > 0 ? null : 'Beat the bill to see the picture.',
    },
    ...stages.slice(A_FLOOR),
    {
      tab: 'End',
      floor: 1,
      title: 'BREAKFAST',
      stage: null,
      text: 'The sheets are dry, the lines are clear, and for once the water is hot. Nobody downstairs will talk about it. The fire bell is back on its nail, looking at the floor, and it has asked you very quietly for a favour. You lean over, and you ring it. Ding!',
      tip: null,
      covered: save.firebell.won > 0 ? null : 'Beat the fire bell to see the picture.',
    },
  ]
}

/** Which page is a stage's. */
export const pageOf = (i: number): number => i + 1 + floorOf(i)

/** Where the story opens: at the start for a new player, and after that at the stage the bell is on. */
export const openAt = (save: DingSave, i: number): number => (STAGES.some(({ id }) => save[id].round > 0) ? pageOf(i) : 0)
