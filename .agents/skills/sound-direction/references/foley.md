# Foley, Impacts and Voices

Load for physical events and characters. Check each sound's make-up against the
"Decompose every cue" table in
`.agents/skills/adversarial-qa/references/sound.md`.

## Critical

- **Source from real recordings**: define what touches what, how big it is, and
  how fast it moves, then shape a recording of that material or a close match.
  Synthesized stand-ins for physical materials are the usual source of "cheap".
  On k16, `~/audio-library` holds recordings: `designers-choice/` and `vsco2/`
  are CC0; `sonniss/` must not be committed to this public repo, even edited.
- **Frame-accurate impact alignment**: align the transient peak with the visual
  contact frame. Trim leading silence and slow attacks from source recordings
  first.
- **Selective motion coverage**: leave later bounces, dust, settling, and small
  slides silent, or let the tail of the main impact cover them.

## High

- **Three-part impact anatomy**: build an impact from at most one layer each
  for front (timing), body (material and size), and tail (space).
- **Single-phrase falls**: treat a fall as one yelp followed by one landing;
  when there are multiple bounces, score only the visually funniest bounce.
- **Human voices dominate attention**: listeners prioritize a human voice over
  every other cue. Play one brief voice at a time and keep it separated from
  the verdict.
- **Comic vocal tone**: aim for surprise rather than pain. Keep it short, slightly
  pitched up, and falling away with the character. Avoid raspy or drawn-out
  screams.

## Medium

- **Small vocal rotation pool**: prepare 4-6 yelps with no consecutive repeats
  rather than relying on one take.
- **Consistent cast pitch range**: shift every voice into the same
  small-creature range so different recordings read as one cast.
- **Log licences at trial time**: record the pack, author, and licence when a
  recording is first tried rather than reconstructing credits when shipping.
