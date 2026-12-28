# Three.js / WebGL 3D Look-Dev

Load for every Three.js / WebGL 3D game, paired with **one** of
`finish-stylized.md` or `finish-semireal.md`.

## Three.js budget (MacBook Neo A18 Pro)

- **Lights & overdraw**: 1 shadow-casting key light (1024px default, 2048px when
  close-up shadow edges demand it); default to one forward pass with native
  MSAA and keep large stacked transparent layers few (see `SKILL.md` for pixel
  and extra-pass caps).

## Geometry, draw calls & frame-impact budget

- **Screen-size-matched mesh simplification**: match sphere, cylinder, and tube
  segment counts to on-screen pixel size from the gameplay camera. Use 8–12
  radial segments for small limbs, joints, and background props, reserving
  16–24 for close-up hero silhouettes. Share one unit `BufferGeometry` across
  clones instead of rebuilding geometry per object.
- **Instancing & draw-call batching**: batch repeated props, spectators, ropes,
  particles, and multi-part casts (ships, vehicles, creatures, or characters)
  into `InstancedMesh` or merged static geometry. For articulated casts, keep
  lightweight headless `Object3D` hierarchies for transforms/IK and write their
  `matrixWorld` into shared per-part `InstancedMesh`es (`setColorAt` for player
  colours). Own shared geometries per stage rather than module scope so
  `stage.dispose()` cannot evict a sibling stage's GPU buffers. Always compact
  `InstancedMesh.count` to live items only—never leave zero-scaled dead
  instances inside the draw call.
- **Shadow-caster diet**: set `castShadow = true` only on hero silhouettes and
  props whose shadows land on the play area. Keep `castShadow = false` on
  particles, sparks, puffs, ropes, water, decals, outer stands/walls, and tiny
  props, since every shadow caster pays its triangle cost twice. On detailed
  hero props or pickups with 3D micro-relief, split the simple base body
  (`castShadow = true`) and high-detail relief (`castShadow = false`) into two
  single-material `InstancedMesh`es sharing transforms so you keep the ground
  shadow without rendering invisible detail into the shadow map.
- **Shader & per-frame hygiene**: bound fragment-shader loops to active item
  counts and avoid per-frame allocations (`Vector3`, `Matrix4`, geometry, or
  textures inside the frame loop).
- **No mid-game shader compiles**: call `renderer.compile(scene, camera)` once
  after building the scene (it walks hidden meshes, though not hidden lights or
  offscreen render-target passes). Pre-allocate `InstancedMesh` colour buffers
  (`setColorAt`) before compiling, keep one undisposed material alive for any
  repeating dynamic effect so WebGL program refcount never drops to 0, and pause
  shadows dynamically with `shadow.intensity = 0` and
  `renderer.shadowMap.autoUpdate = false` instead of toggling `castShadow`.
- **Measure before/after at max cast**: check draw calls and triangles summed
  across every pass (main, shadow, reflection), rendered megapixels, and JS
  frame time at maximum player count before and after adding meshes, rigs, or
  shaders, and simplify any mesh whose cost is invisible from TV distance.

Order by leverage: **camera → albedo & colour → tone curve → light & shadows →
AO & atmosphere → glow & post**.

## Critical

- **Mid-value albedo (darkness from light)**: keep dark wood, stone, walls, and
  floors above ~4% linear reflectance so lights, shadows, AO, and surface relief
  can actually register. Create mood by lowering fill light, not painting
  materials near black.
- **Color-space discipline**: `renderer.outputColorSpace = THREE.SRGBColorSpace`;
  sRGB (`THREE.SRGBColorSpace`) on albedo and emissive textures; linear
  (`THREE.NoColorSpace`) on data maps (roughness, metalness, normal, bump, AO).
- **Deliberate tone curve and exposure**: compare `NeutralToneMapping`,
  `AgXToneMapping`, and `ACESFilmicToneMapping` at the scene's exposure and
  verify that rendered `--id-*` player hues preserve `tools/hues.test.ts`'s
  OKLab separation (`>= 9`) and match DOM plates.
- **Lightweight IBL (`scene.environment`)**: attach a procedural
  `RoomEnvironment` or PMREM sky/studio cubemap so `MeshStandardMaterial` metals
  never go dead black and gloss has smooth roll-off. Tune `envMapIntensity` so
  dark indoor scenes do not wash out.
- **Soft directional shadow from one key light**: use `PCFShadowMap` with tuned
  `shadow.radius` (or `VSMShadowMap` when needed). Verify the shadow camera
  covers the **entire** play area first, then tighten the frustum around it and
  tune `bias` + `normalBias` to avoid both striping and detached shadows.
- **Roughness contrast and binary metalness**: neighbouring surfaces separate
  clearly across matte, satin, and polished roughness bands. Keep `metalness`
  binary (`0` for non-metals and painted metal; `~0.85–1.0` for bare metal).

## High

- **One shadow story per object**: do not pair an angled directional shadow with
  an unaligned contact blob straight underneath—one object must never imply two
  contradictory lamps.
- **Ambient occlusion (baked, vertex, or aligned contact)**: installed Three.js
  WebGL `postprocessing/` includes no AO pass, and adding a dependency is a
  project decision. Build crevice and seating depth with baked AO maps, vertex
  AO, or grounded contact decals aligned to the key light.
- **Fresnel rim light (targeted)**: use a back-rim directional light or a
  1-line Fresnel shader *only* where a hero subject risks merging into dark or
  busy ground. Never coat every mesh in stock AI rim glow, and keep rims off
  measurement-cyan.
- **Backdrop-matched depth fog**: match `Fog` / `FogExp2` colour seamlessly to
  the sky or studio backdrop so distant geometry recedes cleanly with no hard
  horizon seam.
- **Dark-gradient dithering**: set `material.dithering = true` (or subtle screen
  grain) on wide dark backdrops, walls, and floors so smooth falloffs do not
  band on TVs.
- **Depth-buffer and alpha hygiene**: keep `camera.near >= 0.1` (tight `near`/`far`
  ratio prevents distant Z-fighting); use `alphaTest` cutouts instead of blended
  `transparent: true` for foliage, fences, and decals; set `depthWrite: false`
  on additive FX.

## Medium

- **Emissive glow and bloom**: prefer cheap additive halo meshes or sprites
  first (zero extra pass, keeps native MSAA). If multiple glowing elements
  justify `EffectComposer` + half-res `UnrealBloomPass` (threshold `> 1.0`,
  HDR `emissiveIntensity > 1`), enable MSAA (`samples: 4`) on the render target.
  Remember `OutputPass` overrides per-material `toneMapped: false`—keep crisp
  player marks in DOM, after output, or under `NeutralToneMapping`.
- **Volumetric light cones and haze**: fake light shafts with translucent
  additive cone meshes or 2–4 layered mist cards, and only when a visible light
  fixture motivates them.
- **Camera FOV and curve smoothness**: pick a readable FOV (~35–55° typical,
  avoiding fisheye warp) and give curved focal silhouettes enough segments so
  they read smoothly from the gameplay camera.
