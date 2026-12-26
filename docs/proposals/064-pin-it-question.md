---
id: 064
title: Pin it: find the place on a globe
kind: feature
size: M
judge: neon
status: done
lens: eng
proposed_by: question-format-variety
proposed_on: 2026-12-25
---

## Opportunity
No question uses the wall as a place, and none has a reveal the whole room reads in one glance. Rick picked this format on 2026-12-25, asked for an atlas on the board and a spinnable globe on the phones, and approved the feel of the prototype.

Depends on 059.

## Proposal
`K: pin`, a question with the true latitude and longitude on `A:` and the name to show. 25 seconds.

**Phone.** A globe in the atlas's colours with borders and no names. The pin stands still at the centre and the globe turns under it.

- The point under the finger stays under it. A flick glides: speed is taken from the last 90 ms of the drag and decays with a 650 ms time constant. A touch stops it dead and it stays stopped.
- Pinch zooms from 1 to 9 times. North stays up and the poles stop at 85 degrees.
- Nothing snaps, slows or nudges near anything. The globe answers only to the player.
- A globe that was moved counts at time-up; one never touched does not.

**Wall.** A coloured atlas in a Natural Earth projection. While phones aim it shows who has locked, never where. Then every pin drops together at world scale and holds for two seconds. The wall zooms to the true spot, country names fade up, and a ring grows from it by true distance on the sphere, catching pins as it passes.

**Pay.** The nearest takes 2.5 times the value (500 at 200). Everyone else within 1,000 km takes half of that. If nobody is that close, the ring grows until it catches one. Ties share.

Map data is Natural Earth (public domain), bundled with the build. The prototype's 110m outline is too rough at full zoom, so the phone needs the 50m one; load it only for a pack that has a pin question.

In: pack kind, globe, atlas, ring, distance scoring, `docs/question-styles/pin.md`, a starter pack of 12 (Timbuktu, Machu Picchu, the Titanic, Easter Island, Bran Castle, Zanzibar and six more). Out: city or Bay Area maps, pins on photographs, streets.

Judge: neon, because the globe's feel and the reveal's timing are the feature.

## What you'll see
"Where is Timbuktu?" Phones spin. Pins land on the atlas, one of them in Australia, and the room gets two seconds with that. The wall closes in on Mali, the ring opens and reaches Cy at 570 km.

## Verification
`npm run test:changed`, `npm run typecheck`, `npm run build`. Pure tests: distance across the date line and near a pole, the pays with none, one and several inside, a tie, an untouched globe. In a browser: the globe glides after release, stops under a touch and stays stopped; no other view holds a pin's place before the reveal. Pinch, glide and frame rate on a real iPhone and a mid-range Android. `npm run qa:perf`, then the `adversarial-qa` skill.

## Shown
- World-scale pin drop, 2-second hold, Mali zoom, country names, expanding geodesic distance ring, and optional `I:` skyline/landmark image questions (with or without a text prompt): live 3-player, 8-player, and landmark-image disposable-room Chromium playthroughs (`PIN_VERIFY_OK: non-pin=0 maps, glide+stop+zoom[1..9]+pole85+draft+untouched+redaction+3p+8p all passed`) and `npm run test:review -- --grep @pin` -> `52 passed`.
- Pure distance across the date line and near poles, pays (none, one, several inside, nobody within 1,000 km, ties, untouched globe), globe anchor drag, 90 ms flick velocity, 650 ms monotonic glide decay, image-only `K: pin` Reader/Hub playback, and playing-host redaction + `closePinning`: `node --test shared/pin.test.ts server/pin.test.ts shared/pack.test.ts` -> `pass 33` (`shared/pin.test.ts`, `server/pin.test.ts`, `shared/pack.test.ts`).
- Playing-host pause/resume across pinning, host-shade auto-pause/resume, and mid-reveal (verifying zero clock drift, frozen board behind the pause plaque, no leaked answers/pins in the host shade, and surviving pin lock): `npm run qa:playtest -- --game quiz --pack pin.txt --hosting --out .qa/playtest/pin-hosting-pinning` -> `errors=0`, `closes=23885ms` held across 2.8 s pause, mid-reveal world-scale atlas frozen behind pause card, and reveal resumed cleanly.
- Browser globe glide after release, dead stop on touch, 1×–9× zoom clamp, 85° pole clamp, 50m draw speed (`PIN_50M_DRAW_MS: avg=1ms max=1.6ms`), lazy map loading only for packs with a pin question, and zero coordinate leakage in any other view before reveal: verified in Chromium against a live disposable server (`PIN_VERIFY_OK`) and in `server/pin.test.ts` (`redaction before reveal, draft counts at time-up, untouched globe excluded, and scoring`).
- Performance and adversarial QA: `npm run qa:perf` -> `0 new issues`, all 16/16 Chromium CDP scenarios `[PASS]`; fresh Aesthetics/Readability and State-Machine/Physics critics (all 15 confirmed findings fixed and re-tested) followed by blind eye reads (`.qa/eye/pin-phone/report.md`, `.qa/eye/pin-board-r2/report.md`).
- Easy to miss: untouched globes do not count at time-up (nor after kick/phone refresh), while moved globes count via drafts and no non-owner view holds coordinates before reveal (`server/pin.test.ts` `redaction before reveal, draft counts at time-up, untouched globe excluded, and scoring` and `stale unlocked drafts are cleared on kick and on fresh phone refresh`).
- Not shown: pinch, glide and frame rate on a real iPhone and a mid-range Android: requires physical devices on the LAN; headless Chromium verified mouse/touch drag, glide, stop-on-touch, zoom clamp, and 1.0 ms avg 50m canvas draw time.

## Risks and the alternative considered
Drawing the 50m outline every frame may be too slow on an older phone. Measure first; if it is, draw the coarse outline while moving and the fine one at rest. The alternative, a flat map with a tapped pin, was drawn and dropped: a thumb covers half of Europe, and spinning a globe is more fun.

## Needs from the operator
- Test pinch zoom, flick glide, stop-on-touch, and frame rate on a real iPhone and a mid-range Android against `packs/pin.txt`.
- Audition and approve dedicated sounds if wanted for the Pin it reveal moments (pin drop onto the atlas, zoom/target land, geodesic ring catch tick, and nearest-pin win chime; currently using quiet existing `stamp`, `open`, `score-tick`, `climb`, and `time-up` cues).
