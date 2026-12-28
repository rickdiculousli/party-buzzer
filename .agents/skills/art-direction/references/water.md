# Water, Ice & Reflective Surfaces

Load only when water, pools, rivers, ice, puddles, or mirror/glossy floors are
visible in the scene.

## Critical

- **Depth colour shift and Fresnel reflection**: steep downward angles reveal
  shallow tint and submerged geometry; grazing angles reflect sky and scene
  lights via Fresnel. This single-pass foundation carries most browser water.
- **Dual-layer scrolling normal ripples**: combine at least two differently
  scaled and angled ripple layers so water reads as natural interference instead
  of a sliding conveyor belt.

## High

- **Procedural water caustics**: project a lightweight animated Voronoi or
  dual-sine caustic pattern onto shallow beds and submerged walls, fading with
  depth and angled to the key light.
- **Shoreline foam and wet-edge darkening**: mark where water meets solid
  geometry with a subtle foam/meniscus rim plus a darker, lower-roughness wet
  band just above the waterline.
- **Half-res planar reflection (budget-gated)**: use a half-resolution
  `Reflector` only on a flat hero water, ice, or polished studio floor where
  sharp reflections carry the scene's identity. It counts as the game's **one**
  budgeted extra render pass on MacBook Neo; otherwise stick to Fresnel +
  envMap. Blurred or frosted reflections can render well below half-res and
  skip tiny accessories via layers.

## Medium

- **Puddle contrast on wet ground**: mix smooth low-roughness puddles with
  darker damp borders and matte dry ground rather than glazing the whole floor.
- **Traffic-driven surface wear**: scuff glossy floors or ice with soft broad
  frosting and sparse faint marks concentrated in high-traffic zones, keeping
  edges cleaner and painted markings legible underneath.
- **Surface wakes and splash rings**: expanding ripple rings where objects enter
  or cross the surface anchor action in the water.
