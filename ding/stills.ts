// The story's pictures: each is a frame of the film, with its title lettered on.
//
// They are made of what the game already draws, the rooms and who is in them,
// so there is nothing here to keep up with a change to either.
import * as art from './art'
import { ACTS } from './bosses'
import { outline } from './cards'
import { CREAM, INK, RED, glove, hose, line, newDrawing, type Ctx } from './ink'
import { letter } from './lettering'
import { paintRoom } from './rooms'
import { layoutView, type Box } from './scene'
import type { StageId } from './stages'
import type { Page } from './story'

export const STILL = { w: 640, h: 360 } as const
const NOWHERE: Box = { x: 0, y: 0, w: 0, h: 0 }
/** The room as it is behind a fight, and how much of its top is left out. */
const ROOM = layoutView(800, 600, 1, NOWHERE, NOWHERE, NOWHERE)
const TOP = 118
const FLOOR = 296

/** Every page's, painted the first time it is turned to. */
const rooms = new Map<StageId, HTMLCanvasElement>()
function room(id: StageId): HTMLCanvasElement {
  const made = rooms.get(id) ?? paintRoom(ROOM, id)
  rooms.set(id, made)
  return made
}

function tint(c: Ctx, color: string, how: GlobalCompositeOperation): void {
  c.save()
  c.globalCompositeOperation = how
  c.fillStyle = color
  c.fillRect(0, 0, STILL.w, STILL.h)
  c.restore()
}

/** Two bells, and the small one does the ringing. */
function breakfast(c: Ctx): void {
  tint(c, '#ffe9b8', 'multiply')
  c.save()
  c.translate(STILL.w / 2 + 84, FLOOR - 6)
  c.scale(0.5, 0.5)
  art.shadow(c, 0, 4, 150)
  ACTS.firebell.portrait(c)
  c.restore()
  c.save()
  c.translate(STILL.w / 2 - 112, FLOOR + 8)
  c.scale(0.72, 0.72)
  art.shadow(c, 0, 4, 110)
  art.waves(c, 268, -190, 0.12)
  art.bell(c, { lips: 'smile', look: [1, -0.5], lean: 0.1, left: [-92, -14, 2.2, 'fist', 26], right: [150, -170, -0.35, 'point', -26] })
  c.restore()
}

/** The bell on its own: ringing itself at midnight, or about to be rung in the morning. */
function alone(c: Ctx, morning: boolean): void {
  tint(c, morning ? '#ffdf9a' : '#5d6fa8', 'multiply')
  if (morning) tint(c, 'rgba(255, 226, 150, .25)', 'screen')
  c.save()
  c.translate(STILL.w / 2, FLOOR)
  c.scale(0.95, 0.95)
  art.shadow(c, 0, 4, 110)
  if (morning) {
    art.bell(c, { lips: 'smile', look: [0.3, -1], left: [-92, -14, 2.2, 'fist', 26], right: [92, -14, 0.9, 'fist', -26] })
    // One finger, from somebody a good deal larger.
    c.save()
    c.translate(118, -268)
    c.rotate(2.2)
    c.scale(1.9, 1.9)
    hose(c, -120, 6, -6, 0, 8, 21)
    glove(c, 0, 0, 0, 'point')
    c.restore()
  } else {
    art.waves(c, 0, -95, 0.16)
    art.bell(c, { lips: 'o', look: [0, -0.4], hat: 0.4, sy: 1.08, sx: 0.95, left: [-108, -96, -2.5, 'open', 26], right: [108, -96, -0.6, 'open', -26] })
  }
  c.restore()
}

/** Draws a page's picture, `STILL` in size, whatever the canvas has been scaled to. */
export function drawStill(c: Ctx, { stage, title, covered, tab, floor }: Page): void {
  // The same drawing every time: it is one frame, and it is held.
  newDrawing(3, false)
  c.drawImage(room(stage ?? (floor ? 'firebell' : 'trunk')), (STILL.w - ROOM.w) / 2, -TOP, ROOM.w, ROOM.h)
  if (covered) tint(c, 'rgba(29, 27, 26, .62)', 'source-over')
  if (stage) {
    c.save()
    c.translate(STILL.w / 2, FLOOR)
    c.scale(0.5, 0.5)
    if (!covered) art.shadow(c, 0, 4, 170)
    if (covered) c.drawImage(outline(stage), -220, -530)
    else ACTS[stage].portrait(c)
    c.restore()
  } else if (!covered) {
    if (floor) breakfast(c)
    else alone(c, tab === 'End')
  }
  if (covered) art.padlock(c, STILL.w / 2, 176, 2.2)
  // The corners go dark, as they do in the game.
  const dark = c.createRadialGradient(STILL.w / 2, STILL.h * 0.45, STILL.h * 0.45, STILL.w / 2, STILL.h * 0.45, STILL.w * 0.62)
  dark.addColorStop(0, 'rgba(20, 14, 10, 0)')
  dark.addColorStop(1, 'rgba(20, 14, 10, .6)')
  c.fillStyle = dark
  c.fillRect(0, 0, STILL.w, STILL.h)
  letter(c, title, STILL.w / 2, STILL.h - 60, 38, { weight: 2.6, edge: 1, spacing: 3.2, fill: CREAM, drop: RED, painted: true })
  const edge = new Path2D()
  edge.rect(0, 0, STILL.w, STILL.h)
  line(c, edge, 6, INK)
}
