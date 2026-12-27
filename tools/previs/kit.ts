import * as THREE from 'three'

export { THREE }

export type Pad = { lean?: boolean; point?: boolean; thumb?: 'hold' | 'aim' | 'slide' | 'swipe' | 'tap'; upright?: boolean }
export type Spot = (x: number, y: number, z: number) => [left: number, top: number]
export type Idea = {
  number?: string
  name: string
  line: string
  control: string
  pad: Pad
  round: string
  pays: string
  weak: string
  pick?: boolean
  over?: string | ((spot: Spot) => string)
  scene: (scene: THREE.Scene, camera: THREE.PerspectiveCamera) => void
}
export type Section = { title: string; ideas: Idea[] }

type Paint = string | THREE.Material
type At = [x?: number, y?: number, z?: number]
export type Who = keyof typeof HUE
export type Arms = 'down' | 'up' | 'out' | 'fore' | 'hang'

export const HUE = { A: '#ff5a4e', B: '#3aa0ff', C: '#ffc93c', D: '#3ecf6e', E: '#b678ff', F: '#ff8a2b', G: '#ff7ac0', H: '#2fd3c9' }
const SKIN = '#f3dcc0'
const TROUSERS = '#2c2a33'
const EYES = '#1c1714'

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

const paints = new Map<string, THREE.Material>()
export function mat(color: string, more: THREE.MeshStandardMaterialParameters = {}): THREE.Material {
  const key = color + JSON.stringify(more)
  const made = paints.get(key) ?? new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...more })
  paints.set(key, made)
  return made
}
export const glow = (color: string, strength = 1.6) => mat(color, { emissive: color, emissiveIntensity: strength })

function solid(shape: THREE.BufferGeometry, paint: Paint, [x = 0, y = 0, z = 0]: At): THREE.Mesh {
  const mesh = new THREE.Mesh(shape, typeof paint === 'string' ? mat(paint) : paint)
  mesh.position.set(x, y, z)
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

export const box = (w: number, h: number, d: number, paint: Paint, ...at: At) => solid(new THREE.BoxGeometry(w, h, d), paint, at)
export const ball = (r: number, paint: Paint, ...at: At) => solid(new THREE.SphereGeometry(r, 28, 20), paint, at)
export const post = (top: number, bottom: number, h: number, paint: Paint, ...at: At) => solid(new THREE.CylinderGeometry(top, bottom, h, 48), paint, at)
export function ring(r: number, thick: number, paint: Paint, ...at: At): THREE.Mesh {
  const mesh = solid(new THREE.TorusGeometry(r, thick, 14, 60), paint, at)
  mesh.rotation.x = Math.PI / 2
  return mesh
}
export function rod(from: THREE.Vector3, to: THREE.Vector3, r: number, paint: Paint): THREE.Mesh {
  const mesh = solid(new THREE.CylinderGeometry(r, r, from.distanceTo(to), 12), paint, [])
  mesh.position.copy(from).lerp(to, 0.5)
  mesh.quaternion.setFromUnitVectors(V(0, 1, 0), to.clone().sub(from).normalize())
  return mesh
}
export const rope = (points: THREE.Vector3[], r: number, paint: Paint) => solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 160, r, 10), paint, [])
export function group(...parts: THREE.Object3D[]): THREE.Group {
  const all = new THREE.Group()
  for (const part of parts) all.add(part)
  return all
}
export const cloud = (x: number, y: number, z: number, size = 1, paint: Paint = '#ffffff') => group(
  ball(size, paint, x, y, z), ball(0.75 * size, paint, x + size, y - 0.15 * size, z),
  ball(0.7 * size, paint, x - size, y - 0.2 * size, z), ball(0.55 * size, paint, x + 1.7 * size, y - 0.35 * size, z),
)

const HANDS: Record<Arms, [number, number, number]> = { down: [0.48, 0.62, 0.1], up: [0.46, 1.75, 0.05], out: [0.86, 1.12, 0.05], fore: [0.24, 0.95, 0.62], hang: [0.1, 2.05, 0] }

export function guy(who: Who, { x = 0, y = 0, z = 0, turn = 0, tip = 0, pitch = 0, run = 0, arms = 'down', hat }: { x?: number; y?: number; z?: number; turn?: number; tip?: number; pitch?: number; run?: number; arms?: Arms; hat?: string } = {}): THREE.Group {
  const shirt = HUE[who]
  const body = group(
    solid(new THREE.CapsuleGeometry(0.34, 0.42, 8, 20), shirt, [0, 0.78, 0]),
    ball(0.33, SKIN, 0, 1.5, 0), ball(0.05, EYES, -0.12, 1.54, 0.3), ball(0.05, EYES, 0.12, 1.54, 0.3),
  )
  for (const side of [-1, 1]) {
    const foot = V(0.17 * side, 0.06, run * side * 0.32)
    const [hx, hy, hz] = HANDS[arms]
    const hand = V(hx * side, hy, hz)
    body.add(rod(V(0.16 * side, 0.42, 0), foot, 0.1, TROUSERS), box(0.2, 0.12, 0.32, TROUSERS, foot.x, 0.06, foot.z + 0.05))
    body.add(rod(V(0.33 * side, 1.02, 0), hand, 0.085, shirt), ball(0.11, SKIN, hand.x, hand.y, hand.z))
  }
  if (hat) body.add(ball(0.35, hat, 0, 1.6, -0.02), post(0.46, 0.46, 0.05, hat, 0, 1.62, 0))
  body.position.set(x, y, z)
  body.rotation.set(pitch, turn, tip)
  return body
}

function sign(w: number, h: number, height: number, [x = 0, y = 0, z = 0]: At, paint: (ink: CanvasRenderingContext2D) => void): THREE.Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ink = canvas.getContext('2d')!
  ink.textAlign = 'center'
  ink.textBaseline = 'middle'
  ink.lineJoin = 'round'
  paint(ink)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false }))
  sprite.scale.set((height * w) / h, height, 1)
  sprite.position.set(x, y, z)
  sprite.renderOrder = 9
  return sprite
}
export const tag = (who: Who, size: number, ...at: At) => sign(128, 128, size, at, (ink) => {
  ink.fillStyle = HUE[who]
  ink.beginPath()
  ink.arc(64, 64, 58, 0, 7)
  ink.fill()
  ink.fillStyle = EYES
  ink.font = '900 88px "Big Shoulders"'
  ink.fillText(who, 64, 70)
})
export const word = (text: string, color: string, size: number, ...at: At) => sign(512, 160, size, at, (ink) => {
  ink.font = '900 140px "Big Shoulders"'
  ink.lineWidth = 16
  ink.strokeStyle = 'rgba(12,10,8,.75)'
  ink.strokeText(text, 256, 86)
  ink.fillStyle = color
  ink.fillText(text, 256, 86)
})

export function sky(scene: THREE.Scene, top: string, bottom: string): void {
  const canvas = document.createElement('canvas')
  canvas.width = 4
  canvas.height = 256
  const ink = canvas.getContext('2d')!
  const fade = ink.createLinearGradient(0, 0, 0, 256)
  fade.addColorStop(0, top)
  fade.addColorStop(1, bottom)
  ink.fillStyle = fade
  ink.fillRect(0, 0, 4, 256)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  scene.background = map
}

export function light(scene: THREE.Scene, { from = [-6, 12, 8], power = 2.7, sun = '#fff1d6', air = '#cfe3ff', ground = '#8a7a66', fill = 1.4, reach = 15 }: { from?: [number, number, number]; power?: number; sun?: string; air?: string; ground?: string; fill?: number; reach?: number } = {}): void {
  const key = new THREE.DirectionalLight(sun, power)
  key.position.set(...from)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.bias = -0.0005
  key.shadow.normalBias = 0.03
  Object.assign(key.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.1, far: 60 })
  scene.add(new THREE.HemisphereLight(air, ground, fill), key, key.target)
}

export function look(camera: THREE.PerspectiveCamera, from: [number, number, number], at: [number, number, number], fov = 40): void {
  camera.position.set(...from)
  camera.fov = fov
  camera.lookAt(...at)
  camera.updateProjectionMatrix()
}
