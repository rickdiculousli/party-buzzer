# Translucent & Organic Materials

Load only when foliage, paper, wax, lanterns, cloth, glass, crystal, or gems are
visible in the scene.

## Critical

- **Backlit subsurface translucency**: simulate light bleeding through thin or
  organic surfaces (leaves, paper lanterns, wax, frosted plastic, gems) using
  cheap single-pass wrap-lighting, warm backlit rim, or thickness-tinted glow—no
  multi-pass SSS buffers.
- **Foliage clusters with `alphaTest` and softened normals**: build trees and
  plants from clustered cutout (`alphaTest`) leaf cards with spherical/blended
  normals so canopies light as cohesive volumes rather than flat quads or smooth
  green spheres.

## High

- **Browser-smart glass and crystal**: read glass first through sharp specular
  highlights, Fresnel edge brightness, and subtle tint/opacity—never flat
  `opacity: 0.3` grey plastic. Reserve `MeshPhysicalMaterial` `transmission` +
  `ior` for **one** hero focal prop, counting it as the game's one budgeted
  extra render pass on MacBook Neo.

## Medium

- **Cloth and paper sheen**: use single-pass `sheen` and `sheenRoughness` on
  felt, fabric, or textured paper props so grazing light feels soft rather than
  plastic.
- **Gentle wind sway**: simple single-frequency vertex sway with per-instance
  phase offset keeps foliage alive without complex skeletal/branch rigs.
