# Choosing and Cleaning Sounds

Load when choosing, cutting or shaping a recording or an instrument.

## Where to look

`~/audio-library` on k16:

| Folder | Use |
|---|---|
| `designers-choice/`, `vsco2/`, `kenney-casino/` | CC0: objects, orchestra, chips and cards |
| `freesound/` | per-file licences in its `SOURCES.txt` |
| `band/` | bass, electric piano, drums, guitar, sax; read each folder's licence |
| `sonniss/` | trials only: never commit it to this public repo, even edited; renders go in the git-ignored `local/` with a free version committed beside them |

Freesound blocks automated search and download, so give Rick a link or a search
phrase and let him fetch the file. Write the pack, author and licence in
`client/public/sounds/CREDITS.md` when a sound is first tried; a CC BY source
cannot ship without its row.

## Critical

- **Pick by material, then by take**: say what it is made of in his words
  ("felt on rubber, no wood"), list the takes in the file, and offer the closest.
  One good take repeated with small changes beats several mismatched ones.
- **Find it before building it**: when two attempts at layering miss the
  character, look for one recording that already has it.
- **Keep the source beside the result**: after shaping, play the untouched
  recording and yours in turn. If he would call them different sounds, undo the
  processing. Levelling a quiet recording up to a tier is the usual cause: list
  the cue in `BY_EAR` (`tools/loudness.ts`) and fit the other sounds around it.

## Cleanup, in order

1. **Cut** the single event from the file, starting at its attack, with a short
   fade at the end instead of a hard stop.
2. **Remove** what is not the sound: room hum, handling, a second hit in the
   tail.
3. **Tame** the band that bothers him. "Clacky" and "sharp" are a low-pass
   problem; "muddy" is a low-cut problem. A sound heard every question keeps its
   thump and loses its top.
4. **Vary** repeats by take, pitch and start time.
5. **Level** last, to its tier with `npm run loudness -- --apply <cue>`, then
   judge it inside its moment.

## Instruments

- Sample libraries disagree about which octave a note name means. `INSTRUMENTS`
  in `tools/foley/bench.py` holds each one's measured offset; measure a new
  library before writing a part for it.
- Play the piano low and the bass with a slow vibrato. Notes in a melody end
  before the chord they lead to.
- Balance the parts at a TV's response. A bass that carries the chord on
  headphones can vanish under the piano there.
