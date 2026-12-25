# 3D Finish: Semi-Real & Studio-Tactile

Load for semi-real, tabletop, or tactile studio 3D games (exclusive with
`finish-stylized.md`).

Order by leverage: **geometry craft → roughness & breakup → material contrast →
relief**.

## Critical

- **Roughness maps and finish breakup**: the fastest exit from "AI plastic."
  Give each material class its own roughness range (matte cloth/wood/stone
  `0.75–0.95`, satin paint/plastic `0.35–0.55`, bare polished metal `0.05–0.25`)
  and break up broad surfaces with lightweight procedural roughness variation.
- **Seamless procedural noise and grain**: break up solid fills (wood grain,
  brushed metal streaks, concrete speckle, felt pile, plaster) with tileable
  `CanvasTexture` / `DataTexture` or fragment noise—sized for TV distance so it
  reads tactile without shimmering.
- **Beveled hero edges and layered anatomy**: chamfer 90° edges on hero props
  and architecture so specular catch lines trace their silhouette; build focal
  objects from layered parts (flange, collar, recess, fastener) rather than
  single primitives.

## High

- **Material contrast between adjacent parts**: neighbouring pieces of one prop
  (e.g. wood stock, brass collar, painted steel housing) differ in at least two
  of: value, roughness, metalness, and grain scale.
- **Architectural grounding and trim**: walls, floors, lanes, and fixtures meet
  at baseboards, brackets, sockets, or frames rather than raw interpenetrating
  boxes.
- **`MeshPhysicalMaterial` surface craft**: use `clearcoat` (lacquered wood,
  ceramics, painted arcade cabinets) and `sheen` (felt, velvet, cloth) where
  the material earns it—both stay in the single forward pass with no extra scene
  render.
- **Anisotropic floor filtering**: set `texture.anisotropy` (4–8) on angled
  floors, tables, and lanes so textures stay crisp instead of smearing into
  horizon soup.

## Medium

- **Structural normal and bump mapping**: use procedural bump or normal maps for
  bold relief (plank seams, masonry grooves, knurling, trim ribs) that actually
  reads at 3–4 m or on close-up heroes; skip fine micro-normals that vanish on a
  TV.
- **Subtle organic imperfection**: slight rotation, spacing, or tone variation
  across repeated props keeps the set feeling built rather than stamped.
