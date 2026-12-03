## A cue

This set is a phrase chart, not the groove. Where this section differs from the ones above, this section holds.

- The chart is `client/band/<set>.strudel`, played once as a layer of the cues the message names. Each sound is declared once, and each `$:` line ends in `.apply(<sound>)`.
- A version is the sound's lines rendered once through the cue, levelled to the game's, and heard alone. There are no band sizes, no layers per size and no loop seam.
- The lines carry each note's articulation: `release`, `decay`, `sustain`, `clip` and helpers such as `rung` or `held`. The voice runs after them, so a voice that sets one of these sets it for every line. Set one only when he asks for a longer, shorter, harder or softer note.
- One cycle is the whole phrase, not a bar, so `delaysync` is a fraction of the phrase. Time an echo with `delaytime`, in seconds.
- A ring or echo may run past the cue's written end. The command prints how far, and a keep lengthens the cue to carry it, up to 3 s. Let a ring run on only when he asks for a longer ring, room or echo.
- The synth layers (part `synth`) are the thud, sub and noise the game plays with the band. They take a volume with the volume command and no versions.
- A mono cue plays on a phone: pan and a wide room fold to the middle, so width there is no change he can hear.
- A keep holds each cue's loudness, so a volume moves this sound against the cue's other sounds and its synth layers.
