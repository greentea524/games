/**
 * Potion Sort's 3D stage, pour animation loop, raycast picking, and keyboard
 * focus navigation (#190).
 */
import * as THREE from 'three'
import { prefersReducedMotion } from '../shared/motion'
import { createStage3D, lambertIntensity, type Stage3D } from '../shared/stage3d'
import {
  generateDailyPuzzle,
  localDateKey,
  type DailyPuzzle,
} from './daily'
import {
  FLASK_HEIGHT,
  FLASK_LIFT,
  FLASK_RIM_RADIUS,
  FOV,
  VIEW_DIR,
  clearFor,
  fitDistance,
  layoutFlasks,
  lookAtTarget,
  type FlaskSlot,
} from './framing'
import { readSafeArea } from './safearea'
import {
  LIQUID_BASE_Y,
  LAYER_HEIGHT,
  POTION_PALETTE,
  createFlaskAssets,
  createFlaskRig,
  createPourEffects,
  disposeFlaskRig,
  syncFlaskRig,
  type FlaskRig,
} from './flasks'
import { createLiquidMotion, type LiquidSample } from './liquid'
import { LEVELS } from './levels'
import {
  FLASK_CAPACITY,
  addExtraFlask as addExtraFlaskPuzzle,
  applyPour,
  canAddExtraFlask as canAddExtraFlaskPuzzle,
  canPour,
  createPuzzle,
  getHint,
  isFlaskComplete,
  isSolved,
  isStuck,
  restart as restartPuzzle,
  undo as undoPuzzle,
  type Difficulty,
  type Flask,
  type PourMove,
  type PuzzleState,
} from './puzzle'
import { WORKBENCH_BG_COLOR, createPotionScenery } from './scenery'
import {
  playAddFlask,
  playClear,
  playCork,
  playHint,
  playInvalid,
  playPour,
  playSelect,
  playUndo,
} from './sound'

interface PourAnim {
  readonly move: PourMove
  readonly beforeSrc: Flask
  readonly beforeDst: Flask
  readonly nextState: PuzzleState
  readonly side: number
  readonly startTilt: number
  readonly endTilt: number
  readonly targetLipWorld: THREE.Vector3
  soundPlayed: boolean
  elapsed: number
  readonly approachDur: number
  readonly pourDur: number
  readonly returnDur: number
}

export type GameMode = 'campaign' | 'daily'

export interface PotionSortGame {
  readonly stage: Stage3D
  /** The chapter's bench now drawn (#201), by name, for the QA suites. */
  benchName(): string
  mode(): GameMode
  dailyDate(): string
  dailyLabel(): string
  level(): number
  /** How many levels the campaign has, so a check need not know. */
  levelCount(): number
  levelName(): string
  levelDifficulty(): Difficulty
  state(): PuzzleState
  selected(): number | null
  focused(): number | null
  isAnimating(): boolean
  isSolved(): boolean
  isStuck(): boolean
  extraFlasksUsed(): number
  canAddExtraFlask(): boolean
  usedAssist(): boolean
  activeHint(): PourMove | null
  hintNotice(): string | null
  decorativeOffset(): number
  /** The liquid's slosh and bubbles as they stand, for the QA suites. */
  liquidSample(): LiquidSample
  selectOrPour(index: number): boolean
  deselect(): void
  moveFocus(dx: number, dy: number): void
  activateFocused(): boolean
  requestHint(): boolean
  addExtraFlask(): boolean
  undo(): boolean
  restart(): void
  goTo(index: number): void
  nextLevel(): void
  restartCampaign(): void
  enterDaily(dateKey?: string): void
  enterCampaign(): void
  pickAtClientPoint(clientX: number, clientY: number): number | null
  flaskScreenPos(index: number): { x: number; y: number } | null
  flaskBoundsOnScreen(): boolean
  /** The highest point any flask reaches, lifted, in CSS px from the top. */
  flaskTopOnScreen(): number
  onChange(listener: () => void): () => void
  /**
   * Resolves once the first frame is on the screen, with any level set before
   * it already drawn (#240). The Playables build signals `firstFrameReady`
   * from it.
   */
  firstFrameDrawn(): Promise<void>
  dispose(): void
}

const APPROACH_DUR = 0.22
const RETURN_DUR = 0.20
const SHAKE_DUR = 0.24

function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t))
}

function smoothstep(t: number): number {
  const c = clamp01(t)
  return c * c * (3 - 2 * c)
}

/**
 * Computes `bodyGroup.position` so the tilted flask's pouring lip stays pinned
 * at `targetLipWorld`, pivoting around the rim instead of overshooting past
 * the destination mouth.
 */
function lipPivotBodyLocal(
  srcSlot: FlaskSlot,
  targetLipWorld: THREE.Vector3,
  side: number,
  tiltAngle: number,
): THREE.Vector3 {
  const lipLocalX = -side * FLASK_RIM_RADIUS
  const theta = side * tiltAngle
  const c = Math.cos(theta)
  const s = Math.sin(theta)
  const rotX = lipLocalX * c - FLASK_HEIGHT * s
  const rotY = lipLocalX * s + FLASK_HEIGHT * c
  return new THREE.Vector3(
    targetLipWorld.x - srcSlot.x - rotX,
    targetLipWorld.y - srcSlot.y - rotY,
    targetLipWorld.z - srcSlot.z,
  )
}

export function createGame(parent: HTMLElement): PotionSortGame {
  let ready = false
  const stage = createStage3D({
    parent,
    background: WORKBENCH_BG_COLOR,
    onResize: () => {
      if (ready) reframe()
    },
  })
  stage.renderer.shadowMap.enabled = true
  stage.renderer.shadowMap.type = THREE.PCFSoftShadowMap

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 250)

  // Every Three.js light on the standalone stage takes its intensity from
  // `lambertIntensity(...)` so `shared/stage3d_test.ts` stays enforced (#133).
  scene.add(new THREE.AmbientLight(0xdce6f5, lambertIntensity(0.65)))
  const keyLight = new THREE.DirectionalLight(0xfff5e4, lambertIntensity(0.95))
  keyLight.position.set(5, 9, 8)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.set(1024, 1024)
  keyLight.shadow.camera.left = -9
  keyLight.shadow.camera.right = 9
  keyLight.shadow.camera.top = 8
  keyLight.shadow.camera.bottom = -8
  keyLight.shadow.camera.near = 1
  keyLight.shadow.camera.far = 28
  keyLight.shadow.bias = -0.0008
  scene.add(keyLight)
  const fillLight = new THREE.DirectionalLight(0x7aa8e8, lambertIntensity(0.35))
  fillLight.position.set(-6, 4, -5)
  scene.add(fillLight)

  const scenery = createPotionScenery(scene, stage.renderer)
  const assets = createFlaskAssets()
  const rackGroup = new THREE.Group()
  scene.add(rackGroup)

  const pourFx = createPourEffects(assets)
  scene.add(pourFx.group)

  const liquid = createLiquidMotion()
  scene.add(liquid.mesh)

  let currentMode: GameMode = 'campaign'
  let levelIdx = 0
  let scenerySig = ''
  let puzzleState = createPuzzle(LEVELS[0].flasks)
  let savedCampaignState: PuzzleState | null = null
  let savedDailyState: PuzzleState | null = null
  let savedCampaignAssist = false
  let savedDailyAssist = false
  let usedAssistFlag = false
  let activeDaily: DailyPuzzle | null = null
  let selectedIdx: number | null = null
  let focusedIdx: number | null = null
  let hintMove: PourMove | null = null
  let noticeText: string | null = null
  let slots: FlaskSlot[] = []
  let rigs: FlaskRig[] = []
  // What each flask shows this frame, which a pour runs ahead of or behind
  // the puzzle: its contents, and how full in layers, fractions mid-pour.
  let drawnContents: Flask[] = []
  let drawnLevels: number[] = []
  // Which flasks were standing lifted, so a lift or a set-down rocks the
  // liquid in it once.
  let lifted: boolean[] = []
  let inflowIdx: number | null = null
  let anim: PourAnim | null = null
  // A pour confirmed while another plays starts the moment that one ends, so
  // the next pick never waits on the animation.
  let queued: { readonly from: number; readonly to: number } | null = null
  let shakeIdx: number | null = null
  let shakeTimer = 0
  let clockElapsed = 0
  let currentBob = 0
  let disposed = false
  let markFirstFrame: (() => void) | null = null
  const firstFrame = new Promise<void>((resolve) => {
    markFirstFrame = resolve
  })

  const listeners = new Set<() => void>()
  const raycaster = new THREE.Raycaster()
  const pointerNdc = new THREE.Vector2()

  function emit() {
    for (const fn of listeners) fn()
  }

  /** The board as it will be once the pour on screen lands. Picks are judged
   *  against this, so the next flask can be chosen mid-pour. */
  function boardAhead(): PuzzleState {
    return anim ? anim.nextState : puzzleState
  }

  /** A flask the pour on screen is moving or filling: nothing else may move
   *  it until the pour is done. */
  function inPour(i: number): boolean {
    return anim !== null && (anim.move.from === i || anim.move.to === i)
  }

  function rebuildRigs() {
    for (const rig of rigs) {
      rackGroup.remove(rig.group)
      disposeFlaskRig(rig)
    }
    rigs = []
    for (let i = 0; i < puzzleState.flasks.length; i++) {
      const rig = createFlaskRig(i, assets)
      rackGroup.add(rig.group)
      rigs.push(rig)
    }
    drawnContents = []
    drawnLevels = []
    lifted = rigs.map(() => false)
    liquid.reset(rigs.length)
    reframe()
    syncAllVisuals()
  }

  function reframe() {
    const { width, height } = stage.size()
    if (width <= 0 || height <= 0) return
    const aspect = width / height
    const count = puzzleState.flasks.length
    slots = layoutFlasks(count, aspect)

    for (let i = 0; i < rigs.length && i < slots.length; i++) {
      const slot = slots[i]
      rigs[i].group.position.set(slot.x, slot.y, slot.z)
    }

    const dailyTag = currentMode === 'daily' ? activeDaily?.date ?? '' : ''
    const sig = `${currentMode}:${dailyTag}:${levelIdx}:${slots.length}:${slots[0]?.rowCount ?? 0}:${slots[0]?.y ?? 0}`
    if (sig !== scenerySig) {
      scenerySig = sig
      if (currentMode === 'daily') {
        scenery.rebuild(slots, 7, activeDaily?.date ?? 'daily')
      } else {
        scenery.rebuild(slots, levelIdx, LEVELS[levelIdx].name)
      }
    }

    const dist = fitDistance(count, width, height, clearFor(width, readSafeArea()))
    const target = lookAtTarget(count, aspect)
    const dir = new THREE.Vector3(VIEW_DIR.x, VIEW_DIR.y, VIEW_DIR.z).normalize()
    camera.position.set(
      target.x + dir.x * dist,
      target.y + dir.y * dist,
      target.z + dir.z * dist,
    )
    camera.lookAt(target.x, target.y, target.z)
    camera.updateMatrixWorld()
  }

  /** Draws one flask's liquid, and notes what it shows for `liquid`. */
  function drawFlask(
    i: number,
    flask: Flask,
    options: {
      readonly complete: boolean
      readonly topFillScale?: number
      readonly visibleCount?: number
    },
  ) {
    const rig = rigs[i]
    if (!rig) return
    syncFlaskRig(rig, flask, assets, options)
    const count = Math.min(options.visibleCount ?? flask.length, flask.length)
    drawnContents[i] = flask
    drawnLevels[i] = count <= 0 ? 0 : count - 1 + Math.min(1, options.topFillScale ?? 1)
  }

  function syncAllVisuals() {
    const cap = puzzleState.capacity
    for (let i = 0; i < rigs.length; i++) {
      const rig = rigs[i]
      const flask = puzzleState.flasks[i]
      drawFlask(i, flask, {
        complete: isFlaskComplete(flask, cap),
      })
      rig.selectRing.visible = selectedIdx === i
      rig.focusRing.visible = focusedIdx === i
      rig.hintFromRing.visible = hintMove !== null && hintMove.from === i
      rig.hintToRing.visible = hintMove !== null && hintMove.to === i
      if (!inPour(i)) {
        const up = selectedIdx === i
        rig.bodyGroup.position.set(0, up ? 0.32 : 0, 0)
        rig.bodyGroup.rotation.set(0, 0, 0)
        // A lift is a jump straight up, which tilts nothing: the liquid is
        // set rocking instead, as a flask picked up does.
        if (lifted[i] !== up) liquid.kick(i, 1)
        lifted[i] = up
      }
    }
  }

  ready = true
  stage.track(camera)
  rebuildRigs()

  function startPour(from: number, to: number): boolean {
    const res = applyPour(puzzleState, from, to)
    if (!res) return false

    selectedIdx = null
    hintMove = null
    noticeText = null
    shakeIdx = null
    shakeTimer = 0

    if (prefersReducedMotion()) {
      playPour(res.state.flasks[to].length, res.move.count)
      puzzleState = res.state
      pourFx.reset()
      syncAllVisuals()
      if (isSolved(puzzleState)) {
        playClear()
        scenery.burstWin(0, 1.5, 0)
      } else if (isFlaskComplete(puzzleState.flasks[to], puzzleState.capacity)) {
        playCork()
        const slot = slots[to]
        if (slot) {
          scenery.burstCork(
            slot.x,
            slot.y,
            slot.z,
            POTION_PALETTE[res.move.color].hex,
          )
        }
      }
      emit()
      return true
    }

    const srcSlot = slots[from]
    const dstSlot = slots[to]
    const side = srcSlot.x >= dstSlot.x ? 1 : -1
    const startTilt = 0.72 + (FLASK_CAPACITY - puzzleState.flasks[from].length) * 0.13
    const endTilt = Math.min(
      1.58,
      startTilt + 0.16 + res.move.count * 0.14,
    )
    const targetLipWorld = new THREE.Vector3(
      dstSlot.x + side * 0.24,
      dstSlot.y + FLASK_HEIGHT + 0.42,
      dstSlot.z,
    )

    anim = {
      move: res.move,
      beforeSrc: puzzleState.flasks[from],
      beforeDst: puzzleState.flasks[to],
      nextState: res.state,
      side,
      startTilt,
      endTilt,
      targetLipWorld,
      soundPlayed: false,
      elapsed: 0,
      approachDur: APPROACH_DUR,
      pourDur: 0.34 + 0.09 * res.move.count,
      returnDur: RETURN_DUR,
    }
    syncAllVisuals()
    emit()
    return true
  }

  function triggerShake(index: number) {
    playInvalid()
    if (prefersReducedMotion() || inPour(index)) return
    shakeIdx = index
    shakeTimer = SHAKE_DUR
    liquid.kick(index, 0.8)
  }

  function update(dt: number) {
    clockElapsed += dt
    const reduced = prefersReducedMotion()
    scenery.update(dt)
    inflowIdx = null

    if (anim !== null) {
      anim.elapsed += dt
      const {
        move,
        beforeSrc,
        beforeDst,
        nextState,
        side,
        startTilt,
        endTilt,
        targetLipWorld,
      } = anim
      const srcRig = rigs[move.from]
      const dstRig = rigs[move.to]
      const srcSlot = slots[move.from]
      const dstSlot = slots[move.to]
      const tApproach = anim.approachDur
      const tPourEnd = tApproach + anim.pourDur
      const tTotal = tPourEnd + anim.returnDur

      if (anim.elapsed < tApproach) {
        const u = smoothstep(anim.elapsed / tApproach)
        const curTilt = startTilt * 0.45 * u
        const endPos = lipPivotBodyLocal(srcSlot, targetLipWorld, side, curTilt)
        const arcLift = Math.sin(u * Math.PI) * 0.55
        srcRig.bodyGroup.position.set(
          endPos.x * u,
          0.32 + (endPos.y - 0.32) * u + arcLift,
          endPos.z * u,
        )
        srcRig.bodyGroup.rotation.z = side * curTilt
        pourFx.tickIdle(dt)
      } else if (anim.elapsed < tPourEnd) {
        const p = clamp01((anim.elapsed - tApproach) / anim.pourDur)
        let curTilt: number
        if (p < 0.12) {
          curTilt = startTilt * (0.45 + 0.55 * smoothstep(p / 0.12))
        } else if (p < 0.92) {
          curTilt =
            startTilt + (endTilt - startTilt) * smoothstep((p - 0.12) / 0.8)
        } else {
          curTilt =
            endTilt - (endTilt - startTilt) * 0.15 * smoothstep((p - 0.92) / 0.08)
        }

        const bodyPos = lipPivotBodyLocal(
          srcSlot,
          targetLipWorld,
          side,
          curTilt,
        )
        srcRig.bodyGroup.position.copy(bodyPos)
        srcRig.bodyGroup.rotation.z = side * curTilt

        const srcFlow = smoothstep((p - 0.08) / 0.8)
        const srcTotal = beforeSrc.length - srcFlow * move.count
        const srcVisible =
          srcTotal <= 1e-4 ? 0 : Math.max(0, Math.ceil(srcTotal - 1e-4))
        const srcTopScale = srcVisible === 0 ? 0 : srcTotal - (srcVisible - 1)
        drawFlask(move.from, beforeSrc, {
          complete: false,
          visibleCount: srcVisible,
          topFillScale: srcTopScale,
        })

        const afterDst = nextState.flasks[move.to]
        const dstFlow = smoothstep((p - 0.16) / 0.8)
        const dstTotal = beforeDst.length + dstFlow * move.count
        const dstVisible =
          dstTotal <= 1e-4 ? 0 : Math.ceil(dstTotal - 1e-4)
        const dstTopScale = dstVisible === 0 ? 0 : dstTotal - (dstVisible - 1)
        drawFlask(move.to, afterDst, {
          complete: false,
          visibleCount: dstVisible,
          topFillScale: dstTopScale,
        })
        if (dstFlow > 0 && dstFlow < 1) inflowIdx = move.to
        if (dstFlow > 0 && dstFlow < 1 && dstRig.meniscusMesh.visible) {
          const ripple = Math.sin(clockElapsed * 24) * 0.04
          dstRig.meniscusMesh.scale.set(1 + ripple, 1 + ripple, 1)
        }

        const lipWorld = new THREE.Vector3(
          -side * FLASK_RIM_RADIUS,
          FLASK_HEIGHT,
          0,
        )
        srcRig.bodyGroup.localToWorld(lipWorld)
        const dstSurface = new THREE.Vector3(
          dstSlot.x,
          dstSlot.y + LIQUID_BASE_Y + dstTotal * LAYER_HEIGHT,
          dstSlot.z,
        )
        const headT = clamp01((p - 0.08) / 0.1)
        const tailT = clamp01((p - 0.88) / 0.12)
        const flowScale =
          p < 0.12
            ? smoothstep(p / 0.12)
            : tailT > 0
              ? Math.max(0.25, 1 - tailT * 0.75)
              : 1
        if (headT >= 0.85 && !anim.soundPlayed) {
          anim.soundPlayed = true
          playPour(nextState.flasks[move.to].length, move.count)
        }
        if (srcSlot) {
          pourFx.updateStream({
            from: lipWorld,
            to: dstSurface,
            color: move.color,
            headT,
            tailT,
            flowScale,
            time: clockElapsed,
            dt,
          })
        }
      } else if (anim.elapsed < tTotal) {
        pourFx.tickIdle(dt)
        const u = smoothstep((anim.elapsed - tPourEnd) / anim.returnDur)
        const returnTilt = endTilt - (endTilt - startTilt) * 0.15
        const startPos = lipPivotBodyLocal(
          srcSlot,
          targetLipWorld,
          side,
          returnTilt,
        )
        srcRig.bodyGroup.position.set(
          startPos.x * (1 - u),
          startPos.y * (1 - u) + Math.sin(u * Math.PI) * 0.25,
          startPos.z * (1 - u),
        )
        srcRig.bodyGroup.rotation.z = side * returnTilt * (1 - u)
        drawFlask(move.from, nextState.flasks[move.from], {
          complete: isFlaskComplete(nextState.flasks[move.from], nextState.capacity),
        })
        drawFlask(move.to, nextState.flasks[move.to], {
          complete: isFlaskComplete(nextState.flasks[move.to], nextState.capacity),
        })
      } else {
        pourFx.tickIdle(dt)
        puzzleState = nextState
        anim = null
        syncAllVisuals()
        if (isSolved(puzzleState)) {
          playClear()
          scenery.burstWin(0, 1.5, 0)
        } else if (
          isFlaskComplete(
            puzzleState.flasks[move.to],
            puzzleState.capacity,
          )
        ) {
          playCork()
          const slot = slots[move.to]
          if (slot) {
            scenery.burstCork(
              slot.x,
              slot.y,
              slot.z,
              POTION_PALETTE[move.color].hex,
            )
          }
        }
        emit()
        const next = queued
        queued = null
        if (next) startPour(next.from, next.to)
      }
    } else if (reduced) {
      pourFx.reset()
    } else {
      pourFx.tickIdle(dt)
    }

    // The rest runs during a pour too, for every flask the pour is not moving:
    // a flask picked mid-pour lifts and bobs at once.
    if (selectedIdx !== null && rigs[selectedIdx] && !inPour(selectedIdx)) {
      currentBob = reduced ? 0 : Math.sin(clockElapsed * 3.5) * 0.05
      rigs[selectedIdx].bodyGroup.position.y = 0.32 + currentBob
    } else {
      currentBob = 0
    }

    if (shakeIdx !== null && rigs[shakeIdx]) {
      shakeTimer = Math.max(0, shakeTimer - dt)
      if (shakeTimer === 0 || reduced || inPour(shakeIdx)) {
        if (!inPour(shakeIdx)) rigs[shakeIdx].bodyGroup.position.x = 0
        shakeIdx = null
      } else {
        const decay = shakeTimer / SHAKE_DUR
        rigs[shakeIdx].bodyGroup.position.x =
          Math.sin(shakeTimer * 52) * 0.1 * decay
      }
    }

    if (hintMove !== null) {
      const hintScale = reduced
        ? 1.22
        : 1.22 + Math.sin(clockElapsed * 4.5) * 0.08
      const fromRig = rigs[hintMove.from]
      const toRig = rigs[hintMove.to]
      if (fromRig) fromRig.hintFromRing.scale.setScalar(hintScale)
      if (toRig) toRig.hintToRing.scale.setScalar(hintScale)
    }

    // Last, once every flask has been moved for this frame.
    liquid.update(dt, rigs, {
      contents: drawnContents,
      levels: drawnLevels,
      inflow: inflowIdx,
      reduced,
    })
  }

  // The stage's one frame chain (#234, #240). It stops while YouTube has the
  // Playable paused, so the pours, slosh and bubbles stop with it, and its
  // first frame after a resume is given no time to catch up on.
  const stopLoop = stage.loop((dt) => {
    if (disposed) return
    update(dt)
    // Every shader is started here, before the first frame asks for one. Drawing
    // compiles them one at a time and waits for each; started together, the
    // driver works on them side by side. It is at the first frame and not when
    // the game is made, because opening a saved level builds its flasks again
    // in between, and a program nothing is using any more is thrown away.
    if (markFirstFrame) stage.renderer.compile(scene, camera)
    stage.render(scene, camera)
    if (markFirstFrame) {
      const mark = markFirstFrame
      markFirstFrame = null
      mark()
    }
  })

  function selectOrPour(index: number): boolean {
    // One pour may wait behind the one on screen; a third waits for neither.
    if (queued !== null) return false
    const board = boardAhead()
    if (index < 0 || index >= board.flasks.length) return false
    if (anim !== null && isSolved(board)) return false

    if (selectedIdx === null) {
      if (board.flasks[index].length === 0) {
        triggerShake(index)
        return false
      }
      selectedIdx = index
      focusedIdx = index
      playSelect()
      syncAllVisuals()
      emit()
      return true
    }

    if (selectedIdx === index) {
      selectedIdx = null
      syncAllVisuals()
      emit()
      return true
    }

    if (canPour(board, selectedIdx, index)) {
      if (anim === null) return startPour(selectedIdx, index)
      // The source stays lifted and ringed until its turn comes.
      queued = { from: selectedIdx, to: index }
      emit()
      return true
    }

    triggerShake(index)
    selectedIdx = null
    syncAllVisuals()
    emit()
    return false
  }

  function moveFocus(dx: number, dy: number): void {
    const count = puzzleState.flasks.length
    if (count === 0 || slots.length === 0) return

    if (focusedIdx === null) {
      focusedIdx = 0
      syncAllVisuals()
      emit()
      return
    }

    const cur = slots[focusedIdx]
    if (!cur) {
      focusedIdx = 0
      syncAllVisuals()
      emit()
      return
    }

    if (dy !== 0) {
      const otherRow = slots.filter((s) => s.row !== cur.row)
      if (otherRow.length > 0) {
        let best = otherRow[0]
        let bestDist = Math.abs(best.x - cur.x)
        for (const s of otherRow) {
          const d = Math.abs(s.x - cur.x)
          if (d < bestDist) {
            best = s
            bestDist = d
          }
        }
        focusedIdx = best.index
        syncAllVisuals()
        emit()
        return
      }
    }

    if (dx !== 0) {
      focusedIdx = (focusedIdx + dx + count) % count
      syncAllVisuals()
      emit()
    }
  }

  function clearMotionState(): void {
    anim = null
    queued = null
    pourFx.reset()
    shakeIdx = null
    shakeTimer = 0
    selectedIdx = null
    focusedIdx = null
    hintMove = null
    noticeText = null
    scenerySig = ''
    scenery.clearBursts()
  }

  function goTo(index: number): void {
    const clamped = Math.max(0, Math.min(LEVELS.length - 1, index))
    clearMotionState()
    // Level Select can jump here from the Daily Puzzle (#200); keep its board
    // for the way back, as switching modes does.
    if (currentMode === 'daily') {
      savedDailyState = puzzleState
      savedDailyAssist = usedAssistFlag
    }
    currentMode = 'campaign'
    savedCampaignState = null
    savedCampaignAssist = false
    usedAssistFlag = false
    levelIdx = clamped
    puzzleState = createPuzzle(LEVELS[clamped].flasks)
    rebuildRigs()
    emit()
  }

  function enterDaily(dateKey?: string): void {
    const targetDate = dateKey ?? localDateKey()
    if (currentMode === 'daily' && activeDaily?.date === targetDate) return
    clearMotionState()
    if (currentMode === 'campaign') {
      savedCampaignState = puzzleState
      savedCampaignAssist = usedAssistFlag
    }
    if (activeDaily?.date === targetDate && savedDailyState) {
      puzzleState = savedDailyState
      usedAssistFlag = savedDailyAssist
    } else {
      activeDaily = generateDailyPuzzle(targetDate)
      puzzleState = createPuzzle(activeDaily.flasks)
      savedDailyState = null
      savedDailyAssist = false
      usedAssistFlag = false
    }
    currentMode = 'daily'
    rebuildRigs()
    emit()
  }

  function enterCampaign(): void {
    if (currentMode === 'campaign') return
    clearMotionState()
    savedDailyState = puzzleState
    savedDailyAssist = usedAssistFlag
    currentMode = 'campaign'
    puzzleState =
      savedCampaignState ?? createPuzzle(LEVELS[levelIdx].flasks)
    usedAssistFlag = savedCampaignState ? savedCampaignAssist : false
    savedCampaignState = null
    savedCampaignAssist = false
    rebuildRigs()
    emit()
  }

  return {
    stage,
    benchName: () => scenery.benchName(),
    mode: () => currentMode,
    dailyDate: () => activeDaily?.date ?? localDateKey(),
    dailyLabel: () => activeDaily?.label ?? '',
    level: () => levelIdx,
    levelCount: () => LEVELS.length,
    levelName: () => LEVELS[levelIdx].name,
    levelDifficulty: () => LEVELS[levelIdx].difficulty,
    state: () => puzzleState,
    selected: () => selectedIdx,
    focused: () => focusedIdx,
    isAnimating: () => anim !== null,
    isSolved: () => isSolved(puzzleState),
    isStuck: () => isStuck(puzzleState),
    extraFlasksUsed: () => puzzleState.extraFlasksUsed,
    canAddExtraFlask: () => canAddExtraFlaskPuzzle(puzzleState),
    usedAssist: () => usedAssistFlag,
    activeHint: () => hintMove,
    hintNotice: () => noticeText,
    decorativeOffset: () => currentBob,
    liquidSample: () => liquid.sample(),
    selectOrPour,
    deselect() {
      if (queued !== null || selectedIdx === null) return
      selectedIdx = null
      syncAllVisuals()
      emit()
    },
    moveFocus,
    activateFocused() {
      if (focusedIdx === null) {
        focusedIdx = 0
      }
      return selectOrPour(focusedIdx)
    },
    requestHint() {
      if (anim !== null || isSolved(puzzleState)) return false
      const res = getHint(puzzleState)
      if (res.kind === 'solved') {
        hintMove = null
        noticeText = null
        syncAllVisuals()
        emit()
        return false
      }
      usedAssistFlag = true
      if (res.kind === 'move') {
        hintMove = res.move
        noticeText = null
        playHint()
        syncAllVisuals()
        emit()
        return true
      }
      hintMove = null
      noticeText =
        res.undoSteps > 0
          ? `Dead end — undo ${res.undoSteps} move${res.undoSteps === 1 ? '' : 's'} or add a flask.`
          : 'No winning path left — try + Flask or Restart.'
      playInvalid()
      syncAllVisuals()
      emit()
      return false
    },
    addExtraFlask() {
      if (anim !== null) return false
      const next = addExtraFlaskPuzzle(puzzleState)
      if (!next) return false
      puzzleState = next
      usedAssistFlag = true
      hintMove = null
      noticeText = null
      selectedIdx = null
      playAddFlask()
      rebuildRigs()
      emit()
      return true
    },
    undo() {
      if (anim !== null || puzzleState.history.length === 0) return false
      puzzleState = undoPuzzle(puzzleState)
      selectedIdx = null
      hintMove = null
      noticeText = null
      playUndo()
      syncAllVisuals()
      emit()
      return true
    },
    restart() {
      anim = null
      queued = null
      pourFx.reset()
      shakeIdx = null
      shakeTimer = 0
      selectedIdx = null
      hintMove = null
      noticeText = null
      usedAssistFlag = false
      scenery.clearBursts()
      puzzleState = restartPuzzle(puzzleState)
      if (rigs.length !== puzzleState.flasks.length) {
        rebuildRigs()
      } else {
        syncAllVisuals()
      }
      emit()
    },
    goTo,
    nextLevel() {
      if (levelIdx + 1 < LEVELS.length) {
        goTo(levelIdx + 1)
      }
    },
    restartCampaign() {
      goTo(0)
    },
    enterDaily,
    enterCampaign,
    pickAtClientPoint(clientX: number, clientY: number): number | null {
      const rect = stage.renderer.domElement.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return null
      scene.updateMatrixWorld()
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointerNdc, camera)
      // The glass under the finger first, nearest wins; only a tap that
      // touches no glass falls back to the wider outlines. Taking the nearest
      // wide outline alone let a front flask take taps on the back flask
      // showing beside it, on every two-row board (#199).
      const glassHits = raycaster.intersectObjects(
        rigs.map((r) => r.glassHitMesh),
        false,
      )
      const hits =
        glassHits.length > 0
          ? glassHits
          : raycaster.intersectObjects(
              rigs.map((r) => r.hitMesh),
              false,
            )
      if (hits.length === 0) return null
      const idx = hits[0].object.userData.flaskIndex
      return typeof idx === 'number' ? idx : null
    },
    flaskScreenPos(index: number): { x: number; y: number } | null {
      const slot = slots[index]
      if (!slot) return null
      const { width, height } = stage.size()
      const p = new THREE.Vector3(
        slot.x,
        slot.y + FLASK_HEIGHT * 0.5,
        slot.z,
      ).project(camera)
      return {
        x: ((p.x + 1) / 2) * width,
        y: ((1 - p.y) / 2) * height,
      }
    },
    flaskTopOnScreen(): number {
      camera.updateMatrixWorld()
      const { height } = stage.size()
      const v = new THREE.Vector3()
      let top = Infinity
      for (const slot of slots) {
        for (const dx of [-FLASK_RIM_RADIUS, FLASK_RIM_RADIUS]) {
          for (const dz of [-FLASK_RIM_RADIUS, FLASK_RIM_RADIUS]) {
            v.set(slot.x + dx, slot.y + FLASK_HEIGHT + FLASK_LIFT, slot.z + dz)
            v.project(camera)
            top = Math.min(top, ((1 - v.y) / 2) * height)
          }
        }
      }
      return top
    },
    flaskBoundsOnScreen(): boolean {
      camera.updateMatrixWorld()
      const v = new THREE.Vector3()
      for (const slot of slots) {
        for (const dx of [-FLASK_RIM_RADIUS, FLASK_RIM_RADIUS]) {
          for (const dy of [0, FLASK_HEIGHT + FLASK_LIFT]) {
            for (const dz of [-FLASK_RIM_RADIUS, FLASK_RIM_RADIUS]) {
              v.set(slot.x + dx, slot.y + dy, slot.z + dz).project(camera)
              if (
                v.x < -1 ||
                v.x > 1 ||
                v.y < -1 ||
                v.y > 1 ||
                v.z < -1 ||
                v.z > 1
              ) {
                return false
              }
            }
          }
        }
      }
      return true
    },
    onChange(listener: () => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    firstFrameDrawn() {
      return firstFrame
    },
    dispose() {
      disposed = true
      stopLoop()
      pourFx.dispose()
      liquid.dispose()
      for (const rig of rigs) disposeFlaskRig(rig)
      scenery.dispose()
      assets.dispose()
      stage.dispose()
    },
  }
}
