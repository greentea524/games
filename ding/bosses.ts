// Which boss is on in which stage.
import { BILL } from './bill'
import { CHANDELIER } from './chandelier'
import { LIFT } from './lift'
import type { Act } from './scene'
import type { StageId } from './stages'
import { TRUNK } from './trunk'

export const ACTS: Record<StageId, Act> = { trunk: TRUNK, lift: LIFT, chandelier: CHANDELIER, bill: BILL }
