# Choosing and Cleaning Sounds

Load when choosing, cutting or shaping a recording or an instrument.

## Where to look

`~/audio-library`:

| Folder | Use |
|---|---|
| `designers-choice/`, `vsco2/`, `kenney-casino/` | CC0: objects, orchestra, chips and cards |
| `freesound/` | per-file licences in its `SOURCES.txt` |
| `band/` | bass, electric piano, drums, guitar, sax; read each folder's licence |
| `sonniss/` | trials only: never commit it to this public repo, even edited; renders go in the git-ignored `local/` with a free version committed beside them |

Freesound blocks automated search and download, so give the user a link or
search phrase to fetch the file. Write the pack, author and licence in
`client/public/sounds/CREDITS.md` when a sound is first tried; a CC BY source
cannot ship without its row.

## Critical

- **Pick by material, then by take**: describe what it is made of in plain
  material terms ("felt on rubber, no wood"), list the takes in the file, and
  offer the closest. One good take repeated with small changes beats several
  mismatched ones.
- **Stop layering after two misses**: if two layered attempts miss the target
  sound, find a single recording instead. If single literal recordings miss too,
  offer a short pitched motif in the moment's key beside the best take.
- **Preserve the source sound**: undo shaping if it no longer sounds like the
  untouched recording (offer both for A/B comparison if unsure). If levelling a
  quiet recording up to a tier caused it, give the cue its own level
  (`level: { ownPhon: <n> }` in its `CueSpec` under `client/audio/kits/`) and
  fit other sounds around it.

## Cleanup, in order

1. **Cut** the single event from the file, starting at its attack, with a short
   fade at the end instead of a hard stop.
2. **Remove** what is not the sound: room hum, handling, a second hit in the
   tail.
3. **Filter** problem bands: low-pass "clacky" or "sharp" sounds, low-cut
   "muddy" ones, and roll off highs on sounds heard every question.
4. **Vary** repeats by take, pitch and start time.
5. **Level** last, by declaring its tier or `ownPhon` in `client/audio/kits/`
   and running `npm run audio:ingest`, then judge it inside its moment with
   `npm run audio:story`.

## Instruments

- Sample libraries disagree about which octave a note name means. `INSTRUMENTS`
  in `tools/foley/bench.py` holds each one's measured offset; measure a new
  library before writing a part for it.
- Play the piano low and the bass with a slow vibrato.
- Balance parts after TV bass roll-off, where bass drops relative to piano.
