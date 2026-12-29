// The story: how the night began, what is in each room, and how it ends.
//
// A stage's page can be read once the stage is open, and the last page once the
// bill is beaten, so nothing is given away that the title keeps dark. What a
// boss does is told as its stage's table in `stages.ts` has it.
//
// There is no page in here, so a test can read it.
import { isOpen, type DingSave } from './save'
import { STAGES, type StageId } from './stages'

export interface Page {
  /** What its button says. */
  tab: string
  /** In the letters of the picture, which has only capitals. */
  title: string
  stage: StageId | null
  text: string
  /** What to look out for, on a page that has a fight. */
  tip: string | null
  /** What has to be done to read it, or null if it can be. */
  locked: string | null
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
}

const capital = (words: string) => words[0].toUpperCase() + words.slice(1)
/** What opens a stage's page, which is what opens the stage. */
function opens(i: number): string {
  const before = STAGES[i - 1]
  return `${capital(`reach round ${before.phases.length} in ${before.place}`)} to read this page.`
}

/** Every page, in order, for a player who has got this far. */
export function storyPages(save: DingSave): Page[] {
  return [
    {
      tab: 'Start',
      title: 'MIDNIGHT',
      stage: null,
      text: 'For thirty years the little brass bell on the front desk has been slapped, thumped and leaned on, and has never once complained. Tonight, on the stroke of twelve, it rang all by itself. It woke the whole hotel, and the whole hotel is cross about it.',
      tip: 'You are the bell. Ring small things back, and hop away from big ones.',
      locked: null,
    },
    ...STAGES.map(({ id }, i): Page => ({ tab: String(i + 1), stage: id, ...STORIES[id], locked: isOpen(save, id) ? null : opens(i) })),
    {
      tab: 'End',
      title: 'MORNING',
      stage: null,
      text: 'The trunk is back by the door. The lift is back at its floors, and the chandelier is back on her chain. By the time the sun is up, there is not a scratch on the place. A guest comes down, finds nobody at the desk, and puts out one finger. Ding!',
      tip: null,
      locked: save.bill.won > 0 ? null : 'Beat the bill to read how it ends.',
    },
  ]
}

/** Where the story opens: at the start for a new player, and after that at the stage the bell is on. */
export const openAt = (save: DingSave, i: number): number => (STAGES.some(({ id }) => save[id].round > 0) ? i + 1 : 0)
