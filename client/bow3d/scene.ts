import * as THREE from 'three'
import {
  BOW3D_CAMERA, BOW3D_GALLERY, BOW3D_LANES, BOW3D_RING_BULL, BOW3D_RING_INNER,
  aimPointAtDepth, bow3dBdcRungs,
  type Bow3dSnapshot, type Bow3dSnapshotArrow, type Bow3dSnapshotTarget,
} from '../../shared/bow3d.ts'
import { SnapshotBuffer, lerp } from '../stage3d/interp.ts'
import { CameraShake, addStudioLights, createSparkPool, createStudioStage, resolveCssColor, type SparkPool, type StudioStage } from '../stage3d/studio.ts'

export type Bow3dHudUpdate = {
  scores: number[]
  bullseye: boolean
}

type TargetVisual = {
  root: THREE.Group
  hinge: THREE.Group
  wire: THREE.Mesh
  halo: THREE.Mesh
  haloMat: THREE.MeshBasicMaterial
  shadow: THREE.Mesh
  shadowMat: THREE.MeshBasicMaterial
}

const CHARGE_SEGMENTS = 18

type BdcRungVisual = {
  bar: THREE.Mesh
  leftTick: THREE.Mesh
  rightTick: THREE.Mesh
  mat: THREE.MeshBasicMaterial
}

type ReticleVisual = {
  group: THREE.Group
  ringMat: THREE.MeshBasicMaterial
  dotMat: THREE.MeshBasicMaterial
  hairMat: THREE.MeshBasicMaterial
  chargeSegs: THREE.Mesh[]
  chargeMat: THREE.MeshBasicMaterial
  bdcStem: THREE.Mesh
  bdcStemMat: THREE.MeshBasicMaterial
  bdcRungs: BdcRungVisual[]
  bdcSideLeft: THREE.Mesh
  bdcSideRight: THREE.Mesh
  bdcSideMat: THREE.MeshBasicMaterial
}

type ArrowVisual = {
  group: THREE.Group
  shaftMat: THREE.MeshStandardMaterial
  fletchMat: THREE.MeshBasicMaterial
  trail: THREE.Mesh
  trailMat: THREE.MeshBasicMaterial
  shadow: THREE.Group
  shadowDarkMat: THREE.MeshBasicMaterial
  shadowTintMat: THREE.MeshBasicMaterial
}

type ScorePop = {
  sprite: THREE.Sprite
  mat: THREE.SpriteMaterial
  active: boolean
  age: number
  life: number
  baseY: number
  worldW: number
  worldH: number
}

const MAX_ARROWS = 48
const MAX_POPS = 14
const POP_LIFE_SEC = 0.9
const FORWARD_Z = new THREE.Vector3(0, 0, -1)
const BRASS_COLOR = new THREE.Color(0xf4c752)
const TUNGSTEN_COLOR = new THREE.Color(0xffc978)
const CHALK_COLOR = new THREE.Color(0xf0e9df)
const DUST_COLOR = new THREE.Color(0xb8a38d)
const BDC_REF_Z = BOW3D_LANES[1].z
const BDC_REF_SCALE = (BOW3D_CAMERA.pos.z - BDC_REF_Z) / 13.5

function scorePopWorldHeight(points: number): number {
  const t = Math.max(0, Math.min(1, points / 75))
  return 0.55 + t * 1.45
}

function makeScoreTexture(label: string, fillCss: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.font = '800 92px "Big Shoulders Display", Impact, "Arial Narrow", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.miterLimit = 2
  ctx.strokeStyle = '#100c0a'
  ctx.lineWidth = 18
  ctx.strokeText(label, 128, 68)
  ctx.fillStyle = fillCss
  ctx.fillText(label, 128, 68)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

function makeSoftShadowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const half = size / 2
  const grad = ctx.createRadialGradient(half, half, half * 0.12, half, half, half)
  grad.addColorStop(0, 'rgba(6, 4, 3, 0.92)')
  grad.addColorStop(0.55, 'rgba(6, 4, 3, 0.48)')
  grad.addColorStop(1, 'rgba(6, 4, 3, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function makeSoftHaloTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const half = size / 2
  const grad = ctx.createRadialGradient(half, half, half * 0.35, half, half, half)
  grad.addColorStop(0, 'rgba(255, 220, 148, 0.9)')
  grad.addColorStop(0.52, 'rgba(255, 198, 108, 0.36)')
  grad.addColorStop(1, 'rgba(255, 190, 95, 0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export type Bow3dSceneOptions = {
  canvas: HTMLCanvasElement
  playerColors: string[]
  preserveDrawingBuffer?: boolean
  reducedMotion?: boolean
  onHud?: (update: Bow3dHudUpdate) => void
}

export class Bow3dScene {
  private readonly stage: StudioStage
  private readonly camera: THREE.PerspectiveCamera
  private readonly sparks: SparkPool
  private readonly shake = new CameraShake()
  private readonly buffer = new SnapshotBuffer<Bow3dSnapshot>(55)
  private readonly targets = new Map<number, TargetVisual>()
  private readonly reticles: ReticleVisual[] = []
  private readonly arrows: ArrowVisual[] = []
  private readonly pops: ScorePop[] = []
  private readonly popTextures = new Map<string, THREE.CanvasTexture>()
  private readonly colors: THREE.Color[] = []
  private readonly haloTex: THREE.CanvasTexture | null
  private readonly shadowTex: THREE.CanvasTexture | null
  private readonly reducedMotion: boolean
  private readonly onHud?: (update: Bow3dHudUpdate) => void
  private readonly seenLodged = new Set<number>()
  private readonly seenMissed = new Set<number>()
  private readonly lastScores: number[] = []
  private primed = false
  private readonly tmpDir = new THREE.Vector3()
  private popCursor = 0
  private raf = 0
  private lastPerf = 0
  private disposed = false
  private endedOverride = false

  constructor(opts: Bow3dSceneOptions) {
    this.reducedMotion = !!opts.reducedMotion
    this.onHud = opts.onHud
    this.haloTex = makeSoftHaloTexture()
    this.shadowTex = makeSoftShadowTexture()
    this.stage = createStudioStage(opts.canvas, {
      preserveDrawingBuffer: opts.preserveDrawingBuffer,
      background: 0x100d0b,
      fogColor: 0x100d0b,
      fogNear: 18,
      fogFar: 44,
    })

    this.camera = new THREE.PerspectiveCamera(BOW3D_CAMERA.fovDeg, BOW3D_CAMERA.aspect, 0.2, 70)
    this.camera.position.set(BOW3D_CAMERA.pos.x, BOW3D_CAMERA.pos.y, BOW3D_CAMERA.pos.z)
    this.camera.lookAt(BOW3D_CAMERA.lookAt.x, BOW3D_CAMERA.lookAt.y, BOW3D_CAMERA.lookAt.z)

    addStudioLights(this.stage.scene)
    this.buildGallery()
    this.sparks = createSparkPool(this.stage.scene, 240)
    this.syncColors(opts.playerColors, opts.canvas)
    this.buildArrowPool()
    this.buildPopPool()
  }

  private buildGallery(): void {
    const scene = this.stage.scene
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x2b221b, roughness: 0.84, metalness: 0.06 })
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(28, 38), floorMat)
    floor.rotation.x = -Math.PI / 2
    floor.position.set(0, 0, -11)
    floor.receiveShadow = true
    scene.add(floor)

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x161210, roughness: 0.92, metalness: 0.05 })
    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(38, 12), wallMat)
    leftWall.position.set(-BOW3D_GALLERY.wallX, 5.5, -11)
    leftWall.rotation.y = Math.PI / 2
    scene.add(leftWall)

    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(38, 12), wallMat)
    rightWall.position.set(BOW3D_GALLERY.wallX, 5.5, -11)
    rightWall.rotation.y = -Math.PI / 2
    scene.add(rightWall)

    const backMat = new THREE.MeshStandardMaterial({ color: 0x19130f, roughness: 0.88, metalness: 0.1 })
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(26, 13), backMat)
    backWall.position.set(0, 6, BOW3D_GALLERY.backstopZ)
    backWall.receiveShadow = true
    scene.add(backWall)

    const ribMat = new THREE.MeshStandardMaterial({ color: 0x2b2019, roughness: 0.72, metalness: 0.12 })
    for (let x = -10; x <= 10; x += 2.5) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.18, 11, 0.28), ribMat)
      slat.position.set(x, 5.4, BOW3D_GALLERY.backstopZ + 0.12)
      scene.add(slat)
    }

    const railMat = new THREE.MeshStandardMaterial({ color: 0x3b3129, roughness: 0.52, metalness: 0.45 })
    const brassStripMat = new THREE.MeshStandardMaterial({
      color: 0xe3b455,
      emissive: 0x6b4712,
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.35,
    })

    for (const lane of BOW3D_LANES) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(lane.xSpan * 2.25, 0.14, 0.16), railMat)
      rail.position.set(0, 7.2, lane.z)
      scene.add(rail)

      const strip = new THREE.Mesh(new THREE.BoxGeometry(lane.xSpan * 2.15, 0.035, 0.14 + lane.lane * 0.1), brassStripMat)
      strip.position.set(0, 0.018, lane.z)
      scene.add(strip)

      const postGeom = new THREE.BoxGeometry(0.24, 7.3, 0.24)
      const plinthGeom = new THREE.BoxGeometry(0.46, 0.18, 0.46)
      for (const side of [-1, 1]) {
        const px = side * (lane.xSpan + 1.05)
        const post = new THREE.Mesh(postGeom, ribMat)
        post.position.set(px, 3.65, lane.z)
        post.castShadow = true
        post.receiveShadow = true
        scene.add(post)

        const plinth = new THREE.Mesh(plinthGeom, railMat)
        plinth.position.set(px, 0.09, lane.z)
        plinth.receiveShadow = true
        scene.add(plinth)
      }

      const laneLight = new THREE.PointLight(0xffcf92, 4.8 + lane.lane * 4.0, 22, 1.45)
      laneLight.position.set(2.4, 6.4, lane.z + 2.0)
      scene.add(laneLight)
    }
  }

  private buildArrowPool(): void {
    const shaftGeom = new THREE.CylinderGeometry(0.028, 0.03, 1.05, 6)
    shaftGeom.rotateX(Math.PI / 2)
    const headGeom = new THREE.ConeGeometry(0.064, 0.18, 6)
    headGeom.rotateX(-Math.PI / 2)
    const fletchGeom = new THREE.BoxGeometry(0.2, 0.014, 0.28)
    const trailGeom = new THREE.ConeGeometry(0.09, 2.3, 6, 1, true)
    trailGeom.rotateX(Math.PI / 2)
    trailGeom.translate(0, 0, 1.65)
    const headMat = new THREE.MeshStandardMaterial({ color: 0xf4eee6, roughness: 0.3, metalness: 0.45 })

    for (let i = 0; i < MAX_ARROWS; i++) {
      const group = new THREE.Group()
      group.visible = false

      const shaftMat = new THREE.MeshStandardMaterial({ color: 0xf4eee6, roughness: 0.45, metalness: 0.1 })
      const shaft = new THREE.Mesh(shaftGeom, shaftMat)
      shaft.position.z = 0.52
      group.add(shaft)

      const head = new THREE.Mesh(headGeom, headMat)
      head.position.z = -0.02
      group.add(head)

      const fletchMat = new THREE.MeshBasicMaterial({ color: 0xffc857 })
      const f1 = new THREE.Mesh(fletchGeom, fletchMat)
      f1.position.z = 0.96
      group.add(f1)
      const f2 = new THREE.Mesh(fletchGeom, fletchMat)
      f2.position.z = 0.96
      f2.rotation.z = Math.PI / 2
      group.add(f2)

      const trailMat = new THREE.MeshBasicMaterial({
        color: 0xffc857,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      const trail = new THREE.Mesh(trailGeom, trailMat)
      group.add(trail)

      this.stage.scene.add(group)

      const shadow = new THREE.Group()
      shadow.visible = false
      const shadowDarkMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        map: this.shadowTex ?? undefined,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      })
      const shadowDark = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 1.45), shadowDarkMat)
      shadowDark.rotation.x = -Math.PI / 2
      shadow.add(shadowDark)

      const shadowTintMat = new THREE.MeshBasicMaterial({
        color: 0xffc857,
        map: this.haloTex ?? undefined,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
      const shadowTint = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.95), shadowTintMat)
      shadowTint.rotation.x = -Math.PI / 2
      shadowTint.position.y = 0.004
      shadow.add(shadowTint)

      this.stage.scene.add(shadow)
      this.arrows.push({ group, shaftMat, fletchMat, trail, trailMat, shadow, shadowDarkMat, shadowTintMat })
    }
  }

  private buildPopPool(): void {
    for (let i = 0; i < MAX_POPS; i++) {
      const mat = new THREE.SpriteMaterial({ transparent: true, opacity: 0, depthWrite: false, fog: true })
      const sprite = new THREE.Sprite(mat)
      sprite.visible = false
      sprite.renderOrder = 18
      this.stage.scene.add(sprite)
      this.pops.push({ sprite, mat, active: false, age: 0, life: POP_LIFE_SEC, baseY: 0, worldW: 1, worldH: 0.5 })
    }
  }

  private spawnScorePop(x: number, y: number, z: number, points: number, ring: number, playerIdx: number): void {
    const label = `+${points}`
    const col = ring === 3 ? BRASS_COLOR : (this.colors[playerIdx] ?? BRASS_COLOR)
    const fillCss = `#${col.getHexString()}`
    const key = `${label}|${fillCss}`
    let tex = this.popTextures.get(key) ?? null
    if (!tex) {
      tex = makeScoreTexture(label, fillCss)
      if (!tex) return
      this.popTextures.set(key, tex)
    }
    const pop = this.pops[this.popCursor]
    this.popCursor = (this.popCursor + 1) % MAX_POPS
    const worldH = scorePopWorldHeight(points)
    const worldW = worldH * 2
    pop.active = true
    pop.age = 0
    pop.life = POP_LIFE_SEC
    pop.baseY = y
    pop.worldW = worldW
    pop.worldH = worldH
    pop.mat.map = tex
    pop.mat.opacity = 1
    pop.mat.needsUpdate = true
    pop.sprite.position.set(x, y, z)
    pop.sprite.scale.set(worldW, worldH, 1)
    pop.sprite.visible = true
  }

  private stepPops(dtSec: number): void {
    for (const pop of this.pops) {
      if (!pop.active) continue
      pop.age += dtSec
      if (pop.age >= pop.life) {
        pop.active = false
        pop.sprite.visible = false
        continue
      }
      const p = pop.age / pop.life
      if (this.reducedMotion) {
        pop.mat.opacity = 1
        pop.sprite.scale.set(pop.worldW, pop.worldH, 1)
        continue
      }
      const easeOut = 1 - (1 - Math.min(1, p / 0.22)) ** 2
      const scaleMul = p < 0.22 ? 0.72 + 0.36 * easeOut : 1.08 - 0.08 * Math.min(1, (p - 0.22) / 0.25)
      const lift = (1 - (1 - p) ** 2) * (0.48 + pop.worldH * 0.24)
      pop.sprite.position.y = pop.baseY + lift
      pop.sprite.scale.set(pop.worldW * scaleMul, pop.worldH * scaleMul, 1)
      pop.mat.opacity = p < 0.72 ? 1 : Math.max(0, 1 - (p - 0.72) / 0.28)
    }
  }

  private ensureTarget(t: Bow3dSnapshotTarget): TargetVisual {
    const existing = this.targets.get(t.id)
    if (existing) return existing

    const root = new THREE.Group()
    const wireMat = new THREE.MeshStandardMaterial({ color: 0x5c534c, roughness: 0.6, metalness: 0.35 })
    const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1, 5), wireMat)
    root.add(wire)

    const hinge = new THREE.Group()
    root.add(hinge)

    const r = t.radius
    const backMat = new THREE.MeshStandardMaterial({ color: 0x201a16, roughness: 0.72, metalness: 0.12 })
    const back = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.07, r * 1.07, 0.14, 28), backMat)
    back.rotation.x = Math.PI / 2
    back.castShadow = true
    back.receiveShadow = true
    hinge.add(back)

    const outerMat = new THREE.MeshStandardMaterial({ color: 0xf0e9df, roughness: 0.55, metalness: 0.04 })
    const outer = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.025, 28), outerMat)
    outer.rotation.x = Math.PI / 2
    outer.position.z = 0.072
    hinge.add(outer)

    const innerMat = new THREE.MeshStandardMaterial({ color: 0x241e1a, roughness: 0.65, metalness: 0.06 })
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(r * BOW3D_RING_INNER, r * BOW3D_RING_INNER, 0.028, 24), innerMat)
    inner.rotation.x = Math.PI / 2
    inner.position.z = 0.076
    hinge.add(inner)

    const innerLineMat = new THREE.MeshBasicMaterial({ color: 0xf0e9df })
    const innerLine = new THREE.Mesh(new THREE.RingGeometry(r * (BOW3D_RING_INNER - 0.025), r * BOW3D_RING_INNER, 28), innerLineMat)
    innerLine.position.z = 0.092
    hinge.add(innerLine)

    const bullMat = new THREE.MeshStandardMaterial({
      color: 0xf4c752,
      emissive: 0x8a5b10,
      emissiveIntensity: 0.35 + t.lane * 0.16,
      roughness: 0.34,
      metalness: 0.18,
    })
    const bull = new THREE.Mesh(new THREE.CylinderGeometry(r * BOW3D_RING_BULL, r * BOW3D_RING_BULL, 0.032, 20), bullMat)
    bull.rotation.x = Math.PI / 2
    bull.position.z = 0.082
    hinge.add(bull)

    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffd27d,
      map: this.haloTex ?? undefined,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(r * 3.1, r * 3.1), haloMat)
    halo.position.z = 0.098
    hinge.add(halo)

    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: this.shadowTex ?? undefined,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    })
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(r * 2.1, r * 0.95), shadowMat)
    shadow.rotation.x = -Math.PI / 2
    this.stage.scene.add(shadow)

    this.stage.scene.add(root)
    const visual: TargetVisual = { root, hinge, wire, halo, haloMat, shadow, shadowMat }
    this.targets.set(t.id, visual)
    return visual
  }

  private ensurePlayers(count: number): void {
    const segAngle = (Math.PI * 2) / CHARGE_SEGMENTS
    while (this.reticles.length < count) {
      const idx = this.reticles.length
      const color = this.colors[idx] ?? BRASS_COLOR

      const group = new THREE.Group()
      group.visible = false
      const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.48, depthTest: false })
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.715, 48), ringMat)
      ring.renderOrder = 20
      group.add(ring)

      const postHGeom = new THREE.PlaneGeometry(0.26, 0.074)
      const leftPost = new THREE.Mesh(postHGeom, ringMat)
      leftPost.position.set(-0.79, 0, 0)
      leftPost.renderOrder = 20
      const rightPost = new THREE.Mesh(postHGeom, ringMat)
      rightPost.position.set(0.79, 0, 0)
      rightPost.renderOrder = 20
      const topPost = new THREE.Mesh(new THREE.PlaneGeometry(0.074, 0.26), ringMat)
      topPost.position.set(0, 0.79, 0)
      topPost.renderOrder = 20
      group.add(leftPost, rightPost, topPost)

      const hairMat = new THREE.MeshBasicMaterial({ color: CHALK_COLOR, transparent: true, opacity: 0.42, depthTest: false })
      const armGeom = new THREE.PlaneGeometry(0.55, 0.03)
      const leftArm = new THREE.Mesh(armGeom, hairMat)
      leftArm.position.set(-0.385, 0, 0)
      leftArm.renderOrder = 20
      const rightArm = new THREE.Mesh(armGeom, hairMat)
      rightArm.position.set(0.385, 0, 0)
      rightArm.renderOrder = 20
      const topArm = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.55), hairMat)
      topArm.position.set(0, 0.385, 0)
      topArm.renderOrder = 20
      group.add(leftArm, rightArm, topArm)

      const milGeom = new THREE.PlaneGeometry(0.028, 0.115)
      for (const mx of [-0.52, -0.28, 0.28, 0.52]) {
        const tick = new THREE.Mesh(milGeom, hairMat)
        tick.position.set(mx, 0, 0.002)
        tick.renderOrder = 20
        group.add(tick)
      }

      const dotMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.78, depthTest: false })
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.044, 16), dotMat)
      dot.renderOrder = 22
      group.add(dot)

      const chargeMat = new THREE.MeshBasicMaterial({ color: TUNGSTEN_COLOR, transparent: true, opacity: 0.68, depthTest: false })
      const chargeSegs: THREE.Mesh[] = []
      for (let s = 0; s < CHARGE_SEGMENTS; s++) {
        const start = Math.PI / 2 - (s + 1) * segAngle + 0.045
        const segGeom = new THREE.RingGeometry(0.745, 0.81, 3, 1, start, segAngle - 0.09)
        const seg = new THREE.Mesh(segGeom, chargeMat)
        seg.renderOrder = 20
        seg.visible = false
        group.add(seg)
        chargeSegs.push(seg)
      }

      const bdcStemMat = new THREE.MeshBasicMaterial({ color: CHALK_COLOR, transparent: true, opacity: 0.36, depthTest: false })
      const bdcStem = new THREE.Mesh(new THREE.PlaneGeometry(0.028, 1), bdcStemMat)
      bdcStem.renderOrder = 20
      group.add(bdcStem)

      const bdcRungs: BdcRungVisual[] = []
      const barGeom = new THREE.PlaneGeometry(2, 0.038)
      const tickGeom = new THREE.PlaneGeometry(0.032, 0.14)
      for (let r = 0; r < 3; r++) {
        const mat = new THREE.MeshBasicMaterial({ color: CHALK_COLOR, transparent: true, opacity: 0.52, depthTest: false })
        const bar = new THREE.Mesh(barGeom, mat)
        bar.renderOrder = 21
        const leftTick = new THREE.Mesh(tickGeom, mat)
        leftTick.renderOrder = 21
        const rightTick = new THREE.Mesh(tickGeom, mat)
        rightTick.renderOrder = 21
        group.add(bar, leftTick, rightTick)
        bdcRungs.push({ bar, leftTick, rightTick, mat })
      }

      const bdcSideMat = new THREE.MeshBasicMaterial({ color: CHALK_COLOR, transparent: true, opacity: 0.22, depthTest: false })
      const sideGeom = new THREE.PlaneGeometry(0.02, 1)
      const bdcSideLeft = new THREE.Mesh(sideGeom, bdcSideMat)
      bdcSideLeft.renderOrder = 19
      const bdcSideRight = new THREE.Mesh(sideGeom, bdcSideMat)
      bdcSideRight.renderOrder = 19
      group.add(bdcSideLeft, bdcSideRight)

      group.renderOrder = 20
      this.stage.scene.add(group)

      this.reticles.push({ group, ringMat, dotMat, hairMat, chargeSegs, chargeMat, bdcStem, bdcStemMat, bdcRungs, bdcSideLeft, bdcSideRight, bdcSideMat })
    }
  }

  syncColors(cssColors: string[], scope?: Element | null): void {
    this.colors.length = 0
    for (const css of cssColors) this.colors.push(resolveCssColor(css, scope))
    for (let i = 0; i < this.reticles.length; i++) {
      const col = this.colors[i] ?? BRASS_COLOR
      this.reticles[i].ringMat.color.copy(col)
      this.reticles[i].dotMat.color.copy(col)
    }
  }

  resize(width: number, height: number): void {
    if (this.disposed) return
    this.stage.resize(width, height, this.camera)
  }

  pushSnapshot(snap: Bow3dSnapshot, nowPerfMs: number): void {
    if (this.disposed) return
    this.buffer.push(snap, nowPerfMs)
    this.detectEvents(snap)
  }

  private detectEvents(snap: Bow3dSnapshot): void {
    if (!this.primed) {
      this.primed = true
      if (snap.tick > 1) {
        for (const a of snap.arrows) {
          if (a.state === 1) this.seenLodged.add(a.id)
          else if (a.state === 2) this.seenMissed.add(a.id)
        }
        this.lastScores.length = snap.players.length
        for (let i = 0; i < snap.players.length; i++) this.lastScores[i] = snap.players[i].score
        this.onHud?.({ scores: [...this.lastScores], bullseye: false })
        return
      }
    }
    let bullseye = false
    const targetById = new Map(snap.targets.map((t) => [t.id, t]))
    for (const a of snap.arrows) {
      if (a.state === 2 && !this.seenMissed.has(a.id)) {
        this.seenMissed.add(a.id)
        this.sparks.burst(a.x, Math.max(0.08, a.y), a.z + 0.08, DUST_COLOR, 7, 2.6)
        continue
      }
      if (a.state !== 1 || this.seenLodged.has(a.id)) continue
      this.seenLodged.add(a.id)
      const col = a.ring === 3 ? BRASS_COLOR : (this.colors[a.playerIdx] ?? BRASS_COLOR)
      this.sparks.burst(a.x, a.y, a.z + 0.14, col, a.ring === 3 ? 26 : 12, a.ring === 3 ? 6.8 : 4.5)
      if (a.ring === 3) {
        bullseye = true
        this.shake.kick(0.55)
      } else if (a.ring === 2) {
        this.shake.kick(0.22)
      }
      const target = targetById.get(a.targetIdx)
      const liftY = target ? target.y + target.radius * 0.92 : a.y + 0.55
      this.spawnScorePop(a.x, liftY, a.z + 0.22, a.points, a.ring, a.playerIdx)
    }

    let scoresChanged = snap.players.length !== this.lastScores.length
    if (!scoresChanged) {
      for (let i = 0; i < snap.players.length; i++) {
        if (snap.players[i].score !== this.lastScores[i]) {
          scoresChanged = true
          break
        }
      }
    }
    if (scoresChanged || bullseye) {
      this.lastScores.length = snap.players.length
      for (let i = 0; i < snap.players.length; i++) this.lastScores[i] = snap.players[i].score
      this.onHud?.({ scores: [...this.lastScores], bullseye })
    }
  }

  start(): void {
    if (this.disposed || this.raf) return
    this.lastPerf = performance.now()
    const loop = (t: number) => {
      if (this.disposed) return
      const dtSec = Math.min(0.05, Math.max(0.001, (t - this.lastPerf) / 1000))
      this.lastPerf = t
      const sampled = this.buffer.sample(t)
      if (sampled) this.applyInterpolated(sampled.a, sampled.b, sampled.alpha)
      this.sparks.step(dtSec)
      this.stepPops(dtSec)
      const kick = this.shake.sample(dtSec, this.reducedMotion)
      this.camera.position.set(BOW3D_CAMERA.pos.x + kick.x, BOW3D_CAMERA.pos.y + kick.y, BOW3D_CAMERA.pos.z)
      this.camera.lookAt(BOW3D_CAMERA.lookAt.x, BOW3D_CAMERA.lookAt.y, BOW3D_CAMERA.lookAt.z)
      this.stage.renderer.render(this.stage.scene, this.camera)
      this.raf = requestAnimationFrame(loop)
    }
    this.raf = requestAnimationFrame(loop)
  }

  setEnded(ended: boolean): void {
    this.endedOverride = ended
    if (!ended) return
    const latest = this.buffer.latest()
    if (latest) this.renderAt(latest)
  }

  renderAt(snap: Bow3dSnapshot): void {
    if (this.disposed) return
    this.applyInterpolated(snap, snap, 1)
    this.camera.position.set(BOW3D_CAMERA.pos.x, BOW3D_CAMERA.pos.y, BOW3D_CAMERA.pos.z)
    this.camera.lookAt(BOW3D_CAMERA.lookAt.x, BOW3D_CAMERA.lookAt.y, BOW3D_CAMERA.lookAt.z)
    this.stage.renderer.render(this.stage.scene, this.camera)
  }

  private applyInterpolated(a: Bow3dSnapshot, b: Bow3dSnapshot, alpha: number): void {
    const pCount = b.players.length
    this.ensurePlayers(pCount)

    const targetsA = new Map(a.targets.map((t) => [t.id, t]))

    const ended = b.ended || this.endedOverride
    for (let i = 0; i < this.reticles.length; i++) {
      const visible = i < pCount && !ended
      this.reticles[i].group.visible = false
      if (!visible) continue

      const pa = a.players[i] ?? b.players[i]
      const pb = b.players[i]
      if (pb.connected === false) continue
      const u = lerp(pa.aimU, pb.aimU, alpha)
      const v = lerp(pa.aimV, pb.aimV, alpha)
      const charge = lerp(pa.charge, pb.charge, alpha)

      const ret = this.reticles[i]
      const refPt = aimPointAtDepth(u, v, BDC_REF_Z)
      ret.group.visible = true
      ret.group.position.set(refPt.x, refPt.y, refPt.z + 0.12)
      ret.group.scale.setScalar(BDC_REF_SCALE)
      ret.ringMat.opacity = pb.holding ? 0.5 : 0.28
      ret.dotMat.opacity = pb.holding ? 0.86 : 0.62
      ret.hairMat.opacity = pb.holding ? 0.48 : 0.26
      const litSegs = pb.holding && charge > 0.01 ? Math.max(1, Math.round(charge * CHARGE_SEGMENTS)) : 0
      for (let s = 0; s < CHARGE_SEGMENTS; s++) ret.chargeSegs[s].visible = s < litSegs

      const rungs = bow3dBdcRungs(u, v, pb.holding ? charge : 0.08)
      for (let r = 0; r < 3; r++) {
        const spec = rungs[r]
        const vis = ret.bdcRungs[r]
        vis.bar.visible = r > 0
        vis.leftTick.visible = true
        vis.rightTick.visible = true
        vis.bar.position.set(0, spec.localY, 0.004)
        vis.bar.scale.set(spec.halfW, spec.active ? 1.25 : 0.9, 1)
        vis.leftTick.position.set(-spec.halfW, spec.localY, 0.005)
        vis.rightTick.position.set(spec.halfW, spec.localY, 0.005)
        const tickScale = r === 0 ? 1.1 : spec.active ? 1.15 : 0.85
        vis.leftTick.scale.set(1, tickScale, 1)
        vis.rightTick.scale.set(1, tickScale, 1)
        vis.mat.color.copy(spec.active ? TUNGSTEN_COLOR : CHALK_COLOR)
        vis.mat.opacity = pb.holding
          ? (spec.active ? 0.78 : 0.46)
          : (spec.active ? 0.46 : 0.24)
      }

      const farY = rungs[2].localY
      const stemTop = -0.1
      const stemH = Math.max(0.06, stemTop - farY)
      ret.bdcStem.position.set(0, (stemTop + farY) * 0.5, 0)
      ret.bdcStem.scale.set(1, stemH, 1)
      ret.bdcStemMat.opacity = pb.holding ? 0.42 : 0.22

      const dx = rungs[0].halfW - rungs[2].halfW
      const dy = rungs[0].localY - rungs[2].localY
      const sideLen = Math.hypot(dx, dy)
      const midX = (rungs[0].halfW + rungs[2].halfW) * 0.5
      const midY = (rungs[0].localY + rungs[2].localY) * 0.5
      const tilt = Math.atan2(dx, Math.max(0.001, dy))
      ret.bdcSideLeft.position.set(-midX, midY, 0)
      ret.bdcSideLeft.scale.set(1, sideLen, 1)
      ret.bdcSideLeft.rotation.z = tilt
      ret.bdcSideRight.position.set(midX, midY, 0)
      ret.bdcSideRight.scale.set(1, sideLen, 1)
      ret.bdcSideRight.rotation.z = -tilt
      ret.bdcSideMat.opacity = pb.holding ? 0.26 : 0.14
    }

    for (const tb of b.targets) {
      const ta = targetsA.get(tb.id) ?? tb
      const vis = this.ensureTarget(tb)
      const x = lerp(ta.x, tb.x, alpha)
      const y = lerp(ta.y, tb.y, alpha)
      const z = lerp(ta.z, tb.z, alpha)
      const recoil = lerp(ta.recoil, tb.recoil, alpha)

      vis.root.position.set(x, y, z)
      vis.hinge.rotation.x = -recoil * 0.48
      vis.haloMat.opacity = tb.hitFlash ? 0.78 : recoil * 0.42
      vis.shadow.position.set(x, 0.024, z)
      const hScale = 1 + Math.max(0, y - 1.2) * 0.14
      vis.shadow.scale.set(hScale, hScale, 1)
      vis.shadowMat.opacity = Math.max(0.28, 0.64 - y * 0.07)

      const railHeight = Math.max(0.2, 7.2 - y - tb.radius)
      vis.wire.scale.set(1, railHeight, 1)
      vis.wire.position.set(0, tb.radius + railHeight / 2, 0)
    }

    const arrowsA = new Map<number, Bow3dSnapshotArrow>(a.arrows.map((ar) => [ar.id, ar]))
    for (let i = 0; i < this.arrows.length; i++) {
      const vis = this.arrows[i]
      if (i >= b.arrows.length) {
        vis.group.visible = false
        vis.shadow.visible = false
        continue
      }
      const ab = b.arrows[i]
      const aa = arrowsA.get(ab.id) ?? ab
      const x = lerp(aa.x, ab.x, alpha)
      const y = lerp(aa.y, ab.y, alpha)
      const z = lerp(aa.z, ab.z, alpha)
      const vx = lerp(aa.vx, ab.vx, alpha)
      const vy = lerp(aa.vy, ab.vy, alpha)
      const vz = lerp(aa.vz, ab.vz, alpha)

      vis.group.visible = true
      vis.group.position.set(x, y, z)
      const speed = Math.hypot(vx, vy, vz)
      if (speed > 0.01) {
        this.tmpDir.set(vx / speed, vy / speed, vz / speed)
        vis.group.quaternion.setFromUnitVectors(FORWARD_Z, this.tmpDir)
      }

      const col = this.colors[ab.playerIdx] ?? BRASS_COLOR
      vis.fletchMat.color.copy(col)
      vis.trailMat.color.copy(col)
      vis.trail.visible = ab.state === 0
      vis.shaftMat.color.setHex(ab.state === 2 ? 0x9b8e82 : 0xf4eee6)

      if (ab.state === 0) {
        vis.shadow.visible = true
        vis.shadow.position.set(x, 0.028, z)
        vis.shadow.rotation.y = Math.atan2(vx, vz)
        const alt = Math.max(0, y)
        const sScale = 0.85 + alt * 0.22
        vis.shadow.scale.set(sScale, 1, sScale)
        vis.shadowDarkMat.opacity = Math.max(0.24, 0.78 - alt * 0.1)
        vis.shadowTintMat.color.copy(col)
        vis.shadowTintMat.opacity = Math.max(0.16, 0.48 - alt * 0.06)
      } else {
        vis.shadow.visible = false
      }
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.raf = 0
    this.sparks.clear()
    this.buffer.reset()
    this.haloTex?.dispose()
    this.shadowTex?.dispose()
    for (const tex of this.popTextures.values()) tex.dispose()
    this.popTextures.clear()
    this.stage.dispose()
  }
}
