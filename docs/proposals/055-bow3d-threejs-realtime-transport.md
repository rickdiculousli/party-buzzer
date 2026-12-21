---
id: 055
title: Real-time binary minigame transport, Three.js studio kit, and Bow 3D shooting gallery
kind: feature
size: L
judge: neon
status: done
lens: eng
proposed_by: f4736768-2150-47c0-98e7-8705eb794e89
proposed_on: 2026-12-21
---

## Opportunity
Even after commit `db08f9a6` moved `BowBoard` to Canvas 2D and deduplicated non-board frames, real-time action minigames still hit three structural limits that cause judder and block richer 2.5D/3D games:

1. **Packet-driven rendering without interpolation:** `server/index.ts:154` pumps the runtime on `setInterval(16)` (jittering between 0, 1, and 2 steps per pump) and broadcasts on every pump. `client/useSocket.ts:249` calls `setMinigameFrame(msg.frame)` on every arriving packet, re-rendering `Board` -> `Handover` -> `Match` -> game board and drawing synchronously in `useLayoutEffect` with no `requestAnimationFrame` loop or snapshot interpolation. WiFi or timer jitter translates directly into repeated or skipped frames.
2. **Verbose JSON wire churn:** Sending named-key JSON board frames scales poorly to 3D worlds (positions, velocities, depths, hits) and allocates hundreds of short-lived JS objects/strings per second on the TV browser's main thread.
3. **No GPU 3D/2.5D game foundation:** Each arcade POC hand-rolls 2D SVG or Canvas drawing without shared lighting, depth, shadows, particles, or camera motion.

### Transport investigation (measured on k16, Node v26.12.1)
We evaluated three transports for a trusted home LAN (1 board + 8–16 phones, HTTP or `local-ip.sh` HTTPS, Vite dev proxy):

- **WebTransport (HTTP/3 QUIC):** Browser support reached Baseline in March 2026 (including Safari/iOS), but Node v26.12.1 here does not ship `node:quic` (`ERR_UNKNOWN_BUILTIN_MODULE`), third-party Node servers require native C++ bindings, and WebTransport fails completely on plain HTTP fallback (`tls: false`) and Vite's HTTP dev proxy.
- **WebRTC DataChannels (unreliable UDP):** Requires SDP signaling, ICE/DTLS handshakes, a native C++ or heavy JS server stack in Node, and slower wake-from-sleep phone reconnects — all to avoid TCP head-of-line blocking, which on a 1-hop LAN (1–5 ms RTT) is already smaller than a 50–67 ms client interpolation buffer.
- **Existing `/ws` WebSocket (`setNoDelay`, `perMessageDeflate: false`) with multiplexed binary frames (`ArrayBuffer` / `DataView`):** Zero new transport dependencies, works on HTTP and HTTPS and Vite proxy, reuses existing heartbeat, clock sync, and phone wake/reconnect logic.

Benchmarking a realistic 3D `bow3d` board frame (8 players, 12 targets at varied depths, 24 3D arrows; 7 interleaved runs x 2,000 frames on k16, `errors = 0`, decoded checksums verified):

| Format | Wire size | @ 30 Hz | Pure enc+dec CPU (median, range) | Loopback `ws` end-to-end (median, range) |
| --- | --- | --- | --- | --- |
| Verbose JSON (current style) | 4,751 B | 139.2 KB/s | 43.9 us/frame (76.3–89.9 ms / 2k) | 39.9 us/frame (74.1–92.4 ms / 2k, codec-bound) |
| Compact JSON (quantized tuples) | 1,460 B | 42.8 KB/s | 13.4 us/frame (17.6–29.9 ms / 2k) | 17.1 us/frame (30.6–49.7 ms / 2k) |
| Binary `DataView` over `/ws` | 672 B | 19.7 KB/s | 1.4 us/frame (2.3–3.1 ms / 2k) | 7.9 us/frame (12.3–19.3 ms / 2k, `ws` syscall-bound) |

Key takeaway: codec CPU is <1% of a 16.67 ms display budget, so **bypassing Preact state + 30 Hz snapshots + client `requestAnimationFrame` interpolation** is what eliminates visual stutter. Multiplexing **binary `ArrayBuffer` frames** on `/ws` shrinks each snapshot 7.1x so every board frame fits inside one ~1,460 B Ethernet/WiFi MTU packet and allocates zero per-entity JS objects on decode.

## Proposal
Build a lightweight real-time binary transport seam and a shared Three.js studio foundation (supporting both 3D and 2.5D games on one engine), and prove them end-to-end with a new **`bow3d`** vertical slice: a first-person 3D shooting gallery with targets at varied distances and tap-and-hold phone aiming.

### Hard constraints
- **Do not touch existing `bow`:** Leave `server/minigames/bow/`, `client/BowBoard.tsx`, `client/BowPlayer.tsx`, `client/bow-*.ts`, `client/bow-*.css`, and `docs/backlogs/bow.md` unchanged. Add `bow3d` as a separate minigame ID with its own directories: `server/minigames/bow3d/` and `client/bow3d/`.
- **Multiplexed binary `/ws` fast path:** Extend `server/index.ts`, `server/hub.ts`, `server/minigames/runtime.ts`, and `client/useSocket.ts` so a minigame definition may optionally supply a binary board frame encoder (`boardBinaryFrame`) and a broadcast cadence (`boardFrameEveryTicks`, e.g. 2 ticks = 30 Hz while physics steps at 60 Hz). Binary frames carry a compact header (tag, game ID, match hash/generation, tick, `simMs`) and travel on `/ws` as `ArrayBuffer` (`ws.binaryType = 'arraybuffer'`), delivered directly to a subscriber callback on `useSocket` (`onBinaryFrame`) without calling Preact `setState`. Text JSON frames remain unchanged for lifecycle, scores/results, host rows, discrete acks, and deduplicated phone frames.
- **Client snapshot interpolation:** Add a small pure snapshot ring buffer / interpolator (`client/stage3d/interp.ts`) that buffers ~2 snapshots (~50–67 ms render delay) and smoothly interpolates target/arrow/reticle poses at the display's native `requestAnimationFrame` rate (60/120 Hz), cleanly handling entity spawns, hits/lodges, and packet gaps.
- **Shared Three.js studio kit (`client/stage3d/`):** Add `three` (and `@types/three`), dynamically imported (`import()`) only when a 3D/2.5D minigame mounts on `/board` so quiz and phone bundles never load Three.js. Provide reusable studio primitives: WebGLRenderer wrapper with strict `dispose()` on unmount, ResizeObserver DPR capping (max 2), studio tungsten key/rim lighting and floor/backdrop matching `docs/design.md` §1, player-hue materials from `shared/hues.ts`, a pooled particle/spark burst system, subtle camera kick, and a deterministic `renderAt(ms)` hook for frozen reviews and filmstrips.
- **`bow3d` FPV shooting gallery gameplay:**
  - **Board (3D FPV):** Elevated medium-high first-person view looking slightly downrange into a lit studio shooting gallery with **3 depth lanes** (near, mid, far) holding moving targets of varied distances, sizes, and lateral speeds; farther targets pay higher points (depth-scaled ring/bullseye payouts). Arrows spawn along the camera sightline zeroed at Near and **travel away into depth (`-Z`)** along a clean 3D ballistic arc (`g = 4.9`) with speed scaling by draw, shaft aligned to velocity tangent, identity-colored trail/fletching, height-reactive arrow floor drop-shadows and target plumb shadows across the brass lane strips, lodging into targets (with recoil wobble, brass sparks, hit flash, and in-world perspective-scaled 3D score popups) or sticking into the backstop/floor with a subtle dust puff on miss. Each connected player's persistent translucent **sniper BDC funnel optic** shows hairlines, horizontal windage/lead ticks, and strictly monotonic Near/Mid/Far stadia rungs that compress smoothly upward as draw increases (zero target-locking jumps).
  - **Phone (dual-thumb relative trackpad + draw trigger, no Three.js):** Sideways full-bleed landscape control deck (`useSideways()`) split into a **left relative trackpad** (speed-curved sensitivity with livelier horizontal gain, plus a tight 9% RTS edge-autoscroll band showing 3 dense pulsing chevrons that continues scrolling smoothly as a held thumb eats into fire bounds) and an independent **right Hold-to-Draw trigger** (separate `pointerId` for simultaneous aim + draw, zero lift-jitter, 250 ms default draw delay that still senses early holds immediately without lockout, and full countdown carry-over). Continuous aim/hold inputs coalesce to ~30 Hz with a trailing-edge flush; discrete release sends immediately with an in-memory `seq` (never `localStorage`).
  - **HTML HUD overlay:** Self-ticking `MatchClock` and `MatchCount` (`3 / 2 / 1`), player score plates, winner call, `JoinCode`, and `Handover` stay in thin Preact DOM over the WebGL canvas, never re-rendering per 30 Hz binary snapshot.

### Suggested direction (lead has latitude)
- Start with crisp procedural/toy-diorama Three.js geometries (turned wooden/brass target discs on overhead tracks, lit gallery bays, extruded fletched arrows) rather than external `.glb` assets, so the vertical slice is self-contained and matches `docs/design.md` §1.
- Consider showing a subtle charge ring around each holding player's reticle on both the phone pad and the TV board, and a brief gravity-arc depth indicator on the reticle so players quickly intuit how much hold reaches the mid vs. far lane.
- Keep `bow3d` audio light in this vertical slice by reusing existing board cues (`award`, `climb`, etc.) and phone haptics (`haptics.ts`); custom archery Strudel cues can follow once gameplay is playtested.

**In:** Binary `/ws` frame fast-path + `useSocket` subscriber; `client/stage3d/` kit + `three` lazy chunk; `server/minigames/bow3d/` simulation + binary encoder; `client/bow3d/` Three.js board + tap-and-hold phone; registry/protocol wiring (`bow3d`); unit tests for 3D ballistics, binary codec round-trip, and snapshot interpolation; `tools/sim-bow3d.ts` bot runner; frozen review scenario for `bow3d`.
**Out:** Any edits to existing `bow`, `tank`, `tug`, `poker`, `sketch`, or `ink`; `.glb` asset pipeline; WebRTC or WebTransport; Three.js on phones; custom Strudel archery sound composition.

Judge: neon, because this establishes the shared real-time binary transport contract, the Three.js studio foundation for all future 2.5D/3D games, and the 3D ballistic feel of `bow3d`.

## What you'll see
- Host can prepare and start **Bow 3D** from `/host` (and in setlists) alongside the untouched existing **Bow**.
- On `/board`, the TV shows a lit 3D first-person shooting gallery at smooth, vsync-locked frame pacing with targets moving across near, mid, and far depth lanes.
- On `/`, each player's phone shows a sideways dual-thumb control deck (left relative trackpad with RTS edge autoscroll + 3 chevrons, right Hold-to-Draw trigger, zero Three.js loaded on the phone). Sliding steers the translucent sniper BDC optic on the TV; holding Draw compresses the Near/Mid/Far funnel rungs smoothly upward and releasing fires a 3D arrow downrange into the targets with floor shadows, target recoil, sparks, in-world 3D score popups, and a phone hit/miss readout + haptic.
- On match close or Play Again, WebGL resources dispose cleanly with no leaked contexts, and the quiz stage returns via `Handover`.

## Verification
- `npm test` (including new unit tests for `bow3d` 3D ballistic collision/scoring, binary frame encode/decode round-trip, `Hub` binary frame broadcast without breaking JSON frames, and `stage3d/interp` interpolation/gap handling).
- `npm run typecheck` and `npm run build` — verify Vite code-splits `three` into an async chunk not statically imported by the phone or quiz entrypoints.
- `npm run lint:gpu` and `npm run qa:perf` on the board.
- `npm run test:review -- --grep @bow3d` at board (`1280x720`, `1024x600`) and phone (`390x844`, `375x667`, `360x560`) viewports, using `renderAt(ms)` for deterministic 3D captures.
- Live disposable-room run with `npm run sim-bow3d` + real browser `/board` and phone tap-and-hold verification: confirm 0 Preact `Board` re-renders per 30 Hz binary snapshot during steady play (only on score/phase events), smooth arrow flight on TV, and clean WebGL disposal across 3 consecutive start/cancel/close cycles.
- Run `adversarial-qa` (including blind read on `bow3d` board and phone frames) before calling done.

## Shown
- Binary `/ws` fast-path + 0 Preact HUD mutations during steady play + phone bundle isolation: live disposable-room Playwright check (`server/index.ts` serving `dist/`) -> `steadyBinaryFramesIn1500ms: 48` (~32 Hz, `avgBinaryBytes: 286`), `steadyJsonMinigameFrames: 0`, `steadyHudDomMutationsIn1500ms: 0`, `boardLoadedThree: true`, `phoneLoadedThree: false`, `boardErrors: []`, `phoneErrors: []` across match play, results, and 3 consecutive start/cancel/close WebGL lifecycle cycles.
- Vite code-splitting: `npm run build` -> `dist/assets/scene-*.js 570.35 kB | gzip: 144.22 kB` split cleanly from `dist/assets/index-*.js` (Three.js never imported by phones or quiz).
- Unit tests + typecheck + GPU lint + comment ratchet: `npm run typecheck`, `npm run lint:gpu` (`0 new issues`), 20/20 targeted `bow3d`/`playtest`/`comments` unit tests, 1519/1519 non-bow tests in full `npm run test:changed` plus 34/34 standalone `server/minigames/bow/world.test.ts` (861 ms; its pre-existing stress wall-clock check only flakes under 16-worker parallel CPU saturation and was left untouched).
- Perf & review fits: `npm run qa:perf` -> 16/16 scenes `[PASS]`; `npm run test:review -- --grep @bow3d` -> `8 passed (9.1s)` across board (`1280x720`, `1024x600`) and phone (`390x844`, `375x667`, `360x560`).
- Adversarial QA & human playtesting: 2 visual critic rounds + 2 blind eye reads, 3 blind live persona playtesters via the new `playtest` module (`npm run qa:playtest`) catching 5 real live-play bugs (frozen `MatchClock`/`MatchCount` on binary boards, trailing-edge aim throttle lag, ghost reticle on reload/disconnect, countdown hold drop, off-pad cancel stickiness), live phone/TV playtesting with Rick (dual-thumb relative trackpad + 9% RTS edge autoscroll with 3 chevrons eating into fire bounds, 250 ms sensed draw delay, elevated perspective + monotonic sniper BDC funnel scope, 50% flatter arc, arrow/target floor shadows and miss puffs), plus an independent Gemini 4 Neon spec-vs-code review with all 9 findings fixed.
- Easy to miss: existing `bow` is completely untouched (`git status` confirms zero edits under `server/minigames/bow/`, `client/BowBoard.tsx`, `client/BowPlayer.tsx`, `client/bow-*`).
- Not shown: multi-phone living-room stress test with 6–8 simultaneous physical phones over home WiFi.

## Risks and the alternative considered
- **Alternative 1 — WebRTC DataChannels or WebTransport:** Rejected because Node v26.12.1 lacks native `node:quic`, both require heavy/native dependencies or break HTTP fallback and Vite proxying, and LAN RTT (1–5 ms) does not justify UDP complexity when a 50–67 ms interpolation buffer already masks rare WiFi retransmits.
- **Alternative 2 — PixiJS / 2D Canvas only:** Rejected because future minigames include both 2D and 3D; standardizing on Three.js (using 2.5D for flat games) avoids maintaining two engines and lighting kits.
- **Alternative 3 — Bit-level packing / delta bitmaps (kept in back pocket):** Deferred for `bow3d`. At 672 B/frame, byte-aligned `DataView` (`Int16`/`Uint16` coords + 1-byte flag/enum bitfields) already fits inside a single ~1,460 B MTU packet, uses 19.7 KB/s at 30 Hz, and is syscall-bound (`ws` framing is ~6.5 us vs. 1.4 us codec); stateless full snapshots also self-heal on reconnect or late board mount without per-socket delta baselines. Revisit bit-packing or bitsets only when a future game either (a) exceeds ~1,400 B/frame (splits across 2 MTU packets, e.g. 80–100+ simultaneous dynamic entities) or (b) transmits a destructible cell/voxel grid (1 bit per cell).
- **Risk — Headless Playwright WebGL speed/flakiness:** Headless Chromium uses SwiftShader software WebGL; keep shadow map resolution and shader passes modest, cap DPR, and drive frozen review captures through `renderAt(ms)` with one explicit frame render instead of a running `rAF` loop.
- **Risk — Tap-and-hold charge readability:** Players may misjudge how long to hold for near vs. far lanes without immediate visual feedback; tune charge curve, gravity, and reticle feedback during live playtest.

## Needs from the operator
