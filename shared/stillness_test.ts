// A stage with `drawOnChange` leaves out the draws that would repeat the last
// one, and only those.
//
//   npx tsx shared/stillness_test.ts
//
// A missed change is a stale picture, so every kind of change has a line in
// `CHANGES`: made alone, on a scene at rest, it must be drawn in the very next
// frame. The frame before each must be left out, or "it was drawn" would say
// nothing. Each line was taken out of the walk in `stillness.ts` in turn, and a
// row here went red for every one: with the camera left out, five do.
//
// The clock is this file's own. Nothing is drawn here: what the pixels do was
// compared in a browser, frame by frame, when this was written.
import * as THREE from 'three'
import { createStage3D } from './stage3d'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}
console.log('\nshared/stillness_test.ts')

// ------------------------------------------------------------ a page and a renderer

const page = new EventTarget()
let resized = () => {}
let clock = 1000
Object.defineProperty(globalThis, 'performance', { value: { now: () => clock } })
Object.assign(globalThis, {
  window: Object.assign(page, { devicePixelRatio: 1 }),
  document: Object.assign(new EventTarget(), { createElement: () => ({ style: {} }) }),
  ResizeObserver: class {
    constructor(fn: () => void) {
      resized = fn
    }
    observe() {}
    disconnect() {}
  },
})

let draws = 0
const canvas = Object.assign(new EventTarget(), { style: {}, width: 0, height: 0, remove() {} })
const uniforms = new Map<unknown, { uniforms?: Record<string, { value: unknown }> }>()
const shader = { ready: true, isReady: () => shader.ready }
const renderer = {
  domElement: canvas,
  info: { programs: [shader] },
  properties: { get: (m: unknown) => uniforms.get(m) ?? {} },
  shadowMap: { enabled: true, needsUpdate: false },
  toneMapping: 0,
  toneMappingExposure: 1,
  ratio: 1,
  setClearColor() {},
  setPixelRatio(r: number) {
    renderer.ratio = r
  },
  setSize(w: number, h: number) {
    canvas.width = Math.floor(w * renderer.ratio)
    canvas.height = Math.floor(h * renderer.ratio)
  },
  compile() {},
  render() {
    draws++
    renderer.shadowMap.needsUpdate = false
  },
  getContext: () => ({ drawingBufferWidth: 1, drawingBufferHeight: 1, readPixels() {} }),
  dispose() {},
}

const parent = { clientWidth: 300, clientHeight: 200, appendChild() {} }
const make = (drawOnChange?: boolean) =>
  createStage3D({
    parent: parent as unknown as HTMLElement,
    renderer: renderer as unknown as THREE.WebGLRenderer,
    drawOnChange,
  })

function resize(width: number) {
  Object.assign(page, { devicePixelRatio: 0.5 })
  parent.clientWidth = width
  resized()
}

// ------------------------------------------------------------ a scene with one of everything

const scene = new THREE.Scene()
const sky = new THREE.Color(0x223344)
scene.background = sky
const fog = new THREE.Fog(0x112233, 5, 50)
scene.fog = fog
const map = new THREE.Texture()
const paint = new THREE.MeshStandardMaterial({ map })
const wave = { value: 0 }
const cut = { value: new THREE.Vector4() }
uniforms.set(paint, { uniforms: { wave, cut, diffuse: { value: new THREE.Color() } } })
const group = new THREE.Group()
const box: THREE.Mesh = new THREE.Mesh(new THREE.BoxGeometry(), paint)
group.add(box)
const many = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4)
many.setColorAt(0, sky)
const none = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4)
none.count = 0
const dots: THREE.Points = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial())
dots.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3))
const line = new THREE.LineSegments(new THREE.BoxGeometry(), new THREE.LineBasicMaterial({ transparent: true }))
const hidden = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial())
hidden.visible = false
const apart = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial())
apart.layers.set(3)
const sun = new THREE.DirectionalLight(0xffffff, 1)
sun.castShadow = true
const last = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial())
scene.add(group, many, none, dots, line, hidden, apart, sun, last)
let camera = new THREE.PerspectiveCamera(50, 1.5, 0.1, 100)
camera.position.z = 10
line.position.x = 5

// They share a renderer, and the page's one resize is the last one's.
const always = make()
const stage = make(true)
/** Runs this many frames of a game's loop, 16 ms apart, and says how many were drawn. */
function frames(count: number, on = stage): number {
  const before = draws
  for (let i = 0; i < count; i++) {
    clock += 16
    on.render(scene, camera)
  }
  return draws - before
}

// ------------------------------------------------------------ at rest

check('the first frame is drawn', frames(1) === 1)
frames(9)
const rest = frames(50)
check('at rest the draws stop', rest === 0, `${rest} of 50 frames drawn`)
const net = frames(625)
check('but for the safety net, about one a second', net >= 9 && net <= 11, `${net} in 10 seconds`)
check('without the option every frame is drawn', frames(20, always) === 20)

// ------------------------------------------------------------ a change of every kind

const CHANGES: [string, () => void][] = [
  ['the camera moves', () => (camera.position.x += 0.01)],
  ['the camera moves by less than a float holds', () => (camera.position.z += 1e-12)],
  ['the camera turns', () => (camera.rotation.y += 0.001)],
  ['the camera zooms', () => {
    camera.zoom = 1.1
    camera.updateProjectionMatrix()
  }],
  ['the camera sees other layers', () => camera.layers.enable(3)],
  ['another camera', () => (camera = camera.clone())],
  ['an object moves', () => (box.position.x += 0.01)],
  ['its parent turns', () => (group.rotation.z += 0.01)],
  ['an object is hidden', () => (line.visible = false)],
  ['and shown', () => (line.visible = true)],
  ['an object is added', () => group.add(new THREE.Mesh(box.geometry, paint))],
  ['and taken away', () => void group.remove(group.children[1])],
  ['the last thing in the scene is taken away', () => void scene.remove(last)],
  ['the drawing order', () => (box.renderOrder = 2)],
  ['a shadow is thrown', () => (box.castShadow = true)],
  ['a shadow is taken', () => (box.receiveShadow = true)],
  ['an object is drawn wherever it is', () => (box.frustumCulled = false)],
  ['another shape', () => (box.geometry = new THREE.SphereGeometry())],
  ['points written into a shape', () => (dots.geometry.attributes.position.needsUpdate = true)],
  ['an attribute put in the place of one as new', () => {
    box.geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(2), 2))
  }],
  ['its triangles written', () => (box.geometry.index!.needsUpdate = true)],
  ['less of a shape drawn', () => dots.geometry.setDrawRange(0, 2)],
  ['another part of it', () => dots.geometry.setDrawRange(1, 2)],
  ['another material', () => (dots.material = new THREE.PointsMaterial())],
  ['a colour', () => paint.color.setHex(0x808080)],
  ['a glow', () => paint.emissive.setHex(0x010101)],
  ['the side drawn', () => (paint.side = THREE.DoubleSide)],
  ['an opacity', () => (line.material.opacity = 0.5)],
  ['a map given', () => (line.material.map = new THREE.Texture())],
  ['a map painted again', () => (map.needsUpdate = true)],
  ['a map slid', () => (map.offset.x = 0.5)],
  ['a map repeated', () => map.repeat.set(2, 2)],
  ['a list of materials', () => (box.material = [line.material, paint])],
  ['one on the list', () => line.material.color.setHex(0x00ff00)],
  ['which part of a shape has which', () => box.geometry.addGroup(0, 6, 1)],
  ['a uniform of the game’s', () => (wave.value = 1)],
  ['a vector in a uniform', () => (cut.value.w = 3)],
  ['one of many moves', () => (many.instanceMatrix.needsUpdate = true)],
  ['one of many changes colour', () => (many.instanceColor!.needsUpdate = true)],
  ['fewer of many', () => (many.count = 2)],
  ['a light dims', () => (sun.intensity = 0.5)],
  ['a light’s colour', () => sun.color.setHex(0xffeedd)],
  ['a light moves', () => (sun.position.x = 3)],
  ['a light’s target moves', () => {
    sun.target.position.x = 1
    sun.target.updateMatrixWorld()
  }],
  ['the shadow’s reach', () => {
    sun.shadow.camera.left = -9
    sun.shadow.camera.updateProjectionMatrix()
  }],
  ['the shadow’s softness', () => (sun.shadow.radius = 3)],
  ['the sky', () => sky.setHex(0x334455)],
  ['the sky is a picture', () => (scene.background = new THREE.Texture())],
  ['the fog', () => (fog.far = 40)],
  ['the tone mapping', () => (renderer.toneMapping = 4)],
  ['the exposure', () => (renderer.toneMappingExposure = 0.9)],
  ['the pixel ratio', () => {
    renderer.setPixelRatio(2)
    renderer.setSize(300, 200)
  }],
  // What the stage says of itself, and nothing in the scene does.
  ['a resize', () => resize(280)],
  // Half a pixel to each of the page's, as when it is zoomed out.
  ['a resize the canvas rounds away', () => resize(281)],
  ['a page come back to', () => void document.dispatchEvent(new Event('visibilitychange'))],
  ['a page taken out of the back-forward cache', () => void page.dispatchEvent(new Event('pageshow'))],
  ['a context lost and restored', () => {
    canvas.dispatchEvent(new Event('webglcontextlost'))
    canvas.dispatchEvent(new Event('webglcontextrestored'))
  }],
  ['shadows asked for', () => (renderer.shadowMap.needsUpdate = true)],
  ['a frame read by a check', () => void stage.readPixels()],
]
const missed: string[] = []
for (const [name, change] of CHANGES) {
  frames(9)
  const quiet = frames(1)
  change()
  const before = draws
  frames(1)
  if (quiet || draws === before) missed.push(quiet ? `${name} (never at rest before it)` : name)
}
check(`each of ${CHANGES.length} kinds of change is drawn at once`, missed.length === 0, missed.join('; '))

shader.ready = false
check('every frame is drawn while a shader is being built', frames(20) === 20)
shader.ready = true
frames(9)

cut.value = [1, 2] as unknown as THREE.Vector4
check('and while a uniform is of a kind that is not read', frames(20) === 20)
cut.value = new THREE.Vector4()
frames(9)

const bends = Object.assign(new THREE.Mesh(box.geometry, line.material), { morphTargetInfluences: [0] })
scene.add(bends)
check('and while a shape that bends is in the picture', frames(20) === 20)
scene.remove(bends)
frames(9)

// ------------------------------------------------------------ what is no change

const NOTHING: [string, () => void][] = [
  ['something hidden moves', () => (hidden.position.x += 1)],
  ['something on a layer the camera does not see', () => {
    camera.layers.set(0)
    apart.position.x += 1
  }],
  ['a mesh of none is written', () => (none.instanceMatrix.needsUpdate = true)],
  ['the same colour again', () => paint.color.copy(paint.color.clone())],
  ['an object moves by less than a float holds', () => (line.position.x += 1e-9)],
]
camera.layers.set(0)
const drawn = NOTHING.filter(([, change]) => {
  frames(9)
  change()
  return frames(1) > 0
})
check('what is not in the picture is not drawn for', drawn.length === 0, drawn.map(([name]) => name).join('; '))

// Each step is too small to be seen, and compared with the frame before, none
// would ever be.
box.position.z = 5
frames(9)
let steps = 0
while (steps < 10_000 && frames(1) === 0) {
  steps++
  clock -= 16
  box.position.z += 1e-9
}
check('a drift too slow for one frame is drawn once it adds up', steps > 1 && steps < 10_000, `after ${steps} frames`)

// The rest of a material's fields are read in turns, a few materials a frame:
// here all of them come round in five, and in the room below in sixteen.
function waited(change: () => void): number {
  frames(9)
  change()
  let n = 1
  while (n < 40 && frames(1) === 0) n++
  return n
}
const RARE: [string, () => void][] = [
  ['a number no list names', () => (paint.roughness = 0.3)],
  ['a flag', () => (paint.depthWrite = false)],
  ['a vector', () => paint.normalScale.set(2, 1)],
  ['a map in another place', () => (paint.roughnessMap = map)],
]
const slow = RARE.filter(([, change]) => waited(change) > 5)
check('any other field of a material is drawn within its turn', slow.length === 0, slow.map(([name]) => name).join('; '))

// More materials, wearing one map in a place that is only read in turns.
const worn = new THREE.Texture()
const room = Array.from({ length: 50 }, () => new THREE.MeshLambertMaterial({ alphaMap: worn }))
for (const m of room) scene.add(new THREE.Mesh(box.geometry, m))
frames(9)
check('a room of materials is still at rest', frames(40) === 0)
const most = Math.max(...room.map((m) => waited(() => (m.reflectivity -= 0.1))))
check('and a field of any of them is drawn within its turn', most <= 16, `${most} frames at most`)
const latest = Math.max(...room.map((m) => waited(() => (m.color.r -= 0.1))))
check('and its colour at once', latest === 1, `${latest} frames at most`)

process.exit(ok ? 0 : 1)
