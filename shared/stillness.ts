// Whether a frame would only repeat the last one drawn, for `drawOnChange` in
// `shared/stage3d.ts`.
//
// While a player thinks, three of the 3D games drew the same picture sixty
// times a second. Their loops still run every frame, so input, physics and
// timers are as they were; this only says when the draw at the end of one can
// be left out.
//
// It asks the scene and not the game. A flag each game raised when it moved
// something would be cheaper, and would be forgotten one day, and in Anomaly
// Room a stale picture is an unfair round. So the walk below follows three's
// own (`projectObject` in WebGLRenderer) and writes down everything the picture
// is made from; a frame that writes what the last drawn one wrote is that
// picture again. Compared with the last *drawn* frame, not the last frame, so
// a slow drift cannot creep past.
//
// Numbers are compared as 32-bit floats, because that is what the GPU is
// given, and the camera's to the last digit. A step of it too small for a float
// still moves every edge in the picture, and five pixels of Minigolf's were
// seen to change. So a camera that eases must arrive, and not only get nearer.
import * as THREE from 'three'

/**
 * The safety net, for a kind of change the walk does not know. After any
 * change it draws this many frames more, and then at least once in this many
 * milliseconds, so such a change is on screen within a second.
 */
const SETTLE_FRAMES = 3
const HEARTBEAT_MS = 1000

/**
 * How many materials have every last field read in one frame. What a game
 * changes as it plays is read from all of them, always; the rest take turns.
 * Anomaly Room has 139 materials of some eighty fields, and reading them all
 * was most of what a frame at rest cost. They come round in 35 frames there,
 * and in five at most in the other games.
 */
const TURN = 4

export interface Stillness {
  /** Whether this frame must be drawn. False when it would repeat the last one that was. */
  mustDraw(scene: THREE.Scene, camera: THREE.Camera): boolean
  /** What is on screen may not be the last frame asked about, so the next is drawn. */
  forget(): void
}

/** The parts of a renderer that are asked, which a check can stand in for. */
export type Asked = Pick<
  THREE.WebGLRenderer,
  'domElement' | 'info' | 'properties' | 'shadowMap' | 'toneMapping' | 'toneMappingExposure'
>

/** What three's own classes say about themselves, for telling values apart. */
interface Marked {
  isColor?: boolean
  isTexture?: boolean
  isFog?: boolean
  isFogExp2?: boolean
  isMaterial?: boolean
  elements?: ArrayLike<number>
  x?: number
}

/** Can `value` below write this down? Nothing at all counts: a map may be put there later. */
const readable = (v: unknown): boolean => {
  if (typeof v === 'function') return false
  if (typeof v !== 'object' || v === null) return true
  const o = v as Marked
  return Boolean(o.isColor || o.isTexture || o.isFog || o.isFogExp2 || o.isMaterial || o.elements || typeof o.x === 'number')
}

/** Names and marks: never part of a picture, and most of what an object carries. */
const LABEL = /^(uuid|name|type|id|userData|is[A-Z].*)$/

/** Every uniform three sets by itself, from things the walk reads. The others are a game's. */
const LIBRARY = new Set(Object.values(THREE.ShaderLib).flatMap((shader) => Object.keys(shader.uniforms)))

export function createStillness(renderer: Asked): Stillness {
  // The record of the last drawn frame, in the order it was walked: numbers in
  // one list, and in the other whatever is compared as it is — whole numbers,
  // flags, and which object it was.
  let numbers = new Float32Array(8192)
  const things: unknown[] = []
  let n = 0
  let t = 0
  /** How much of each list is the last drawn frame's. The walk stops at the first difference. */
  let knownNumbers = 0
  let knownThings = 0
  let moved = false
  /** Counts frames, so what many meshes share is read once in each. */
  let frame = 0
  /** Materials read so far in this frame, and how many the last whole frame had. */
  let materials = 0
  let palette = 1

  function num(v: number) {
    if (n === numbers.length) {
      const longer = new Float32Array(numbers.length * 2)
      longer.set(numbers)
      numbers = longer
    }
    if (numbers[n] !== Math.fround(v)) {
      if (n < knownNumbers) moved = true
      numbers[n] = v
    }
    n++
  }

  function same(v: unknown) {
    if (things[t] !== v) {
      if (t < knownThings) moved = true
      things[t] = v
    }
    t++
  }

  /** A transform: the bottom row is always 0, 0, 0, 1. */
  function place(m: THREE.Matrix4) {
    const e = m.elements
    for (let i = 0; i < 16; i++) if ((i & 3) !== 3) num(e[i])
  }

  /** The camera's: every digit. */
  function exactly(m: THREE.Matrix4) {
    for (let i = 0; i < 16; i++) same(m.elements[i])
  }

  /** What is remembered about an object between frames. */
  interface Watch {
    /** When it was read last. */
    frame: number
    /** Which of its fields, in their own order, are not read: labels, and what `value` cannot write down. */
    skip: boolean[]
    /** How much of the record its fields took, to pass over them when it is not their turn. */
    numbers: number
    things: number
    /** A material's uniforms as last seen, and the game's own among them. */
    uniforms: object | undefined
    live: { value: unknown }[]
  }
  const watches = new WeakMap<object, Watch>()

  /** The object's watch, or null when it has been read in this frame already. */
  function unread(x: object): Watch | null {
    same(x)
    let w = watches.get(x)
    if (!w) {
      const skip = Object.entries(x).map(([k, v]) => LABEL.test(k) || !readable(v))
      watches.set(x, (w = { frame: 0, skip, numbers: 0, things: 0, uniforms: undefined, live: [] }))
    }
    if (w.frame === frame) return null
    w.frame = frame
    return w
  }

  function colour({ r, g, b }: THREE.Color) {
    num(r)
    num(g)
    num(b)
  }

  /** What three reads from one between uploads. An upload is a new version. */
  function texture(m: THREE.Texture) {
    same(m)
    same(m.version)
    num(m.offset.x)
    num(m.offset.y)
    num(m.repeat.x)
    num(m.repeat.y)
    num(m.center.x)
    num(m.center.y)
    num(m.rotation)
  }

  function value(v: unknown) {
    if (typeof v !== 'object' || v === null) return same(v)
    const o = v as Marked
    if (o.isColor) colour(v as THREE.Color)
    else if (o.isMaterial) material(v as THREE.Material)
    else if (o.isTexture) texture(v as THREE.Texture)
    else if (o.isFog || o.isFogExp2) fields(v)
    else if (o.elements) for (let i = 0; i < o.elements.length; i++) num(o.elements[i])
    else if (typeof o.x === 'number') {
      // Vectors of two, three and four, turns and quaternions.
      const q = v as THREE.Vector4
      num(q.x)
      num(q.y)
      num(q.z ?? 0)
      num(q.w ?? 0)
    }
  }

  /**
   * Reads an object's fields in their own order, which a browser does several
   * times faster than by a list of names.
   */
  function each(x: object, skip: boolean[]) {
    let i = 0
    for (const k in x) if (!skip[i++]) value((x as Record<string, unknown>)[k])
  }

  /**
   * Every field of an object that is a number, flag, word, colour, vector or
   * map, whatever it is called. So a material's roughness is read without
   * being listed here, and a light's cone.
   */
  function fields(x: object) {
    const w = unread(x)
    if (w) each(x, w.skip)
  }

  function material(m: THREE.Material) {
    const w = unread(m)
    if (!w) return
    // What changes in play, or might: from every material, in every frame.
    const { color, emissive, map } = m as THREE.MeshStandardMaterial
    same(m.version)
    same(m.visible)
    same(m.side)
    num(m.opacity)
    if (color) colour(color)
    if (emissive) {
      colour(emissive)
      num((m as THREE.MeshStandardMaterial).emissiveIntensity)
    }
    if (map) texture(map)
    // And the rest, when it is this one's turn or there is nothing to pass over.
    const mine = (materials++ + frame * TURN) % palette < TURN
    if (mine || moved || n + w.numbers > knownNumbers || t + w.things > knownThings) {
      const n0 = n
      const t0 = t
      each(m, w.skip)
      w.numbers = n - n0
      w.things = t - t0
    } else {
      n += w.numbers
      t += w.things
    }
    // A game's own uniforms, added by `onBeforeCompile`. They are there once
    // the material has been drawn with, and are others if it is compiled again.
    const { uniforms } = renderer.properties.get(m) as { uniforms?: Record<string, { value: unknown }> }
    if (uniforms !== w.uniforms) {
      w.uniforms = uniforms
      w.live = Object.keys(uniforms ?? {}).filter((k) => !LIBRARY.has(k)).map((k) => uniforms![k])
    }
    for (const u of w.live) {
      if (readable(u.value)) value(u.value)
      // A list, or whatever else: draw every frame, not guess.
      else moved = true
    }
  }

  function attribute(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null) {
    same(a)
    if (a) same('data' in a ? a.data.version : a.version)
  }

  function geometry(g: THREE.BufferGeometry) {
    if (!unread(g)) return
    same(g.drawRange.start)
    same(g.drawRange.count)
    attribute(g.index)
    for (const name in g.attributes) attribute(g.attributes[name])
  }

  function light(l: THREE.DirectionalLight) {
    // Where it is as well: `matrixWorld` is one of its fields.
    fields(l)
    // Read from the target as three does, which may not be in the scene.
    if (l.target) place(l.target.matrixWorld)
    if (!l.castShadow) return
    fields(l.shadow)
    value(l.shadow.camera.projectionMatrix)
  }

  function mesh(o: THREE.InstancedMesh) {
    same(o.castShadow)
    same(o.receiveShadow)
    same(o.frustumCulled)
    place(o.matrixWorld)
    geometry(o.geometry)
    if (Array.isArray(o.material)) {
      for (const m of o.material) material(m)
      // Which part of the shape has which.
      for (const part of o.geometry.groups) {
        same(part.start)
        same(part.count)
        same(part.materialIndex)
      }
    } else material(o.material)
    if (o.isInstancedMesh) {
      same(o.count)
      // None of them drawn, so it is nothing where they are.
      if (o.count > 0) {
        attribute(o.instanceMatrix)
        attribute(o.instanceColor)
      }
    }
    // A shape that bends is not read, and no game here has one: draw every frame.
    if ('isSkinnedMesh' in o || o.morphTargetInfluences) moved = true
  }

  function walk(o: THREE.Object3D, camera: THREE.Camera) {
    if (!o.visible) return
    if (o.layers.test(camera.layers)) {
      same(o.renderOrder)
      // Meshes, lines, points and sprites, which are what three draws.
      if ((o as THREE.Mesh).geometry) mesh(o as THREE.InstancedMesh)
      else if ('isLight' in o) light(o as THREE.DirectionalLight)
    }
    for (let i = 0; i < o.children.length && !moved; i++) walk(o.children[i], camera)
  }

  /** Writes this frame down, and says whether it is another than the last drawn one. */
  function differs(scene: THREE.Scene, camera: THREE.Camera): boolean {
    frame++
    n = 0
    t = 0
    moved = false
    // The camera first: it is what moves most, and then the rest need not be
    // read. Each draw brings these matrices up to date, so a frame that is not
    // drawn must as well: a game may read them.
    if (camera.parent) scene.updateMatrixWorld()
    else camera.updateMatrixWorld()
    same(camera)
    exactly(camera.matrixWorld)
    exactly(camera.projectionMatrix)
    same(renderer.domElement.width)
    same(renderer.domElement.height)
    same(renderer.toneMapping)
    num(renderer.toneMappingExposure)
    if (!moved) {
      if (!camera.parent) scene.updateMatrixWorld()
      materials = 0
      fields(scene)
      walk(scene, camera)
      if (!moved) palette = Math.max(1, materials)
    }
    const other = moved || n !== knownNumbers || t !== knownThings
    knownNumbers = n
    knownThings = t
    return other
  }

  /** Shaders still being built: what they draw appears when they are, and nothing else says so. */
  const compiling = () =>
    renderer.info.programs?.some((p) => !(p as unknown as { isReady(): boolean }).isReady()) ?? false

  let settle = 0
  let drawnAt = -Infinity
  return {
    mustDraw(scene, camera) {
      const now = performance.now()
      const { enabled, needsUpdate } = renderer.shadowMap
      if (differs(scene, camera) || (enabled && needsUpdate) || compiling()) settle = SETTLE_FRAMES
      else if (settle > 0) settle--
      else if (now - drawnAt < HEARTBEAT_MS) return false
      drawnAt = now
      return true
    },
    forget() {
      knownNumbers = 0
      knownThings = 0
    },
  }
}
