---
name: adversarial-qa
description: Adversarial review of party-buzzer motion, visuals, sound, state machines, intent flows and live gameplay feel before calling them done. Gathers real evidence and sends fresh critic and blind reader agents per module, verifies findings, fixes confirmed ones and attacks again. Use after changing animations, visuals, sound, phone or host controls, round/timer lifecycles, or minigame gameplay, or when asked to QA or pressure-test them. Not for mid-development direction of an unfinished game; use art-direction for its look and sound-direction for its sound.
---

# Adversarial QA

Rick has repeatedly been told an animation or sound was good when it had
glaring problems: whooshes that sounded like TV static, a thud like a wooden
ruler, sounds on events that make no sound in reality, shadows that bent wrong.
Those calls were made by the same agent that built the thing, from reading its
own code. The builder sees what they meant. A critic who did not build it, and
who has to argue from evidence, sees what is there.

So this skill does three things the builder cannot do alone: it turns motion
and sound into evidence a model can inspect, it hands that evidence to fresh
critics whose only job is to find faults, and it makes you verify their
findings instead of defending your work.

## When it runs

- **As a gate**: after you change motion, visuals or sound in this repo, run
  it before you say the work is done. Report its surviving findings in the
  same handover.
- **On request**: when Rick asks to QA, critique or pressure-test something.

Scale it to the change. A one-number tweak of a tuned value needs one critic
and one round; a new move or a new cue family needs every module it touches.

## 1. Scope: what changed, which modules

Read the diff (`git diff`, plus uncommitted work) and name each changed moment
in player terms ("the flop is laid out", "a fold is thrown", "chips land in the
pot"). Pick modules by what the change touches:

| Change touches | Modules |
|---|---|
| Path code (`client/toss.ts`, frame lists, `Piece`), keyframes, transforms | physics, timing, aesthetics |
| Lighting, shadows, materials, colours, type, layout | aesthetics, readability, consistency |
| A `CueSpec`, audio file, choreography plan, or loudness | sound (one critic per lens for a new cue family or re-level), timing |
| A new effect or component | consistency, plus whatever it moves or sounds like |
| Board-facing text or state changes | readability |
| Phone controls, gestures, minigame play or round flow | playtest |
| A new question format or minigame, anything on a clock, pause/resume, undo, async reader/judge work, or role views | state-machine |
| Host/player control flows, overlays, PIN/auth, or recovery journeys | intent-flow |

Each module's brief is in `references/<module>.md`. Read `references/rulings.md`
yourself before anything else: it lists decisions Rick has already made, which
no critic may overturn.

## 2. Evidence

Critics are only as good as what they can see. Generate evidence for every
changed moment into `.qa/` (ignored by git):

```sh
npm run qa:motion -- deal fold                                  # speeds, spin, air time, contacts, physics flags (card widths, seconds)
npm run audio:ingest -- --check                                 # asset gate: phon targets, true peak, mono fold-down, credits (writes tvLostDb/phoneLostDb/tailCutDb)
node --test tools/audio/asset.test.ts tools/audio/story.test.ts # catalog/bed/overlap + whole-round story unit gates
npm run audio:story -- story <name> --rows                      # whole-round story gate from planMoment()
npm run audio:story -- moment <name|file.json> --rows           # mix check on named moment, candidate JSON, or qa:playtest report.json
npm run qa:listen -- <run> --rows                               # live board AudioWorklet recording judged against story + pause/reload/unlock
npm run qa:film -- --list                                       # motion-harness scenario ids
npm run qa:film -- poker-flop --frames 12 --out .qa/flop        # sheet.png + timing.json
npm run qa:playtest -- --game bow3d --out .qa/playtest/run --steps "down:0.5:0.5, wait:300, shot:hold, up"
npm run qa:playtest -- --game quiz --pack landslide.txt --hosting --steps "click:Pause game, wait:3000, shot:held, click:Resume game"
```

- The filmstrip captures CSS frames from the motion harness only; use `playtest`
  for live pointer gestures, transitions and interactive feel.
- If a changed moment has no harness scenario or kinematics preset, add one
  (a scenario in `client/anim/scenarios.tsx`, a preset in
  `tools/qa/kinematics.ts`) rather than reviewing it blind. Say that you did.
- The filmstrip seeks CSS animations only, so it cannot film steps a JavaScript
  clock advances (a podium revealing 3rd, 2nd, 1st). Give each such step its own
  scenario (`finale-third`, `finale-second`), and check the sequence in a `walk-*`
  run on a disposable room, not in the filmstrip.
- For multi-phase board transitions (a reveal handing off into a sweep, a sidebar
  slide, or timed bursts and cycling cards), sample live computed `transform`,
  `rotate`, and bounding-box telemetry across phase boundaries and timed spawns
  to catch net-angle reversals, delayed layout teleports, and unintended `Stage`
  `useAim` re-measures that static filmstrips miss.
- For sound, run the asset gate (`npm run audio:ingest -- --check` and
  `node --test tools/audio/asset.test.ts`), the story gate (`npm run audio:story -- story`
  and `moment`), and the real-board capture (`npm run build && npm run qa:listen`),
  saving stdout reports into `.qa/` for critics alongside `.qa/listen/*.wav`.
  Only render fresh A/B MP4s (`node tools/audio/runner.ts --film` + `mux`) if
  QA fixes alter a Rick-approved sound.
- Whoever builds a sound fix gets `references/rulings.md`, as the critics do.
  A ruling Rick made by ear outranks any automated metric or critic fix:
  nobody in the loop can hear.
- Rebuild `dist/` after changes (`npm run build`). Rick has been served a stale
  build before.

Note what the evidence cannot show: real speakers, the room's acoustics, touch
feel, a 65-inch TV at three metres, multiple devices. Critics must say so instead of guessing.

## 3. Attack

Spawn one critic per selected module **in the same turn**, so they run in
parallel and cannot anchor on each other. Use general-purpose subagents with
a fresh context (in Claude Code, the Agent tool with `general-purpose`). Each gets:

- the module brief path (`.agents/skills/adversarial-qa/references/<module>.md`)
  and `references/rulings.md`;
- the changed moments, in player terms, and the files involved;
- the evidence paths (sheets, timing.json, report output saved to a file);
- **not** your opinion of the work. Tell them only that the builder thinks it
  is finished.

If you cannot spawn agents (you are yourself a subagent, or your harness has
no subagents), play each critic in turn: write the critique from the brief and
the evidence alone, before you reopen the implementation, and keep it written
down so you cannot quietly soften it later. It is weaker than fresh eyes, so
say in the report that this happened.

If `playtest` is selected, spawn 2–4 persona agents in parallel (from
`references/playtest.md`: eager player, fidgety re-aimer, blind first-timer,
playing host, chaotic couch), the playing host always among them. Give each
persona only `references/playtest.md`, `references/rulings.md`, the game name,
a one-sentence player-facing goal, and its persona name. Do **not** give
playtesters source file paths, diffs, or implementation details — they play
live through `npm run qa:playtest` and inspect their own screenshots and step
logs.

For all other modules, use this brief, filled in:

```
You are the <module> critic in an adversarial QA pass on party-buzzer, a party game
played on a TV board and phones. The builder believes the change below is finished.
Your job is to find what a demanding player would notice, and to prove it.
Work read-only: do not edit files. You may run the evidence tools in tools/qa/ and tools/audio/.

Read first: <brief path>, .agents/skills/adversarial-qa/references/rulings.md
Changed moments: <list>
Files: <list>
Evidence: <paths>

Return at most 8 findings, most severe first, each as:
- severity: glaring (a casual player notices in one viewing) | noticeable (a careful watcher notices) | nit
- moment and where: frame #/time, metric and value, or file:line
- what is wrong, and what reality or the design guide does instead
- the smallest fix you would try
- confidence, and what evidence would settle it if you are unsure
Then list what you checked and found sound, so silence is not mistaken for approval.
Do not soften findings to be polite, and do not pad with nits to look thorough.
```

## 4. Verify

You are the judge now, not the defence. For each finding:

- **Confirmed**: the evidence shows it. Reproduce it yourself (look at the
  frame, rerun the number, read the line).
- **Plausible**: consistent with the evidence but not proven by it. Keep it,
  and say what would prove it (often: "Rick should look at X on the phone").
- **Rejected**: contradicts a ruling, misreads the evidence, or is a matter of
  taste the design guide does not settle. Write down why in one line.

The failure this skill exists to prevent is the builder waving findings away.
Rejecting a finding needs a reason that points at evidence or a ruling, not
"it's intended" from memory.

## 5. Fix, then attack again

Fix confirmed findings that are within the change's scope, using the repo's
own rules (tunables in their homes, `CueSpec` kits in `client/audio/kits/` plus
`npm run audio:ingest`, choreography in `shared/choreography.ts`, the interest
kit before a new keyframe). Regenerate the evidence, rebuild, and send **new**
critics (fresh agents, not the previous ones resumed) at the result, with the
previous round's confirmed findings listed so they can check the fixes held.

A sound critic also reports missing or overly permissive checks in
`tools/audio/asset.test.ts`, `tools/audio/story.ts`, or
`tools/audio/story-faults.test.ts`. Tighten the rule and add a planted fault
to prove it catches the regression.

Stop when a round returns nothing above nit, after three rounds, or when what
remains is taste that only Rick can decide. Out-of-scope problems the critics
found go in the report, unfixed.

## 6. The blind read, last

The critics above are told what changed, by someone who wants the work to be
finished. The last check on anything visual is a reader who is told neither
the intent nor that there is a goal. Run it after the final round of fixes.

1. Write the intent first, in `.qa/eye/<set>/intent.md`: per frame, the
   subject and the eye path you designed (design guide §1, "How a frame is
   read"). The reader never sees this file.
2. Copy the final frames, and the strips of every changed transition, into
   `.qa/eye/<set>/` under neutral names in play order (`f01.png`, ...). A
   strip carries time marks only; a scene name or caption on it tells the
   reader the intent.
3. Spawn one fresh subagent per set, a level below whoever is claiming the
   work is done. Its whole prompt is: read `references/eye.md`, the seat (a
   wall read from four metres, a phone in one hand, the host's laptop), the
   frame paths, which frames are in time order, and where to write its
   report. Give it no intent, no changed moments, no captions, no
   before-frames, no rulings and no opinion.
4. Compare its report with the intent. A frame where the reader's subject or
   first landing differs from yours is a confirmed finding: the picture is
   wrong, not the reader. Fix it and add it to the fixed list. A finding that
   contradicts `references/rulings.md` is rejected, as in step 4 of this
   skill. Any other finding you dispute goes to Rick with the frame; do not
   overrule the reader alone.
5. After fixes, use a new reader on re-shot frames. A reader that saw the
   earlier frames is no longer blind.
6. The raw reports go in the handover as files.

If you cannot spawn agents, say in the report that no blind read was run. A
read by the builder is not a substitute.

## 7. Report

In the handover to Rick, briefly:

- rounds run and modules covered;
- fixed: each confirmed finding, one line, with the evidence it came from;
- still open: plausible findings and taste calls, as questions for Rick;
- rejected: one line each, so he can overrule;
- the blind read: the report paths, and each frame where the reader's subject
  or first landing differed from the intent, with what was done;
- for sound: asset/story/live-listen check results, and any A/B clip paths for
  him to audition;
- what the evidence could not cover, and what he should check by eye or ear
  (once; do not repeat a list he has already seen).

When Rick then overrules something or makes a new call, add it to
`references/rulings.md` so the next critics respect it.
