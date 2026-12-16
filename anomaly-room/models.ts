// What the Anomaly Room's objects look like (#147), including every bespoke
// detail anomaly variant and the south-wall exit door.
//
// **Every model — home AND every detail variant — fits inside its candidate's
// box.** The round picker in `rounds.ts` decides what is out of view from the
// box in `room.ts`, and projects that box's shadow; `anomaly_test.ts` builds
// every candidate and every detail variant to verify zero overhang.
import * as THREE from 'three'
import { DOOR_ID, EXIT_DOOR, type Candidate, type Pose } from './room'

/** Which of a candidate's two copies a mesh belongs to. */
export type Role = 'main' | 'twin'

interface Parts {
  add(
    geometry: THREE.BufferGeometry,
    colour: number | THREE.Color,
    at?: [number, number, number],
    options?: PartOptions,
  ): THREE.Mesh
  group(): THREE.Group
}

interface PartOptions {
  rotation?: [number, number, number]
  emissive?: number
  flat?: boolean
  doubleSide?: boolean
  parent?: THREE.Object3D
}

/** A colour moved toward black (`k` < 1) or toward its own brighter self. */
const shade = (colour: number, k: number) => new THREE.Color(colour).multiplyScalar(k)

const boxGeo = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)

// ------------------------------------------------------------------ builders
//
// Each builds its object centred on the origin, inside a box of `size`. The
// world position, yaw and any scale a round applies all go on the outer group.

function crate(p: Parts, size: THREE.Vector3, colour: number, variant: string | null) {
  const t = 0.07 // the frame's beam width
  const { x: w, y: h, z: d } = size
  const frame = shade(colour, 0.72)

  if (variant === 'open') {
    // Hollow crate with the top panel missing and a crimson canister inside.
    const wall = 0.04
    const inner = shade(colour, 0.85)
    const dark = 0x26201a
    p.add(boxGeo(w - 0.06, wall, d - 0.06), dark, [0, -h / 2 + 0.03 + wall / 2, 0])
    for (const s of [-1, 1]) {
      p.add(boxGeo(w - 0.06, h - 0.06, wall), inner, [0, 0, s * (d / 2 - 0.03 - wall / 2)])
      p.add(boxGeo(wall, h - 0.06, d - 0.06), inner, [s * (w / 2 - 0.03 - wall / 2), 0, 0])
    }
    // Red canister resting on the hollow floor inside the crate.
    const canH = Math.min(0.42, h * 0.52)
    p.add(new THREE.CylinderGeometry(0.14, 0.14, canH, 16), 0x9c3a32, [0.05, -h / 2 + 0.07 + canH / 2, -0.04])
    p.add(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 12), 0xc4a158, [0.05, -h / 2 + 0.07 + canH + 0.025, -0.04])
  } else {
    const bodyColour = variant === 'braces' ? shade(colour, 0.84) : colour
    p.add(boxGeo(w - 0.06, h - 0.06, d - 0.06), bodyColour)
  }

  // The twelve frame edges.
  for (const sy of [-1, 1]) {
    for (const sz of [-1, 1]) p.add(boxGeo(w, t, t), frame, [0, (sy * (h - t)) / 2, (sz * (d - t)) / 2])
    for (const sx of [-1, 1]) p.add(boxGeo(t, t, d), frame, [(sx * (w - t)) / 2, (sy * (h - t)) / 2, 0])
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) p.add(boxGeo(t, h, t), frame, [(sx * (w - t)) / 2, 0, (sz * (d - t)) / 2])
  }

  // Diagonal braces across each side. `braces` reverses their slope direction.
  const flip = variant === 'braces' ? -1 : 1
  const brace = (across: number, onFace: number, face: 'x' | 'z', sign: number) => {
    const iw = across - 2 * t
    const ih = h - 2 * t
    const len = Math.hypot(iw, ih)
    const angle = Math.atan2(ih, iw) * flip
    const depth = 0.025
    const offset = sign * (onFace / 2 - depth / 2)
    if (face === 'z') {
      p.add(boxGeo(len, t * 0.8, depth), frame, [0, 0, offset], { rotation: [0, 0, angle * sign] })
    } else {
      p.add(boxGeo(depth, t * 0.8, len), frame, [offset, 0, 0], { rotation: [-angle * sign, 0, 0] })
    }
  }
  for (const s of [-1, 1]) {
    brace(w, d, 'z', s)
    brace(d, w, 'x', s)
  }

  if (variant === 'banded') {
    // Pale steel/chalk bands wrapped around the tall crate's midsection.
    for (const by of [-h * 0.16, h * 0.16]) {
      p.add(boxGeo(w - 0.004, 0.14, d - 0.004), 0xc7bea6, [0, by, 0])
    }
  }
}

function table(p: Parts, size: THREE.Vector3, colour: number, variant: string | null) {
  const { x: w, y: h, z: d } = size
  // Table sits at 0.76 m tall inside the 0.98 m box; the upper 0.22 m holds tabletop props.
  const tableH = 0.76
  const floorY = -h / 2
  const surfaceY = floorY + tableH
  const top = 0.06
  p.add(boxGeo(w, top, d), shade(colour, 1.15), [0, surfaceY - top / 2, 0])
  const leg = 0.08
  const legH = tableH - top
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      p.add(boxGeo(leg, legH, leg), colour, [
        sx * (w / 2 - 0.08),
        floorY + legH / 2,
        sz * (d / 2 - 0.08),
      ])
    }
  }
  const apron = 0.09
  const ay = surfaceY - top - apron / 2
  for (const s of [-1, 1]) {
    p.add(boxGeo(w - 0.2, apron, 0.03), shade(colour, 0.85), [0, ay, s * (d / 2 - 0.08)])
    p.add(boxGeo(0.03, apron, d - 0.2), shade(colour, 0.85), [s * (w / 2 - 0.08), ay, 0])
  }

  // Tabletop props: hardcover book, ceramic mug, brass candlestick.
  const swapped = variant === 'props-swapped'
  const tipped = variant === 'mug-tipped'

  // Book
  const bookX = swapped ? 0.44 : -0.48
  const bookColor = swapped ? 0x3b5c80 : 0x7d342e
  p.add(boxGeo(0.24, 0.044, 0.3), bookColor, [bookX, surfaceY + 0.022, 0.08], {
    rotation: [0, swapped ? -0.14 : 0.12, 0],
  })
  p.add(boxGeo(0.225, 0.032, 0.28), 0xd8ccb4, [bookX, surfaceY + 0.022, 0.08], {
    rotation: [0, swapped ? -0.14 : 0.12, 0],
  })

  // Mug
  const mugX = swapped ? -0.46 : 0.4
  const mugColor = swapped ? 0x8a4838 : 0xd8d0bc
  if (tipped) {
    // Tipped over on its side beside a dark coffee puddle.
    p.add(new THREE.CylinderGeometry(0.045, 0.045, 0.11, 16), mugColor, [mugX, surfaceY + 0.045, 0.16], {
      rotation: [0, 0.35, Math.PI / 2],
    })
    p.add(new THREE.CylinderGeometry(0.17, 0.17, 0.006, 20), 0x26170e, [mugX - 0.2, surfaceY + 0.003, 0.19])
  } else {
    p.add(new THREE.CylinderGeometry(0.045, 0.042, 0.11, 16), mugColor, [mugX, surfaceY + 0.055, 0.16])
    p.add(new THREE.CylinderGeometry(0.038, 0.038, 0.006, 16), 0x2d1e15, [mugX, surfaceY + 0.108, 0.16])
    p.add(boxGeo(0.035, 0.06, 0.016), mugColor, [mugX + 0.05, surfaceY + 0.058, 0.16])
  }

  // Brass candlestick on the back-right corner.
  p.add(new THREE.CylinderGeometry(0.065, 0.07, 0.016, 16), 0xb09152, [0.54, surfaceY + 0.008, -0.24])
  p.add(new THREE.CylinderGeometry(0.022, 0.024, 0.145, 12), 0xe3dac6, [0.54, surfaceY + 0.016 + 0.0725, -0.24])
}

function chair(p: Parts, size: THREE.Vector3, colour: number, variant: string | null) {
  const { x: w, y: h, z: d } = size
  const seatY = 0 // seat height is half the chair's: 0.45 of 0.9
  const seat = 0.05
  const leg = 0.045
  const inset = leg / 2 + 0.01
  p.add(boxGeo(w, seat, d), shade(colour, 1.1), [0, seatY, 0])
  const below = h / 2 + seatY - seat / 2
  for (const sx of [-1, 1]) {
    p.add(boxGeo(leg, below, leg), colour, [sx * (w / 2 - inset), -h / 2 + below / 2, d / 2 - inset])
    p.add(boxGeo(leg, h, leg), colour, [sx * (w / 2 - inset), 0, -d / 2 + inset])
  }
  if (variant !== 'rail-missing') {
    p.add(boxGeo(w - 0.02, 0.14, 0.035), shade(colour, 1.1), [0, h / 2 - 0.09, -d / 2 + inset])
  }
  p.add(boxGeo(w - 0.02, 0.05, 0.03), colour, [0, seatY + 0.17, -d / 2 + inset])
  p.add(boxGeo(w - 0.06, 0.03, 0.03), shade(colour, 0.8), [0, -h / 2 + 0.14, 0])

  if (variant === 'cushion') {
    p.add(boxGeo(w - 0.06, 0.065, d - 0.08), 0x8f3532, [0, seatY + seat / 2 + 0.0325, 0.015])
  }
}

function lamp(p: Parts, size: THREE.Vector3, colour: number, variant: string | null) {
  const { y: h } = size
  // Keep lamp silhouette 0.26 m wide inside the 0.36 m box so tilted-shade stays within bounds.
  const r = 0.13
  p.add(new THREE.CylinderGeometry(r * 0.9, r, 0.04, 20), shade(colour, 0.7), [0, -h / 2 + 0.02, 0])
  const shadeH = 0.34
  const poleH = h - 0.04 - shadeH * 0.6
  p.add(new THREE.CylinderGeometry(0.017, 0.017, poleH, 8), shade(colour, 0.6), [0, -h / 2 + 0.04 + poleH / 2, 0])

  const off = variant === 'off'
  const red = variant === 'red-glow'
  const tilted = variant === 'tilted-shade'

  const shadeCol = off ? 0x565c64 : red ? 0xc4483a : 0xd9c49a
  const shadeEm = off ? 0x000000 : red ? 0x701a12 : 0x4a3518
  const bulbCol = off ? 0x5c6066 : red ? 0xff6644 : 0xffe2a8
  const bulbEm = off ? 0x000000 : red ? 0xb82212 : 0x8a6a30

  const shadeY = tilted ? h / 2 - shadeH / 2 - 0.03 : h / 2 - shadeH / 2
  p.add(new THREE.CylinderGeometry(r * 0.6, r, shadeH, 20, 1, true), shadeCol, [0, shadeY, 0], {
    emissive: shadeEm,
    doubleSide: true,
    rotation: tilted ? [0, 0, 0.3] : undefined,
  })
  p.add(new THREE.SphereGeometry(0.04, 10, 8), bulbCol, [0, h / 2 - shadeH * 0.55, 0], {
    emissive: bulbEm,
  })
}

/** Muted spines, in the room's narrow value range. */
const BOOKS = [0x6e3b34, 0x3c4a5e, 0x7a6a3a, 0x3f5a46, 0x5a4660, 0x7b5a3a, 0x4a5a62]

function shelf(p: Parts, size: THREE.Vector3, colour: number, variant: string | null) {
  // Mounted on the west wall: `x` runs into the room, `-x` is the wall.
  const { x: depth, y: h, z: length } = size
  const board = 0.045
  p.add(boxGeo(depth, board, length), colour, [0, -h / 2 + board / 2, 0])
  const room = h - board
  const flipped = variant === 'books-flipped'
  let z = -length / 2 + 0.06
  const widths = [0.05, 0.07, 0.045, 0.06, 0.055, 0.075, 0.05, 0.065, 0.045, 0.06]
  widths.forEach((bw, i) => {
    const bh = room * (0.72 + ((i * 37) % 28) / 100)
    const bd = depth * 0.62
    const spine = flipped && i % 2 === 0 ? 0xd9d2c0 : BOOKS[i % BOOKS.length]
    p.add(boxGeo(bd, bh, bw), spine, [-depth / 2 + bd / 2 + 0.03, -h / 2 + board + bh / 2, z + bw / 2])
    z += bw + 0.006
  })
  // Leaning book at the end of the row.
  p.add(
    boxGeo(depth * 0.6, room * 0.85, 0.05),
    flipped ? 0xd9d2c0 : BOOKS[3],
    [-depth / 2 + depth * 0.33, -h / 2 + board + room * 0.42, z + (flipped ? 0.08 : 0.05)],
    { rotation: [flipped ? 0.35 : -0.35, 0, 0] },
  )

  if (variant === 'jar-moved') {
    // Replace the teal jar with a horizontal stack of three colourful books.
    const stackCols = [0x8c3a32, 0xb89648, 0x3b5878]
    stackCols.forEach((sc, i) => {
      p.add(boxGeo(depth * 0.64, 0.052, 0.24), sc, [
        -depth * 0.05,
        -h / 2 + board + 0.026 + i * 0.054,
        length / 2 - 0.56,
      ])
    })
  } else {
    p.add(new THREE.CylinderGeometry(0.06, 0.06, room * 0.8, 14), 0x5d6b66, [
      0,
      -h / 2 + board + room * 0.4,
      length / 2 - 0.55,
    ])
  }
  p.add(boxGeo(depth * 0.5, room * 0.55, 0.22), shade(colour, 1.25), [
    -depth * 0.1,
    -h / 2 + board + room * 0.275,
    length / 2 - 0.2,
  ])
}

function picture(p: Parts, _size: THREE.Vector3, colour: number, variant: string | null) {
  // Inner painting is 0.08 × 0.80 × 1.10 inside the 0.10 × 0.96 × 1.24 box so
  // the crooked tilt stays flush against the west wall and strictly inside bounds.
  const depth = 0.08
  const h = 0.8
  const w = 1.1
  const bar = 0.07
  const frame = shade(colour, 0.8)

  const holder = p.group()
  holder.position.set(-0.01, 0, 0)
  if (variant === 'crooked') holder.rotation.x = 0.12

  for (const s of [-1, 1]) {
    p.add(boxGeo(depth, bar, w), frame, [0, s * (h / 2 - bar / 2), 0], { parent: holder })
    p.add(boxGeo(depth, h - 2 * bar, bar), frame, [0, 0, s * (w / 2 - bar / 2)], { parent: holder })
  }

  const ch = h - 2 * bar
  const cw = w - 2 * bar
  const back = -depth / 2 + 0.01
  const blood = variant === 'blood-moon'
  const moved = variant === 'moon-moved'

  const skyCol = blood ? 0x13161e : 0x4f6273
  const hillBaseCol = blood ? 0x1f261e : 0x3f5340
  const hillRidgeCol = blood ? 0x262e24 : 0x4a6048
  const moonCol = blood ? 0xcc3832 : 0xd8d0b0
  const moonEm = blood ? 0x6e1410 : 0x2a2618

  p.add(boxGeo(0.02, ch, cw), skyCol, [back + 0.01, 0, 0], { parent: holder })
  p.add(boxGeo(0.02, ch * 0.42, cw), hillBaseCol, [back + 0.014, -ch / 2 + ch * 0.21, 0], { parent: holder })
  p.add(
    boxGeo(0.02, ch * 0.2, cw * 0.55),
    hillRidgeCol,
    [back + 0.017, -ch / 2 + ch * 0.42 + ch * 0.05, moved ? cw * 0.18 : -cw * 0.18],
    { rotation: [moved ? -0.25 : 0.25, 0, 0], parent: holder },
  )
  p.add(
    new THREE.CylinderGeometry(0.07, 0.07, 0.01, 18),
    moonCol,
    [back + 0.026, ch * 0.22, moved ? -cw * 0.26 : cw * 0.24],
    { rotation: [0, 0, Math.PI / 2], emissive: moonEm, parent: holder },
  )
}

function rug(p: Parts, size: THREE.Vector3, colour: number, variant: string | null) {
  const { x: w, y: h, z: d } = size
  const layer = (w2: number, d2: number, k: number, c: number | THREE.Color, turn = 0) =>
    p.add(boxGeo(w2, h * k, d2), c, [0, -h / 2 + (h * k) / 2, 0], { rotation: [0, turn, 0] })
  const green = variant === 'stripe-hue'
  const borderCol = green ? 0x6b9176 : 0x7a5a3c
  const centerCol = green ? 0x9cb89f : 0x5c6a72

  layer(w, d, 0.5, colour)
  layer(w - 0.22, d - 0.22, 0.625, borderCol)
  layer(w - 0.36, d - 0.36, 0.75, shade(colour, 1.15))
  if (variant !== 'no-medallion') {
    layer(0.5, 0.5, 0.875, borderCol, Math.PI / 4)
    layer(0.26, 0.26, 1, centerCol, Math.PI / 4)
  }
}

function bin(p: Parts, size: THREE.Vector3, colour: number, variant: string | null) {
  const { x: w, y: h } = size
  const r = w / 2
  const rim = 0.014
  const rusted = variant === 'empty-rusted'
  const bodyCol = rusted ? 0x733228 : colour
  const rimCol = rusted ? 0x94483a : shade(colour, 1.3)

  p.add(new THREE.CylinderGeometry(r - rim, r * 0.8, h - 0.02, 22, 1, true), bodyCol, [0, -0.01, 0], {
    doubleSide: true,
  })
  p.add(new THREE.CylinderGeometry(r * 0.8, r * 0.8, 0.02, 22), shade(rusted ? 0x733228 : colour, 0.7), [
    0,
    -h / 2 + 0.01,
    0,
  ])
  p.add(new THREE.TorusGeometry(r - rim, rim, 6, 24), rimCol, [0, h / 2 - rim, 0], {
    rotation: [Math.PI / 2, 0, 0],
  })

  if (variant === 'overflowing') {
    const balls: [number, number, number, number, number][] = [
      [0.03, -h / 2 + 0.1, -0.02, 0.075, 0xb8b0a0],
      [-0.05, -h / 2 + 0.2, 0.04, 0.075, 0xc9c1b0],
      [0.04, -h / 2 + 0.32, 0.03, 0.08, 0xd4ccb8],
      [-0.04, -h / 2 + 0.42, -0.04, 0.08, 0xbeb6a4],
      [0.05, h / 2 - 0.09, -0.02, 0.075, 0xd9d2c0],
      [-0.04, h / 2 - 0.07, 0.04, 0.07, 0xd9cb84],
    ]
    for (const [bx, by, bz, br, bc] of balls) {
      p.add(new THREE.IcosahedronGeometry(br, 0), bc, [bx, by, bz], { flat: true })
    }
  } else if (!rusted) {
    p.add(new THREE.IcosahedronGeometry(0.07, 0), 0xb8b0a0, [0.03, -h / 2 + 0.09, -0.02], { flat: true })
  }
}

function plant(p: Parts, size: THREE.Vector3, _colour: number, variant: string | null) {
  const { x: w, y: h } = size
  const potH = 0.34
  const potR = 0.17
  const whitePot = variant === 'white-pot'
  const wilted = variant === 'wilted'
  const pot = whitePot ? 0xd4cec2 : 0x7a5844

  p.add(new THREE.CylinderGeometry(potR, potR * 0.75, potH, 18), pot, [0, -h / 2 + potH / 2, 0])
  p.add(new THREE.CylinderGeometry(potR + 0.015, potR + 0.015, 0.05, 18), shade(pot, 1.08), [
    0,
    -h / 2 + potH - 0.025,
    0,
  ])
  p.add(new THREE.CylinderGeometry(potR - 0.01, potR - 0.01, 0.01, 18), 0x2e261e, [0, -h / 2 + potH - 0.002, 0])
  p.add(new THREE.CylinderGeometry(0.02, 0.025, wilted ? 0.32 : 0.4, 6), 0x4a3c2a, [
    0,
    -h / 2 + potH + (wilted ? 0.11 : 0.15),
    0,
  ])

  const leaf = wilted ? [0x826238, 0x6e512c, 0x5c4223] : [0x3f6a44, 0x4b7a4c, 0x35593a]
  const droop = wilted ? -0.11 : 0
  const max = w / 2
  const clumps: [number, number, number, number][] = [
    [0, -h / 2 + potH + 0.22 + droop * 0.6, 0, 0.24],
    [0.07, -h / 2 + potH + 0.44 + droop, 0.04, 0.2],
    [-0.06, -h / 2 + potH + 0.68 + droop * 1.2, -0.03, 0.16],
  ]
  clumps.forEach(([x, y, z, r], i) => {
    const rr = Math.min(r, max - Math.hypot(x, z))
    p.add(new THREE.IcosahedronGeometry(rr, 0), leaf[i % leaf.length], [x, Math.min(y, h / 2 - rr), z], {
      rotation: [i * 0.7, i * 1.3, 0],
      flat: true,
    })
  })
}

function clock(p: Parts, size: THREE.Vector3, colour: number, variant: string | null) {
  // On the north wall: `z` is depth, and the face looks along `+z`.
  const { x: w, z: depth } = size
  const r = w / 2
  const facing: [number, number, number] = [Math.PI / 2, 0, 0]
  const back = -depth / 2
  const dark = variant === 'dark-face'
  const faceCol = dark ? 0x1b1e22 : 0xd9d1bc
  const ink = dark ? 0xd8d0b8 : 0x2a2622

  p.add(new THREE.CylinderGeometry(r, r, 0.05, 32), shade(colour, 0.55), [0, 0, back + 0.025], { rotation: facing })
  p.add(new THREE.CylinderGeometry(r * 0.86, r * 0.86, 0.01, 32), faceCol, [0, 0, back + 0.055], { rotation: facing })
  p.add(new THREE.TorusGeometry(r * 0.93, r * 0.07, 8, 32), shade(colour, 0.7), [0, 0, back + 0.05])
  const front = back + 0.06

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    const long = i % 3 === 0
    p.add(
      boxGeo(long ? 0.018 : 0.01, long ? 0.05 : 0.03, 0.006),
      ink,
      [Math.sin(a) * r * 0.68, Math.cos(a) * r * 0.68, front + 0.003],
      { rotation: [0, 0, -a] },
    )
  }

  if (variant !== 'no-hands') {
    const hand = (len: number, width: number, angle: number, z: number) => {
      const g = boxGeo(width, len, 0.006)
      g.translate(0, len / 2 - 0.02, 0)
      p.add(g, ink, [0, 0, z], { rotation: [0, 0, -angle] })
    }
    if (variant === 'wrong-time') {
      // 6:15 instead of 10:10.
      hand(r * 0.5, 0.026, Math.PI, front + 0.008)
      hand(r * 0.72, 0.018, Math.PI / 2, front + 0.013)
    } else {
      // Hands at ten past ten, the shop-window time.
      hand(r * 0.48, 0.022, (10 / 12) * Math.PI * 2 + 0.08, front + 0.008)
      hand(r * 0.7, 0.014, (2 / 12) * Math.PI * 2, front + 0.013)
    }
  }
  p.add(new THREE.CylinderGeometry(0.02, 0.02, 0.012, 12), ink, [0, 0, front + 0.012], { rotation: facing })
}

function stool(p: Parts, size: THREE.Vector3, colour: number, variant: string | null) {
  const { x: w, y: h } = size
  const r = w / 2
  const seat = 0.05
  const holder = p.group()
  if (variant === 'upside-down') holder.rotation.z = Math.PI

  const seatCol = variant === 'no-ring' ? 0x2b3036 : shade(colour, 1.12)
  p.add(new THREE.CylinderGeometry(r, r * 0.95, seat, 24), seatCol, [0, h / 2 - seat / 2, 0], { parent: holder })

  const legW = 0.032
  const topR = r * 0.6
  const footR = r - legW
  const topY = h / 2 - seat
  const footY = -h / 2
  const up = new THREE.Vector3(0, 1, 0)
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2
    const top = new THREE.Vector3(Math.cos(a) * topR, topY, Math.sin(a) * topR)
    const foot = new THREE.Vector3(Math.cos(a) * footR, footY + legW * 0.6, Math.sin(a) * footR)
    const dir = top.clone().sub(foot)
    const mesh = p.add(
      boxGeo(legW, dir.length(), legW),
      colour,
      [(top.x + foot.x) / 2, (top.y + foot.y) / 2, (top.z + foot.z) / 2],
      { parent: holder },
    )
    mesh.quaternion.setFromUnitVectors(up, dir.normalize())
  }
  if (variant !== 'no-ring') {
    const ringY = footY + 0.17
    const t = (ringY - footY) / (topY - footY)
    p.add(new THREE.TorusGeometry(footR + (topR - footR) * t, 0.011, 6, 24), shade(colour, 0.8), [0, ringY, 0], {
      rotation: [Math.PI / 2, 0, 0],
      parent: holder,
    })
  }
}

const BUILDERS: Record<
  string,
  (p: Parts, size: THREE.Vector3, colour: number, variant: string | null) => void
> = {
  crate,
  'crate-tall': crate,
  table,
  chair,
  lamp,
  shelf,
  picture,
  rug,
  bin,
  plant,
  clock,
  stool,
}

/** Populates `group` with a candidate's geometry for the given `variant` (or home when null). */
export function populateModel(
  group: THREE.Group,
  candidate: Candidate,
  role: Role,
  variant: string | null = null,
): void {
  const size = new THREE.Vector3(candidate.size.x, candidate.size.y, candidate.size.z)
  const parts: Parts = {
    group() {
      const sub = new THREE.Group()
      sub.name = candidate.id
      group.add(sub)
      return sub
    },
    add(geometry, colour, at = [0, 0, 0], options = {}) {
      const material = new THREE.MeshLambertMaterial({
        color: colour,
        emissive: options.emissive ?? 0x000000,
        flatShading: options.flat ?? false,
        side: options.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
      })
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.set(at[0], at[1], at[2])
      if (options.rotation) mesh.rotation.set(options.rotation[0], options.rotation[1], options.rotation[2])
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.name = candidate.id
      mesh.userData.role = role
      ;(options.parent ?? group).add(mesh)
      return mesh
    },
  }
  const builder = BUILDERS[candidate.id]
  if (!builder) throw new Error(`no model for ${candidate.id}`)
  builder(parts, size, candidate.colour, variant)
}

/** Disposes geometries and materials of all non-outline children inside `group`. */
export function clearModelMeshes(group: THREE.Group): void {
  for (let i = group.children.length - 1; i >= 0; i--) {
    const child = group.children[i]
    if (child.userData.outline) continue
    child.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (mesh.isMesh) {
        mesh.geometry.dispose()
        if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose())
        else mesh.material.dispose()
      }
    })
    group.remove(child)
  }
}

/**
 * Builds a candidate's model at its home size, centred on the origin, for the
 * given detail `variant` (null for the default home state).
 */
export function buildModel(
  candidate: Candidate,
  role: Role,
  variant: string | null = null,
): THREE.Group {
  const group = new THREE.Group()
  group.name = candidate.id
  group.userData.variant = variant
  populateModel(group, candidate, role, variant)
  return group
}

/**
 * A candidate's box as a wire frame: the mark that says "this can be chosen"
 * (#176). Taken out of raycasting so lines never intercept taps aimed past them.
 */
export function buildOutline(candidate: Candidate): THREE.LineSegments {
  const box = new THREE.BoxGeometry(candidate.size.x, candidate.size.y, candidate.size.z)
  const lines = new THREE.LineSegments(
    new THREE.EdgesGeometry(box),
    new THREE.LineBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0, depthTest: false }),
  )
  box.dispose()
  lines.name = candidate.id
  lines.userData.outline = true
  lines.renderOrder = 10
  lines.visible = false
  lines.raycast = () => {}
  return lines
}

/**
 * Builds the south-wall exit door (`DOOR_ID`), facing -z into the room.
 * Flagging the door declares that the room is normal ("nothing changed").
 */
export function buildExitDoor(): THREE.Group {
  const group = new THREE.Group()
  group.name = DOOR_ID
  group.position.set(EXIT_DOOR.position.x, EXIT_DOOR.position.y, EXIT_DOOR.position.z)

  const { x: w, y: h, z: d } = EXIT_DOOR.size
  const frameCol = 0x352c24
  const leafCol = EXIT_DOOR.colour
  const panelCol = 0x3c3228
  const brass = 0xc7a762

  const add = (
    geometry: THREE.BufferGeometry,
    color: number,
    at: [number, number, number],
    emissive = 0x000000,
  ) => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color, emissive }))
    mesh.position.set(at[0], at[1], at[2])
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.name = DOOR_ID
    mesh.userData.role = 'door'
    group.add(mesh)
    return mesh
  }

  // Outer timber frame flush against the wall (+z = +d/2).
  const ft = 0.075
  const frameD = 0.08
  const frameZ = d / 2 - frameD / 2
  add(boxGeo(w, ft, frameD), frameCol, [0, h / 2 - ft / 2, frameZ])
  add(boxGeo(ft, h, frameD), frameCol, [-w / 2 + ft / 2, 0, frameZ])
  add(boxGeo(ft, h, frameD), frameCol, [w / 2 - ft / 2, 0, frameZ])

  // Door leaf recessed slightly inside the frame.
  const lw = w - ft * 2
  const lh = h - ft
  const leafZ = frameZ + 0.01
  add(boxGeo(lw, lh, 0.045), leafCol, [0, -ft / 2, leafZ])

  // Upper & lower recessed panels facing -z.
  add(boxGeo(lw - 0.18, 0.68, 0.014), panelCol, [0, 0.34, leafZ - 0.026])
  add(boxGeo(lw - 0.18, 0.68, 0.014), panelCol, [0, -0.52, leafZ - 0.026])

  // Softly glowing slate-blue indicator strip above the panels so the door reads cleanly.
  add(boxGeo(0.36, 0.07, 0.018), 0x8ac8ea, [0, h / 2 - ft - 0.08, leafZ - 0.028], 0x26485e)

  // Brass doorknob & plate protruding within the 0.12 m door box.
  add(boxGeo(0.055, 0.14, 0.012), brass, [-lw / 2 + 0.11, -0.08, leafZ - 0.026])
  add(new THREE.SphereGeometry(0.026, 12, 10), brass, [-lw / 2 + 0.11, -0.08, leafZ - 0.05])

  return group
}

/** Cool-blue wireframe outline for the exit door (distinct from gold candidate outlines). */
export function buildDoorOutline(): THREE.LineSegments {
  const box = new THREE.BoxGeometry(EXIT_DOOR.size.x, EXIT_DOOR.size.y, EXIT_DOOR.size.z)
  const lines = new THREE.LineSegments(
    new THREE.EdgesGeometry(box),
    new THREE.LineBasicMaterial({ color: 0x8ac8ea, transparent: true, opacity: 0, depthTest: false }),
  )
  box.dispose()
  lines.name = DOOR_ID
  lines.userData.outline = true
  lines.renderOrder = 10
  lines.visible = false
  lines.raycast = () => {}
  return lines
}

/**
 * Puts a candidate's two copies where a pose says, rebuilding the inner meshes
 * when the detail `variant` changes.
 */
export function applyPose(
  main: THREE.Object3D,
  twin: THREE.Object3D,
  candidate: Candidate,
  pose: Pose,
): void {
  const nextVariant = pose.variant ?? null
  if (main instanceof THREE.Group && main.userData.variant !== nextVariant) {
    clearModelMeshes(main)
    populateModel(main, candidate, 'main', nextVariant)
    main.userData.variant = nextVariant
  }
  if (twin instanceof THREE.Group && twin.userData.variant !== nextVariant) {
    clearModelMeshes(twin)
    populateModel(twin, candidate, 'twin', nextVariant)
    twin.userData.variant = nextVariant
  }

  const sx = pose.size.x / candidate.size.x
  const sy = pose.size.y / candidate.size.y
  const sz = pose.size.z / candidate.size.z
  main.visible = pose.visible
  main.position.set(pose.position.x, pose.position.y, pose.position.z)
  main.scale.set(sx, sy, sz)
  main.rotation.y = pose.yaw
  twin.visible = pose.twin !== null
  const at = pose.twin ?? pose.position
  twin.position.set(at.x, at.y, at.z)
  twin.scale.set(sx, sy, sz)
  twin.rotation.y = pose.yaw
}

/**
 * Which interactive target (candidate id or `DOOR_ID`) a raycast lands on, or
 * null for the room's shell or empty space. Hidden meshes are skipped.
 */
export function resolveHit(
  hits: readonly THREE.Intersection[],
  shell: ReadonlySet<string>,
  vanishedNow: string | null = null,
): string | null {
  for (const hit of hits) {
    const id = hit.object.name
    if (shell.has(id)) return null
    if (shown(hit.object)) return id
    if (id === vanishedNow && hit.object.userData.role === 'main') return id
  }
  return null
}

function shown(object: THREE.Object3D | null): boolean {
  for (let o = object; o; o = o.parent) if (!o.visible) return false
  return true
}

/** Articulated 3D character rig drawn in third-person view. */
export interface PlayerRig {
  root: THREE.Group
  head: THREE.Group
  leftArm: THREE.Group
  rightArm: THREE.Group
  leftLeg: THREE.Group
  rightLeg: THREE.Group
}

/**
 * Builds the player's stylized 3D character model, standing on y = 0 facing -z.
 *
 * Total height is 1.72 m and horizontal footprint fits strictly inside
 * `PLAYER_RADIUS` (0.32 m). Every mesh has raycasting disabled so hovering or
 * tapping in third-person view passes straight through the player to the room.
 */
export function buildPlayerModel(): PlayerRig {
  const root = new THREE.Group()
  root.name = 'player'

  const coat = 0x454e57
  const coatDark = 0x323940
  const trousers = 0x2d3238
  const boots = 0x23201e
  const scarf = 0x867258
  const skin = 0xc4aa90
  const hair = 0x2b2623

  const makeMesh = (
    geometry: THREE.BufferGeometry,
    color: number,
    at: [number, number, number] = [0, 0, 0],
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color }))
    mesh.position.set(at[0], at[1], at[2])
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.name = 'player'
    mesh.raycast = () => {}
    return mesh
  }

  // Torso & belted coat (y = 0.78 .. 1.38).
  root.add(makeMesh(boxGeo(0.36, 0.56, 0.2), coat, [0, 1.08, 0]))
  root.add(makeMesh(boxGeo(0.38, 0.08, 0.22), coatDark, [0, 0.84, 0]))
  root.add(makeMesh(boxGeo(0.24, 0.09, 0.22), scarf, [0, 1.38, 0]))

  // Head pivot at the neck so the character looks up and down with pitch.
  const head = new THREE.Group()
  head.name = 'player'
  head.position.set(0, 1.42, 0)
  head.add(makeMesh(new THREE.CylinderGeometry(0.055, 0.06, 0.08, 12), skin, [0, 0.03, 0]))
  head.add(makeMesh(boxGeo(0.2, 0.22, 0.21), skin, [0, 0.16, 0]))
  // Hair cap plus subtle brow/visor facing -z so facing reads clearly.
  head.add(makeMesh(boxGeo(0.215, 0.085, 0.225), hair, [0, 0.255, 0.005]))
  head.add(makeMesh(boxGeo(0.215, 0.13, 0.06), hair, [0, 0.18, 0.09]))
  head.add(makeMesh(boxGeo(0.16, 0.03, 0.045), coatDark, [0, 0.225, -0.115]))
  root.add(head)

  const makeArm = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group()
    pivot.name = 'player'
    pivot.position.set(side * 0.225, 1.32, 0)
    pivot.add(makeMesh(boxGeo(0.09, 0.44, 0.1), coat, [0, -0.22, 0]))
    pivot.add(makeMesh(boxGeo(0.085, 0.06, 0.095), coatDark, [0, -0.45, 0]))
    pivot.add(makeMesh(boxGeo(0.075, 0.09, 0.08), skin, [0, -0.52, 0]))
    root.add(pivot)
    return pivot
  }
  const leftArm = makeArm(-1)
  const rightArm = makeArm(1)

  const makeLeg = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group()
    pivot.name = 'player'
    pivot.position.set(side * 0.095, 0.78, 0)
    pivot.add(makeMesh(boxGeo(0.12, 0.66, 0.13), trousers, [0, -0.33, 0]))
    // Boot extends slightly forward toward -z.
    pivot.add(makeMesh(boxGeo(0.125, 0.12, 0.19), boots, [0, -0.72, -0.025]))
    root.add(pivot)
    return pivot
  }
  const leftLeg = makeLeg(-1)
  const rightLeg = makeLeg(1)

  return { root, head, leftArm, rightArm, leftLeg, rightLeg }
}

/** Poses the player's limbs and head from current stride phase, gait, and pitch. */
export function animatePlayerRig(
  rig: PlayerRig,
  stride: number,
  gait: number,
  pitch: number,
): void {
  const swing = Math.sin(stride) * gait
  rig.leftLeg.rotation.x = swing * 0.45
  rig.rightLeg.rotation.x = -swing * 0.45
  rig.leftArm.rotation.x = -swing * 0.35
  rig.rightArm.rotation.x = swing * 0.35
  rig.head.rotation.x = Math.max(-0.45, Math.min(0.45, pitch * 0.55))
}
