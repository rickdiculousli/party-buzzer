# Voice performance

How to write for the paid voice (ElevenLabs v4). This applies only when
`ELEVENLABS_VOICE_ID` is set; `say` ignores all of it. Reference:
[packs/walk-b.txt](../../packs/walk-b.txt) and
[packs/quips/pools.txt](../../packs/quips/pools.txt).

## Direction

The question is read straight. The personality comes from an occasional side
quip, delivered with a different emotion and pace. Put quips on some questions,
not every one (~20–30% of a pack). If every question gets a performance, the
room finds it annoying by the third one.

### Humor SOP & limits

- **Keep the game-show frame:** Sound like a sharp, cheeky pub-quiz or Jackbox
  host busting friends' chops with a grin — never genuinely angry, disgusted,
  bitter, or lecturing a player. Even on a groan or roast, the energy is
  playful and amused.
- **In bounds:**
  - Crassness, cheeky innuendo, and immature-brain laughs — commit to the bit
    instead of hedging or scolding the room.
  - Casual profanity as comedy punctuation (`shit`, `ass`, `damn`,
    `fuck outta here`) when light and playful, not aggressive.
  - Dramatic Gen-Z / self-deprecating hyperbole (`"kill me"`, `"shoot my ass"`,
    `"blink if you're alive"`), delivered mock-dramatically or deadpan.
  - Playful roasting of the guess, group silence, nerd energy, or obvious
    answers; rare sincerity (`★`, ~1 in 8) so genuine praise stands out.
- **Out of bounds:**
  - Genuine hostility, real frustration, or scolding delivery (`[disgusted]`,
    angry `[frustrated]`).
  - Slurs or punching down on identity or protected groups.
  - Try-hard or dated meme-speak that sounds robotic read aloud.
- **Don't repeat what the board already shows:** On `R:` lines, skip
  `"Correct."` — the board already flashes green, chimes, and prints the
  answer. Go straight from the answer (or straight into the punchline) into
  the bit.

## The three places a quip goes

- **`S:`, the performed read.** It replaces the fragments as what gets spoken.
  Keep the clue text plain, and put the quip after the last clue. At the end it
  needs no return to the straight voice, and the board is already complete.
  The script must say the fragments' words in order. Anything around them is
  skipped when the board is timed. Several `S:` lines form one script.
- **`R:`, on a right answer.** A quip about this particular answer. It plays
  every time the question is answered right, so write one only where it is
  worth hearing.
- **Verdict & cutoff pools.** `packs/quips/pools.txt` holds generic `# correct`,
  `# wrong`, `# nobody` and `# cutoff` lines. About one verdict in two gets a
  quip, never the same line twice running; the rest get a plain line from
  `# plain correct`, `# plain wrong` or `# plain nobody`, taken in rotation.
  A line marked `★` is sincere and plays a quarter as often. `# cutoff` holds
  short clipped interjections (`[quick, clipped] Ope.`) fired on about one in
  five (20%) mid-read buzz cutoffs during the 1 s collection window, capped at
  0.95 s (`CUTOFF_MAX_MS`) and cut off at `LOCKED` so the host never talks over
  the player's microphone. Each line renders as its own take, so editing a line
  re-renders only that line.

## What works in v4

Tested on 2026-10-08 with the Buzzer Host – Dynamic voice, which is the house
voice.

- **Tags:** short (`[sarcastic]`, `[deadpan]`, `[sighs]`) or a descriptive
  phrase with commas (`[low, dry, side of mouth]`, `[low, gravelly voice]`).
  A phrase and the same ideas as separate tags (`[low] [dry]`) sound the
  same. Put the tag right before or right after the words it shapes.
- **Mood does not carry:** a quip's tag does not bleed into the straight read
  that follows, so no reset tag is needed.
- **Changing mood:** a tag can switch mood mid-script with no bridge phrase:
  `He was known as the Red Priest. [excited] He taught there for thirty years!`
- **Pauses:** `[pause]` and `...` both work. v4 has no SSML, so `<break>` is
  not available.
- **Stress:** CAPS on one or two words. The first one lands hardest, and
  repeating it wears the effect down.
- **Stretch:** repeat a long vowel (`Veniiice`). For a short vowel, repeat the
  final consonant (`Reddd`). Or stretch a helper word next to the key word
  (`thirty looong years`).
- **Surprise:** `?!` or `??` at the end of a clause.
- **Build:** repeat the key word (`thirty years. Thirty!`), or interrupt with
  dashes (`thirty — THIRTY! — years`).
- **Also working:** `[sotto voce]`, `[beat]`, `[whispering]`, and stacked
  non-verbal tags (`[sharp inhale] [quick groan]`).
- **Laughing through words:** `[laughing while talking]`, `[through laughter]`,
  `[snickering]`, `[trying not to laugh] … [snickers]`, `[stifling a laugh]`,
  `[still laughing]` and `[giggling, barely holding it together]` all work. The
  laughter adds time, so give a laughing quip half the words of a straight one.
- **Laugh, then get out:** a laugh held through a whole line is tiresome. Laugh
  at the start, then exit mid-line into a straight read:
  `[trying not to laugh] That's... [clears throat] no.` or
  `[snickers] Okay. [deadpan, quick] Absolutely not.`
- **Accents come from wording:** dialect spelling (`Sit yo ass down`) gives a
  light accent on its own. An accent tag such as `[strong AAVE accent]` takes
  over the whole mood, which here came out excitable, so leave it out.
- **Keep non-verbal openers sparse:** don't stack standalone `[groans]` or
  `[sighs]` across many pool lines — they eat ~0.7 s up front and feel
  repetitive back to back. Bake playful exasperation into the first word with
  a delivery tag and stretched vowel instead (`[amused, quick] Ohhh, come on!`,
  `[incredulous, playful] Brooo, really?`).
- **Keep a tag simple before a one-word closer:** `[clears throat, straight
  face] no.` said "no" twice; `[clears throat] no.` said it once.

A new mood tag on every clause still makes the read disjointed.

**Pace:** a quip has to land fast. A pool quip should run 2–3 seconds, and 3 is
already a little slow. Wrong quips (`# wrong`) are capped at 2.75 seconds so
they never stretch rebound pacing; `Reader` skips any wrong quip rendered over
that limit (`WRONG_QUIP_MAX_MS`), `npm run voice` flags them, and `--go`
automatically tightens borderline takes (2.75–3.30 s) in place with
`ffmpeg atempo` (up to 1.2×, since `eleven_v4` ignores `voice_settings.speed`). A question's own `R:` line can run longer when the bit
earns it (Titanic's sung line runs about 7). Anything else at 6–8 seconds
drags. Put a speed word in the tag that fits the joke
(`[quick, dry aside]`, `[rapid, smug]`, `[fast, gossipy whisper]`). Keep
`slow` and `[long pause]` out of quips, and use a sound effect such as
`[clapping]` only on a short line. The Titanic `R:` line is the model: a short
sung bit, then a clipped deadpan.

## Not yet tried on v4

- **Sound effects:** `[applause]`, `[clapping]`, `[gunshot]`, `[explosion]`,
  `[swallows]`, `[gulps]`.
- **Experimental:** `[strong X accent]`, `[sings]`, `[woo]`, `[fart]`, which
  ElevenLabs says are less consistent across voices.
- **IPA:** a word written as IPA between slashes (`/ʃɪˈvɔːn/`) for a name the
  voice misreads.

v4 makes both delivery and sound effects, so a vague tag can come out as a
sound instead of a delivery. Describe the voice when a delivery is meant.

## Cost

Every new or edited line is billed once, then cached. The host's pack picker
and the chip beside Read show an estimate of what the next read will bill,
including any pool not yet rendered.
