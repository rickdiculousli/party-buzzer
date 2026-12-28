# Quiz Reveals & Core Engine Wiring

Load for core quiz formats, reveals, verdicts, scores, and finales driven by
`planMoment()` and `CueSpec`.

## Outcomes to cover

List every screen from the question to the scores and final result, and every
outcome of each (some right, nobody right, everyone early, time out, paused,
reloaded). In a buzz format, cover right, wrong then right, all wrong, time out,
pause/override, and ended by the host.

## Core engine rules

- **Spoken narration**: question narration plays over board cues and is not
  included in `moment` measurements. Keep any cue that can play during reading
  clear of 1–4 kHz. With autoplay on, a question ends itself on a clock and
  shows the answer; run by a host, it may have neither. A spoken quip can play
  over a result.
- **Ducking and priority**: `AudioEngine` (`client/audio/engine.ts`) ducks only
  the music bed under cues that explicitly declare `duck: 'hero' | 'event'` on
  their `CueSpec`. It does not duck one cue under another, cap concurrent
  voices, or drop lower-priority cues; enforce priority in `planMoment()`
  (`shared/choreography.ts`) by omitting, shifting, or lowering competing cues.
- **Registry and playback**: cue metadata, tiers, surface routing, semantic
  roles, and recipes live once in `CueSpec` kits under `client/audio/kits/`
  (`client/audio/spec.ts`); run `npm run audio:ingest` to solve `gainDb` and
  regenerate `client/audio/catalog.generated.json`. Single-cue tiers and target
  levels live in `docs/design.md` ("Sound"). Reveals, verdicts, dead answers,
  scores beats, and finales run through `planMoment()` + `TimelinePlayer`
  (`client/audio/timeline.ts`); countdown beds and ticks run through
  `BedController` (`client/audio/bed.ts`); mid-round actions fire through
  `audio.play()` / `audio.playSpaced()`.

## Measure and audition

```sh
npm run audio:story -- moment <name> --rows          # worst-case mix from planMoment()
npm run audio:story -- moment <file.json> --rows     # candidate audio files or qa:playtest report.json
npm run audio:story -- story <name> --rows           # countdown to points: home on time, dead air, loudest, points heard
npm run audio:story -- list                          # registered story and moment names
node tools/audio/runner.ts --list                    # registered listen runs, film scenes, and mux scores
```

- Register every ending a question format has in `tools/audio/stories.ts`,
  driven directly from `planMoment()`. A check has no exceptions: when an
  approved choice fails a check, extend the model with the kind of telling it is
  (`holds`, `counts`, `open`, `ownPhon`) and give that kind its own rule.
- In a candidate JSON file, an action takes `cue` in place of `file` to mix game
  cues beside candidate recordings.
- For player-driven timing (buzzes, taps, joins) outside `planMoment()`, capture
  a run with `npm run qa:playtest` and pass its `report.json` to
  `npm run audio:story -- moment <report.json> --rows`.
- Build candidate audio files outside the game in `tools/foley/kits/` and render
  with `uv run tools/foley/kits/render.py .qa/foley/kits <names>`. Film once
  with `node tools/audio/runner.ts --film .qa/foley/film <scene>` (after
  `npm run build`), mix offline with `node tools/audio/runner.ts mux .qa/foley <score>`
  (pass `--swap <cue>=<candidate>` for alternate concepts), and check with
  `npm run audio:story -- moment .qa/foley/samples/<score>.json --rows`.

## Wire after approval

- Place peak-normalized `.flac` files under `client/public/sounds/<kit>/` and
  add or update their `CREDITS.md` rows (even when replacing an existing file).
- Update `CueSpec` entries (including `credit` and `level`) in
  `client/audio/kits/` and run `npm run audio:ingest`.
- Update `shared/choreography.ts` if timing changed, update `docs/design.md` if
  the cue's description changed, record any new design ruling in
  `.agents/skills/adversarial-qa/references/rulings.md`, and run `npm test`,
  `npm run build`, and `npm run qa:listen -- <run> --rows` (including pause,
  reload, and cold-unlock runs for any new timing).
