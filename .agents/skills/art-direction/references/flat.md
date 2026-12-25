# Flat Renderer (DOM, SVG & 2D Canvas)

Load for games rendered primarily with DOM, CSS, SVG, or 2D Canvas (such as
tabletop, card, drawing, or quiz-staged modes).

Order by leverage: **staging & planes → light & shadows → tactile surfaces →
crispness**.

## Critical

- **Tactile surfaces over flat fills**: replace bare solid boxes and smooth
  generic gradients with believable world materials—felt pile, paper grain,
  brushed brass, wood, chalk, print ink, or CRT scanlines—using lightweight
  seamless procedural noise/grain where the material calls for it.
- **One lamp and grounded shadows**: every sheen, vignette, highlight, and cast
  shadow agrees on one lamp position. Resting pieces (cards, chips, tokens,
  pads) seat tightly with crisp contact shadows rather than floating inside
  heavy blurred `box-shadow` halos.
- **Clean plane separation**: at most three depth planes (`docs/design.md` §1),
  each with its own value and contrast range, keeping words on quiet ground.
- **Crisp HiDPI scaling**: 2D canvases scale their backing store cleanly (capped
  for MacBook Neo bandwidth) so lines, icons, and text stay razor sharp with no
  blurry upscaling or subpixel smear.

## High

- **Edge and trim craft**: borders, hairline rules, bevels, subtle inner
  highlights, and framing rails separate layers cleanly without stacking heavy
  containers.
- **TV-distance detail frequency**: grain, hatching, and thin rules stay
  readable at 3–4 m without shimmering or turning into static.
- **Dark-gradient banding control**: wide soft CSS or canvas gradients on dark
  backgrounds carry fine grain (like `--rig-grain`) so they do not band on TVs.
- **Smooth composited look**: motion relies on `transform`, `opacity`, or lean
  canvas redraws—never stacked fullscreen CSS `backdrop-filter` or blur filters
  that stall a 60 Hz browser frame.

## Medium

- **Subtle organic variation**: slight irregularity in paper stock, token
  placement, or repeated set dressing keeps a surface handcrafted rather than
  rubber-stamped.
- **Layered backdrop depth**: subtle parallax or dim set dressing behind the
  play plane gives a flat game spatial presence without stealing focus.
