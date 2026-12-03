# Strudel reference

One file with what you need to write correct Strudel for a stage band: the pattern language, every
audio control the sound engine reads, every sound the REPL loads by default, and tested idioms.

How to read it:

- Everything here was checked against the published packages the renderer pins (core, mini, tonal,
  transpiler, webaudio, superdough, soundfonts), not against Strudel's development branch. If a name
  is not in this file, do not assume it exists: read the source named in [§13](#13-where-the-truth-lives).
- A block marked `strudel` is one program, as you would paste it into strudel.cc. A block marked
  `strudel each` is a catalogue: **every top-level line is a separate example** (an indented line
  continues the one above). Both kinds are evaluated and queried by the doc checker.
- Defaults and ranges are from the source. Where the docs say something else, a line starting
  **Docs differ** says so.
- You cannot hear. Reason from numbers: onset times in cycles, seconds from `cps`, gain factors,
  envelope times in seconds.

## 1. The model

**A pattern is a function of time.** You never build a list of notes; you build a function that,
asked about a time span, returns the events in it. Time is counted in **cycles**. Transformations
(`fast`, `rev`, `every`) wrap one function in another, so they apply to all of time at once.

**Hap.** An event is a hap: `whole` (its full begin and end, in cycles), `part` (the piece inside
the queried span) and `value`. A hap makes sound only at its **onset** (`part.begin == whole.begin`).
A continuous signal such as `sine` has no `whole`, so it never sounds by itself; it gets sampled
where another pattern has structure.

**Tempo.** Cycles per second is `cps`; the default is `0.5`. In the REPL, `setcps(x)` sets it and
`setcpm(x)` is `setcps(x / 60)`. These two exist only where the REPL's evaluator defines them
([§12](#12-gotchas)); an offline render gets `cps` from the renderer.

| You want | Formula | Example |
|---|---|---|
| cycles per minute from bpm, `b` beats per cycle | `cpm = bpm / b` | 120 bpm, 4 beats per cycle: `setcpm(120/4)` = 30 cpm = 0.5 cps |
| seconds per cycle | `1 / cps = 60 / cpm` | 30 cpm: 2 s |
| seconds for N cycles | `N * 60 / cpm` | 4 bars of 4/4 at 132 bpm, one bar per cycle: `4 * 60 / 33` = 7.27 s |
| seconds for a step | `(60 / cpm) / steps per cycle` | 8 steps at 30 cpm: 0.25 s |
| cycles for a time in seconds | `seconds * cps` | 0.1 s at 0.5 cps: `0.05` cycles (use with `late`, `early`) |

Strudel has no bars or beats, only cycles. Decide once what a cycle is (usually one bar) and keep
to it.

**How long a note lasts.** A hap's duration is its `whole` length in cycles, multiplied by `clip`
if set, or replaced by `duration` (in cycles) if set. Seconds = cycles / cps. Synths and
soundfonts hold for that long and then release; samples play to their end unless told otherwise
([§9](#9-audio-controls)).

**Values are control objects.** `note("c e")` makes haps with value `{note: 'c'}` and `{note: 'e'}`.
Each control function is also a method that merges one more key in: `note("c e").s("sawtooth").lpf(800)`
gives `{note, s, cutoff}`. A hap whose value is a bare string or number makes no sound: the engine
needs an object, so every chain must go through at least one control (`note`, `n`, `s`, `freq`).

**Which side gives the structure.** In `a.control(b)` the rhythm comes from `a` (the pattern the
method is called on). `b` only supplies the value found at each of `a`'s onsets.

```strudel each
n("0 1").s("bd*4")                  // 2 haps: structure from n(...)
s("bd*4").n("0 1")                  // 4 haps: structure from s(...), n is 0 0 1 1
note("c e").s("<sawtooth square>")  // s changes per cycle, rhythm stays "c e"
```

**Operators.** `set`, `add`, `sub`, `mul`, `div`, `mod`, `pow` (and comparisons `lt gt lte gte eq ne`,
logic `and or`, bit ops `band bor bxor blshift brshift`) combine two patterns. Each has variants
that choose where the structure comes from; the plain call is the `.in` variant.

| Variant | Structure from | Example |
|---|---|---|
| `a.add(b)` = `a.add.in(b)` | `a` | `"0 1".add("10 20 30")` has 2 steps |
| `a.add.out(b)` | `b` | `"0 1".add.out("10 20 30")` has 3 steps |
| `a.add.mix(b)` | both: a new onset wherever either changes | `"0 1".add.mix("10 20 30")` has 4 |
| `a.add.squeeze(b)` | a whole cycle of `b` squeezed into each hap of `a` | arpeggio per step |
| `a.add.squeezeout(b)` | a whole cycle of `a` squeezed into each hap of `b` | |
| `a.add.reset(b)` / `.restart(b)` | `b`'s onsets restart `a`'s cycle / restart `a` from cycle 0 | |
| `a.add.poly(b)` | `a`; `b` advances one of its steps per step of `a` | `"0 1".add.poly("10 20 30")` is 10, 21, then 30, 11 |

`a.set(b)` overwrites keys of `a` with keys of `b`; a control method is `set` under another name.
`pat.in(b)`, `pat.out(b)`, `pat.mix(b)`, `pat.squeeze(b)` and the rest are shorthand for `pat.set.<how>(b)`.
On control objects an operator works key by key: keys both sides have are combined, the others are kept.

```strudel each
n("0 [1 2]".add.squeeze("<0 7>")).scale("C:major")   // add inside the string, before n()
note("c3 e3").add(note(12))                          // add note to note: key by key
note("c3 e3").s("sawtooth").set.out(s("square*4"))   // 4 haps, rhythm from the argument
note("c3 e3 g3").mul(gain(".5 1"))                   // gain is absent on the left, so it is just set
```

`note("c e").add(7)` does **not** transpose: a bare number against a control object logs
`Can't do arithmetic on control pattern` and leaves the notes as they were. Write `note("c e".add(7))` or
`note("c e").add(note(7))`.

**What the transpiler does to strings.** Code run in the REPL (and by anything that evaluates
with `@strudel/transpiler`) is rewritten before it runs:

| Source | Becomes | Meaning |
|---|---|---|
| `"c e g"` (double quotes) | `m("c e g", offset)` | a mini-notation **pattern**, so `"c e".fast(2)` works |
| `` `c e g` `` (backticks, untagged) | the same | multi-line mini-notation |
| `'c e g'` (single quotes) | unchanged | a plain string: one value, never parsed |
| `name: pattern` | `pattern.p('name')` | a named layer; all layers are stacked |
| `$: pattern` | `pattern.p('$')` | an anonymous layer |
| `_$: pattern`, `_name: pattern`, `name_: pattern` | silence | a muted layer |
| `samples(...)` as a bare call | `await samples(...)` | |
| last statement | `return <it>` | the last expression is the pattern that plays |
| `// mini-off` … `// mini-on` | | double-quoted strings between them stay plain strings |

Consequences:

- Use single quotes for names that are not patterns: `.scale('C minor')`, `.bank('RolandTR909')`,
  `.dict('lefthand')`. Inside double quotes a space starts a new step, so the same scale is `"C:minor"`.
- `s('sawtooth, square')` is one sound literally named `sawtooth, square`. A stack needs double quotes.
- The last statement of a program must be an expression. A program that ends in `const x = ...`
  fails with `unexpected ast format without body expression`.
- In plain JavaScript that is not transpiled, a string has no `.fast`. Build patterns with
  `mini("c e g")` or `seq("c", "e", "g")`. `miniAllStrings()` (on by default in `@strudel/web`'s
  `initStrudel`) makes string **arguments** parse as mini-notation, single quotes included; it does
  not add methods to strings.

**From hap to sound.** For each hap with an onset the engine is called with the value object, the
onset time in seconds, the duration in seconds and `cps`. Then:

1. `s` picks a registered sound (default `triangle`; `bank` is prefixed as `bank_s`). An unknown
   name throws `sound x not found! Is it loaded?`. `s` of `~`, `-` or `_` is skipped.
2. The source plays (oscillator, sample or soundfont) with its amplitude envelope.
3. Per-voice chain, each stage present only if its control is set, in this order: `stretch`,
   `transient`, gain (`gain * velocity`), low-pass, high-pass, band-pass, `vowel`, `coarse`, `crush`,
   `shape`, `distort`, tremolo, `compressor`, `pan`, phaser, `postgain`.
4. From there the voice goes to its orbit's output and, by send level, to the orbit's one delay
   and one reverb ([§9](#9-audio-controls)).

Controls are read **once, at the onset**. A signal on a control does not move during a note; only
envelopes and the built-in LFOs move inside a note ([§12](#12-gotchas)).

## 2. Mini-notation

Mini-notation is the language inside double quotes. Whitespace separates steps; a sequence fills
one cycle (or the step it is nested in).

| Syntax | Meaning | Example and what it gives |
|---|---|---|
| `a b c` | sequence: equal steps | `"c e g"`: 3 notes, 1/3 cycle each |
| `[a b]` | sub-sequence inside one step | `"c [e g]"`: c is 1/2, e and g 1/4 each |
| `<a b>` | one item per cycle, in turn | `"<c e>"`: c in cycle 0, e in cycle 1 |
| `a*n` | repeat n times in its step (speed up) | `"hh*4"`; `"<c e g>*3"` plays all three per cycle |
| `a/n` | stretch over n cycles (slow down) | `"[c e g b]/2"`: two notes per cycle |
| `a!n`, `a!` | n copies as separate steps (`!` alone: 2) | `"c!3 e"` = `"c c c e"`; `"c ! !"` = `"c c c"` |
| `a@n` | weight: the step is n times as long | `"c@3 e"`: c is 3/4, e is 1/4 |
| `a _ _` | same as `@`: each `_` adds one step of length | `"c _ _ e"` = `"c@3 e"` |
| `~` or `-` | rest | `"c ~ e -"` |
| `a, b` | stack: play together | `"c,e,g"` is a chord; `"[c,e,g] d"` |
| `{a b c, d e}` | polymeter: every layer steps at the first layer's rate | 3 steps per cycle; the 2-step layer drifts |
| `{a b c}%n` | polymeter with n steps per cycle | `"{c e g}%4"`: c e g c, then e g c e |
| `a?`, `a?0.2` | drop the step at random: 50%, or the given chance | `"hh*8?"`; `"hh*8?0.2"` drops 20% |
| `a \| b` | pick one whole sequence at random each cycle | `"c e \| g b"` |
| `a:b`, `a:b:c` | a list value, read by the control it reaches | `"bd:3"` (sample 3), `"800:5"` with `lpf` |
| `a(k,n)`, `a(k,n,r)` | Euclidean rhythm: k onsets in n steps, rotated r | `"bd(3,8)"`, `"bd(3,8,2)"` |
| `a .. b` | integer range, **with spaces around `..`** | `"0 .. 3"` = `"0 1 2 3"` |
| `a . b c . d` | feet: groups of equal length (spaces around `.`) | = `"[a] [b c] [d]"` |
| `^` at the start of a sequence | marks it as the step-count source for stepwise functions | rarely needed |

Rules that catch people:

- Modifiers attach to the item on their left and chain: `"bd*2?"`, `"[c e]!2"`, `"c@1.5"`.
  The argument of `*`, `/`, `(k,n,r)` can itself be a pattern: `"hh*<4 8>"`, `"bd(<3 5>,8)"`.
- `,` and `|` split the whole bracket (or the whole string) they are in: `"c e, g"` is two layers,
  `"a b | c"` chooses between `a b` and `c`.
- `"0..3"` without spaces is one step holding the text `0..3`.
- A step is made of letters, digits and `~ - # . ^ _`. Text that parses as a number is a number
  (`0.25`, `-3`, `1e3`); anything else is a string.
- Randomness in `?` and `|` is a fixed function of time: the same cycle gives the same result on
  every run ([§6](#6-signals-and-randomness)).

How values are written:

| Value | Written | Notes |
|---|---|---|
| note name | `c`, `c3`, `eb4`, `f#2`, `cs`, `ef3`, `A4` | letter a to g, any number of `#` or `s` (sharp) and `b` or `f` (flat), optional octave; **no octave means octave 3** |
| MIDI number | `60`, `60.5` | `note(60)` = `c4`; 69 = `a4` = 440 Hz; fractions are microtones |
| frequency | with `freq`: `freq("220 440")` | Hz |
| scale degree | with `n` then `scale`: `n("0 2 4")` | zero-based, negatives go down; `2#`, `2b` shift a semitone |
| sample index | `"bd:3"` or `.n(3)` | zero-based, wraps past the end |
| chord symbol | `"C^7 Dm7 G7 F#m7b5"` | read by `chord`, `voicing`, `rootNotes` |
| true/false structure | `"x ~ x x"`, `"1 0 1 1"` | read by `struct`, `mask`, `when`: `~`, `0` and `false` are off |

Octave numbering: `c3` is MIDI 48, `c4` is 60 (middle C), `a4` is 69.

Colon lists a control accepts (first value is the control itself):

| Control | List | Example |
|---|---|---|
| `s` | `s:n:gain` | `s("bd:3:0.5")` |
| `note` | `note:n` | `note("c3:2")` |
| `lpf` / `hpf` / `bpf` | `freq:q:env` | `.lpf("800:5:4")` |
| `delay` | `level:time:feedback` | `.delay("0.5:0.25:0.4")` |
| `vib` | `rate:depth` | `.vib("5:0.3")` |
| `tremolo`, `tremolosync` | `rate:depth:skew:phase` | `.tremolo("4:0.5")` |
| `phaser` | `rate:depth:center:sweep` | `.phaser("2:0.75")` |
| `shape` | `amount:postgain` | `.shape("0.5:0.8")` |
| `distort` | `amount:postgain:type` | `.distort("2:0.5:soft")` |
| `compressor` | `threshold:ratio:knee:attack:release` | `.compressor("-20:4:10:0.005:0.1")` |
| `pw` | `width:lfo rate:lfo sweep` | `.pw("0.3:2:0.2")` |
| `ir` | `name:index` | `.ir("east:1")` |
| `adsr` | `attack:decay:sustain:release` | `.adsr("0.01:0.1:0.5:0.3")` |
| `ad`, `ar`, `ds` | `attack:decay`, `attack:release`, `decay:sustain` | `.ar("0.01:0.4")` |

**Docs differ:** the docs say `room("0.6:4")` sets the reverb size. In the published source the
second value is stored under the key `size`, which the engine never reads. Set the size with
`.roomsize(4)` (or its method aliases `.size(4)`, `.sz(4)`, `.rsize(4)`).

```strudel each
note("c [e g] <b d4>*2 ~")                 // nesting, alternation, rest
s("bd*2 [~ sd] bd(3,8) hh*4?")             // repeat, euclid, random drop
note("c@3 e, g2 _ _ a2")                   // weights and a second layer
n("0 .. 3 [4,6]").scale("C:major")         // range and a chord
s("{bd sd, hh hh hh}%4")                   // polymeter at 4 steps per cycle
note("c e . g b d4 . a").s("sawtooth")     // feet
s("bd:3:0.5 sd:1")                         // sample index and gain in the list
```

## 3. Building and combining patterns

```strudel each
stack(s("bd sd"), s("hh*4"), note("c2"))        // stack: play together, each fills the cycle
cat(note("c e"), note("g b"), note("d4"))       // cat = slowcat: one item per cycle, like "<a b c>"
seq(note("c"), note("e"), note("g"))            // seq = sequence = fastcat: all in one cycle
arrange([2, s("bd*4")], [1, s("sd*8")])         // sections: [cycles, pattern], then loops
stepcat([3, note("e3")], [1, note("g3")])       // weighted sequence, like "e3@3 g3"; alias timecat
polymeter(s("bd sd hh"), s("cp rim"))           // align steps, repeat until both fit; alias pm
n(run(4)).scale("C:major")                      // run(n): 0 .. n-1 in one cycle
note("c3 e3").stack(s("hh*4"))                  // method form of stack (also .cat, .seq)
note("c e g").layer(x => x, x => x.add(note(12)))   // layer: stack of each function's result
note("c e g").superimpose(x => x.add(note(7)))  // superimpose: the original plus the result
```

- `silence` is the empty pattern. `gap(n)` is silence that counts as n steps in stepwise functions.
- A JavaScript array inside `stack`, `cat` or `seq` is a sub-sequence: `cat("c", ["e", "g"])`.
- `stack` is also spelled `polyrhythm` and `pr`.
- Plain JavaScript works: put a pattern in a `const`, write a function that returns a pattern,
  spread an array into `stack(...parts)`.

Stepwise functions count **steps** rather than cycles. The published packages mark them
experimental; they exist and behave as documented in `learn/stepwise.mdx`.

```strudel each
s("bd sd cp").pace(4)                                  // pace(n) = steps(n): n steps per cycle
stepcat(s("bd sd"), s("hh hh hh"))                     // 5 steps in one cycle
stepalt([s("bd cp"), s("mt")], s("bd"))                // lists alternate: "bd cp bd mt bd"
s("bd cp ht mt").take(2)                               // first 2 steps; negative takes from the end
s("bd cp ht mt").drop(1)                               // drop the first step
stepcat(s("bd sd").extend(2), s("hh")).pace(5)         // extend(n): repeat and count the steps
s("bd sd").expand(2).pace(4)                           // expand / contract: scale the step size
s("bd cp ht mt").shrink(1).pace(4)                     // lose a step each repeat; grow is the reverse
zip(note("e f"), note("e f g")).pace(4)                // interleave steps
```

## 4. Time and structure

Every function below is both a method (`pat.fast(2)`) and a standalone function that takes the
pattern last and can be partly applied (`fast(2, pat)`, or `fast(2)` as an argument: `.every(4, fast(2))`).
Most arguments can be patterns: `.fast("<1 2>")`.

Speed and shift:

```strudel each
s("bd sd").fast(2)                        // n times per cycle; hap durations shrink by n (alias density)
s("bd sd").slow(2)                        // one pass takes n cycles (alias sparsity)
s("bd sd").hurry(2)                       // fast(n) and multiply `speed` by n
s("bd sd").early(0.25)                    // shift earlier by a fraction of a cycle
s("bd sd").late(0.25)                     // shift later; whatever passes the cycle end wraps into the next
s("hh*8").swingBy(1/3, 4)                 // in each of 4 slices, delay the second half by 1/3 of a half-slice
s("hh*8").swing(4)                        // = swingBy(1/3, 4)
s("bd sd").off(1/8, x => x.speed(2))      // original + a copy delayed by 1/8 cycle with the function applied
note("c3 e3 g3").inside(3, rev)           // slow(n), apply, fast(n): apply within each 1/n of a cycle
note("<c3 e3> <g3 b3>").outside(2, rev)   // fast(n), apply, slow(n): apply across n cycles
```

Reorder and repeat:

```strudel each
note("c d e f").rev()                     // reverse each cycle
note("<[c d] [e g]>").revv()              // reverse the whole timeline, not each cycle
note("c d e f").palindrome()              // forwards, then backwards, per cycle
note("c d e f").iter(4)                   // rotate left by 1/4 each cycle; iterBack rotates right
s("bd sd").ply(2)                         // repeat each hap n times inside its own span
note("c d").plyWith(3, x => x.add(note(7)))   // ply, applying the function once more each repeat
note("c d e f").linger(0.25)              // repeat the first quarter to fill the cycle (negative: the last)
note("c d e f").repeatCycles(2)           // play each cycle n times before moving on
note("<c d e f>").ribbon(1, 2)            // loop the 2 cycles that start at cycle 1 (alias rib)
note("c d e f").chunk(4, x => x.add(note(12)))   // apply to quarter 1, then 2, ... one per cycle
s("bd sd hh cp").shuffle(4)               // n slices in random order, each once per cycle
s("bd sd hh cp").scramble(4)              // n slices chosen at random, repeats allowed
s("bd*2 sd").press()                      // shift each hap halfway into its span; pressBy(r) for another ratio
s("bd sd").brak()                         // every other cycle: squash and shift, a breakbeat feel
```

Cut and fit:

```strudel each
s("bd sd hh cp").zoom(0.25, 0.75)         // play only that part of each cycle, stretched to fill it
s("bd sd").compress(0.25, 0.75)           // squeeze the cycle into that span, silence around it
s("bd sd").fastGap(2)                     // squeeze into the first 1/n of the cycle, then a gap
note("0 1 2 3 4 5 6 7").bite(4, "3 2 1 0")    // cut the cycle in n parts, play them by index
note(saw.range(40, 52).segment(8))        // segment(n) = seg(n): sample a signal n times per cycle
note("c3").segment(4)                     // on a discrete pattern: re-trigger it n times per cycle
note("c3 e3").within(0, 0.5, x => x.add(note(12)))   // apply only to haps that start in that span (ends included)
```

Structure:

```strudel each
note("c2 e2").struct("x ~ x x")           // rhythm from the argument, values from the pattern
note("c2 e2 g2 b2").mask("1 0 1 1")       // keep the pattern's own rhythm, silence where the mask is 0 or ~
note("c3").euclid(3, 8)                   // k onsets spread over n steps
note("c3").euclidRot(3, 8, 2)             // the same, rotated left by r steps
note("c3").euclidLegato(3, 8)             // each onset held until the next one
note("c3").euclidLegatoRot(3, 8, 2)       // held and rotated
s("hh").euclidish(5, 8, 0.5)              // third argument morphs from euclid (0) to an even pulse (1)
s("bd").beat("0,7,10", 16)                // onsets at those step numbers of a 16-step cycle
s("[bd sd]*2, hh*8").reset("x@3 x")       // each onset of the argument restarts the current cycle
s("<bd lt> sd, hh*4").restart("x@3 x")    // each onset restarts from cycle 0
note("c3 e3").clip(0.5)                   // note length = hap length * n (alias legato); >1 overlaps
note("c3 e3").duration(0.1)               // note length in cycles, whatever the step is (alias dur)
s("bd sd").filterWhen(t => t < 1)         // keep haps whose onset time passes the test: here, play once
```

- `struct` with a continuous pattern samples it: `sine.struct("x*8")` equals `sine.segment(8)`.
- In `struct` and `mask`, the on value can be anything but `~`, `0` or `false`; `x` and `1` are the habits.
- `clip` and `legato` are one control. For samples, setting it also makes the sample stop at the
  end of the (scaled) hap ([§9](#9-audio-controls)).

Sample tools (they write `begin`, `end`, `speed`, `unit`; they only mean something for samples):

```strudel each
s("sax").begin(0.25).end(0.75)            // play from 25% to 75% of the file
s("sax").speed(-1)                        // playback rate; 2 is an octave up, negative plays backwards
s("sax").chop(4)                          // cut each hap into n slices played in order
s("sax*2").striate(4)                     // interleave slices: part 1 of each, then part 2 of each, ...
s("sax").slice(4, "0 2 1 3")              // cut in n, play slices by index
s("sax").splice(4, "0 2 1 3")             // slice, with speed set so each slice fills its step
s("sax").loopAt(2)                        // stretch speed so the whole sample lasts n cycles
s("sax/2").fit()                          // set speed so the sample lasts exactly its hap
s("sax").scrub("0.1 0.5:2")               // jump to a position 0..1 (and :speed) at each step
```

`loopAt`, `fit` and `splice` compute `speed` from `cps`, so the result depends on the tempo the
pattern is queried with.

## 5. Conditions and layering

```strudel each
s("bd sd").every(4, x => x.fast(2))             // on cycle 0 of every 4 (alias firstOf)
s("bd sd").lastOf(4, x => x.fast(2))            // on the last cycle of every 4
s("bd*4").when("<0 1>", x => x.speed(2))        // wherever the boolean pattern is true
s("hh*8").sometimesBy(0.3, x => x.speed(2))     // each hap with that probability
s("hh*8").sometimes(x => x.speed(2))            // 0.5. Also: often 0.75, rarely 0.25, almostNever 0.1, almostAlways 0.9
s("hh*8").someCyclesBy(0.3, x => x.speed(2))    // whole cycles with that probability; someCycles is 0.5
s("hh*8").degradeBy(0.3)                        // remove each hap with that probability; degrade is 0.5
s("hh*8").undegradeBy(0.3)                      // also removes 30%: exactly the haps degradeBy(0.7) would keep
note("c e g").superimpose(x => x.add(note(12)))     // original plus transformed copy
note("c e g").layer(x => x.s("sawtooth"), x => x.s("square").add(note(12)))   // only the copies
note("c e g").jux(rev)                          // original panned left, transformed copy right
note("c e g").juxBy(0.5, rev)                   // the same at half stereo width
s("bd sd").echo(3, 1/8, 0.6)                    // 3 copies, 1/8 cycle apart, gain 1, 0.6, 0.36
note("c3").echoWith(3, 1/8, (p, i) => p.add(note(i * 7)))   // copies through a function of the index (alias stutWith)
"<0 1>".pick([s("bd sd"), s("hh*4")])           // choose a pattern by index; the chosen pattern keeps its own timing
"<a b>".pick({a: s("bd sd"), b: s("hh*4")})     // or by name
"<0 5>".pickmod([s("bd sd"), s("hh*4")])        // pick clamps a too-large index; pickmod wraps it
"0 1".inhabit([s("bd sd"), s("hh*4")])          // squeeze a whole cycle of the chosen pattern into each step (alias pickSqueeze)
squeeze("0 1", [s("bd sd"), s("hh*4")])         // function form of the same
s("bd [rim hh]").pickF("<0 1>", [rev, fast(2)]) // choose which function to apply
"0 2 4".add("<0 3>").n().scale("C:major")       // arithmetic on plain values, before they become controls
"1 2 3".mul(2).sub(1).div(2).n().s("bd")        // add sub mul div mod pow
sine.range(200, 2000).segment(4).lpf().s("sawtooth")   // range(lo, hi): map 0..1 to lo..hi
sine.rangex(200, 2000).segment(4).lpf().s("sawtooth")  // rangex: the same on an exponential curve
sine2.range2(200, 2000).segment(4).lpf().s("sawtooth") // range2: for bipolar (-1..1) input
"0.4 1.6".round().n().s("bd")                   // round, floor, ceil
```

- **Docs differ:** the docs say `undegradeBy(0)` removes everything and `undegradeBy(1)` keeps
  everything. In the source `undegradeBy(x)` removes a fraction x, like `degradeBy(x)`, using the
  mirrored random value; `degradeBy(x)` and `undegradeBy(1 - x)` split a pattern in two.
- `echo` **overwrites** `gain` on every copy with `feedback ^ index`. A `gain` set before it is
  lost, and one set after it flattens the fade. Scale the level with `velocity` or `postgain`.
- `stut(times, feedback, time)` is `echo` with the last two arguments swapped (deprecated).
- `pickOut`, `pickRestart`, `pickReset` and their `pickmod...` forms differ from `pick` only in
  alignment: structure from the index pattern, or restarting the chosen pattern at each index onset.
- `squeeze` as a **method** is the operator variant from §1 (`a.squeeze(b)` = `a.set.squeeze(b)`),
  not the picker.
- `xfade(a, pos, b)` crossfades two patterns by gain: 0 is all `a`, 1 is all `b`.
- `when` takes a pattern of booleans, so comparisons work: `.when(saw.slow(4).gt(0.5), f)`.

## 6. Signals and randomness

A signal is a continuous pattern: a value for every instant, no structure. Each one below has
period one cycle.

| Signal | Range | Shape |
|---|---|---|
| `sine`, `cosine` | 0..1 | sine; `cosine` is a quarter cycle ahead |
| `saw` | 0..1 | ramp up |
| `isaw` | 1..0 | ramp down |
| `tri` | 0..1..0 | up then down |
| `itri` | 1..0..1 | down then up |
| `square` | 0 then 1 | half a cycle each |
| `sine2 cosine2 saw2 isaw2 tri2 itri2 square2` | -1..1 | the bipolar forms |
| `rand` | 0..1 | random at every instant; `rand2` is -1..1 |
| `irand(n)` | 0..n-1 | random integers |
| `brand`, `brandBy(p)` | 0 or 1 | random bit; probability of 1 is 0.5, or p |
| `perlin` | 0..1 | smooth noise: a new random target each cycle |
| `time` | cycles | the current cycle position as a number |

```strudel each
s("hh*8").gain(saw.range(0.2, 1))                  // one ramp per cycle
s("hh*8").gain(saw.range(0.2, 1).slow(4))          // one ramp over 4 cycles
s("hh*8").pan(sine.fast(2))                        // two sweeps per cycle
n(irand(8).segment(4)).scale("C:minor")            // give a signal structure with segment
note("c3*4").lpf(perlin.range(400, 2000))          // a control samples the signal at each onset
s("hh*8").gain(rand.range(0.5, 1))                 // new random value per hap
s("bd*8").mask(saw.slow(4).gt(0.5))                // signals compare: silent for 2 cycles, then on
note("c3 e3").s(choose("sawtooth", "square"))      // choose(...): a random pick, sampled per hap
note("c3 e3").s(wchoose(["sawtooth", 3], ["square", 1]))   // weighted pick
chooseCycles(s("bd*4"), s("hh*8"), s("sd cp"))     // one whole pattern per cycle at random (alias randcat)
wchooseCycles([s("bd*4"), 3], [s("sd cp"), 1])     // weighted (alias wrandcat)
s("hh*8").degradeBy(0.5).seed(7)                   // seed(n): a different but fixed random stream
```

**Randomness is repeatable.** Every random function (`rand`, `irand`, `?`, `|`, `degradeBy`,
`sometimes`, `choose`, `shuffle`, `perlin`) is a pure function of cycle time and a seed. The same
pattern queried over the same cycles gives the same haps on every run and every machine.
`.seed(n)` selects another stream. The default generator repeats after 300 cycles
(`useRNG('precise')` selects one that does not). Two patterns that use the same random function at
the same time get the same values; give one of them `.seed(n)`, or shift it with `.late(0.01)`,
when they must differ.

Not repeatable: the audio of the noise sources (`white`, `pink`, `brown`, `crackle`, the `noise`
control) and the generated reverb impulse use the system random generator, so two renders of the
same pattern are not bit-identical when those are in use.

## 7. Notes and harmony

Three ways to say pitch; a hap uses `freq` if present, otherwise `note`:

```strudel each
note("c3 eb3 g3 bb3")                       // names
note("48 51 55 58")                         // MIDI numbers
freq("220 330")                             // Hz
n("0 2 4 6").scale("C:minor")               // degrees of a scale, zero-based
n("0 2 4 <6 7b>").scale("<C:minor F:dorian>")   // the scale can be a pattern; 7b flattens a degree
note("c3 e3 g3").scale("C:minor")           // note names are snapped to the nearest scale note
```

`scale(name)`: root (octave 3 if not given), then `:`, then the scale type; spaces in a type become
`:` inside double quotes. It **removes `n`** and writes `note`. Types tested here: `major`, `minor`,
`dorian`, `phrygian`, `lydian`, `mixolydian`, `locrian`, `harmonic:minor`, `melodic:minor`,
`major:pentatonic`, `minor:pentatonic`, `blues`, `major:blues`, `bebop`, `bebop:major`,
`whole:tone`, `diminished`, `chromatic`, `lydian:dominant`, `altered`. An unknown name logs a
`[tonal] error` and its haps are dropped; it does not stop the program. The full list is the scale
dictionary of the `@tonaljs/tonal` package.

```strudel each
n("0 .. 7").scale("C4:major")
n("0 .. 7").scale("Bb2:mixolydian")
n("0 .. 5").scale("F:major:blues")
n("0 .. 7").scale("C:bebop")
n("0 .. 4").scale("A2:minor:pentatonic")
n("0 .. 6").scale("C:harmonic:minor, C:melodic:minor")
n("0 .. 6").scale('G lydian dominant')
```

Transposition:

```strudel each
note("c3 e3 g3").transpose(12)                 // semitones (alias trans)
note("c3 e3 g3").transpose("<0 5 7>")          // patterned
note("c3 e3 g3").transpose("3M")               // interval names: 1P 3m 3M 4P 5P 7m 8P ...; keeps the spelling
n("0 2 4").scale("C:major").scaleTranspose(2)  // steps inside the scale (aliases scaleTrans, strans)
note("c3 e3 g3").add(note(-12))                // plain arithmetic also works; the result is a MIDI number
note("c3 e3").octave(1)                        // synths only: multiply the frequency by 2^n
```

- `transpose` on a note name **without an octave** has no effect for whole octaves: `note("c").transpose(12)`
  stays `C`. Give octaves (`c3`) or use `.add(note(12))`.
- `scaleTranspose` works only after `scale` and throws on a note outside the scale.

Chords and voicings:

```strudel each
chord("<C^7 A7 Dm7 G7>").voicing()                         // chord symbols to stacked notes
chord("<C^7 A7 Dm7 G7>").dict('lefthand').voicing()        // pick a voicing dictionary (alias dictionary)
chord("<C Am F G>").anchor("c5").mode("below").voicing()   // top note at or below the anchor
chord("<C Am F G>").anchor("c4").mode("above").voicing()   // bottom note at or above the anchor
chord("<C Am F G>").anchor("g4").mode("duck").voicing()    // below, and the anchor note itself is left out
chord("<C Am F G>").mode("root").voicing()                 // the dictionary's first shape: root in the bass
chord("<C Am F G>").mode("below:e5").voicing()             // mode and anchor in one list
chord("<C^7 Dm7>").offset(1).voicing()                     // next inversion up; negative goes down
n("0 1 2 3").chord("<C Am F G>").voicing()                 // n picks single voices: an arpeggio
n("0 .. 7").chord("C").octaves(2).voicing()                // n past the top continues, `octaves` apart
"<C^7 A7 Dm7 G7>".rootNotes(2).note()                      // the root of each chord in that octave
chord("<C^7 A7>").rootNotes(2)                             // the same from a chord control
note("<[c3,eb3,g3] [c3,f3,ab3]>").arp("0 1 2 1")           // play stacked notes by index, one at a time
note("<[c3,eb3,g3] [c3,f3,ab3]>").arp("0 [0,2] 1 [0,2]")   // an index stack plays several
note("[c3,eb3,g3]").arpWith(haps => haps[haps.length - 1]) // your own picker over the stacked haps
```

`voicing()` reads these controls and removes them, leaving `note`:

| Control | Default | Meaning |
|---|---|---|
| `chord` | required | root (`C`, `F#`, `Bb`) then a symbol the dictionary knows |
| `dict` / `dictionary` | `'ireal'` | `'ireal'`, `'ireal-ext'`, `'lefthand'`, `'triads'`, `'guidetones'`, `'legacy'` |
| `anchor` | `c5` | the note the voicing is aligned to |
| `mode` | `below` | `below`, `above`, `duck`, `root` |
| `offset` | 0 | shift by that many shapes within the dictionary, an octave per wrap |
| `n` | none | if set, play only that voice of the voicing, like a scale step |
| `octaves` | 1 | octave span used when `n` runs past the voicing |

Symbols in the default `ireal` dictionary (major triad is no symbol, `^` or `M`; `-` and `m` are
the same, as are `^` and `M`, `+` and `aug`):
`2 5 6 7 9 11 13 69 add9 + o h sus ^ - ^7 -7 7sus h7 o7 ^9 ^13 ^7#11 ^9#11 ^7#5 -6 -69 -^7 -^9 -9 -add9 -11 -7b5 h9 -b6 -#5 7b9 7#9 7#11 7b5 7#5 9#11 9b5 9#5 7b13 7#9#5 7#9b5 7#9#11 7b9#11 7b9b5 7b9#5 7b9#9 7b9b13 7alt 13#11 13b9 13#9 7b9sus 7susadd3 9sus 13sus 7b13sus`.
`lefthand` knows `m7 7 ^7 69 m7b5 7b9 7b13 o7 7#11 7#9 mM7 m6`; `triads` knows major (no symbol or `M`),
`m`, `o`, `aug`; `guidetones` adds `m9 ^9 6` to the `lefthand` set.
An unknown symbol logs `[voicing]: unknown chord` and the hap is dropped, with no error.

- Everything after `.voicing()` applies to each note of the chord. Controls set **before** it (other
  than the ones in the table) are carried over.
- `addVoicings(name, {symbol: ['1P 3M 5P', ...]}, [low, high])` registers your own dictionary.
- `.voicings('lefthand')` (with an s, on a pattern of chord strings) is the older, deprecated form.

## 8. Sounds

`s(name)` (alias `sound`) picks the sound. Names are case-insensitive. Without `s`, a hap with a
`note` plays `triangle`. There are three kinds of sound and they treat `n`, `note` and envelopes
differently:

| Kind | `n` means | `note` means | Without `note` |
|---|---|---|---|
| synth | number of harmonics on `sine`-family waves ([§12](#12-gotchas)); `supersaw`: detune | pitch | MIDI 36 (`c2`) |
| soundfont `gm_*` | which font variant (rounded, wraps) | pitch; picks the font's zone for that key | `c3` |
| sample, list bank | which file (rounded, wraps; negative counts from the end) | repitch: `c2` is the file's own pitch, `c3` an octave up | own pitch |
| sample, note-keyed bank | which file among those for the chosen key | the nearest recorded key is picked and repitched to fit | treated as `c2`: usually a large, wrong transposition |

`bank(name)` prefixes the sound name: `s("bd").bank("RolandTR909")` plays `RolandTR909_bd`.
`n` after `.scale()` is free again (scale removed it), so that is where a variant index goes:
`n("0 2 4").scale("C:major").s("gm_trumpet").n(1)`.

### Synths

Registered by the engine itself; no loading.

| `s` | What | Notes |
|---|---|---|
| `triangle`, `square`, `sawtooth`, `sine` | basic oscillators | aliases `tri`, `sqr`, `saw`, `sin`. Fixed gain 0.3. `n` or `partials` limits the harmonics |
| `supersaw` | detuned saw stack | `unison` voices (default 5), `detune` (0.18), `spread` stereo width (0.6). Gain 0.3 / sqrt(voices) |
| `pulse` | pulse wave | `pw` width 0..1 (0.5), `pwrate` LFO Hz (1 once a sweep is set), `pwsweep` LFO depth (0; 0.3 once a rate is set). Peak level about 0.3, like the basic oscillators |
| `sbd` | synthesized bass drum | `decay` (0.5 s), `pdecay` (0.5 s), `penv` (36 semitones), default note MIDI 29. Full-scale level, no 0.3 trim: far louder than an oscillator at the same `gain` |
| `white`, `pink`, `brown` | noise | fixed gain 0.3 |
| `crackle` | noise crackle | `density` (0.02) |
| `user` | oscillator from `partials([..])` | falls back to `triangle` without partials |
| `bytebeat` | bytebeat expression | `n` picks a built-in formula, `byteBeatExpression` your own |
| `one` | constant 1 | a modulation source, not a voice |
| `bus` | plays audio bus `n` | see `bus` in [§9](#9-audio-controls) |
| `zzfx`, `z_sine`, `z_sawtooth`, `z_triangle`, `z_square`, `z_tan`, `z_noise` | ZzFX game-sound synth | own controls: `zrand curve slide deltaSlide pitchJump pitchJumpTime znoise zmod zcrush zdelay` |

The `noise` control (0..1) mixes pink noise into a basic oscillator: `s("sawtooth").noise(0.3)`.
FM, vibrato and the pitch envelope work on the basic oscillators, `supersaw` and `pulse`.

```strudel each
note("c2 g2").s("sawtooth")
note("c3 e3").s("supersaw").unison(7).detune(0.2).spread(0.8)
note("c3 e3").s("pulse").pw(0.3)
s("sbd*4").decay(0.3)
s("white*8").decay(0.05).sustain(0)                  // a noise tick
note("c3").s("sawtooth").noise(0.2)
note("c3").s("user").partials([1, 0.5, 0.33, 0.25])  // custom harmonic levels
```

### Soundfonts (`gm_*`)

General MIDI instruments from the WebAudioFont collection. Each name maps to a list of font files
(different source soundfonts); `n` picks one. The font is downloaded on first use; the file name is
the list entry plus `.js`, under a base URL that `setSoundfontUrl` (exported by the soundfonts
package) can change.

- Level: fixed 0.3, like the oscillators.
- A font plays for the hap's duration, then releases. Zones with a loop sustain for as long as the
  hap; zones without a loop end when their recording ends.
- The soundfont's own volume envelope is **not** applied. Shape notes with `attack`, `decay`,
  `sustain`, `release` yourself.
- Vibrato (`vib`) and the pitch envelope (`penv`...) work. Filters and effects work as on any voice.
- A note outside every zone of the font throws `no soundfont zone found`.

Variants of the stage instruments (`n` then file; the last two columns repeat where FluidR3_GM and
GeneralUserGS sit):

| `s` | `n` → font file (`_sf2_file` dropped) | FluidR3_GM | GeneralUserGS |
|---|---|---|---|
| `gm_trumpet` | 0 0560_FluidR3_GM · 1 0560_JCLive · 2 0560_Aspirin · 3 0560_Chaos | 0 | none |
| `gm_muted_trumpet` | 0 0590_JCLive · 1 0590_Aspirin · 2 0590_Chaos · 3 0590_FluidR3_GM · 4 0590_GeneralUserGS | 3 | 4 |
| `gm_trombone` | 0 0570_Aspirin · 1 0570_Chaos · 2 0570_FluidR3_GM · 3 0570_GeneralUserGS · 4 0571_GeneralUserGS | 2 | 3, 4 |
| `gm_tuba` | 0 0580_FluidR3_GM · 1 0580_Aspirin · 2 0580_Chaos · 3 0580_GeneralUserGS | 0 | 3 |
| `gm_french_horn` | 0 0600_Aspirin · 1 0600_FluidR3_GM · 2 0600_GeneralUserGS · 3 0600_JCLive · 4 0601_FluidR3_GM | 1, 4 | 2 |
| `gm_brass_section` | 0 0610_JCLive · 1 0610_Aspirin · 2 0610_Chaos · 3 0610_FluidR3_GM · 4 0610_GeneralUserGS | 3 | 4 |
| `gm_synth_brass_1` | 0 0620_Aspirin · 1 0620_FluidR3_GM · 2 0621_Aspirin · 3 0621_FluidR3_GM | 1, 3 | none |
| `gm_synth_brass_2` | 0 0630_Aspirin · 1 0630_Chaos · 2 0630_FluidR3_GM · 3 0630_JCLive · 4 0631_FluidR3_GM · 5 0632_FluidR3_GM · 6 0633_FluidR3_GM | 2, 4, 5, 6 | none |
| `gm_soprano_sax` | 0 0640_JCLive · 1 0640_Aspirin · 2 0640_Chaos · 3 0640_FluidR3_GM · 4 0641_FluidR3_GM | 3, 4 | none |
| `gm_alto_sax` | 0 0650_JCLive · 1 0650_Chaos · 2 0650_FluidR3_GM · 3 0650_GeneralUserGS · 4 0651_Aspirin · 5 0651_FluidR3_GM | 2, 5 | 3 |
| `gm_tenor_sax` | 0 0660_JCLive · 1 0660_Aspirin · 2 0660_Chaos · 3 0660_GeneralUserGS | none | 3 |
| `gm_baritone_sax` | 0 0670_JCLive · 1 0670_Aspirin · 2 0670_Chaos · 3 0670_FluidR3_GM · 4 0670_GeneralUserGS · 5 0671_FluidR3_GM | 3, 5 | 4 |
| `gm_clarinet` | 0 0710_JCLive · 1 0710_Aspirin · 2 0710_Chaos · 3 0710_FluidR3_GM · 4 0710_GeneralUserGS · 5 0711_FluidR3_GM | 3, 5 | 4 |
| `gm_timpani` | 0 0470_Aspirin · 1 0470_Chaos · 2 0470_FluidR3_GM · 3 0470_GeneralUserGS · 4 0471_FluidR3_GM · 5 0471_GeneralUserGS | 2, 4 | 3, 5 |
| `gm_orchestra_hit` | 0 0550_Aspirin · 1 0550_Chaos · 2 0550_FluidR3_GM · 3 0550_GeneralUserGS · 4 0551_FluidR3_GM | 2, 4 | 3 |
| `gm_drawbar_organ` | 0 0160_JCLive · 1 0160_Aspirin · 2 0160_Chaos · 3 0160_FluidR3_GM · 4 0160_GeneralUserGS · 5 0161_Aspirin · 6 0161_FluidR3_GM | 3, 6 | 4 |
| `gm_percussive_organ` | 0 0170_JCLive · 1 0170_Aspirin · 2 0170_Chaos · 3 0170_FluidR3_GM · 4 0171_FluidR3_GM · 5 0172_FluidR3_GM | 3, 4, 5 | none |
| `gm_rock_organ` | 0 0180_JCLive · 1 0180_Aspirin · 2 0180_Chaos · 3 0180_FluidR3_GM · 4 0180_GeneralUserGS | 3 | 4 |
| `gm_acoustic_bass` | 0 0320_JCLive · 1 0320_FluidR3_GM · 2 0320_Aspirin · 3 0320_Chaos | 1 | none |
| `gm_electric_bass_finger` | 0 0330_JCLive · 1 **0330_FluidR3_GM_sf2_fible** · 2 0330_Aspirin · 3 0330_GeneralUserGS | none | 3 |
| `gm_slap_bass_1` | 0 0360_Aspirin · 1 0360_JCLive · 2 0360_FluidR3_GM · 3 0360_Chaos | 2 | none |
| `gm_slap_bass_2` | 0 0370_Aspirin · 1 0370_FluidR3_GM · 2 **0370_GeneralUserGS_sf2_fil e** · 3 0370_JCLive | 1 | none |
| `gm_vibraphone` | 0 0110_JCLive · 1 0110_Aspirin · 2 0110_Chaos · 3 0110_FluidR3_GM · 4 0110_GeneralUserGS · 5 0111_FluidR3_GM | 3, 5 | 4 |
| `gm_tubular_bells` | 0 0140_JCLive · 1 0140_Aspirin · 2 0140_FluidR3_GM · 3 0140_GeneralUserGS · 4 0141_FluidR3_GM · 5 0142_GeneralUserGS | 2, 4 | 3, 5 |
| `gm_string_ensemble_1` | 0 0480_Aspirin · 1 0480_Chaos · 2 0480_FluidR3_GM · 3 0480_GeneralUserGS · 4 0480_JCLive · 5 0481_Aspirin · 6 0481_FluidR3_GM · 7 0481_GeneralUserGS · 8 0482_Aspirin · 9 0482_GeneralUserGS · 10 0483_GeneralUserGS | 2, 6 | 3, 7, 9, 10 |
| `gm_string_ensemble_2` | 0 0490_Aspirin · 1 0490_Chaos · 2 0490_FluidR3_GM · 3 0490_GeneralUserGS · 4 0490_JCLive · 5 0491_GeneralUserGS · 6 0492_GeneralUserGS | 2 | 3, 5, 6 |

The published list has three typos, shown in bold above. Each makes that one index unusable,
because the font file it names does not exist and the load fails:

- `gm_electric_bass_finger` `n` 1 is `0330_FluidR3_GM_sf2_fible`: the FluidR3 finger bass cannot be
  reached. Indices 0, 2 and 3 work.
- `gm_slap_bass_2` `n` 2 is `0370_GeneralUserGS_sf2_fil e`: the GeneralUserGS variant cannot be reached.
- `gm_gunshot` `n` 11 is an empty string.

`n` wraps, so on `gm_electric_bass_finger` (4 entries) `n` 5 lands on the broken index 1 again.
Some instruments have no FluidR3_GM or no GeneralUserGS entry in the list (`gm_trumpet` and
`gm_acoustic_bass` have no GeneralUserGS, `gm_tenor_sax` no FluidR3_GM); `n` cannot reach a font
that is not listed.

Measured from the FluidR3_GM and GeneralUserGS font files (highest playable note; all reach down to
MIDI 0; "looped" means the zones sustain):

| Instrument | FluidR3_GM | GeneralUserGS |
|---|---|---|
| trumpet | to c8, looped | (not in the list) |
| muted trumpet | to c7, looped | to c7, looped |
| trombone | to c7, looped | to c7, looped |
| tuba | to c5, looped | to b5, looped |
| french horn | to c7, looped | to c8, looped |
| brass section | to c7, looped | to c8, looped |
| tenor sax | (not in the list) | to d#7, looped |
| timpani | all keys, **not looped**: rings out and ends | to f6, **looped**: drones for the whole hap unless you add `decay` and `sustain(0)` |
| vibraphone | to c8, looped | to f#8, looped |
| drawbar organ | all keys, looped | to g8, looped |
| acoustic bass | all keys, looped | (not in the list) |

A font plays any key in its zones, far outside the real instrument. Idiomatic sounding ranges
(musical convention, not a Strudel limit; `c4` is middle C): trumpet `e3`..`c6`, trombone
`e2`..`bb4`, tuba `d1`..`f4`, french horn `b1`..`f5`, alto sax `db3`..`ab5`, tenor sax `ab2`..`e5`,
baritone sax `c2`..`a4`, clarinet `d3`..`bb6`, timpani `d2`..`a3`, acoustic bass `e1`..`g4`.

All soundfont names, with the number of variants:

```
gm_piano(32) gm_epiano1(11) gm_epiano2(9) gm_harpsichord(8) gm_clavinet(4) gm_celesta(6) gm_glockenspiel(5)
gm_music_box(5) gm_vibraphone(6) gm_marimba(7) gm_xylophone(6) gm_tubular_bells(6) gm_dulcimer(5)
gm_drawbar_organ(7) gm_percussive_organ(6) gm_rock_organ(5) gm_church_organ(5) gm_reed_organ(8)
gm_accordion(7) gm_harmonica(6) gm_bandoneon(10) gm_acoustic_guitar_nylon(9) gm_acoustic_guitar_steel(10)
gm_electric_guitar_jazz(9) gm_electric_guitar_clean(9) gm_electric_guitar_muted(10) gm_overdriven_guitar(10)
gm_distortion_guitar(7) gm_guitar_harmonics(3) gm_acoustic_bass(4) gm_electric_bass_finger(4)
gm_electric_bass_pick(5) gm_fretless_bass(2) gm_slap_bass_1(4) gm_slap_bass_2(4) gm_synth_bass_1(9)
gm_synth_bass_2(7) gm_violin(9) gm_viola(5) gm_cello(6) gm_contrabass(3) gm_tremolo_strings(6)
gm_pizzicato_strings(6) gm_orchestral_harp(5) gm_timpani(6) gm_string_ensemble_1(11) gm_string_ensemble_2(7)
gm_synth_strings_1(7) gm_synth_strings_2(4) gm_choir_aahs(9) gm_voice_oohs(6) gm_synth_choir(5)
gm_orchestra_hit(5) gm_trumpet(4) gm_trombone(5) gm_tuba(4) gm_muted_trumpet(5) gm_french_horn(5)
gm_brass_section(5) gm_synth_brass_1(4) gm_synth_brass_2(7) gm_soprano_sax(5) gm_alto_sax(6) gm_tenor_sax(4)
gm_baritone_sax(6) gm_oboe(5) gm_english_horn(4) gm_bassoon(4) gm_clarinet(6) gm_piccolo(5) gm_flute(5)
gm_recorder(5) gm_pan_flute(8) gm_blown_bottle(5) gm_shakuhachi(5) gm_whistle(4) gm_ocarina(4)
gm_lead_1_square(3) gm_lead_2_sawtooth(7) gm_lead_3_calliope(7) gm_lead_4_chiff(6) gm_lead_5_charang(10)
gm_lead_6_voice(6) gm_lead_7_fifths(5) gm_lead_8_bass_lead(5) gm_pad_new_age(12) gm_pad_warm(7)
gm_pad_poly(7) gm_pad_choir(6) gm_pad_bowed(5) gm_pad_metallic(7) gm_pad_halo(8) gm_pad_sweep(7)
gm_fx_rain(6) gm_fx_soundtrack(5) gm_fx_crystal(10) gm_fx_atmosphere(13) gm_fx_brightness(12)
gm_fx_goblins(9) gm_fx_echoes(10) gm_fx_sci_fi(9) gm_sitar(7) gm_banjo(6) gm_shamisen(7) gm_koto(9)
gm_kalimba(5) gm_bagpipe(1) gm_fiddle(9) gm_shanai(5) gm_tinkle_bell(1) gm_agogo(6) gm_steel_drums(6)
gm_woodblock(9) gm_taiko_drum(10) gm_melodic_tom(9) gm_synth_drum(7) gm_reverse_cymbal(9)
gm_guitar_fret_noise(8) gm_breath_noise(8) gm_seashore(16) gm_bird_tweet(7) gm_telephone(10)
gm_helicopter(16) gm_applause(15) gm_gunshot(12)
```

```strudel each
note("c4 e4 g4").s("gm_trumpet")                               // n defaults to 0
note("c4 e4 g4").s("gm_trumpet").n("<0 1 2 3>")                // one variant per cycle
note("<[c3,e3,g3,c4]>").s("gm_brass_section").n(3)             // FluidR3 brass section
n("0 2 4 7").scale("Bb2:major").s("gm_trombone").n(2)          // n after scale = variant
note("c2 g2").s("gm_timpani").n(2)                             // FluidR3 timpani, rings out
note("c2 g2").s("gm_tuba, gm_acoustic_bass")                   // a stack of two sounds on the same notes
```

### Sample banks the REPL loads

The REPL registers these sample maps at start: VCSL (orchestral and world instruments), the
tidal-drum-machines collection, uzu-drumkit (the bare drum names), a subset of Dirt-Samples,
uzu-wavetables, a piano and a mridangam. Only the maps are loaded; audio is fetched when first played.

**Drum names.** The standard piece names, used bare (uzu-drumkit) or with a `bank`:

| `bd` | `sd` | `rim` | `cp` | `hh` | `oh` | `cr` | `rd` | `ht` `mt` `lt` | `sh` | `cb` | `tb` | `perc` | `misc` | `fx` |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| bass drum | snare | rimshot | clap | closed hat | open hat | crash | ride | high, mid, low tom | shaker | cowbell | tambourine | other percussion | miscellaneous | effects |

Bare names come from **uzu-drumkit**, with these file counts: `bd` 8, `sd` 5, `hh` 5, `oh` 4,
`cp` 2, `cr` 2, `rim` 2, `misc` 5, and one each of `rd`, `ht`, `mt`, `lt`, `sh`, `cb`, `tb` and
`brk` (an amen break loop). There is no bare `perc` or `fx`.

**Drum machines.** Every key in tidal-drum-machines is `<Machine>_<piece>`. Write the piece in `s`
and the machine in `bank`: `s("bd sd").bank("RolandTR909")`. The REPL also registers a short alias
for most machines (after `=` below), so `.bank("tr909")` is the same. A bank is only a prefix:
`s("RolandTR909_bd")` works too, and a piece the machine lacks is an unknown sound. A number after
a piece is its file count when more than one (`sd:16` means `n` 0..15).

```
AJKPercusyn = Percysyn                              bd sd ht cb:2
AkaiLinn = Linn                                     bd sd cp hh oh cr rd ht mt lt sh cb tb
AkaiMPC60 = MPC60                                   bd:2 sd:3 rim cp hh oh cr rd ht mt lt perc:5 misc:2
AkaiXR10 = XR10                                     bd:10 sd:10 rim:2 cp hh:2 oh cr:3 rd ht mt:2 lt:2 sh cb tb perc:15 misc:4
AlesisHR16 = HR16                                   bd sd rim cp hh oh ht lt sh:3 perc:8
AlesisSR16 = SR16                                   bd:13 sd:12 rim cp hh:3 oh:4 cr:2 rd:3 sh cb tb perc:7 misc:3
BossDR110 = DR110                                   bd sd cp hh oh cr rd
BossDR220 = DR220                                   bd sd cp hh oh cr rd ht mt lt perc
BossDR55 = DR55                                     bd:2 sd:8 rim hh:2
BossDR550 = DR550                                   bd:5 sd:6 rim cp hh:2 oh:2 cr rd:2 ht:3 mt:2 lt:3 sh:2 cb:2 tb perc:11 misc:3
CasioRZ1 = RZ1                                      bd sd rim cp hh cr rd:2 ht mt lt cb
CasioSK1 = SK1                                      bd sd hh oh ht mt
CasioVL1 = VL1                                      bd sd hh
DoepferMS404 = MS404                                bd:2 sd hh oh lt
EmuDrumulator = Drumulator                          bd sd rim cp hh oh cr ht mt lt cb perc
EmuModular                                          bd:2 perc:2 misc
EmuSP12 = SP12                                      bd:14 sd:21 rim:2 cp hh:2 oh cr rd ht:6 mt:4 lt:6 cb perc misc:7
KorgDDM110 = DDM110                                 bd sd rim cp hh oh cr ht:2 lt:2
KorgKPR77 = KPR77                                   bd sd cp hh oh
KorgKR55 = KR55                                     bd sd rim hh oh cr ht cb perc:2
KorgKRZ = KRZ                                       bd sd:2 hh oh cr rd ht lt misc fx:2
KorgM1 = M1                                         bd:3 sd:4 rim cp hh:2 oh:2 cr rd ht:2 mt sh cb tb perc:7 misc:16
KorgMinipops = Minipops                             bd:7 sd:13 hh:4 oh:4 misc:4
KorgPoly800 = Poly800                               bd:4
KorgT3 = T3                                         bd:5 sd:5 rim cp hh:2 oh:2 sh:3 perc:4 misc:4
Linn9000 = 9000                                     bd sd rim hh oh cr:2 rd:2 ht:2 mt lt:2 cb:2 tb perc:3
LinnDrum                                            bd sd:3 rim:3 cp hh:3 oh cr rd ht:2 mt lt:2 sh cb tb perc:6
LinnLM1 = LM1                                       bd:4 sd rim cp hh oh ht lt sh cb tb perc:3
LinnLM2 = LM2                                       bd:4 sd:4 rim:2 cp hh:2 oh:2 cr rd ht mt lt sh cb tb
MFB512                                              bd sd cp hh oh cr ht mt lt
MPC1000                                             bd:5 sd:4 cp hh:4 oh sh perc
MoogConcertMateMG1 = ConcertMateMG1                 bd:3 sd:2
OberheimDMX = DMX                                   bd:3 sd:3 rim cp hh oh cr rd ht mt lt sh tb
RhodesPolaris = Polaris                             bd:4 sd:4 misc:4
RhythmAce = Ace                                     bd:3 sd:3 hh oh ht lt perc:6
RolandCompurhythm1000 = Compurhythm1000             bd sd rim cp hh oh cr rd ht mt lt cb perc:3
RolandCompurhythm78 = Compurhythm78                 bd sd hh:2 oh:2 cb tb perc:8 misc:4
RolandCompurhythm8000 = Compurhythm8000             bd sd rim cp hh oh cr ht mt lt cb perc:2
RolandD110 = D110                                   bd sd:3 rim hh oh:2 cr rd lt sh cb:2 tb perc:3
RolandD70 = D70                                     bd:4 sd:5 rim cp hh oh cr rd mt lt sh cb perc
RolandDDR30 = DDR30                                 bd:8 sd:8 ht:4 lt:4
RolandJD990 = JD990                                 bd:10 sd:15 cp hh:4 oh:2 cr rd ht mt:2 lt:5 cb tb perc:6 misc:12
RolandMC202 = MC202                                 bd:5 ht:3 perc
RolandMC303 = MC303                                 bd:16 sd:26 rim:6 cp:8 hh:6 oh:5 rd:2 ht:5 mt:6 lt:5 sh:7 cb:2 tb:5 perc:39 misc:8 fx:2
RolandMT32 = MT32                                   bd sd:2 rim cp hh oh:2 cr rd ht mt lt sh:2 cb tb perc:13
RolandR8 = R8                                       bd:7 sd:12 rim:2 cp hh:2 oh cr rd:2 ht:4 mt:4 lt:4 sh:2 cb tb perc:8
RolandS50 = S50                                     bd:4 sd:3 cp oh cr:2 rd ht mt lt:2 sh:4 cb tb:2 perc:14 misc:6
RolandSH09 = SH09                                   bd:43
RolandSystem100 = System100                         bd:15 sd:21 hh:2 oh:3 perc:19 misc:2
RolandTR505 = TR505                                 bd sd rim cp hh oh cr rd ht mt lt cb:2 perc:3
RolandTR606 = TR606                                 bd sd hh oh cr ht lt
RolandTR626 = TR626                                 bd:2 sd:3 rim cp hh oh cr:2 rd:2 ht:2 mt:2 lt:2 sh cb tb perc:8
RolandTR707 = TR707                                 bd:2 sd:2 rim cp hh oh cr ht mt lt cb tb
RolandTR727 = TR727                                 sh:2 perc:10
RolandTR808 = TR808                                 bd:25 sd:25 rim cp:5 hh oh:5 cr:25 ht:5 mt:5 lt:5 sh:2 cb:2 perc:16
RolandTR909 = TR909                                 bd:4 sd:16 rim:3 cp:5 hh:4 oh:5 cr:5 rd:5 ht:9 mt:9 lt:9
SakataDPM48 = DPM48                                 bd:3 sd:2 rim cp hh:2 oh cr rd ht mt lt:2 sh:2 perc:2
SequentialCircuitsDrumtracks = CircuitsDrumtracks   bd sd rim cp hh oh cr rd ht sh cb tb
SequentialCircuitsTom = CircuitsTom                 bd sd cp hh oh cr ht:2
SergeModular                                        bd perc:5 misc
SimmonsSDS400 = SDS400                              sd:3 ht:3 mt:8 lt:6
SimmonsSDS5 = SDS5                                  bd:12 sd:21 rim:7 hh:5 oh:2 ht:3 mt:6 lt:8
SoundmastersR88 = R88                               bd sd:2 hh oh cr
UnivoxMicroRhythmer12 = MicroRhythmer12             bd sd hh oh
ViscoSpaceDrum = SpaceDrum                          bd:11 sd:3 rim hh:6 oh:3 ht:7 mt:2 lt:2 cb perc:2 misc:2
XdrumLM8953 = LM8953                                bd:3 sd:5 rim:2 hh:2 oh cr rd ht:2 mt:2 lt:2 tb
YamahaRM50 = RM50                                   bd:103 sd:108 cp:2 hh:18 oh:12 cr:22 rd:13 ht:25 mt:34 lt:49 sh:6 cb:6 tb:3 perc:56 misc:28
YamahaRX21 = RX21                                   bd sd cp hh oh cr ht mt lt
YamahaRX5 = RX5                                     bd:2 sd:3 rim hh oh lt sh cb tb fx
YamahaRY30 = RY30                                   bd:13 sd:21 rim:2 cp hh:4 oh:4 cr:2 rd:3 ht:3 mt:2 lt:3 sh:2 cb:2 tb perc:13 misc:8
YamahaTG33 = TG33                                   bd:4 sd:5 rim cp oh cr:3 rd:2 ht:2 mt:2 lt:2 sh cb:3 tb perc:12 misc:10 fx
```

`OberheimDMX_` (an empty piece name, three timbales) is a quirk of the map. `EmuModular`,
`LinnDrum`, `MFB512`, `MPC1000` and `SergeModular` have no alias.

```strudel each
s("bd*2 sd, hh*4")                                 // uzu-drumkit
s("bd sd:2, hh*4, ~ cp").bank("RolandTR909")       // machine via bank
s("bd sd, hh*4").bank("<linn tr707>")              // aliases; the bank can be a pattern
s("LinnDrum_bd LinnDrum_sd:1")                     // the full key
```

**VCSL, list banks** (unpitched: `n` picks the file; count in brackets):

```
ballwhistle(2) bassdrum1(8) bassdrum2(30) bongo(28) conga(34) darbuka(20) framedrum(18) snare_modern(72)
snare_hi(8) snare_low(20) snare_rim(4) timpani(30) timpani_roll(10) timpani2(204) tom_mallet(8)
tom_stick(8) tom_rim(6) tom2_mallet(8) tom2_stick(8) tom2_rim(6) trainwhistle(6) siren(5) didgeridoo(12)
agogo(5) anvil(9) brakedrum(17) cabasa(6) cajon(18) clap(10) clash(10) clash2(5) clave(6) cowbell(13)
fingercymbal(1) flexatone(8) gong(7) gong2(6) guiro(5) handbells(3) hihat(15) marktrees(6) oceandrum(3)
ratchet(8) shaker_large(6) shaker_small(16) slapstick(5) sleighbells(6) slitdrum(6) sus_cymbal(25)
sus_cymbal2(23) tambourine(7) tambourine2(7) triangles(37) vibraslap(4) woodblock(10)
```

**VCSL, note-keyed banks** (pitched: always give `note`; the range is the lowest and highest recorded key):

```
recorder_alto_stacc f#3-e5, recorder_alto_vib f3-e5, recorder_alto_sus f3-e5, recorder_bass_stacc f2-f4,
recorder_bass_vib f2-e4, recorder_bass_sus f#2-e4, recorder_soprano_stacc c4-a#5,
recorder_soprano_sus c4-c6, recorder_tenor_stacc c3-b4, recorder_tenor_vib c3-b4,
recorder_tenor_sus c3-c5, ocarina_small_stacc a4-c6, ocarina_small a#4-b5, ocarina a3-c#5,
ocarina_vib a3-c5, pipeorgan_loud_pedal c1-f#3, pipeorgan_loud c1-c6, pipeorgan_quiet_pedal c1-f#3,
pipeorgan_quiet c1-c6, organ_4inch c1-e5, organ_8inch c1-e5, organ_full c1-e5, harmonica c3-c6,
harmonica_soft c3-c6, harmonica_vib c3-c6, super64 c2-c6, super64_acc c2-c6, super64_vib c2-c6,
saxello a#2-e5, saxello_stacc a#2-d5, saxello_vib a#2-d#5, sax g#1-e5, sax_stacc g#1-e5, sax_vib a#1-d5,
harp e1-f7, folkharp c1-g#5, strumstick d2-a4, dantranh b1-b4, dantranh_tremolo b1-b4,
dantranh_vibrato b1-b4, kawai c0-c7, steinway a#0-g#7, psaltery_pluck a#3-f#5, psaltery_spiccato a#3-f#5,
psaltery_bow a#3-f#5, clavisynth c0-c6, fmpiano c0-c7, piano1 c0-c7, wineglass d#4-d5,
wineglass_slow d#4-d5, balafon_hard c#3-f5, balafon_soft c#3-f5, balafon c#3-f5, belltree c5-a#5,
glockenspiel g4-c7, handchimes c3-c6, kalimba b2-b4, kalimba2 g1-c#6, kalimba3 a#1-a4, kalimba4 a#1-c#5,
kalimba5 f2-f4, marimba f1-c6, tubularbells c3-e4, tubularbells2 c4-f5, vibraphone f2-e5,
vibraphone_soft f2-e5, vibraphone_bowed a2-e5, xylophone_hard_pp g3-c7, xylophone_hard_ff g3-c7,
xylophone_medium_ff g3-c7, xylophone_medium_pp g3-c7, xylophone_soft_pp g3-c7, xylophone_soft_ff g3-c7
```

What the indices of the stage-relevant list banks are. This is read from the file names in the map
(dynamic layers `v1`..`v9` or `pp`..`fff`; `NS` and `SN` taken as snares off and on), not from listening:

| Bank | `n` → content |
|---|---|
| `timpani` | 5 drums, 6 hits each: drum 1 is `n` 0..5, drum 2 is 6..11, drum 3 is 12..17, drum 4 is 18..23, drum 5 is 24..29. Within a drum: soft, soft, medium, medium, loud, loud |
| `timpani_roll` | recorded rolls: drum 1 is 0 (soft) and 1 (loud), drum 2 is 2 and 3, drum 3 is 4 and 5, drum 4 is 6 and 7, drum 5 is 8 and 9 |
| `timpani2` | 34 drum tunings, 6 hits each (`n` = tuning * 6 + 0..5; soft, soft, medium, medium, loud, loud). Hits only |
| `bassdrum1` | concert bass drum hits: 0,1 soft; 2,3 medium; 4,5 loud; 6,7 loudest |
| `bassdrum2` | 0 crescendo (medium length), 1 crescendo (short), 2 hit f, 3 hit ff, 4,5 hit mf, 6,7 hit mp, 8,9 hit pp, 10..17 fast rolls (f, mf, mp, pp; each followed by its release tail), 18..25 rolls (ff, mf, mp, pp; each followed by its release tail), 26..29 rubs |
| `snare_modern` | three drums. Drum 1: 0..7 hits snares off, 8..17 hits snares on (soft to loud), 18..21 rolls snares off, 22..24 **rolls snares on**, 25,26 stick click, 27,28 taps. Drum 2: 29..34 hits snares off, 35..42 hits snares on, 43,44 cross-stick, 45,46 rolls snares off, 47,48 **rolls snares on**, 49,50 stick, 51,52 taps. Drum 3: 53..58 hits snares on, 59,60 cross-stick, 61..64 rimshots, 65..67 **rolls snares on**, 68,69 stick, 70,71 taps |
| `snare_hi` | rope snare, high: 0..7 hits, soft to loud in pairs |
| `snare_low` | rope snare, low: 0..5 snares off, 6..11 snares on, 12..19 a third snare setting (`tsn` in the file names); soft to loud in pairs |
| `snare_rim` | 0,1 side-stick; 2,3 stick click |
| `tom_mallet`, `tom_stick` | high tom: 0..5 hits soft to loud, 6,7 rolls. `tom2_...` is the low tom, same layout. `tom_rim`, `tom2_rim`: rim hits |
| `sus_cymbal` | 0..3 bowed, **4..7 crescendo swells of 1.5 s, 2 s, 4 s and 7.5 s**, 8..10 bell hits (fff, mf, pp), 11 hit f, 12 hit fff, 13 hit mp, 14 hit pp, 15..17 stick hits (f, mp, pp), 18..23 rolls (f, ff, mp; each followed by its release tail), 24 scrape |
| `sus_cymbal2` | 0..2 bowed, **3..5 crescendo swells of 2.5 s, 4 s and 7 s**, 6,7 bell hits, 8 hit f, 9 hit fff, 10 hit mf, 11 hit mp, 12 hit pp, 13..15 stick hits, 16..21 rolls (f, fff, pp; each followed by its release tail), 22 scrape |
| `clash` | hand cymbals: 0,1 ff; 2,3 mf; 4,5 mp; 6,7 pp; 8,9 short (choked) |
| `clash2` | hand cymbals: 0 f; 1,2 fff; 3,4 mp |
| `gong` | 0 f, 1 mp (second gong); 2 f, 3 fff, 4 mf, 5 p; 6 scrape |
| `gong2` | 0 full hit, 1 full hit (loudest), 2..4 light hits, 5 scrape |
| `triangles` | three triangles (0..10, 11..23, 24..36): hits, muted hits (`M`, `FM` in the file names), and a roll at 8, 23 and 36 |
| `tambourine`, `tambourine2` | 0,1 hits; 2..4 rolls; 5,6 shakes |
| `hihat` | 0,1 foot close; 2..9 closed hits soft to loud; 10,11 loose; 12 open-to-closed; 13,14 open |
| `cowbell` | 0..2 hits; 3,4 muted; 5,6 normal; 7,8 double; 9,10 muted; 11,12 normal (second bell from 7) |
| `clap` | 0..5 group claps; 6..9 solo claps soft to loud |
| `slapstick` | 0,1 quiet; 2..4 full |
| `ratchet` | 0,1 crank; 2 fast; 3 slow; 4..7 second ratchet (crank, crank, fast, slow) |
| `marktrees` | chime glissandi: 0 ascending, 1 descending, 2 fast ascending, 3 random, 4 slow ascending, 5 slow descending |
| `woodblock` | 0..9 clicks at mixed dynamics (3,4 f; 5 ff; 7..9 pp) |
| `siren` | 0..4 siren whistles |
| `flexatone`, `vibraslap`, `anvil`, `brakedrum`, `sleighbells` | hits and shakes; see the file names in the map |

Saxes in VCSL are note-keyed: `sax` (sustained), `sax_stacc` (short), `sax_vib` (vibrato), and
`saxello`, `saxello_stacc`, `saxello_vib` (a soprano-range sax).

**How `n` and `note` select** (repeating the table at the top, with the arithmetic):

- List bank: file = `round(n) mod count`. Playback rate = `|speed| * 2^((note - 36) / 12)`, with
  `note` as a MIDI number; no `note` means rate 1. So `note("c2")` is the original pitch.
- Note-keyed bank: the recorded key nearest the requested note is chosen, then repitched by the
  difference. `n` picks among the files of that key (most keys have one).

```strudel each
s("timpani:16")                                   // drum 3, loud
s("timpani").n("<4 10 16 22>")                    // loud hit on drums 1..4
note("c2 d2 f2").s("timpani:4")                   // one drum, repitched: c2 is the recorded pitch
s("timpani_roll:5")                               // drum 3 roll, loud
s("bassdrum2:0")                                  // recorded crescendo
s("snare_modern:23")                              // drum 1 roll, snares on
s("sus_cymbal:6")                                 // 4-second swell
s("clash:0")                                      // hand-cymbal crash, ff
s("gong:3")                                       // gong, fff
note("c3 eb3 g3").s("sax")                        // pitched bank: note chooses and tunes the sample
note("c4 e4 g4").s("vibraphone, glockenspiel")    // stack two pitched banks
```

**Dirt-Samples subset** (list banks, count in brackets): `casio`(3), `crow`(4), `insect`(3),
`wind`(10), `jazz`(8), `metal`(10), `east`(9), `space`(18), `numbers`(9), `num`(21).

| Bank | `n` → content |
|---|---|
| `jazz` | a small acoustic kit: 0 bass drum, 1 cowbell, 2 effect, 3 closed hat, 4 open hat, 5 and 6 percussion, 7 snare |
| `east` | 0 wood block, 1 ohkawa (muted), 2 ohkawa (open), 3 and 4 shime-daiko (high), 5 shime-daiko (muted), 6, 7, 8 taiko |
| `metal` | 0..9: ten metallic hits |
| `numbers`, `num` | spoken numbers: `numbers` 0..8, `num` 0..20 |

**Piano.** `piano` is a note-keyed grand (29 recorded keys, a0 to c8). `note("c3 e3").s("piano")`.
The `.piano()` method seen in REPL examples is defined by the website, not by the packages.

**Mridangam.** Thirteen list banks named `mridangam_<stroke>`: `gumki`(14) `ka`(12) `nam`(8) `ta`(9)
`ki`(7) `dhin`(8) `na`(12) `chaapu`(13) `dhum`(7) `ardha`(20) `thom`(7) `dhi`(7) `tha`(7).
`s("tha dhi thom nam").bank("mridangam")`.

**Wavetables.** A sample bank whose name starts with `wt_` is not played as a sample: it becomes a
wavetable oscillator, pitched by `note` like a synth. Loaded: `wt_digital`(5 tables) and its single
tables `wt_digital_bad_day`, `wt_digital_basique`, `wt_digital_crickets`, `wt_digital_curses`,
`wt_digital_echoes`; and `wt_vgame`(11). `n` picks the table, `wt` (0..1) the position in it, `warp`
and `warpmode` reshape the wave; each has an envelope and an LFO (`wtenv`, `wtattack`, `wtrate`,
`warpenv`, ...). `note("c2 g2").s("wt_digital").n(1).wt(0.5)`.

**Docs differ:** the synths page says more than 1000 wavetables are available by default. The
REPL's sample setup loads only the seven `wt_*` names above.

### `samples()`

Registers more sample banks. It is asynchronous; the REPL awaits a bare call for you.

```js
samples({
  kick: 'kick.wav',                              // one file
  snare: ['snare1.wav', 'snare2.wav'],           // a list bank: n picks
  horn: { c3: 'horn_c3.wav', g3: 'horn_g3.wav' }, // a note-keyed bank: note picks and tunes
  _base: 'https://example.org/samples/',         // prefix for every path
})
samples({ kick: 'kick.wav' }, 'https://example.org/samples/')   // base URL as the second argument
samples('https://example.org/samples/strudel.json')             // a JSON file of the same shape
samples('github:user/repo')        // strudel.json at the root of that repo; 'github:user/repo/branch' for a branch
```

- Paths are joined to the base by plain concatenation, so the base ends in `/`.
- Other pseudo-URLs the loader knows: `bubo:<name>`, `shabda:<words>`, `local:` (a server on
  `localhost:5432`). All of them fetch over the network.
- `aliasBank('RolandTR909', 'tr909')` adds a bank alias; `soundAlias('gm_trumpet', 'tpt')` aliases one sound.
- A bank name starting with `wt_` registers a wavetable.

## 9. Audio controls

Every control the engine reads. A control is set by a method (`.lpf(800)`) or made as a pattern by
the function of the same name (`lpf(800)`). Controls the registry knows but the engine does not
read (SuperDirt-only ones such as `accelerate`, `squiz`, `leslie`, `amp`, `lock`) have no effect
here and are left out. Times are seconds unless a row says cycles.

### Level and position

| Control (aliases) | Range | Default | What it does |
|---|---|---|---|
| `gain` | 0 and up, linear | 0.8 | voice level before the filters and effects |
| `velocity` (`vel`) | 0..1 | 1 | multiplied into `gain`; that is its only use |
| `postgain` | 0 and up, linear | 1 | level after all per-voice effects, before the sends |
| `pan` | 0 left .. 1 right | not applied (centre) | stereo position |
| `orbit` (`o`) | any number | 1 | which output group the voice joins; see Orbits |
| `dry` | 0 and up | not applied (1) | level of the direct signal into the orbit output; `dry(0)` leaves only delay and reverb |
| `channels` (`ch`) | output channel numbers from 1 | `[1, 2]` | which hardware outputs the orbit feeds (set when the orbit is first used) |

Gain staging, as a product: `source level * envelope * gain * velocity * (effects) * postgain`.

- Source level is fixed by the kind of sound: **0.3** for `triangle square sawtooth sine`, the noise
  sources and every soundfont; `0.3 / sqrt(unison)` for `supersaw`; about 0.3 peak for `pulse`;
  **1.0** for samples and `sbd`. A full-scale sample is about three times an oscillator at the same `gain`.
- Voices add. A four-note chord is four voices at that level. There is no master limiter:
  the sum can pass full scale, and what happens then is up to the renderer.
- **Docs differ:** the docs call `gain` exponential. The engine applies it as a plain linear
  factor unless `setGainCurve(fn)` has installed a curve.

### Amplitude envelope

| Control (aliases) | Unit | What it does |
|---|---|---|
| `attack` (`att`) | s | time from silence to peak |
| `decay` (`dec`) | s | time from peak to the sustain level |
| `sustain` (`sus`) | 0..1 | level held until the hap ends |
| `release` (`rel`) | s | fade after the hap ends |
| `adsr("a:d:s:r")`, `ad("a:d")`, `ar("a:r")`, `ds("d:s")` | | set several at once; `ad` and `ar` default the second value to the first, `ds` defaults sustain to 0 |

Defaults depend on the sound **and on whether you set any of the four**:

| Situation | attack | decay | sustain | release |
|---|---|---|---|---|
| synth (oscillators, `supersaw`, `pulse`, noise), none set | 0.001 | 0.05 | 0.6 | 0.01 |
| sample, soundfont, wavetable, none set | 0.001 | 0.001 | 1 | 0.01 |
| any sound, at least one set | given, else 0.001 | given, else 0.001 | given; else 1 if `decay` is not set; else 0.001 | given, else 0.01 |

So on a synth `.release(0.3)` alone also moves sustain from 0.6 to 1, and `.decay(0.2)` alone makes
a pluck (sustain 0.001). Segments are linear. If attack is longer than the note, the ramp stops
where the note ends and the release starts from there.

Samples have one more rule: a sample with none of `clip`, `loop`, `release` set ignores the hap's
length and plays to the end of the file. Setting any of the three makes it hold for the hap's
length and then release.

### Pitch

| Control (aliases) | Unit | Default | What it does |
|---|---|---|---|
| `note` | name or MIDI number | synth 36, soundfont `c3` | pitch |
| `freq` | Hz | none | pitch; wins over `note` |
| `octave` (`oct`) | octaves | 0 | synths only: frequency times 2^n |
| `detune` (`det`) | | 0.18 | `supersaw` and wavetables: spread between voices |
| `penv` | semitones | 1 once the envelope is active | size of the pitch envelope; negative flips it |
| `pattack` (`patt`), `pdecay` (`pdec`), `prelease` (`prel`) | s | see below | pitch envelope times |
| `psustain` (`psus`) | 0..1 | see below | pitch envelope sustain point |
| `panchor` | 0..1 | `psustain` | where the played note sits in the envelope's range |
| `pcurve` | 0 or 1 | 0 | 0 linear, 1 exponential |
| `vib` (`vibrato`, `v`) | Hz | off | vibrato rate; must be above 0 to switch vibrato on |
| `vibmod` (`vmod`) | semitones | 0.5 | vibrato depth |

Pitch envelope, exactly: it is active when any of `penv pattack pdecay psustain prelease` is set,
on synths, samples and soundfonts. It moves the pitch offset through
start `lo` → (attack) `hi` → (decay) sustain point → hold → (release, after the hap ends) `lo`, with
`lo = -penv * panchor` and `hi = penv * (1 - panchor)` semitones around the note. Time defaults:
with none of the four times set, attack 0.2, decay 0.001, sustain 1, release 0.001; with any set,
the "at least one set" row of the table above (attack 0.001, sustain 1 unless `pdecay` is set).

| You write | `lo`..`hi` | What you get |
|---|---|---|
| `.penv(7)` | -7..0 | starts 7 semitones low, reaches the note after 0.2 s |
| `.penv(7).pattack(0.06)` | -7..0 | the same in 60 ms: a rip into the note |
| `.penv(-12)` | +12..0 | starts an octave high, falls to the note in 0.2 s |
| `.penv(12).pdecay(0.1)` | 0..+12 | jumps up an octave at once, decays to the note in 0.1 s: a drum-like blip |
| `.penv(12).pattack(0).prelease(0.3).release(0.3)` | -12..0 | on pitch for the whole note, then falls an octave during the release: a fall |
| `.penv(-5).pattack(0).prelease(0.2).release(0.2)` | +5..0 | on pitch, then rises during the release: a doit |
| `.penv(-12).pattack(0.4).panchor(0)` | 0..-12 | starts on the note and slides down an octave over 0.4 s, then stays there |

The release part is only heard for as long as the amplitude `release` lasts, so set both.
Vibrato starts with the note, at full depth; there is no delayed vibrato.

### Filters

A filter stage exists only when its frequency is set. `.lpenv(4)` without `.lpf(...)` has no effect.
Order: low-pass, then high-pass, then band-pass.

| Control (aliases) | Range | Default | What it does |
|---|---|---|---|
| `lpf` (`cutoff`, `ctf`, `lp`) | Hz | off | low-pass cutoff |
| `lpq` (`resonance`) | 0..50 | 1 | low-pass resonance |
| `hpf` (`hcutoff`, `hp`) | Hz | off | high-pass cutoff |
| `hpq` (`hresonance`) | 0..50 | 1 | high-pass resonance |
| `bpf` (`bandf`, `bp`) | Hz | off | band-pass centre |
| `bpq` (`bandq`) | | 1 | band-pass Q |
| `ftype` | `0`/`'12db'`, `1`/`'ladder'`, `2`/`'24db'` | `'12db'` | filter model for all three; `ladder` is the aggressive one |
| `drive` | 0 and up | 0.69 | input drive of the `ladder` model |
| `lpenv` (`lpe`), `hpenv` (`hpe`), `bpenv` (`bpe`) | **octaves**, may be negative | 1 once the envelope is active | how far the envelope moves the cutoff |
| `lpattack` (`lpa`), `lpdecay` (`lpd`), `lprelease` (`lpr`) | s | 0.005, 0.14, 0.1 | filter envelope times (and `hp...`, `bp...`) |
| `lpsustain` (`lps`) | 0..1 | 0 | filter envelope sustain (and `hps`, `bps`) |
| `fanchor` | 0..1 | 0 | where the set cutoff sits in the sweep: 0 = bottom, 0.5 = middle, 1 = top |
| `lprate`, `lpsync` | Hz, or per cycle | once per cycle when the LFO is on | built-in cutoff LFO rate (and `hp...`, `bp...`). The LFO switches on when any of its controls is set |
| `lpdepth`, `lpdepthfrequency` (`lpdepthfreq`) | fraction of the cutoff, or Hz | 1 | LFO depth |
| `lpshape`, `lpskew`, `lpdc` | | `tri`, 0.5, -0.5 | LFO shape (`tri sine ramp saw square` or 0..4), skew, offset |
| `vowel` | `a e i o u ae aa oe ue y uh un en an on` | off | formant filter |
| `djf` | 0..1 | off | one filter on the whole **orbit**: below 0.5 low-pass, above 0.5 high-pass |

Filter envelope, exactly: active when `lpenv` or any of the four `lp` times is set. With
`fanchor` 0 the cutoff starts at `lpf`, rises to `lpf * 2^lpenv` over `lpattack`, falls to the
sustain point over `lpdecay`, and returns to `lpf` over `lprelease` after the hap ends; the result
is clamped to 0..20000 Hz and the curve is exponential. Defaults with none of the times set are
the ones in the table (a 5 ms rise and a 140 ms fall to the base cutoff: a pluck). With any time
set, the "at least one set" rule applies: sustain becomes 1 unless `lpdecay` is set.

For brass the useful shape is a slow-ish rise that stays open:
`.lpf(500).lpenv(3).lpattack(0.08).lpdecay(0.3).lpsustain(0.6)`.

### Synthesis

| Control (aliases) | Range | Default | What it does |
|---|---|---|---|
| `fm` (`fmi`) | 0 and up | off | FM index: brightness. `fm("index:harmonicity")` |
| `fmh` | ratio | 1 | modulator frequency / carrier frequency; whole numbers are harmonic |
| `fmwave` | `sine triangle square sawtooth`, or a noise name | `sine` | modulator waveform |
| `fmattack` (`fmatt`), `fmdecay` (`fmdec`), `fmsustain` (`fmsus`), `fmrelease` (`fmrel`) | s, 0..1 | no envelope | envelope on the FM amount; active when any is set |
| `fmenv` | `'exp'` or `'lin'` | `'exp'` | shape of that envelope |
| `fm2`..`fm8`, `fmh2`..`fmh8`, `fmwave2`.. and so on | | off | more operators in a chain: operator 2 modulates operator 1, 3 modulates 2 |
| `fm13`, `fm21`, ... (`fm<i><j>`) | | off | route operator i into operator j |
| `unison` | 1..100 | 5 | `supersaw` voices |
| `spread` | 0..1 | 0.6 | `supersaw` stereo spread |
| `pw`, `pwrate`, `pwsweep` | 0..1, Hz, depth | 0.5, off, off | `pulse` width and its LFO |
| `noise` | 0..1 | 0 | pink noise mixed into a basic oscillator |
| `n` / `partials([..])`, `phases([..])` | | | harmonics of a basic oscillator: a count, or a list of levels and phases |
| `density` | | 0.02 | `crackle` density |

FM works on the basic oscillators, `supersaw` and `pulse`; not on samples or soundfonts.

### Per-voice effects

In signal order.

| Control (aliases) | Range | Default | What it does |
|---|---|---|---|
| `stretch` | pitch factor | off | phase-vocoder pitch shift without changing length |
| `transient("attack:sustain")` | -1..1 each | off | transient shaper |
| `coarse` | integer from 1 | off | sample-rate reduction: keep every nth sample |
| `crush` | 1..16 bits | off | bit-depth reduction |
| `shape("amount:postgain")` | 0..1 (below 1) | off | waveshaper; deprecated, can jump in level |
| `distort("amount:postgain:type")` (`dist`) | 0 and up; useful 0..10 | off; postgain 1; type `scurve` | waveshaping distortion |
| `distorttype` (`disttype`) | `scurve soft hard cubic diode asym fold sinefold chebyshev` | `scurve` | also as methods: `.soft(2)`, `.hard(2)`, `.fold(2)` ... |
| `tremolo` (`trem`), `tremolosync` (`tremsync`) | Hz, or per cycle | off | amplitude modulation rate |
| `tremolodepth` (`tremdepth`) | 0..1 and up | 1 | depth |
| `tremoloshape` (`tremshape`), `tremoloskew` (`tremskew`), `tremolophase` (`tremphase`) | `tri sine ramp saw square`; 0..1; cycles | `tri`; 1, or 0.5 once a shape is set; 0 | waveform, bend, phase |
| `compressor("threshold:ratio:knee:attack:release")` | dB, ratio, dB, s, s | off; -3, 10, 10, 0.005, 0.05 | a compressor on this one voice (not a bus compressor) |
| `pan` | 0..1 | | see above |
| `phaser` (`ph`, `phaserrate`) | Hz | off | phaser rate |
| `phaserdepth` (`phd`), `phasercenter` (`phc`), `phasersweep` (`phs`) | 0..1, Hz, Hz | 0.75, 1000, 2000 | phaser depth, centre, sweep |
| `postgain` | | 1 | see above |

`.FX(fx1, fx2, ...)` builds an explicit chain of extra effect stages, each argument a control
pattern (`distort(1)`, `lpf(800)`, `delay(0.5)`, `room(0.3)`); the chain runs before the voice's
own controls, and `FXrelease` (`fxr`) lets its tails ring after the note. `.lfo({...})`,
`.env({...})` and `.bmod({...})` attach a free LFO, envelope or bus signal to the control set just
before them (`.gain(0.3).env({a: 1, s: 1, depth: 2})` swells the gain from 0.3 to 0.9 over a
second). They are newer than the rest; read their source before relying on them
([§13](#13-where-the-truth-lives)).

### Orbit effects: delay, reverb, ducking

An **orbit** is an output group with exactly **one delay and one reverb**, shared by every voice
sent to it. A voice chooses how much of itself to send (`delay`, `room`); the delay's time and
feedback and the reverb's size and tone belong to the orbit. The last voice to set them wins, for
everyone on that orbit, and changing reverb settings rebuilds the reverb. Give each part that
needs its own space its own `orbit(n)`.

| Control (aliases) | Range | Default | What it does |
|---|---|---|---|
| `delay` | 0..1 | 0 | send level to the orbit's delay |
| `delaytime` (`delayt`, `dt`) | s | from `delaysync` | delay time |
| `delaysync` | cycles | 3/16 | delay time in cycles, used when `delaytime` is not set |
| `delayfeedback` (`delayfb`, `dfb`) | 0..0.98 | 0.5 | feedback; clamped at 0.98; must be above 0 for the delay to run |
| `room` | 0..1 | 0 | send level to the orbit's reverb |
| `roomsize` (`size`, `sz`, `rsize`) | s, roughly 0..10 | 2 | decay time of the generated reverb |
| `roomfade` (`rfade`) | s | 0.1 | fade-in of the reverb tail |
| `roomlp` (`rlp`) | Hz | 15000 | low-pass at the start of the tail |
| `roomdim` (`rdim`) | Hz | 1000 | low-pass at the end of the tail (darker tail = lower) |
| `ir` (`iresponse`), `i` | sample name, index | none | use a sample as the impulse response instead of the generated one |
| `irspeed`, `irbegin` | rate, 0..1 | | playback rate and start point of that impulse |
| `duckorbit` (`duck`) | orbit number, or `"2:3"` | off | each onset of this voice dips the level of the named orbit(s) |
| `duckdepth` | 0..1 | 1 | how far it dips: the orbit falls to `1 - sqrt(depth)` of its level, never below 0.01 |
| `duckonset` (`duckons`) | s | 0 | time to reach the dip |
| `duckattack` (`duckatt`) | s | 0.1 | time to come back |
| `bus`, `busgain` (`bgain`) | bus number, level | none, 1 | send the voice to an audio bus; `s("bus").n(1)` plays that bus as a source |

- The generated reverb lasts 1.5 times `roomsize`.
- **Docs differ:** the docs mark `dry` as SuperDirt-only; the engine reads it. The docs for
  `delaytime` and `delayspeed` are swapped; the engine reads `delaytime` and ignores `delayspeed`.
- Ducking a nonexistent orbit logs `duck target orbit N does not exist`: the target orbit must
  have played something first.

### Samples only

| Control (aliases) | Range | Default | What it does |
|---|---|---|---|
| `n` | integer | 0 | file in the bank |
| `begin`, `end` | 0..1 | 0, 1 | part of the file to play |
| `speed` | any; negative is backwards | 1 | playback rate (pitch and length together); 0 skips the hap |
| `unit` | `'c'` | rate | with `'c'`, `speed` is multiplied by the file's length in seconds, so `speed(cps)` makes the file last one cycle. No other unit is implemented |
| `clip` (`legato`) | factor | off | sample stops when the hap (times the factor) ends |
| `loop` | 0 or 1 | off | loop the file for the length of the hap |
| `loopBegin` (`loopb`), `loopEnd` (`loope`) | 0..1 | 0, 1 | loop region |
| `cut` | group number | off | a new sample in the same cut group stops the previous one (10 ms fade) |
| `nudge` | s | 0 | start later by that much |

`clip` and `duration` are read for every kind of sound, because they change the hap's length
before the engine sees it. `cps` as a control changes the tempo only in the live scheduler.

```strudel each
note("c3 e3 g3").s("sawtooth").lpf(600).lpenv(3).lpattack(0.05).lpsustain(0.5).gain(0.5)
note("c3").s("sawtooth").fm(2).fmh(1).fmdecay(0.3).fmsustain(0.2)
note("c3 e3").s("gm_trombone").n(2).attack(0.03).release(0.15).room(0.3).roomsize(2).orbit(2)
s("bd*4").duckorbit(2).duckdepth(0.6).duckattack(0.2)
note("c3").s("sawtooth").delay(0.4).delaytime(0.25).delayfeedback(0.4)
s("oh hh oh hh").cut(1)
note("c3").s("sawtooth").distort("1.5:0.6:soft").compressor("-12:4:6:0.005:0.1")
note("c3").s("sawtooth").gain(0.3).env({a: 1, s: 1, depth: 2})
note("c3 g3").s("sawtooth").FX(distort(1), lpf(1200)).room(0.2)
```

## 10. Stage-band idioms

Each block was evaluated and queried by the checker, and not listened to: treat levels and times
as starting points and confirm them from a render. Times in seconds assume 0.5 cps (one
cycle = 2 s, 4 beats per cycle = 120 bpm) unless the block sets a tempo. The blocks use `stack` and
`const`, not `$:` labels, so they also run where the REPL's layer syntax does not exist.

**Marcato brass section stab.** Fast attack, a fixed short length, a little release so the cut is
not a click. `duration` (in cycles) gives every hit the same length whatever step it sits on;
`clip` would make the syncopated hit half as long as the others. Here 0.12 cycle = 0.24 s.
Trumpets on top, trombones an octave lower, the section sample for body.

```strudel
const hits = "x ~ ~ [~ x] ~ ~ x ~"
const brass = chord("<Bb7 Eb7 Bb7 F7>").anchor("d5").voicing().struct(hits)
stack(
  brass.s("gm_trumpet").n(0).gain(0.9),
  brass.sub(note(12)).s("gm_trombone").n(2).gain(0.8),
  brass.s("gm_brass_section").n(3).gain(0.6)
).duration(0.12).attack(0.005).release(0.08).room(0.25).roomsize(1.5).orbit(2)
```

**Sustained brass pad with a swell.** The swell is the amplitude `attack`, in seconds; the filter
opens with it. A two-cycle chord is 4 s, so a 1.6 s attack is a clear crescendo.

```strudel
chord("<F^7 Bb^7>/2").anchor("c5").voicing()
  .s("gm_french_horn").n(1)
  .attack(1.6).release(0.5)
  .lpf(500).lpenv(2.5).lpattack(1.6)
  .gain(0.9).room(0.4).roomsize(3).orbit(2)
```

**Trumpet lead doubled an octave down.** `superimpose` keeps the lead and adds the copy.

```strudel
n("0 2 4 [5 4] 2@2 ~ 0").scale("Bb4:major")
  .s("gm_trumpet").clip(0.9).release(0.08)
  .superimpose(x => x.transpose(-12).s("gm_trombone").n(2).gain(0.75))
```

**Fall and rip.** Pitch envelope, as in the table in §9. The fall needs amplitude `release` as
long as `prelease`, or it is cut before you hear it.

```strudel each
note("bb4@3 ~").s("gm_trumpet").penv(12).pattack(0).prelease(0.35).release(0.35)   // fall: an octave down over 0.35 s after the note
note("~ bb4@3").s("gm_trumpet").penv(5).pattack(0.07)                              // rip: from a fourth below, 70 ms
note("bb4@3 ~").s("gm_trumpet").penv(-4).pattack(0).prelease(0.2).release(0.2)     // doit: rises as it releases
note("d5@3 ~").s("gm_trumpet").penv(1).pattack(0.12).vib(5.5).vibmod(0.2)          // a small scoop, then vibrato
```

**Sforzando, then crescendo.** One envelope cannot fall and rise again, so stack two copies of
the note: an accent that drops to a quarter, and a slow fade-in. With the gains below the summed
level is 0.8 at the hit, about 0.25 at 0.25 s, and 0.8 again at 3.2 s (the chord lasts 4 s).

```strudel
const held = chord("<Bb7>/2").anchor("d5").voicing().s("gm_brass_section").n(3)
stack(
  held.attack(0.005).decay(0.25).sustain(0.25).gain(0.8),
  held.attack(3.2).gain(0.6)
).release(0.3)
```

**Synthesized brass.** Sawtooth, with the filter opening after the attack and staying open, and
vibrato. Slight attack on the amplitude so the filter sweep is heard as the "bwah".

```strudel
note("<[bb3,d4,f4] [eb3,g3,bb3]>").s("sawtooth")
  .attack(0.04).decay(0.2).sustain(0.8).release(0.15)
  .lpf(500).lpq(2).lpenv(3).lpattack(0.06).lpdecay(0.3).lpsustain(0.6)
  .vib(5).vibmod(0.12)
  .gain(0.5)
```

The same on `supersaw` for a section sound, and an FM version (carrier and modulator at the same
frequency, with the FM amount following an envelope, is the classic FM brass):

```strudel each
note("<[bb3,d4,f4] [eb3,g3,bb3]>").s("supersaw").unison(3).detune(0.08).attack(0.04).release(0.15).lpf(600).lpenv(2.5).lpattack(0.06).lpsustain(0.7).gain(0.6)
note("<bb3 d4 f4 d4>").s("sine").fm(3).fmh(1).fmattack(0.06).fmdecay(0.25).fmsustain(0.6).attack(0.03).decay(0.1).sustain(0.8).release(0.12).vib(5).vibmod(0.1).gain(0.6)
```

**Timpani hit and roll.** VCSL `timpani` has five drums (see the index table in §8); `note` retunes
one drum from its recorded pitch at `c2`. A roll is either the recorded roll or re-struck hits.

```strudel each
s("timpani:16 ~ ~ timpani:4").gain(0.9)                           // hits: drum 3 loud, drum 1 loud
note("c2 ~ a1 ~").s("timpani:16")                                 // one drum, second hit 3 semitones lower
note("c2 ~ g2 ~").s("gm_timpani").n(2).gain(1.2)                  // the soundfont, by pitch
s("timpani_roll:5").clip(1).attack(0.8).release(0.3)              // recorded roll, faded in, cut at the hap's end
n("[14 15]*8").s("timpani").gain(saw.range(0.25, 1))              // 16 strokes per cycle, alternating takes, crescendo
```

The strokes pattern starts with `n(...)`, not `s("timpani")`: the rhythm comes from the first
pattern (§1), and `s("timpani").n("[14 15]*8")` would be one hit per cycle.

Roll into a hit: a cycle of crescendo strokes, then the accent on the next downbeat.

```strudel
cat(
  n("[14 15]*8").s("timpani").gain(saw.range(0.2, 0.9)),
  s("timpani:16 ~ ~ ~").gain(1)
)
```

**Snare roll with a crescendo.** Strokes at 32 per cycle (16 per second at 0.5 cps), alternating
two takes so it does not machine-gun, gain ramping over two cycles, then a rimshot.

```strudel
cat(
  n("[10 11]*16").s("snare_modern").gain(saw.range(0.15, 0.6)),
  n("[10 11]*16").s("snare_modern").gain(saw.range(0.6, 1)),
  s("snare_modern:63 ~ ~ ~")
).speed(rand.range(0.98, 1.02))
```

The recorded roll works too; its `attack` is the crescendo. It cannot last longer than the
recording: `s("snare_modern:23").attack(1.8).clip(1).release(0.05)`.

**Suspended cymbal swell into a crash.** The swell recordings name their own lengths (1.5 s, 2 s,
4 s, 7.5 s for `sus_cymbal` 4..7), so start the swell that many seconds before the crash. At
0.5 cps the 4 s swell is exactly two cycles:

```strudel
s("<sus_cymbal:6 ~ clash:0 ~>").gain("<0.8 0.8 1 1>")
```

At another tempo, shift it: a swell of L seconds must start `L * cps` cycles before the crash.

```strudel
const cps = 132/4/60                 // 0.55
setcpm(132/4)
stack(
  s("sus_cymbal:5").struct("<~ ~ x ~>").early(2 * cps),   // the 2 s swell starts at cycle 0.9
  s("<~ ~ clash:0 ~>")                                    // the crash is on cycle 2
)
```

**Swung big-band groove with walking bass.** One cycle is one bar. The ride plays the swing
pattern as written-out triplets; eighth-note lines get the same feel from `swingBy(1/3, 4)`, which
moves every off-beat eighth to the last triplet of its beat.

```strudel
setcpm(132/4)
const ride = s("sus_cymbal:16 [sus_cymbal:16 ~ sus_cymbal:17] sus_cymbal:16 [sus_cymbal:16 ~ sus_cymbal:17]").gain(0.45)
const hat = s("~ hihat:0 ~ hihat:1").gain(0.6)
const kick = s("jazz:0*4").gain(0.3)
const bass = note("<[bb1 d2 f2 g2] [eb2 g2 bb2 a2] [bb1 d2 eb2 e2] [f2 a2 bb2 d2]>")
  .s("gm_acoustic_bass").n(1).clip(0.95).release(0.05).gain(1.1)
const comp = chord("<Bb7 Eb7 Bb7 F7>").dict('lefthand').voicing()
  .struct("~ [~ ~ x] ~ ~").s("gm_epiano1").clip(0.5).gain(0.5)
const line = n("0 2 4 5 7 5 4 2").scale("Bb4:mixolydian").swingBy(1/3, 4)
  .s("gm_tenor_sax").n(3).clip(0.9).gain(0.7).mask("<0 0 1 1>")
stack(ride, hat, kick, bass, comp, line)
```

**Tension ostinato.** A low repeated figure with a semitone rub, an accent pattern, a filter that
opens over eight cycles, and a soft concert bass drum under it. `slow(8)` on a signal is the
eight-cycle arc.

```strudel
const arc = saw.slow(8)
stack(
  note("d2 d2 eb2 d2 d2 d2 f2 eb2").s("gm_string_ensemble_1").n(2)
    .clip(0.6).release(0.05)
    .gain("1 0.6 0.8 0.6 1 0.6 0.8 0.7").mul(gain(arc.range(0.5, 1)))
    .lpf(arc.range(400, 3000)),
  s("bassdrum1:2 ~ ~ ~ bassdrum1:0 ~ ~ ~").gain(arc.range(0.4, 0.9)),
  note("d1").s("gm_contrabass").n(2).attack(0.5).release(0.5).gain(0.7),
  s("<~ ~ ~ ~ ~ ~ sus_cymbal2:4 ~>").gain(0.6)             // the 4 s swell fills cycles 6 and 7
)
```

**One-shot phrases.** A pattern repeats forever; "once" is something you add.

```strudel each
note("c4 e4 g4 c5").s("gm_trumpet").slow(2).filterWhen(t => t < 2)   // a 2-cycle phrase, played once
arrange([2, note("c4 e4 g4 c5").s("gm_trumpet").slow(2)], [6, silence])   // once, then 6 silent cycles, then again
note("<[c4 e4] [g4 c5] ~ ~>").s("gm_trumpet")                        // a 4-cycle loop with the phrase in the first two
```

- Length of a phrase written in N cycles: `N / cps` seconds. `filterWhen` tests each hap's start
  time in cycles.
- An offline render plays whatever cycles the renderer asks for; a phrase is "once" when the
  render window is the phrase. Time before cycle 0 is not rendered, so a pickup goes in cycle 0
  with rests before it and the downbeat lands on cycle 1.
- **Tails.** Sound continues after the last onset: a synth or soundfont note until its hap ends
  plus `release`; a sample until the file ends (unless `clip`, `release` or `loop` is set); the
  reverb for about `1.5 * roomsize` seconds after the last sound; the delay for
  `delaytime * log(0.001) / log(delayfeedback)` seconds to fall 60 dB (10 repeats at feedback 0.5,
  31 at 0.8). Add that much silence, in cycles (`seconds * cps`), to the render window, or the
  tail is cut off.

## 11. This game's band

Which instruments were measured for party-buzzer, what each is good and bad at, and how a part or
a cue becomes a chart. Every figure is a measurement of a render (`npm run bench -- look`), not of
listening. What plays is in `client/band/*.strudel` and `client/band/charts.ts`: read those for
the notes, slot lengths and gains, which the numbers in the examples here only illustrate.

Any sound Strudel loads by default may be used, whatever licence its source states. Choose on the
measurements. `tools/band/instruments.json` records what each source states (FluidR3_GM: MIT;
GeneralUserGS: its own licence, use without restriction; VCSL: CC0; JCLive, Chaos, Aspirin,
Dirt-Samples and tidal-drum-machines: none stated), and `npm run band` writes the credits for
every source a committed WAV uses. §8 says which font each `n` is.

### Instruments in use

"Reaches" is how long a note takes from where the chart writes it to its level, read on renders
with no `attack` in the chart. `look` prints the bench's reading of it (within 6 dB of the
level, the `on-beat` rule's) for each note of a phrase and each slot of a voice.

| Sound, `n` (font) | Plays | Reaches, and its catch |
|---|---|---|
| `gm_trumpet` 0 (FluidR3) | The lead and the top of every held chord and stab | 4 to 12 ms. Its harmonics outweigh its fundamental. |
| `gm_trumpet` 2 (Aspirin) | A second blend on the pickups | 16 to 22 ms; it swells at E5, so a note doubled by it reads late though it starts on time. |
| `gm_trumpet` 3 (Chaos) | A third blend on one pickup | 12 to 20 ms. |
| `gm_muted_trumpet` 3 (FluidR3) | The written clash of the poker bust and of the phone's wrong answer | 8 to 20 ms; its fundamental is strongest, so it reads at any height. |
| `gm_trombone` 3 (GeneralUser) | An octave under the pickups; chord tones under the trumpets; half of the wrong answer's section | 14 to 26 ms. |
| `gm_trombone` 4 (GeneralUser) | The wrong answer, a section of four with `gm_trombone` 3, each player through `distort("2:.25:asym")` | 20 to 27 ms at F3 to A3 clean; distorted, every note is at its level within 10 ms. `distort` comes after the note's own envelope, so it squeezes a release: the note stays loud, then drops. A held note is therefore two copies, one released in 0.3 s and a quieter one in 0.7 s. |
| `gm_trombone` 2 (FluidR3) | The low notes of the poker bust | 32 to 58 ms: too slow for a tongued note. |
| `gm_french_horn` 2 (GeneralUser) | The middle of a held chord or a stab | 14 to 34 ms. |
| `gm_french_horn` 1 (FluidR3) | One stab tone | 46 ms at C4, 72 at A3. |
| `gm_tuba` 0 (FluidR3) | The floor of a chord | 42 to 60 ms at C2 and F2, 14 to 22 at C3 and G3. Nearly a sine, so it cannot carry a note a small speaker must play. |
| `gm_timpani` 2 (FluidR3) | Under a fanfare or an all-in | Pitched by `note`; rings about 3 s unless cut. Its A2 drum has twin partials and reads 20 cents sharp. |
| `gm_glockenspiel` 0 (JCLive) | The long right-answer bell | Within 2 cents. Sounds an octave above the written note. Its recordings loop: a note holds at -17 dB until its step ends, then stops, so the chart writes the ring (below). |
| `gm_marimba` 0 (JCLive) | Time up: two low bars, C4 then A3 | On the written beat, at written pitch. Dull and short, 20 dB down in 300 ms, where a bell rings on. |
| VCSL `vibraphone` | The struck bells (the phone's buzz-in, the poker level); the bloom under the long bell | Within 4 cents, and low notes speak in up to 15 ms. One recording per key, key names F2 to E5, and it sounds an octave above its key name: `note("c4")` sounds C5. |
| VCSL `snare_modern`, `sus_cymbal` | The poker drumroll, the fanfare's cymbal | `snare_modern` strokes at gain 1 peak near -25 dBFS on 10 and 11, -18 on 12 and 13, -11 on 14 and 15, -4.9 on 16; 23 is a 9.3 s roll. `sus_cymbal:4` peaks 1.1 s into an 11 s file; `begin(.02)` skips its first 0.22 s. |

### Tried and left out

- **A band under the beds.** Both beds were played by a band (saxes, a muted-trumpet hook, a
  finger bass and a sampled kit in the groove; trombone, brass section, timpani and a snare roll
  under the countdown) and the owner chose the synthesizer. The groove's melody wants the flute-like
  sine mallet with no vibrato, its hats the staccato shaker-like noise, its kick the bassy sine drop.
  The countdown is a pondering, cerebral tension: minimal synth, the on-tempo noise tic, no drums;
  a band there is too grandiose. Measured on the way: `gm_alto_sax` 2 speaks in about 50 ms and
  wants a 2.2 kHz lowpass; `gm_trombone` 4 (GeneralUser, 0571) reaches its level in 27, 24 and
  20 ms at F3, G3 and A3, the quickest low brass measured; `gm_brass_section` 3 takes 54, 45 and
  26 ms there, too slow for a stab; `gm_electric_bass_finger` 1 loses 0.2 dB on a TV.
- **Instruments for short chimes.** The join, the buzzers opening and the sketch and poker
  signals were tried on the vibraphone; the owner kept the synthesized tones, whose click at the
  front and buttery body a struck bar lacks. Not every sound needs an instrument.
- **Low brass on the beat.** Time to reach level at F3, G3 and A3, in ms: `gm_trombone` 1 30, 24,
  37; 3 41, 36, 20; 0 70, 62, 58; 2 63, 56, 49; `gm_baritone_sax` 22, 17, 16 (it speaks unevenly
  between F3 and A3); `gm_tuba` 35, 30, 31 (99% of A3 under 250 Hz); `gm_trumpet` 0 38, 33, 29.
- **Muted trumpets**, G4 to C6: GeneralUser reaches in 30 to 106 ms and sounds A2 when asked for
  A3; JCLive in 85 ms and is 88% air at C6. Chaos (12 to 18 ms) is close to FluidR3.
- **Trumpets.** `gm_trumpet` 1 (JCLive) reaches in 120 ms.
- **For held chords.** `gm_tenor_sax` puts 39 to 54% of its energy in the presence band; on a low
  G3 it raised a cue's peak to -1.6 dBTP. `gm_trombone` cannot reach chord tones above Bb4. The
  organs (`gm_drawbar_organ`, `gm_rock_organ`, `gm_percussive_organ`) are uneven from pitch to
  pitch.
- **For bass.** `gm_acoustic_bass`, either font, loses 5 to 6 dB on a TV at F2.
  `gm_electric_bass_finger` 3 is 23% sub and loses 5 dB. `gm_electric_bass_pick` and
  `gm_fretless_bass` measured no better than the finger bass in use.
- **Timpani.** `gm_timpani` 3 is looped and drones. `gm_timpani` 1 and 5 sound 19 to 33 cents
  sharp. VCSL `timpani` is real drums at F#2 (33 cents flat), B2, D3 and up: measure a drum's
  pitch before using it.
- **Kit.** The uzu `bd` kicks are 23 to 76% sub and lose 2 to 7.5 dB on a TV; `jazz:0` keeps
  its weight above the sub band. VCSL `hihat` 4 to 9 are ghost, plain and accent strokes, two takes
  each; `snare_modern` 43 and 44 are two side-stick takes. `jazz:3` is one hi-hat sample.
  `snare_rim` is thin.
- **Bells and mallets.** `gm_celesta` 0, `gm_vibraphone` 3 and `gm_music_box` loop: a note holds
  a flat level. A shoot-out note of 2 s hides that, so measure a mallet on a note longer than its
  ring. `gm_tubular_bells` 2 is 22 cents sharp; VCSL `tubularbells2` has overtones 30 cents off;
  VCSL `marimba` and `glockenspiel` are very quiet and their keys
  measure as wrong notes; the FluidR3 glockenspiel is 10 cents flat and rings 6 s. VCSL
  `handchimes` also sounds an octave above its key names. For the long bell, the glockenspiel
  doubled by the vibraphone centres near 1.1 kHz, where the glockenspiel alone centres at 2.5.
- **Two fonts in unison** beat a little, as two players do, and add level. Three a few cents
  apart beat slowly enough to read as a level cliff in the tail; two beat evenly.

### Before the first render

- **A sample the chart ends is gone.** After `clip` or a short `release` the file is silent, and
  no envelope in the recipe or the bed brings it back. A note that must ring into the next needs
  its ring rendered in the chart, and a slot or a tail long enough to hold it. Compare a part's
  longest note (`--notes`) with how long its slots sound (`len` in `look`).
- **A sampled note keeps its own shape.** The layer that plays a band file is a flat gate:
  `level: 1`, a `sustain` as long as the audio, a `release`, no `decay`. An envelope in the recipe
  reshapes the recording, and its `attack` adds to the instrument's own and makes the note late.
  Pick an instrument that speaks at the pace the part needs.
- **Soundfont levels.** A note peaks near -12 dBFS at `gain(1)`; a gain a little over 2 fills a
  slot. Fonts stacked on one note add: lower the gain. VCSL recordings peak between -16 and
  -43 dBFS, so their gains run from 3 to 20: set each from the slot's `peak` in `look`. A render
  above -1 dBFS true peak is refused.
- **Level again after any change of articulation, voice or filter.** A held sample reads about
  3.5 dB louder than the same sample under a decay. A shorter stab needs more gain for the same
  level and so raises the peak. A 600 Hz lowpass takes 9 dB more from sampled brass than from a
  sawtooth, and opening a lowpass at a fixed level raises loudness as heard (600 to 1200 Hz cost
  2.9 phon).
- **Envelopes here are linear.** One `release` to zero spends its last 20 dB in its last tenth,
  whatever its length, so a held note ends in a cut (the bench's `snap`), and a longer `release`
  only moves the cut later. A note that dies away ends on three copies of itself with longer and
  longer releases, their velocities summing to 1 so the level before the release stays: the
  first a little shorter than the one release it replaces, the last 1.5 to 2 times it, at
  velocities near .45, .4 and .15. Their sum falls about evenly in dB. Two copies still leave a
  step. The copies are one recording, so they add without beating.

```strudel
setcpm(60/1)

const dies = x => stack(x.release(.22).velocity(.45), x.release(.35).velocity(.4), x.release(.5).velocity(.15))
dies(note("~@11 g5@36 ~@53").s("vibraphone")).gain(.55)
```
- **Read a struck note's pitch with `--partials`.** `look --slots` with no slot list guesses the
  pitch from the fundamental and names wrong notes on bars and bells. Two notes a semitone apart
  read as one partial 20 to 25 cents sharp.

### The groove is a tune

The groove is `client/band/groove.strudel`: one cycle a bar, 16 bars, a named layer per sound
and band size. A layer named after its sound plays at every size that sound plays; one whose name
ends in sizes (`melody_drums`, `beat_head_full`) plays only at those; one ending in `_beat`
holds the steps that repeat every bar. `client/band/groove.ts` (`LOOPS`) lists each layer's
sizes, how many bars it takes to repeat, its pan (a number: rendered mono and panned by the game;
`stereo`: rendered with its pans) and its room amount. Layers are dry: write no `room` or `delay`
unless the sound is meant to have its own on top of the piece's room.

Each sound is declared once, ahead of the layers:
`const beat_head = sound((x) => x.s("cajon").release(.05), { slots, transpose, even, level, volume })`.
A layer's score is written in the sound's slots (`n("0 1")` for hits, heard MIDI pitches for pitched
sounds) and ends in `.apply(beat_head)`. `sound` maps each slot through `slots` (a hit's `n` and any
other per-slot controls), adds `transpose` to a pitch, multiplies `postgain` by the slot's `even`,
the `level` and the `volume` in dB, then runs the voice. `postgain` is the last level before the
orbit's sends, so these scale the sound and its echo and reverb alike. Each layer has its own
`orbit`, so a voice's `room` and `delay` belong to that sound. One cycle is one bar:
`.delaysync(1/4)` repeats on each beat. The tone shaper's keep writes these declarations.

`client/band/shared.strudel` is put ahead of every chart, since Strudel code has no imports: a
`const` there is in scope in every tune (`msAt(bpm)` gives the tune its `ms`). Its `tuneRoom` is
the piece's room in `room`'s own terms (`roomsize`, `roomfade`, `roomlp`, `roomdim`) and an
`amount` for every send; `npm run band` renders it through Strudel's reverb to `room.wav`, which
the game plays a layer into at the layer's amount when `ROOM` in `groove.ts` is `tune`. A chart's
render is stale only when a definition it names changes, so editing the room re-renders the
impulse alone. The groove page turns the room by ear and keeps it.
Lengths are `.duration(ms(n))`, never `clip` (below 1, `clip` shortens a synth twice); the swing
is `.swingBy(.2, 8)`, and a recorded hit the game starts early keeps `.early(ms(n))` after it.

`npm run band -- groove` renders each layer alone to a loop; `npm run groove -- check --set <tone
set>` compares the tune's notes with the sequencer it was written from at every size, then each
sound's tone with the game's.

### A tension part becomes a voice

The tension plays a voice by slot: one pitch a cycle, each from the start of its cycle and silent
before the cycle ends. `node tools/qa/sound.ts bed:<bed>@<intensity> --notes` prints each part's
pitches and its longest note. The slot list is those pitches, in `client/band/charts.ts`; the
cycle is the longest note plus the ring it needs, and `slotMs` there says the same number.

A band note is the chart's slot played whole: the bed's layer opens the slot for its length
(`attack` 2, `sustain` `slotMs - 30`, `release` 20). How long the note holds and how it ends are
the chart's `clip` and `release`.

```strudel
setcpm(60/2.85)

note("<57 60 64 65 67 69 71 72 74 76>").s("gm_alto_sax").n(2).clip(.874).release(.32).lpf(2200).gain(2.2)
```

**Two instruments in one sprite, by register.** Patterns in `<>` step with the pitches; `!`
repeats a value for that many slots; `s("name:n")` names the font with the sound.

```strudel
setcpm(60/.35)

note("<53 55 57 65 67 69 72 74 76 79 81>")
  .s("<gm_trombone:4!3 gm_trumpet:0!8>")
  .clip(.4).release(.11).gain(2.2)
```

**A kit is named slots, with second takes.** No pitch: the entry in `charts.ts` names its slots
and the bed asks by name. A second take of a stroke is another named slot (`hat`, `hat-2`), and
the bed alternates them by beat so one recording is not heard replayed. Each slot gets its own
gain, hold and release.

```strudel
setcpm(60/.3)

s("<jazz:0 hihat:4 hihat:5 hihat:6 hihat:7 snare_modern:43 snare_modern:44>")
  .gain("<.7 17 21 6 8.4 10 10>")
  .clip("<.78 .63!4 .67!2>").release("<.03 .08!4 .06!2>")
```

**A continuous sound from one long recording.** Consecutive slots play consecutive pieces of the
same file: `begin` steps by the slot's share of the file (250 ms of the 9348 ms roll), and each
piece fades in and out over 30 ms, so neighbours overlap on the same audio and sum back to the
recording. The roll's loud first 500 ms is skipped.

```strudel
setcpm(60/.32)

s("snare_modern:23")
  .begin("<.0642 .0909 .1177 .1444 .1712 .1979 .2246 .2514>")
  .attack(.03).clip(.78125).release(.03).gain(6)
```

**A slow-speaking instrument lands late.** A bed note starts on its step, so a voice is late by
its reach; pick one that reaches its level inside the `on-beat` rule (30 ms passes).

A layer's `attack + sustain + release` stays under the voice's `slotMs` (a test holds every tension note to it),
and a long release stacks voices: the tension is held to the voice cap in `tools/loudness.test.ts`, and
`node tools/qa/sound.ts bed:tension` names what sounds at the worst moment. A long release on a held
chord smears it into the next. The tension is levelled by how loud each part is heard:
`node tools/qa/sound.ts bed:tension@<intensity> --parts` gives each part's phon.

### A cue becomes a phrase

`node tools/qa/sound.ts <cue> --notes` prints the recipe as notes and, under it, a skeleton that
keeps its timing: one cycle is the cue, and each `@` weight is a gap. Only the weights' ratios
count, so a weight may be the gap in milliseconds: in a 2.8 s cycle, `note("~@874 g5@1156 ~@770")`
plays G5 from 874 ms for 1156 ms. Each player gets its own line, so the players of a chord can
start a few milliseconds apart. Every sub, thud, slam and noise body of the recipe stays
synthesized beside the file layer; only the ticks that stood for the notes' attack go.

**Pickups, a held chord and a stab.** A held chord is `decay(.35).sustain(.75).release(.35)` with
the hold as the note's weight; a stab is `release(.1)` on a note of about 170 ms. Repeated
pickups must differ in their waveform, not only their level: a velocity crescendo leaves them
correlated at 1.0, which the bench's `repeat` reads as one recording struck again. Two fonts on
one line with opposite `velocity` patterns blend differently on each note, and a third font on
one note changes it again.

```strudel
setcpm(60/2.8)

const pickup = note("g4@130 g4@130 g4@130 c5@260 e5@220 ~@1930").clip("0.6@390 0.75@2410")
const held = x => x.decay(.35).sustain(.75).release(.35)
stack(
  pickup.s("gm_trumpet").n(0).velocity("0.8@130 0.5@130 0.6@130 0.95@260 1@2150").release(.05).gain(.8),
  pickup.s("gm_trumpet").n(2).velocity("0.2@130 0.9@130 0.25@130 0.3@260 1@2150").release(.05).gain(.7),
  note("~@260 g4@130 ~@2410").clip(.6).s("gm_trumpet").n(3).release(.05).gain(.75),
  held(note("~@870 c6@1160 ~@770").s("gm_trumpet").n(0)).gain(1.3),
  held(note("~@882 c5@1148 ~@770").s("gm_french_horn").n(2)).gain(.6),
  held(note("~@870 c2@1160 ~@770").s("gm_tuba").n(0)).gain(.5)
)
```

**A bell that rings.** The glockenspiel's recordings loop, so the ring is written: three copies of
the note with different decays, summed, and `sustain(0)`. The vibraphone under it blooms on a
short note with a long release.

```strudel
setcpm(60/2.6)

const rung = x => stack(x.decay(.25).velocity(.3), x.decay(.7).velocity(.4), x.decay(1.5).velocity(.3)).sustain(0)
stack(
  rung(note("~@11 c5@249").s("gm_glockenspiel").n(0)).gain(1.3),
  note("~@11 c5@249").s("vibraphone").duration(.2).release(.6).gain(.35)
)
```

**A repeated note with one recording per key.** Ask a neighbouring key and correct the pitch with
`speed`, which multiplies the repitch on a note-keyed bank: `c5` at `speed(1.4983)`, seven
semitones up, sounds G5 from the C5 recording, beside a G5 from its own. The borrowed note reads
about 5 dB quieter: level it on its own.

```strudel
setcpm(60/1.1)

stack(
  note("c5@11 ~@99").s("vibraphone").speed(1.4983).clip(2.3).release(.1).gain(.85),
  note("~@11 g5@53 ~@46").s("vibraphone").release(.25).gain(.5)
)
```

**A roll of real strokes.** Alternate takes and give `n` and `gain` the same weights as the
rhythm; `n("…").struct(…)` reads `n` at each stroke's time, and with unequal strokes the values
do not line up. A stronger stroke number is a louder recording, so a crescendo climbs the stroke
numbers as well as the gain.

```strudel
setcpm(60/1.8)

n("12@84 13@82 12@80 13@78 14@69 15@67 14@65 15@63 16@1312").s("snare_modern")
  .gain("1@84 1.02@82 1.15@80 1.16@78 0.68@69 0.93@67 0.77@65 1.05@63 1@1312")
```

One chart can serve several cues: a recipe may name another cue's WAV, and a cue played at
another rate (second place) is the same file. A band file may be any length.

**The chart declares each sound once**, as the groove does, and plays it from `$:` lines: the
examples above are written as one `stack` to show the technique, and a chart in `client/band`
writes them as `const trumpets = sound((x) => x.s("gm_trumpet"), { level: 1, volume: 0 })` and
`$: held(note("~@870 c6@1160 ~@770").n(0)).gain(1.3).pan(.36).apply(trumpets)`. The voice holds
the instrument and its tone; a line holds the notes, timing, dynamics and pan, and every line ends
in `.apply(<sound>)` of a declared sound, or the tone shaper refuses the chart. Several players
of one sound on different recordings keep their `n` in the line; a sound with one recording puts
it in the voice. The voice runs after the line, so a control in the voice overrides the same
control in every line: a voice leaves out what the lines set (`gain`, `velocity`, `pan`, an `n`
that differs between players), and a line leaves out what the tone may change (a `distort` that is
the sound's character goes in the voice).
`sound` takes note names (`note("c5")`) and MIDI numbers alike. The tone shaper's keep rewrites
only the declarations; a render of a chart rewritten this way must stay byte-identical
(`npm run band -- --check`).

## 12. Gotchas

Pitch and sound selection

- **`n` is not pitch.** It is a scale degree only when `.scale()` follows. On a sample bank it is
  the file index, on a soundfont the variant, on a basic oscillator the number of harmonics, on
  `supersaw` the detune. `n("0 2 4").s("sawtooth")` plays one pitch three times with three timbres.
- A note name without an octave is octave 3. `transpose` by a whole octave on such a name has no
  effect; write the octave.
- Note-keyed sample banks (`sax`, `piano`, `vibraphone`, ...) need `note`. Without it they are
  repitched as if you asked for `c2`.
- On list banks `note` repitches from `c2`, not `c3`: `s("timpani").note("c3")` is an octave up.
- A soundfont note outside the font's zones throws; an unknown `s` throws; an unknown chord symbol
  or scale name only logs and drops the haps, so a typo there is silent.
- Three soundfont indices are broken by typos, and some instruments lack the font you expect (§8).

Note lengths

- **Synth and soundfont notes last exactly as long as their hap**, then release in 0.01 s. A
  melody in equal steps is back-to-back notes with tiny gaps; `clip(0.5)` makes it staccato,
  `clip(1.1)` or a longer `release` makes it legato.
- **Samples ignore the hap's length** and ring to the end of the file, unless `clip`, `release` or
  `loop` is set. Long samples on a fast grid (cymbals, timpani, rolls) pile up; cap them with
  `clip(1)`, or with `cut(1)` so each new one stops the last. Setting `release` on a sample to
  smooth its end also shortens it to the hap.
- **`fast`, `*`, `ply`, `segment`, `struct` and `euclid` set the note length** along with the
  rhythm, because length is the step. `note("c e").fast(2)` halves every note. `euclid(3,8)` gives
  three notes one-eighth long; use `euclidLegato` or `clip` for held ones.
- Setting any one of `attack decay sustain release` changes the defaults of the others (§9): on a
  synth, `.release(0.3)` alone raises the sustain level from 0.6 to 1.
- The engine keeps 128 voices. Beyond that the oldest are faded out over 0.25 s. Dense rolls of
  long samples reach it.

Rests, structure, combining

- `~` in the first pattern is a rest. `~` in a **later control's** pattern removes those steps too:
  `note("c e g").s("sawtooth ~ square")` plays two notes.
- `_` and `@` lengthen a step; a rest does not shorten the note before it.
- In mini-notation `-` is a rest, so `"0 - 3"` is three steps; a negative number is written `-3`
  with no space.
- Layering with `s("a, b")` duplicates every hap, one per sound. Controls after it apply to both
  (including `n`), and the level doubles. It needs double quotes; `s('a, b')` is one unknown sound.
- `note("c e").add(7)` is a no-op with a logged warning (§1). Arithmetic goes inside the control
  (`note("c e".add(7))`) or between controls (`.add(note(7))`).
- `echo` overwrites `gain`. `off`, `superimpose` and `layer` do not.
- A comma inside any control's pattern stacks, and stacks multiply: `.gain("0.7,0.7,1")` on a
  three-note chord is nine voices, not three.
- `n("0 1 2").struct("x x@3 x")` reads `n` at each stroke's time, not one value a stroke. Give
  the values the rhythm's own weights instead (`n("0@1 1@3 2@1")`).
- `every(n, f)` applies on cycles 0, n, 2n; `lastOf` on n-1, 2n-1. `within(a, b, f)` includes haps
  that start exactly at `b`.

Effects

- **Reverb and delay settings are per orbit, not per voice.** Two parts on the default orbit with
  different `roomsize` or `delaytime` fight, and the reverb is rebuilt each time the value
  changes. Put them on different orbits. The send levels (`room`, `delay`) are per voice.
- `room("0.6:4")` does not set the size; use `.roomsize(4)`.
- Filter envelope controls have no effect without `lpf` (or `hpf`, `bpf`), and `vibmod` has none
  without `vib` above 0. Ducking needs the target orbit to exist.
- **Controls are read once per note.** `.lpf(sine.range(200, 2000))` gives each note one fixed
  cutoff, the signal's value at its onset. Movement inside a note comes only from envelopes
  (amplitude, filter, pitch, FM), the built-in LFOs (`lprate`, `tremolo`, `phaser`, `vib`,
  `pwrate`) and the modulators (`lfo`, `env`). To sweep a control over a held sound, re-trigger
  it (`.segment(16)`) or use an envelope.
- There is no limiter. Levels add; plan the sum.

REPL-only, or not in a render

- `$:` and `name:` layers, `.p()`, `setcpm`, `setcps`, `hush`, `all`, `each` and the muting
  prefixes exist only where the REPL evaluator ran. Elsewhere use `stack(...)` and let the renderer
  set the tempo. The `.cps()` control changes tempo only in the live scheduler.
- `samples('github:...')`, `samples('shabda:...')` and any URL map fetch over the network at
  evaluation time. Soundfonts and samples are also fetched on first use.
- Visual methods (`pianoroll`, `punchcard`, `scope`, `tscope`, `fscope`, `spectrum`, `spiral`,
  `pitchwheel`, `color`, `hsl`) exist but draw to a browser canvas, which a render does not have. The inline forms (`._scope()`, `._pianoroll()`), `slider()`, `.piano()`, and the MIDI,
  OSC, Csound and Hydra outputs are added by the REPL site and are not in the packages.
- `mousex`, `mousey`, `whenKey`, `keyDown` need a browser with a user.
- `loopAt`, `fit` and `splice` read the tempo at query time; they are right only when the pattern
  is queried with the tempo it will be played at.
- Pattern randomness is repeatable; the noise sources and the generated reverb are not (§6).
- `whenmod` (from Tidal) does not exist in Strudel. Use `.when("<1 0 0 0>", f)` or
  `.every(4, f)`.

## 13. Where the truth lives

Paths are inside the Strudel repository (`https://codeberg.org/uzu/strudel`). The docs describe
the development branch, which can be ahead of the published packages; the source files below also
ship inside each published package, and those copies are the ones to trust.

| Topic | Docs page (`website/src/pages/`) | Source |
|---|---|---|
| 1. Model: patterns, haps, cycles | `understand/cycles.mdx`, `technical-manual/patterns.mdx`, `technical-manual/internals.mdx`, `technical-manual/alignment.mdx` | `packages/core/pattern.mjs` (class `Pattern`, `queryArc`, the operators near `_composeOp`), `packages/core/hap.mjs`, `packages/core/timespan.mjs` |
| 1. Tempo, layers, what the REPL adds | `learn/code.mdx`, `technical-manual/repl.mdx` | `packages/core/repl.mjs`, `packages/core/cyclist.mjs`, `packages/core/evaluate.mjs` |
| 1. What the transpiler rewrites | `technical-manual/repl.mdx` | `packages/transpiler/transpiler.mjs` |
| 1. Hap to sound | `technical-manual/sounds.mdx` | `packages/webaudio/webaudio.mjs` (`webaudioOutput`, `renderPatternAudio`), `packages/superdough/superdough.mjs` (the `superdough` function) |
| 2. Mini-notation | `learn/mini-notation.mdx` | `packages/mini/krill.pegjs` (grammar), `packages/mini/mini.mjs` (what each node becomes) |
| 2. Colon lists | each control's entry | `packages/core/controls.mjs`: a control registered with an array of names takes a list |
| 3. Building patterns | `learn/factories.mdx`, `learn/stepwise.mdx` | `packages/core/pattern.mjs` (`stack`, `slowcat`, `fastcat`, `arrange`, `stepcat`, `polymeter`), `packages/core/signal.mjs` (`run`) |
| 4. Time and structure | `learn/time-modifiers.mdx`, `recipes/rhythms.mdx`, `recipes/microrhythms.mdx` | `packages/core/pattern.mjs`, `packages/core/euclid.mjs` |
| 4. Sample tools | `learn/samples.mdx` | `packages/core/pattern.mjs` (`chop`, `striate`, `slice`, `splice`, `loopAt`, `fit`), `packages/core/controls.mjs` (`scrub`) |
| 5. Conditions, layering | `learn/conditional-modifiers.mdx`, `learn/accumulation.mdx`, `learn/random-modifiers.mdx`, `functions/value-modifiers.mdx` | `packages/core/pattern.mjs`, `packages/core/pick.mjs`, `packages/core/signal.mjs` |
| 6. Signals, randomness | `learn/signals.mdx`, `learn/random-modifiers.mdx` | `packages/core/signal.mjs` |
| 7. Notes, scales, chords | `learn/tonal.mdx`, `understand/pitch.mdx`, `understand/voicings.mdx`, `recipes/arpeggios.mdx` | `packages/tonal/tonal.mjs` (`scale`, `transpose`, `scaleTranspose`), `packages/tonal/voicings.mjs` (`voicing`, dictionaries), `packages/tonal/tonleiter.mjs` (`renderVoicing`), `packages/tonal/ireal.mjs` (chord symbols), `packages/core/util.mjs` (`noteToMidi`), `packages/core/pattern.mjs` (`arp`) |
| 8. Synth sounds | `learn/synths.mdx` | `packages/superdough/synth.mjs` (`registerSynthSounds`), `packages/superdough/noise.mjs`, `packages/superdough/zzfx.mjs`, `packages/superdough/wavetable.mjs`, `packages/superdough/worklets.mjs` |
| 8. Soundfonts | `learn/sounds.astro` | `packages/soundfonts/gm.mjs` (names and variant lists), `packages/soundfonts/fontloader.mjs` (how a note is played) |
| 8. Samples, `n` and `note`, `samples()` | `learn/samples.mdx` | `packages/superdough/sampler.mjs`, `packages/superdough/util.mjs` (`getCommonSampleInfo`) |
| 8. Which sample maps load | `learn/samples.mdx` | `website/src/repl/prebake.mjs` (not part of any package); the maps themselves are the JSON files it names |
| 9. Control names, aliases, docs | `learn/effects.mdx`, `learn/synths.mdx`, `learn/lfo.mdx` | `packages/core/controls.mjs` |
| 9. What each control does, defaults | `learn/effects.mdx` | `packages/superdough/superdough.mjs` (defaults in `defaultDefaultValues`, the chain), `packages/superdough/helpers.mjs` (`getADSRValues`, `getParamADSR`, `getPitchEnvelope`, `createFilter`, `applyFM`, `getCompressor`), `packages/superdough/superdoughoutput.mjs` (orbits, delay, reverb, ducking), `packages/superdough/reverb.mjs`, `packages/superdough/reverbGen.mjs`, `packages/superdough/feedbackdelay.mjs`, `packages/superdough/vowel.mjs`, `packages/superdough/modulators.mjs` and `packages/superdough/superdoughdata.mjs` (`lfo`, `env`, `bmod`) |
| 12. Docs' own warnings | `learn/effects.mdx` (signal chain, orbits, continuous changes), `learn/faq.mdx`, `learn/strudel-vs-tidal.mdx` | |

To settle whether a name exists in the published packages, look for it in the package's own copy
of the file above, not in the website docs.
