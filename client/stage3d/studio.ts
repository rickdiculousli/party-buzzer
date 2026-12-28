import * as THREE from 'three'

export type StudioOptions = {
  preserveDrawingBuffer?: boolean
  background?: number
  fogColor?: number
  fogNear?: number
  fogFar?: number
  maxDpr?: number
}

export type StudioStage = {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  resize: (width: number, height: number, camera?: THREE.Camera) => void
  dispose: () => void
}

let swatchCtx: CanvasRenderingContext2D | null = null

export function resolveCssColor(css: string, scope?: Element | null): THREE.Color {
  const color = new THREE.Color(0xf4eee6)
  if (typeof document === 'undefined') return color
  let value = css.trim()
  const match = /^var\((--[\w-]+)\)$/.exec(value)
  if (match) {
    const el = scope ?? document.documentElement
    value = getComputedStyle(el).getPropertyValue(match[1]).trim() || '#f4eee6'
  }
  if (!swatchCtx) {
    const c = document.createElement('canvas')
    c.width = 1
    c.height = 1
    swatchCtx = c.getContext('2d', { willReadFrequently: true })
  }
  if (!swatchCtx) return color
  swatchCtx.clearRect(0, 0, 1, 1)
  swatchCtx.fillStyle = value
  swatchCtx.fillRect(0, 0, 1, 1)
  const [r, g, b] = swatchCtx.getImageData(0, 0, 1, 1).data
  color.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace)
  return color
}

export function createStudioStage(canvas: HTMLCanvasElement, opts: StudioOptions = {}): StudioStage {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: !!opts.preserveDrawingBuffer,
  })
  const maxDpr = opts.maxDpr ?? 2
  renderer.setPixelRatio(Math.min(maxDpr, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.1
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap

  const scene = new THREE.Scene()
  const bg = opts.background ?? 0x120f0d
  scene.background = new THREE.Color(bg)
  if (opts.fogFar) {
    scene.fog = new THREE.Fog(opts.fogColor ?? bg, opts.fogNear ?? 14, opts.fogFar)
  }

  const resize = (width: number, height: number, camera?: THREE.Camera) => {
    const w = Math.max(1, Math.round(width))
    const h = Math.max(1, Math.round(height))
    renderer.setSize(w, h, false)
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    } else if (camera instanceof THREE.OrthographicCamera) {
      const aspect = w / h
      const halfH = (camera.top - camera.bottom) / 2
      camera.left = -halfH * aspect
      camera.right = halfH * aspect
      camera.updateProjectionMatrix()
    }
  }

  const dispose = () => {
    disposeObject(scene)
    if (scene.background instanceof THREE.Texture) {
      scene.background.dispose()
      scene.background = null
    }
    if (scene.environment instanceof THREE.Texture) {
      scene.environment.dispose()
      scene.environment = null
    }
    renderer.dispose()
    renderer.forceContextLoss()
  }

  return { renderer, scene, resize, dispose }
}

export function addStudioLights(scene: THREE.Scene): { key: THREE.DirectionalLight; rim: THREE.DirectionalLight; fill: THREE.HemisphereLight } {
  const fill = new THREE.HemisphereLight(0xffe6c4, 0x1a1512, 0.72)
  scene.add(fill)

  const key = new THREE.DirectionalLight(0xffdcb0, 2.15)
  key.position.set(5.5, 13.5, 9.5)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.camera.near = 2
  key.shadow.camera.far = 48
  key.shadow.camera.left = -14
  key.shadow.camera.right = 14
  key.shadow.camera.top = 12
  key.shadow.camera.bottom = -6
  key.shadow.bias = -0.0005
  scene.add(key)

  const rim = new THREE.DirectionalLight(0xffd4a0, 0.52)
  rim.position.set(-6, 8, -28)
  scene.add(rim)

  return { key, rim, fill }
}

export function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Light || obj instanceof THREE.InstancedMesh) {
      obj.dispose()
    }
    const mesh = obj as THREE.Mesh
    if (mesh.geometry) mesh.geometry.dispose()
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const mat of mats) {
        for (const value of Object.values(mat)) {
          if (value instanceof THREE.Texture) value.dispose()
        }
        if (mat instanceof THREE.ShaderMaterial) {
          for (const uniform of Object.values(mat.uniforms)) {
            if (uniform?.value instanceof THREE.Texture) uniform.value.dispose()
          }
        }
        mat.dispose()
      }
    }
  })
}

type Spark = {
  active: boolean
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  age: number
  life: number
  scale: number
  color: THREE.Color
}

export type SparkPool = {
  burst: (x: number, y: number, z: number, color: THREE.Color, count?: number, speed?: number) => void
  step: (dtSec: number) => void
  clear: () => void
}

export function createSparkPool(scene: THREE.Scene, maxParticles = 240): SparkPool {
  const geom = new THREE.OctahedronGeometry(0.045, 0)
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const mesh = new THREE.InstancedMesh(geom, mat, maxParticles)
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  mesh.frustumCulled = false
  scene.add(mesh)

  const dummy = new THREE.Object3D()
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0)
  const white = new THREE.Color(0xffffff)
  const sparks: Spark[] = Array.from({ length: maxParticles }, () => ({
    active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 0.4, scale: 1, color: new THREE.Color(0xffd27d),
  }))
  for (let i = 0; i < maxParticles; i++) {
    mesh.setMatrixAt(i, hidden)
    mesh.setColorAt(i, white)
  }
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true

  let cursor = 0
  let rng = 1337
  const rand = () => {
    rng = (rng * 1664525 + 1013904223) >>> 0
    return rng / 4294967296
  }

  const burst = (x: number, y: number, z: number, color: THREE.Color, count = 16, speed = 5.5) => {
    for (let i = 0; i < count; i++) {
      const s = sparks[cursor]
      cursor = (cursor + 1) % maxParticles
      const theta = rand() * Math.PI * 2
      const elev = (rand() - 0.2) * Math.PI * 0.65
      const v = speed * (0.45 + rand() * 0.75)
      s.active = true
      s.x = x
      s.y = y
      s.z = z
      s.vx = Math.cos(theta) * Math.cos(elev) * v
      s.vy = Math.sin(elev) * v + 1.8
      s.vz = Math.sin(theta) * Math.cos(elev) * v * 0.55 + 1.5
      s.age = 0
      s.life = 0.28 + rand() * 0.26
      s.scale = 0.7 + rand() * 0.8
      s.color.copy(color)
      mesh.setColorAt(cursor === 0 ? maxParticles - 1 : cursor - 1, s.color)
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }

  const step = (dtSec: number) => {
    let dirty = false
    for (let i = 0; i < maxParticles; i++) {
      const s = sparks[i]
      if (!s.active) continue
      dirty = true
      s.age += dtSec
      if (s.age >= s.life) {
        s.active = false
        mesh.setMatrixAt(i, hidden)
        continue
      }
      s.vy -= 14 * dtSec
      s.x += s.vx * dtSec
      s.y += s.vy * dtSec
      s.z += s.vz * dtSec
      const rem = 1 - s.age / s.life
      dummy.position.set(s.x, s.y, s.z)
      dummy.rotation.set(s.age * 10, s.age * 14, 0)
      const k = s.scale * rem
      dummy.scale.set(k, k, k * 1.8)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
    }
    if (dirty) mesh.instanceMatrix.needsUpdate = true
  }

  const clear = () => {
    for (let i = 0; i < maxParticles; i++) {
      sparks[i].active = false
      mesh.setMatrixAt(i, hidden)
    }
    mesh.instanceMatrix.needsUpdate = true
  }

  return { burst, step, clear }
}

export class CameraShake {
  private energy = 0
  private phase = 0

  kick(amount: number): void {
    this.energy = Math.min(1, this.energy + amount)
  }

  sample(dtSec: number, disabled = false): { x: number; y: number } {
    if (disabled || this.energy <= 0.001) {
      this.energy = 0
      return { x: 0, y: 0 }
    }
    this.phase += dtSec * 46
    this.energy *= Math.exp(-dtSec * 12)
    const amp = this.energy * 0.09
    return { x: Math.sin(this.phase * 1.3) * amp, y: Math.cos(this.phase * 1.7) * amp }
  }
}
