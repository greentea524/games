// Which boss is on in which stage.
import { BILL } from './bill'
import { BOILER } from './boiler'
import { CHANDELIER } from './chandelier'
import { FIREBELL } from './firebell'
import { LAUNDRY } from './laundry'
import { LIFT } from './lift'
import type { Act } from './scene'
import type { StageId } from './stages'
import { SWITCHBOARD } from './switchboard'
import { TRUNK } from './trunk'

export const ACTS: Record<StageId, Act> = {
  trunk: TRUNK,
  lift: LIFT,
  chandelier: CHANDELIER,
  bill: BILL,
  laundry: LAUNDRY,
  switchboard: SWITCHBOARD,
  boiler: BOILER,
  firebell: FIREBELL,
}
