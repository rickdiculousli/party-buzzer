---
id: 066
title: One audio catalog, unified reveal choreography, and instanced audio engine
kind: maintenance
size: L
judge: neon
status: done
lens: eng
proposed_by: comprehensive-audio-sound-pass
proposed_on: 2026-12-26
---

## Opportunity

The audio stack has a Python studio (`tools/foley/`), a kit for every question format, and whole-round ending verification through static story checks and live Playwright listening (`npm run qa:listen`). Its domain rules are solid: two layers of sound (show + game kits) in C major / A minor, three question-outcome categories (`WonBy`), no exception lists (`Hold`, `Count`, `Open`, explicit ear-tuned levels), and whole-story verification in Zwicker phon.

The implementation underneath (~10,600 lines across 40+ files) has four structural problems:

- **Five-way cue metadata split**: 95 of 142 cues are single `.flac`/`.wav` files wrapped in 1-layer synth recipes with manually hardcoded millisecond `sustain` values in `client/cues.ts`. Adding or tuning one cue spans `Cue` (`client/sound.ts`), `RECIPES`/`STANDARD`/`HEARD_ON` (`client/cues.ts`), duplicated `tier`/`on` plus 68 per-cue `trim` values in `tools/qa/bench/rules.json`, manual `KIT_CUES`/`SCORES_CUES`/`POUR_CUES` lists (`client/board-cues.ts`), manual `prime(...)` lists (`Board.tsx`, `Player.tsx`), and `CREDITS.md`. Both `tools/loudness.ts` and `vite.config.ts` regex-patch `client/cues.ts` inside `/* cue:recipes */` markers. Because semantic roles are absent from the data, `tools/qa/bench/story.ts` and `tools/qa/listen.ts` guess them by regexing cue names, while `tools/qa/bench/rules.ts` matches `BAND` with `\.wav$` and misses `.flac` kits.
- **Fragmented reveal choreography**: Visual timing lives in `shared/{choice,closest,order,link,name,pin,landslide,wall}.ts`, sound offsets live in `client/board-cues.ts`, and playback uses five incompatible mechanisms—`useRevealCues` in `Board.tsx`, `useRevealCues` inside `LinkBoard`/`NameBoard`, bespoke `useEffect` loops without rejoin in `LandslideBoard`/`ScoresBeat`, a DOM FLIP callback for point pours in `Board.tsx`, and split buzz/countdown hooks (`useReveal`, `Spoken`, `Countdown`). `Board.tsx` holds six coupled refs just to survive pause and reload on dead answers, and `tools/qa/bench/stories.ts` reconstructs countdowns, reveals, and pours by hand instead of testing the board's own plan.
- **Global-singleton audio runtime with no extension seam**: `client/sound.ts` holds ~15 module-level mutable globals, mixes in CSS `getComputedStyle` readers (`TUNE`/`tune`), raw one-off oscillators (`timeStopCue`), dead code (`playOnce`), and a single-caller handle (`openChannel`). Its `restOf()` rejoin helper skips synth layers. Extension games in `extensions/` cannot register sound kits without editing closed core tables.
- **Redundant renderers, mixers, and scenario registries**: The repo maintains four audio engines (WebAudio, a full pure-JS WebAudio clone in `tools/loudness.ts`, a headless-Chromium `OfflineAudioContext` harness in `tools/qa/bench/engine.ts`, and `qa:listen`'s live `AudioWorklet` tap), four linear resampler/mixers (`story.ts`, `moment.ts`, `overlaps.ts`, `foley/score.ts`), two FFTs (`tools/fft.ts`, `tools/qa/sound.ts`), and seven overlapping registries of the same ~10 game moments (`program.json`, `rules.json` overlaps, `moments.ts`, `stories.ts`, `listen.ts`, `foley/film.ts`, `foley/scores.ts`).

## Proposal

Reorganize the audio, reveal choreography, and verification stack into four deep areas behind four explicit seams—`AudioCatalog`, `MomentPlan`, `AudioPort`, and `ScenarioRunner`—preserving every shipped sound, loudness level, and gameplay timing unchanged.

### 1. Single-source sound catalog & ingest (`audio/catalog` + `tools/audio/ingest.ts`)

- Define each kit once in declarative `CueSpec` entries: `id`, `kit`, `surface` (`board | phone | both`), `semantic` (`countdown | step | home | encore | loss | stumble | points | call | foley | ambient`), `pitched`, optional `duck` (`hero | event`), `level` (`{ tier, trimPhon? } | { ownPhon }`), optional `anchorMs` (explicit structural beat, e.g. `260` on `award`/`penalty`), `source` (`asset | synth`), and `credit`. Migrate all 68 `trim` values from `rules.json` and all 16 numeric levels from `STANDARD` into `CueSpec`.
- `npm run audio:ingest` decodes peak-normalized `.flac` assets, measures `durationMs`, solves `gainDb` in Zwicker phon while holding `truePeak <= LIMITER.threshold - 0.25 dB`, checks mono fold-down, speaker translation, clean tails, and `CREDITS.md` coverage, and writes a core-only generated manifest (`catalog.generated.json`). No regex-patching of TypeScript source and no manual `sustain` milliseconds.
- Pre-bake only the dry synth pre-layers of the 10 legacy hybrid cues (`award`, `penalty`, `leader`, `time-up`, `podium`, `fanfare`, `sketch-over`, `sketch-timeup`, `poker-allin`, `poker-win`) from the committed WAVs + JS renderer into `.flac` files, and trim `name-won.flac` on disk to `2150 ms` so no asset relies on recipe truncation.
- **Hard constraints**:
  - Keep optional `room`/`hall` sends on `asset` cues (runtime convolvers remain for 19 pure-synth cues, 9 groove loops, and the `tension` bed); this preserves `podium` at `1.122x` without pitch-shifting its hall tail, preserves the 7 pure-file cues that use `room`, and lets `time-up` (`hall: 0.15`) and `sketch-timeup` (`hall: 0.08`) share one dry asset. Multiple `CueSpec`s may reference the same `.flac` with independent `gainDb`/`hall` (`phone-up` + `sketch-yours`).
  - Core `catalog.generated.json` must contain zero extension entries so `checkPrivateExtensionLeaks` stays clean. Extension games ship an optional pre-ingested kit inside `extensions/<repo>/<game>/` (generated by `audio:ingest --ext <dir>`, static `.flac`s under `public/sounds/`) merged at Vite bundle/dev time via a virtual module in `vite.extensions.ts` (and registered in `scripts/test-changed.ts` `EXTENSION_LOADERS`).
  - Keep parameterized synth factories (or a narrow typed `playSynth` hook) for `sketch-right` (`rightFrom`) and `sketch-all` (`allAbove`), and expose `durationMs(cue)` on the audio port for Poker's `fitFlight`.

### 2. Server buzz timestamps & unified choreography (`shared/choreography/`)

- Stamp explicit buzz-resolution timestamps on `Round`: `settledAt` (terminal end), `penaltyAt` (stamped on `wrong`, cleared on `rebound`/`correct`/`clearQuestion`), and `answerAt` (stamped on `revealAnswer`). Clear all three in `clearQuestion`, pass them through `viewFor`, and shift them in `resumeRoom()`.
- **Hard constraint (pause safety)**: When any action (`overrideCorrect`, `revealAnswer`, `wrong`, `timeUp`) stamps `settledAt`, `penaltyAt`, or `answerAt` while `state.pausedAt !== undefined`, stamp `state.pausedAt` and record it in `pausedDeadlines` so `resumeRoom()` shifts it instead of elapsing the pause duration.
- Replace `revealTimes()` (`shared/wall.ts`), per-format cue builders (`client/board-cues.ts`), and manual story assembly (`tools/qa/bench/stories.ts`) with one pure planner in `shared/choreography/`:
  `planMoment(state, opts?: { reduced?: boolean; tunables?: Partial<Tunables> }) -> MomentPlan | null`
  emitting `id` (per sub-moment, e.g. `landslide:<q>:<stmt>:<phase>:<at>`, `scores:<at>`, `finale:<spentAt>`, `<q>:reveal`), `originMs`, `wonBy`, `outcome`, `tuneless`, `counts`, `milestones` (`answerAtMs`, `lightAtMs`, `doneAtMs`, `steps`), `holds`, `cues` (each carrying explicit `semantic`), and optional `countdown`.
- **Hard constraints**:
  - `milestones` and `holds` may read **only** fields that survive `hub.viewFor(player)` (`ADR 0002`); enforce `planMoment(boardState).milestones === planMoment(phoneState).milestones` across every question kind. Board-only fields (`r.answers`, `r.link.locks`, `r.named.missed`) may feed only board `cues`.
  - Move `chunks()` from `client/ui.ts` into `shared/` so `planMoment` computes `spokenMs` for spoken verdicts (`round.spoken`) and emits `'type'` cues and delayed `award`/`penalty`/pour cues; drive `<Spoken>` from `originMs` + `paused`, and extend `scoresBeforeReveal` to subtract `round.award.points` while pre-verdict.
  - Reveal-time point pours live inside `MomentPlan.cues` (aggregated via `scoreKey(state, playerId)` for teams and gated on `points > 0` for scoreless `buzzer`). Keep `pourCues(gains)` exported for `SketchBoard`, and retain a thin `useFlip` fallback in `Board.tsx` strictly for out-of-band score gains (`setScore`, post-reveal `countLink`) when no active `MomentPlan` or `ScoresBeat` owns the change.
  - Keep mid-play live events (`LinkBoard` card turns/locks/`hold4`, `NameBoard` claims, `join`, `buzz`, `duel` votes) as discrete `play()` calls outside `MomentPlan`.

### 3. Instanced `AudioEngine`, `TimelinePlayer`, and thin surfaces (`client/audio/`)

- Replace global mutable state in `client/sound.ts` with `createAudioEngine(catalog, { surface, contextFactory?, onCue? })`:
  - `'phone'` applies immutable `PHONE_GAIN = 0.5` (`-6.02 dB`, shared with `audio:ingest`); delete mutable `setSurfaceGain`, `setDialled`, dead `playOnce`, and `openChannel`.
  - Turn `timeStopCue` into a normal `show` cue. Move `TUNE`, `parseTune`, `tune`, and `markGap` to `client/css-tune.ts` (re-exporting pure `TUNE` defaults from `shared/`).
  - Preload assets automatically from `catalog.filesFor(surface)` on boot/unlock; delete manual `prime(...)` enumerations in `Board.tsx` and `Player.tsx`.
  - Keep `unlock(): AudioContext` on `AudioEngine` (for `Player`/`Talk`/`Recorder` mic worklets, `ADR 0017`/`0018`) and wire `onCue` to `CustomEvent('cue')` in the browser entry (for `playtest`, `qa:listen`, and filming).
  - Expose a narrow `AudioPort` via Preact context for built-in pads/boards and as an explicit prop on `client/minigames.tsx` for minigames and extensions.
- Build a single `TimelinePlayer` (`idle | playing(id, originMs) | paused(id)`) inside `AudioEngine` driving `choice`, `closest`, `order`, `link`, `name`, `pin`, `landslide`, `scores`, `finale`, and buzz verdicts/dead answers through `syncTimeline(plan, { nowMs, paused })`:
  - **Hard constraint (grace & unlock)**: Fresh `plan.id` entry uses `graceMs = 80` (so normal WS latency never clips attacks or emits `intoMs`, which `qa:listen` filters out of `played`), while `resume()`, `reload`, and mid-reveal `unlock()` use `graceMs = 0` and rejoin both asset buffers and multi-layer synth cues against `originMs`.
- Unify tension-bed ramp + countdown ticks under `syncBed`, with **two hard constraints**:
  - `Countdown.tsx`'s `onZero` → `spent` → `closed` and visual `struck` numeral sync must stay driven by a room-clock controller independent of `AudioContext` `cold()` state, so an unclicked board never leaves `Open` stuck past 0.
  - `BedAndCountdown` must key tension ramp progress on a stable countdown identity + `totalMs` (not shifting `until`) so pause/resume and mid-countdown reloads preserve intensity.

### 4. Unified verification & studio tooling (`tools/audio/`)

- Consolidate FFT (`tools/fft.ts`), Zwicker phon (`tools/loudness-model.ts`), linear resampling, track mixing, chord/masking/peak/speaker checks into one `tools/audio/dsp.ts`, deleting duplicate mixers and `tools/qa/sound.ts`.
- Run the **Asset Gate** (`asset.test.ts`, Node) against the catalog (retaining the small JS synth renderer for the 37 synth cues + `tension` bed with one WebAudio parity test) and the **Story Gate** (`story.test.ts` + `story-faults.test.ts`, Node) directly on `planMoment(fixtureState)` (using `cue.semantic` instead of name regexes, plus cross-surface overlap checks migrated from `bench.test.ts` and `moment <report.json>` for `playtest`).
- Merge `tools/qa/listen.ts` and `tools/foley/film.ts` into one Playwright `ScenarioRunner` (`--listen` for `npm run qa:listen`, `--film` for video capture) plus an offline `mux` subcommand (`silent.mp4` + `events.json` + candidate `.flac` dir → `*-now.mp4` / `*-new.mp4`) so Python studio A/B auditioning stays instant without re-running Playwright.
- Split `tools/foley/kits.py` into per-kit files under `tools/foley/kits/`.
- Retire `tools/qa/bench/engine.ts`, `takes.ts`, `client/bench/`, `tools/qa/sound.ts`, `tools/sndlib.ts`, `tools/demo-sounds.ts`, `client/anim/`'s recipe editor panels (`Layers.tsx`, `Track.tsx`, `SoundList.tsx`), and `vite.config.ts`'s `/* cue:recipes */` + `/__snd/*` + `/__bench/*` endpoints (keep `/__anim/save` for `client/style.css` + `client/toss.ts`). Repoint `tools/rules.ts` to catalog `durationMs` and shared `TUNE`.

### 5. Skills & agent guidance (`.agents/skills/`, shaped with `skill-shaper`)

The two audio-touching skills teach the retired architecture in detail—not just file paths, but workflows that stop existing:

- **`.agents/skills/sound-direction/`** (`SKILL.md`, `references/story.md`): replace the claim that buzz formats have no schedule (`Board.tsx`/`useReveal.ts`/`Countdown.tsx`), replace `client/board-cues.ts`, `tools/qa/bench/{moments,stories}.ts`, `tools/foley/{kits.py,film.ts,score.ts}`, and `npm run bench -- moment|story|scenes|look` with `AudioCatalog` + `npm run audio:ingest`, `shared/choreography/` (`planMoment`), `tools/foley/kits/<kit>.py`, and the unified `ScenarioRunner` + offline `mux` workflow.
- **`.agents/skills/adversarial-qa/`** (`SKILL.md`, `references/sound.md`, `references/rulings.md`, `evals/evals.json`): replace the synth-bench take-climbing workflow (`bench -- take|ledger|compare|trace|calibrate|rescore|reanalyse`, `/bench.html`, `bench:audition`, `.qa/sound/takes/`, `client/cues.ts` recipes, `tools/qa/bench/rules.json` `"band": false` rules) with the catalog/ingest asset gate, `MomentPlan` story gate, `qa:listen` live capture, and studio offline `mux` A/B clips; update `rulings.md` tool paths and `evals/evals.json` cue references.
- Update `AGENTS.md`, `ARCHTECTURE.md`, `README.md`, and `tools/README.md` in lockstep, and reshape edited skills with `skill-shaper` (including its cold newcomer test on a real sound ask).

### Suggested incremental delivery order

1. Server buzz timestamps (`settledAt`, `penaltyAt`, `answerAt`, pause-stamp fix) + `shared/choreography/` (`planMoment`, `<Spoken>` timing) + `story.test.ts` cutover.
2. Instanced `AudioEngine`, `TimelinePlayer`, `BedAndCountdown`, `client/css-tune.ts`, and thin `Board`/`Player`/component adapters.
3. Single-source `AudioCatalog`, `audio:ingest`, dry hybrid baking + `name-won.flac` trim, and extension `SoundKit` seam.
4. Unified `tools/audio/dsp.ts`, merged Playwright `ScenarioRunner` + offline `mux`, and per-kit `tools/foley/kits/`.
5. Prune retired bench/recipe-editor tooling, update `tools/boundaries.ts` and `tools/comments.ts`, and reshape `.agents/skills/{sound-direction,adversarial-qa}` plus repo docs with `skill-shaper`.

In: the four areas and seams above (`AudioCatalog` with extension kit discovery, `MomentPlan` with server buzz timestamps, instanced `AudioEngine`/`AudioPort` with thin surface adapters, and unified `tools/audio/` verification with `ScenarioRunner`), retirement of duplicate tooling, and reshaping `.agents/skills/{sound-direction,adversarial-qa}` plus repo docs to match.
Out: changing how any approved cue or moment sounds or looks, new game kits, new music beds, phone sound redesign, or changing the `bmesh` verify command row.

Judge: neon, because this reshapes shared state contracts, client audio lifecycle, Vite extension bundling, and the entire audio verification stack.

## What you'll see

- Every game mode, reveal, countdown, pause, reload, phone chime, scores beat, and minigame sounds and times identically to `fa4817c2`, except two real fixes: `<Spoken>` respects `paused`, and `overrideCorrect` while paused plays its verdict and pour cleanly on resume.
- Adding a sound or kit requires editing one kit declaration and running `npm run audio:ingest`—zero regex-edited TypeScript, zero duplicated tier/surface/trim tables, zero manual `sustain` values, and zero cue-name regexes in tests.
- Extension games can ship self-contained sound kits under `extensions/` without modifying core files or leaking private names.
- Static story tests run directly against the same `planMoment()` function the board executes, and `qa:listen` + studio filming share one Playwright scenario runner.
- Total audio + audio-QA code footprint drops roughly in half (~10,600 lines to ~4,500 lines) with no redundant renderers, mixers, or bench-take archives.
- `.agents/skills/sound-direction/` and `.agents/skills/adversarial-qa/` (plus their references and evals) steer agents straight onto `AudioCatalog`, `planMoment()`, `audio:ingest`, `qa:listen`, and offline `mux` instead of retired takes, `rules.json`, or `client/cues.ts` recipes.

## Verification

- `npm run test:changed`, `npm run typecheck`, `npm run boundaries`, `npm test`, `npm run build`
- `npm run qa:listen` (0 failed across all 34+ live rounds, plus new rounds covering `overrideCorrect` while paused, mid-reveal unlock from `cold()`, and spoken verdict pause/resume)
- `npm run qa:perf`
- `npm run test:review -- --grep @stage`
- New focused unit tests:
  - Board/phone `planMoment().milestones` parity across all question kinds (including redacted `pin`, `link`, `order`, `name`, `closest`).
  - Buzz resolution timestamps under autoplay `timeUp`+`revealAnswer`, manual two-step `timeUp` then `revealAnswer`, `wrong` → `rebound` → `timeUp`, and `pause` → `overrideCorrect` → `resume`.
  - `TimelinePlayer` fresh-start `graceMs = 80` vs resume/reload/unlock `graceMs = 0`, multi-origin `landslide`, and mid-reveal `cold()` unlock.
  - `AudioEngine` phone `-6.02 dB` gain parity, out-of-band `setScore`/`countLink` pour fallback, and `Countdown` `onZero` firing while `cold()`.
  - Extension `SoundKit` merge in `vite.extensions.ts` with `checkPrivateExtensionLeaks` passing.
  - All 45+ planted-fault tests in `story-faults.test.ts` still catching their exact faults through `planMoment()`.
- Cold `skill-shaper` pass on `.agents/skills/sound-direction/` and `.agents/skills/adversarial-qa/` confirming zero references to retired tools (`bench -- take`, `bench:audition`, `rules.json`, `client/cues.ts`, `board-cues.ts`) and that a fresh agent navigates the new catalog/choreography/verification workflow cleanly.

## Shown

- **Single-source catalog & ingest**: 144 core `CueSpec` entries across `client/audio/kits/{show,formats,minigames,index}.ts` ingest cleanly into `client/audio/catalog.generated.json` via `npm run audio:ingest` (0 errors, 1 pre-existing tail warning on `landslide-split`), with 9 dry pre-baked hybrid `.flac` assets, `name-won.flac` trimmed to `2150 ms`, and an extension `SoundKit` virtual-module seam in `vite.extensions.ts` + `audio:ingest -- --ext <dir>` (tested with `checkPrivateExtensionLeaks` passing).
- **Server buzz timestamps & unified choreography**: `settledAt`, `penaltyAt`, and `answerAt` are stamped pause-safely (`pausedDeadlines`) in `server/state.ts` and `server/hub.ts`; `planMoment()` in `shared/choreography.ts` drives every reveal, verdict, dead answer, scores beat, and finale with verified board/phone milestone parity (including rebound buzz lock), pause-aware `<Spoken>` timing, and `scoresBeforeReveal` subtraction.
- **Instanced audio runtime**: `createAudioEngine`, `TimelinePlayer`, `BedController`, `AudioProvider`, and `client/css-tune.ts` replace the global `client/sound.ts` / `client/cues.ts` / `client/board-cues.ts` singletons, applying immutable `PHONE_GAIN = 0.5`, fresh `graceMs = 80` vs resume/reload/unlock `graceMs = 0`, multi-layer synth+asset `restOf()` rejoin, and cold-safe `Countdown` completion. A narrow `client/audio/active.ts` bridge remains solely for external extension code that still imports `openChannel`/`playOnce` until migrated to `AudioPort` + `SoundKit`.
- **Unified tools, studio kits & skills**: `tools/audio/{dsp,ingest,story,stories,runner,scenarios}.ts` and 14 per-kit `tools/foley/kits/*.py` modules replace 50+ retired bench/loudness/recipe-editor files (`client/bench/`, `tools/qa/bench/`, `tools/loudness*.ts`, `tools/sndlib.ts`, `client/anim/{Layers,Track,SoundList}.tsx`, `tools/foley/{kits.py,film.ts,score.ts,scores.ts}`), cutting ~2,800 net lines excluding generated manifest JSON. `.agents/skills/{sound-direction,adversarial-qa}` and repo docs (`AGENTS.md`, `ARCHTECTURE.md`, `README.md`, `tools/README.md`, `extensions/README.md`) were reshaped and cold-tested with a fresh newcomer agent.
- **Verification**:
  - `npm run test:changed`, `npm run typecheck`, `npm run boundaries` (0 violations), `npm run comments` (0 issues), `npm run audio:ingest -- --check` (0 errors), `npm test` (1,728 passed, 0 failed, 4 skipped — including all 48 planted-fault tests in `tools/audio/story-faults.test.ts`), `npm run build`
  - `npm run qa:listen`: 37/37 live board AudioWorklet rounds passing with 0 failures (34 existing + `override-paused`, `choice-cold-unlock`, `spoken-paused`)
  - `npm run qa:perf`: 16/16 Chromium CDP motion scenes passing
  - `npm run test:review -- --grep @stage`: 7/7 passed
  - Independent high-effort Gemini 4 Neon review completed against this spec; all Must-fix and Should-fix findings (`<Spoken>` / `useBuzzStage` `ticks` dependency, rebound-locked `round.total` parity, cold-to-warm `sync()` `graceMs = 0`, `--ext` `sound-kit.ts` fallback + test) were fixed and re-verified.

## Risks and the alternative considered

- **Risk**: Pre-baking the 10 hybrid cues or unifying `TimelinePlayer` could subtly shift a level or onset on an approved moment. Mitigated by running `npm test` and `npm run qa:listen` after every phase and keeping loudness golden + live AudioWorklet comparisons strict (`±1 phon`, `±120 ms`).
- **Alternative considered**: Patching each pain point in place (keeping `RECIPES`/`rules.json`, adding another ref guard for `overrideCorrect` while paused, and leaving `stories.ts` / `listen.ts` / `film.ts` separate). Rejected because every new question format or extension game would continue duplicating metadata across six files and re-introducing pause/reload/redaction drift.

## Needs from the operator

- None to land; optional manual listening check on physical TV speakers and real phones during the next game night. Follow-up cleanup: migrate remaining external extension audio drivers onto `AudioPort` + `SoundKit` so `client/audio/active.ts` (`openChannel`/`playOnce`) can be retired.
