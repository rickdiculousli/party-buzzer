# Party Buzzer Design System

Three surfaces, one identity. This document is the source of truth for how they
look and what they say. Tokens live in `client/tokens.css`; components live in
`client/style.css`. If this document and those files disagree, one of them is a
bug — fix it, don't work around it.

Section 1 holds the philosophy: what the design is for, what light and colour
mean, and how a frame is read. Every later section applies it and points back
to it. A principle that is true of more than one component belongs in section
1 and nowhere else.

---

## 1. The idea

**A television studio floor that is also a timing instrument.**

Everything on screen is either *drama* or *measurement*, and the two never share
a colour:

| | Drama | Measurement |
|---|---|---|
| What it is | Who is up, what is live, who won | Milliseconds, scales, ticks |
| Colour | Warm — tungsten, tally red, brass | Cold — cyan |
| Typeface | Big Shoulders, condensed and huge | Plex Mono, tabular |
| Where it belongs | Board hero, buzzer, host actions | Timeline, deltas, readouts |

The rule is absolute: **cyan never indicates state, and warm colours never carry
a measurement.** A player who learns "cyan means a number" on the board reads the
host panel correctly the first time they see it.

**The floor is lit, and light is the board's state language.** The board has a
lighting rig behind its wall: a key pool, a floor glow and two beams from
fixtures in the top corners. What the room is doing is told first by the light
(a tally wash while the buzzers are open, beams on a name in that player's
colour, gold for points, the beams cut away for a miss) and second by the
words. The rig is drama, so it is warm, with one exception: the beams on a
leader are tinted with that player's identity colour, because they say whose
moment it is. The one cold thing on a lit wall is still a measurement.

### Every act runs in four beats

An act is anything the night stops for: a question, a duel, an item, a whole
minigame block. Whatever the game, the board tells it in the same order.

1. **Bill.** What this is, what it is worth and who may act, up before the act
   starts.
2. **Play.** The act itself: one subject, and the light says the state.
3. **Call.** The outcome lands on names at hero scale, under the light, in the
   game's own terms.
4. **Standings.** What moved, shown on the rows.

An act that drops a beat is a defect: the room is owed the stake before it
plays and the result before the next thing starts. A block's bill is its title
card and its standings are the scores beat; the match between them bills,
plays and calls in its own world.

A plus sign is a gain at the moment it lands: the award on a question's call,
the points on a right guess, a hit on a target. A total never wears one. A
match's ending call states the match's own totals, and what the night gained
from the match is counted in at the scores beat.

### How a frame is read

A frame is read in an order, and the order is designed before the layout. This
holds on the board, the phone and the host desk, for a still frame and for a
change between two.

- **One subject per moment.** Name the person or thing the room should be
  looking at. A moment with two subjects is two moments.
- **The eye path.** Decide where the eye enters, where it goes second and
  third, and where it rests. Everything that pulls the eye (the brightest
  area, the largest type, the strongest contrast, a saturated colour, an
  isolated shape, anything that moves) is the subject or a step on that path.
  A pull anywhere else is a defect, however good it looks alone.
- **Lines point.** A beam, a rail, an edge, a row of plates, a trajectory: the
  eye runs along it to its end. It ends on the subject or on the next step of
  the path, never on empty space and never out of the frame.
- **Weight and balance.** The frame's mass sits around the subject, or is off
  balance on purpose with a counterweight. Space is shaped, not left over.
  Nothing almost touches.
- **Depth.** At most three planes (the lit floor, the object, the words), each
  with its own contrast range. Words sit on quiet ground.
- **Light behaves like light.** It has a source, lands on the faces turned to
  it and falls off. A lit thing looks lit, an unlit thing looks unlit, and
  things under one light share its colour.
- **Change is the strongest pull.** At each beat one thing changes first. It
  starts where the eye already is and ends where the eye should be next.
  Changes in two places at once split the room; stagger them along the path.
- **Eye trace.** When the moment changes, the next subject appears where the
  eye is, or something carries the eye to it: a swing, a travel, a streak from
  one to the other. The eye is never left on a place that has emptied.
- **Motion has a cause and a direction.** Things arrive from where they come
  from and energy runs toward the subject. After a hit the frame settles and
  holds still on the result.
- **Rhythm.** A build, a hit, a release. Stillness is part of it.
- **Restraint.** Fewer, stronger elements and one family of shapes. Each frame
  holds as a still from a well-made stage show.

Three tests for any frame: squint (the heaviest blur sits on the subject),
glance (one second tells what the moment is about), trace (each line and each
motion, followed to its end, arrives somewhere on the path).

### Each game is its own world

The show has a stage: the quiz, and the title card that opens a block and the
scores beat that closes it. The rig, the lit floor and the tally light belong
to that stage. A minigame is a place of its own (a gallery, a card table, a
drawing board), and a device from the stage is used inside it only where it
looks as if it belongs there. For each device the choice is one of three, made
by looking at the frame: keep it, make it again in the game's own materials,
or leave it out. Every game shares how a frame is read, the identity colours,
the type and the words. How it is lit, dressed and moved is the game's own.
Anything that looks laid over the picture from another picture is a defect.
Every minigame in the box lights its own match, and none uses the rig.

### The light lands on its object

Whatever the room should look at is the thing the frame's light falls on, and
nothing beside it is brighter: full chalk belongs to the lit object and to one
headline that names it, and text on anything unlit steps down. When the
subject changes, the light travels from one object to the next and the room's
eye travels with it. On the stage the light is the rig: the beams end on the
object, the pool sits under it, its face is lit, and a spot never lands on
bare wall ("The rig", section 4). In a game with a light of its own (a target
that flashes, a seat that glows, a tube that lights a row), that light does
the same job. Where a light passes behind words on its way to its object, it
drops behind them: words keep quiet ground under any light.

### What each light says

The stage has eight lights, and each says one thing about the room. How each
is built is under "The rig" in section 4.

| Light | What it tells the room |
|---|---|
| `house` | The room is gathering and nothing is at stake |
| `standby` | Between acts: the show waits on the host or on the room |
| `open` | Anyone may act now |
| `spot` | One player has the floor, in that player's colour |
| `gold` | Points were won |
| `red` | A miss |
| `clock` | Time is running for everyone |
| `show` | The night is over and belongs to its winners |

A light keeps its meaning wherever it is made again. The lamp at the seat to
act on a card table is the spot, a winner's seat in brass is gold, and a game
never uses one of these looks to say something else.

### One fact, one home

A second statement of a fact is a second pull on the eye, and a fact that
moves between frames has to be found again each time.

- **Stated once.** In one frame a score, a time, a name's state or a reason
  appears once. A plate that repeats the headline, or a reason told in three
  sentences, is cut to the one statement.
- **One home.** On a surface a kind of fact always stands in the same place,
  so a glance goes straight to it.
- **A mark that asks for attention is for what the next step waits on.** A
  saturated fill, a box, a pulse or a lit slab is spent on the one thing that
  moves the show forward, and on nothing else in the frame. On the host desk
  amber is the live Space action and no other thing.
- **A clock is the subject only when time is.** While time is plentiful the
  clock rests dim under or beside the subject. It gains strength as it
  empties, and in the last seconds it can take the subject's place. Where a
  surface waits on the clock alone, the countdown is the subject from the
  start and is set at headline scale.
- **Furniture stays furniture.** What stands in every frame (the join code, a
  player bar, a setlist strip) is never the brightest thing while an act is
  running.

### Why this and not something else

A buzzer app is a game show at heart, and game show hardware is tungsten lamps,
a red tally light, and brass fittings on black staging. But this particular
buzzer's whole reason to exist is that it adjudicates to the millisecond. A
purely theatrical design throws that away; a purely instrumental one is no fun
at a party. Keeping both, and keeping them visually separate, is the design.

---

## 2. Colour

### Surface

| Token | Hex | Use |
|---|---|---|
| `--stage` | `#0b0a08` | The room. Page backgrounds on all three surfaces. |
| `--panel` | `#16130f` | A lit surface sitting on the stage. Sidebars, rows, sections. |
| `--raise` | `#211c16` | A row or control on a panel. One step only — never stack three. |
| `--rule` | `#2c2620` | Hairlines, borders, an unlit lamp. |
| `--stone` | `#2e2d2b` | A true grey for what floats over the set, such as the backing behind Sketch's chat lines. Used translucent, so it reads over both the stage and a lit surface. |
| `--paper`, `--typed`, `--graphite` | `#bdb3a0`, `#231e17`, `#3b3833` | A paper prop on the set, its typewriter ink, and pencil. Paper is kept dim so it never outshines a screen. Phantom Ink's discarded prompts. |
| `--rig-grain` | noise image | A fine grain laid over the board's lighting at low strength, so the wide soft gradients do not band on a television. |

The board's wall has no fill of its own: the rig shows through it, and the
sidebar stays an unlit `--panel`. Anything that sits on a lit wall and needs a
backing (a timeline label, a choice cell) uses a translucent one, never an
opaque block of `--stage`.

### Ink

| Token | Hex | Use |
|---|---|---|
| `--chalk` | `#f5f0e6` | Anything being read now. Warm white, so it belongs to the set. |
| `--chalk-rest` | `--chalk` 62% into `--stage` | Text that rests under the subject: read when wanted, never where the eye enters. Unlit plate scores, a match clock that is not yet news. |
| `--dim` | `#8a8073` | Eyebrows, chips, hints, anything not being read now. |

### Signal — warm carries drama

| Token | Hex | Means |
|---|---|---|
| `--tungsten` | `#ffb454` | Armed, charging, the primary action, the question's value, a name that has buzzed and is not yet judged. |
| `--stake-high` | `#ff8c3e` | Elevated stakes on the Next question bill (`high` band in a varied-value pack). |
| `--stake-peak` | `#ff6347` | Peak stakes on the Next question bill (`peak` band in a varied-value pack); warmer and lighter than `--tally` so standby bills stay distinct from open/miss. |
| `--tally` | `#ff3b2f` | Open. The buzzers are taking presses, or something is destructive. |
| `--brass` | `#c9a227` | First place, correct, awarded, connected. On the board hero, only ever a result. |
| `--brass-lit` | `#f2cd5c` | Brass at the same hue and chroma, lighter. Brass type standing on the board's gold-lit wall: the awarded name, the answer, a right spoken line. |
| `--on-brass` | `#201a03` | Type on a brass fill: the scores beat's gain chip. |
| `--on-tally` | `#2a0704` | Type on a tally fill: the scores beat's loss chip. |
| `--silver` | `#b8bcc4` | Second place, in the standings dial. |
| `--bronze` | `#b0793f` | Third place, in the standings dial. |
| `--hot` | `#fff6e8` | White-hot at full power. Open buzzer, glow cores, the buzz-in flash and the finale's beams. |

### Signal — cold carries measurement

| Token | Hex | Means |
|---|---|---|
| `--cyan` | `#4dd8e6` | Milliseconds, ticks, scales. Never a state. |

### Identity ramp

`--id-1` … `--id-10`. The one place outside the core palette. Players and teams
need hues that stay apart across a room, which a warm-only set can't supply.
Assigned by order of arrival — **never by meaning**. A player is not red because
they are losing.

**No identity colour may equal a signal colour.** A name rendered in `--cyan`
reads as a measurement and a name in `--tungsten` reads as armed, which is
exactly the confusion section 1 exists to prevent. If you extend the ramp, check
the new hue against the signal table first: `node tools/hues.ts` prints each
hue's nearest hue and nearest signal as an OKLab distance, and its contrast on
`--stage`. `tools/hues.test.ts` holds the floors: 9 between two hues, 5 between
a hue and a signal. `--id-4` (5.1 from `--brass-lit`) and `--id-2` (5.3 from
`--tally`) sit closest to the signals.

A player's hue is a fact of the player, `Player.hue`, the N of `--id-N`. The
server picks it once, at their first join, with `nextHue` in `shared/hues.ts`:
the least-used hue, ties broken by `HUE_ORDER`. No two players share a hue until
the room has more players than the ramp has hues, and a player keeps theirs for
the night, through a dropped phone, others leaving, undo and a restart.
`HUE_ORDER` is the ramp farthest-first (each next hue the one farthest from the
signals and the hues already handed out), so `--id-2` and `--id-4` come last and
a room of up to seven keeps every pair at least 11.6 apart. Draw a player with
`colorForPlayer` or `standings` from `client/ui.ts`; in teams, players take
their team's colour.

### Contrast

`--chalk` on `--stage` is 15.9:1. `--dim` on `--stage` is 6.4:1 — fine for
labels, never for anything you must read to play. Signal colours are used at
large sizes or as fills behind dark text; don't set `--tally` as small body text
on `--panel`.

---

## 3. Typography

Two faces, both self-hosted in `client/public/fonts` as latin-only `.woff2`
(~56 kB total). **Nothing may reference a CDN — the party WiFi has no route to
the internet.** Each face loads with `font-display: block`: the files are local
and arrive at once, and a flash of fallback type on the board reads as a glitch.

**Big Shoulders** (`--display`), variable 400–900. A condensed American signage
face. Every name, every call, every number the room reads from ten feet. It is
condensed, so long names fit without shrinking.

**IBM Plex Mono** (`--mono`), 400 and 600. Everything else: UI, labels, inputs,
and all data. Mono as the interface face is deliberate — it makes the host panel
read as a control desk, and it gives tabular figures everywhere for free.

On the board the split is by what the room does with the words. A sentence the
room reads from the sofa (the lobby and introduction lines, the welcome line,
a milestone, the answer, a standings name) is Big Shoulders at weight 500 to
700. Mono stays for chips, labels and readouts: the status chips, a question's
stake chip, a score, a millisecond. A bill's stake is drama and is set as
display type.

There is no third face. If something needs a new one, it needs a new role, and
it probably doesn't have one.

### Scale

| Token | Size | Use |
|---|---|---|
| `--t-hero` | `clamp(4rem, 15vw, 14rem)` | Board only. The name, the prompt, the welcome sign (bounded by the wall's width so it stays on one line). |
| `--t-mega` | `clamp(2.5rem, 7vw, 6rem)` | Board titles: the lobby and introduction title, the next-question value. |
| `--t-xl` | `clamp(1.75rem, 3.4vw, 3rem)` | Board sentences: the question (1.25× on a choice or closest wall), the choice cells, the lobby and welcome lines, the stamp, the milestone; the answer at 0.8×. |
| `--t-lg` | `1.5rem` | Section heads, host major buttons. |
| `--t-md` | `1rem` | Body. |
| `--t-sm` | `0.8125rem` | Controls, inputs, secondary text. |
| `--t-xs` | `0.6875rem` | Eyebrows, chips, key hints. Always uppercase and tracked. |
| `--t-chip-board` | `clamp(0.95rem, 1.25vw, 1.6rem)` | Board only. Every chip on the board, the QR captions and the join address; the setlist chip and the reaction count at 1.2×, a reaction pill at 1.5× (down to 1.2× in a short band). |

Board type is viewport-relative because it is read across a room. Host and phone
type is fixed because it is read at arm's length. Don't mix the two. The
sidebar's standings scale with the viewport too (about 2vw, bounded by the
height and by the number of rows, so a crowd shrinks the rows before it clips
them), and the slot dots that show who has answered are sized from the height
(`--_dot`, about 2.2vh).

### Tracking

`--track-label` (`0.14em`) on anything uppercase and small. `--track-hero`
(`-0.01em`) on display type at hero sizes. Board
chips keep `--track-label` at their larger size because they are still labels,
and a room-scale sentence in the display face may open up by 0.02 to 0.06em so
the condensed letters separate at a distance.

---

## 4. Space, form, motion

**Space** is a 4px base: `--s1` (4px) through `--s8` (64px). Use the tokens; a
one-off `13px` is how a system dies.

**Radius** is tight on purpose — `--r-sm` 2px, `--r-md` 4px, `--r-lg` 10px. Tight
radii read as equipment; generous ones read as a consumer app. The single
exception is `--r-buzzer` (28px), because the buzzer is a physical object in
someone's hand.

**Motion** is `--fast` (80ms) for anything under a finger, `--base` (160ms) for
layout, both on `--ease`. `prefers-reduced-motion` is honoured globally in `tokens.css` — you don't
have to handle it per component.

The first family of the interest kit is **Signature**: the hand-tuned motions
the round was built around. They share `--slam`, an ease that spends nearly
all its distance in the first few frames, because each is a thing arriving
rather than a thing moving. Each is also a class, so any element can wear it.
Their tunables are hand-tuned; change a tunable, not a curve.

| Class | What you see | Where |
|---|---|---|
| `fx-pin-flash-drop` | Pin drops onto the rail; a glow flashes at touchdown and fades | A timeline mark |
| `fx-rubber-stamp` | Fades in large, overshoots small, settles | The award |
| `fx-hero-slam-glow` | Fades in large with a glow in its tone already lit, cooling | The leader's name |
| `fx-buzz-snap` | Already visible; snaps from slightly large to size | Buzzers opening |
| `fx-vote-drop-glow` | Falls from above, lands with a small glow | A vote |
| `fx-loading-sweep` | A bar slides across a track, looping | Pending states |
| `fx-touch-ring` | A ring swells and fades | Ink touches |

`fx-hero-slam-glow` and `fx-vote-drop-glow` run two animations on one element;
like `fx-ripple`, they are exceptions to "one effect per element".

A glow is at full power on its first frame and only cools, and a mark's bloom is
one gesture with its stamp: a glow that ramps up, or switches on after, reads as
a second event however tight the timing. The vote glow is a `drop-shadow`,
because `text-shadow` cannot outline an emoji. The board hero's flare cools to
a resting glow in its own tone rather than to nothing, so a name on the wall
always reads as lit.

### The rig

The board's lighting (`client/Stage.tsx`, `client/stage.css`) sits behind the
wall as its sibling and is driven by one attribute, `data-light` on `.board`,
which is `wallOf(...).light` from `shared/wall.ts`. A component never picks a
light from a moment; a new moment that needs its own light extends `lightOf`.

| Light | When | Key and floor | Beams |
|---|---|---|---|
| `house` | Welcome, lobby, introduction, a duel's marquee | Wide tungsten pool | Tungsten, down and inward, sweeping slowly |
| `standby` | Between questions, arming, nobody answered, a nomination list | Small dim pool | Dim, narrow, turned away |
| `open` | The buzzers are open | Tally, breathing slowly | Tally, wide |
| `spot` | A leader is up | Tight tungsten pool | The leader's identity colour, converged on the name |
| `gold` | Awarded, or a choice or closest reveal somebody won | Brass, wide | Brass, wide, on the name |
| `red` | A miss | Tally, small | Cut away wide and almost out |
| `clock` | A choice or closest countdown | Dim and very wide | Dim, down |
| `show` | The finale | Dim on build, bronze (3rd), silver (2nd), gold solo (1st), then rainbow-prismatic podium | Focused beams striking on per podium step in bronze, silver, and steady gold on the solo winner, then blooming into sweeping twin rainbow prism beams as the 2nd–1st–3rd Olympic podium rises |

A closest reveal stays in `standby` until its line has played, then goes gold
with the stamp, so the light never tells the room somebody won before the
marks drop. A choice reveal stays in `standby` until the right option lands as
the headline, and goes gold on that landing.

**Two beams, one per player.** On top of any light, the beams can split: each
aims at its own half of the wall, where a seated pair stands, instead of both
converging on the centre. A split beam burns in its own colour (`--rig-id-l`,
`--rig-id-r`; a beam with no colour keeps the light's beam colour) at the
spot's strength under `open`, and at about 45% of it under `standby`
(`--rig-level`): the beams, their fixture glows and pools, and the seated
names' text and halo step down together, so a pair waiting for the arm stands
lower than a pair that may buzz. The arm raises them over `--rig-settle-dur`
and each name takes the arrival flare once; the key and floor keep following
`data-light`. Either beam can be cut: it snaps to almost nothing on
`--fast`, its fixture glow goes out with it, and it splays a few degrees away;
the other beam does not move. Lifting the cut brings the beam back on the
colour wash. Under reduced motion the states apply at once. A surface never
writes these attributes by hand: `rigOf` in `client/Stage.tsx` turns a light,
a colour, and optionally a colour and a cut per beam into the `.board`
element's attributes and style (`data-light`, `data-beams="split"`,
`data-cut="l"`, `"r"` or `"l r"`, and the colour properties). It takes
colours, not player ids: the caller resolves ids. The rules hang off
`.board[data-…]`, so they hold inside a minigame's `.board--match` too.

**Light during a match.** A minigame chooses whether the rig is in its picture
(section 1, "Each game is its own world"). One that wants it names its light
through the optional `light` function on its row in `client/minigames.tsx`,
and the board mounts the rig under that minigame's own board; the function
reads
the state, its board frame and the clock, and returns one of the lights
above, an optional colour for the beams (`--rig-id`), optional split beams
(`beams: { left: { color, cut }, right: { color, cut } }`, as above) and, when
the light will change at a known time with no new state or frame, that time as
`until`. A
minigame with no function has no rig: its board is the whole picture. A match
that keeps the rig speaks with these lights
and a player's or a team's colour, and no others: `house` while the room
gathers, `standby` between turns, `spot` with a colour for that player's or
team's moment, `clock` for a timer's last seconds, `gold` when points land,
`red` when a turn fails, `show` for the ending, and split beams when two
players face each other, a beam cut when one of them is out. `open` stays the quiz's: it
means the buzzers are taking presses. Under the rig a minigame's field, table
or set sits on the lit floor, so its own surfaces give way to the light
instead of painting an opaque page over it.

**Aiming at an object.** This and the next two paragraphs hold on the stage
and in any minigame that keeps the rig (see §1). A surface marks the moment's
object by putting `data-rig-target` on an element inside its `.board`; it
never positions the rig from its own CSS. The mark goes on the place the
object lands, a box that holds still, never on the element that flies in, so
the light is there first and the object arrives into it. The stage measures the marked element's box against the
rig's box (`useAim` beside `Stage` in `client/Stage.tsx`) and the light lands
there: both beams converge on the box's centre and each shaft ends on the
object, at the far edge of its face, rather than running on past it, and is
no wider there than twice the object's short side, so a seat plate takes a
narrow shaft. A beam whose shaft would cross more than half the wall's width
to reach its object goes out only when the lit stretch of that shaft, from
where it brightens to the object, would run behind headline-sized text (text
at least `HEADLINE` of the board's height, outside the marked objects;
`ACROSS`, `BRIGHT` and `HEADLINE` in `client/rig.ts`, `data-out` on `.rig`).
A beam that goes out fades on `--fast`. Outside a match, an aimed side whose
header text (any text in the top fifth of the wall, `HEADER`: status chips,
the stake, a bill strip's lines) sits in its fixture glow or along its shaft
gathers: the shaft starts at a few percent at the fixture and rises smoothly
to its strength at the object by about four fifths of the way, so the eye
finds no start and travels down to the object, and its fixture glow steps down
so header text sits on quiet ground (see §1, “The light lands on its object”).
When both beams are up and header text sits in either side's light, both sides
gather together so the fixtures stay symmetrical; when neither side's light
hits header text, both keep their full glow and shaft (`inLight` in
`client/rig.ts`). The same rule holds
for unaimed shafts whose board has a subject the light is for: the plain hero
and the bill's marquee carry `data-rig-subject`, which asks for the gather
and the floor pool under the subject's bottom edge (no aim, face or ink:
§1, “the pool sits under it”), and the header test runs along the unaimed
shafts as they stand (`restOf`). A board with no subject, like the house
state, keeps its shafts as they are. The key
pool centres on the object and sizes to it, never smaller than about a quarter
of the wall (so a seat plate still gets a pool) and never larger than the
object once the object is bigger than that, capped at the spot's pool; the
floor glow becomes a pool under the object's bottom edge, centred on it and as
wide as the key pool, so it never sits at the wall's foot unless the object
does. Split beams take a side each:
`data-rig-target="left"` and `"right"` aim the left and the right beam at their
own objects. With one side marked, the other side's beam goes out and the pool
sits under the marked object; with both marked there is no shared pool, since
it would light the gap between them. Under split beams the floor glow takes
each marked side's colour in a pool under its own object's bottom edge and
stays dark in the gap; with one side marked, only that side's, and a cut side
has no pool. With neither marked the beams keep their
halves of the wall. Without split beams only an unqualified mark (any other value, or
none) counts, and the first one in document order wins; with split beams an
unqualified mark is ignored. When the mark moves to another element, the two
faces cross-fade over `--rig-settle-dur`: the face it leaves starts to fall at
once and falls steadily over most of the settle, its text stepping down with
it; a beam takes its new reach and narrowing at once, so from its first frame
it ends at its spot and never runs past it, and only its angle travels: the
stage plays that swing from the beam's previous angle as a `rotate` added over
the settled transform. The swing, the pool and the floor reach the new object
in the first third (`--ease`), dimmed while they cross (`--rig-travel`, dipped by `data-travel`
on `.rig`), before the new face is half lit; the new face starts to rise at
about a fifth of the settle, while the old one is still lit, and as it reaches
full, when its text reaches full chalk, it flares to about one and a half times
its settled level, holds under a tenth of a second and is back to settled
within a fifth of a second. The two faces overlap around the middle, and at no
moment do both sit below half their settled level. A mark that moves again
mid-swing takes each face over from its current level, so a face flares at
most once per arrival. Under reduced motion they cut. With no mark the rig
aims exactly as above.

The stage measures on mount, when a mark appears, moves or leaves, or the
board's split changes (one `MutationObserver` on the board), when the board or
a marked element resizes (`ResizeObserver`), and once after a transition or an
animation inside the board ends, coalesced into one frame; it never polls.
Decorative and cycling subtrees inside `.board` (`.fx-burst`, `.fx-count`,
`.rig-wash`, `.board__cannons`, `.board__finale-bursts`, `.board__recap`,
`.board__pills`, `.timeline`, `.board__side`, `.board__warm`,
`.board__countdown`, `.board__rail`, `.board__spoken`, `.board__reveal`,
`.board__next`) live in `QUIET_TREE` (`client/rig.ts`), and
`isRelevantMutation` ignores `childList` additions or removals consisting only
of quiet nodes so bursts and timed card swaps never trigger a synchronous DOM
walk. `.rig` stays isolated in its own compositor layer (`isolation: isolate;
transform: translateZ(0)`), and beam flare/overdrive uses pure `opacity` on a
wider `conic-gradient` layer rather than `transform: scale()` on a wrapper
around a `mask-image` beam, preventing GPU tile tearing when bursts promote
layers. Any timed card below a centered stage element (such as `.board__recap`
under the podium) reserves the tallest card's height in a shared `grid-area: 1 / 1`
cell so rotations never shift the stage or re-trigger the rig. It
writes the measured centres, shaft lengths and pool scale as custom properties
and `data-aim` on `.rig`, and the CSS turns them into beam angles with `atan2()`.
The limits live in `aimOf` in `client/rig.ts`, with its tests beside it. The
layout check (`npm run test:review`) holds that a spot-lit match board without
split beams marks an object and draws its pool inside that object's box: always
for the Stage harness's aim scenarios, for a review scenario once its id is in
`AIMED` in `tools/review/fits.spec.ts`, and for every review scenario with
`REVIEW_AIM=all`.

**The lit face.** A marked object takes the light on its face, and the face is
the brightest lit area in the frame. While the light names an object (`spot`,
`gold`, `red`, or split beams) the board carries the beam's colour (`--rig-c`)
as `--rig-face` for the whole face and `--rig-spill` for the edge, and
`--rig-shade` for the falloff (with `-l` and `-r` versions and `--rig-c-l`,
`--rig-c-r` under split beams, transparent on a cut side); under `house`,
`standby`, `open`, `clock` and `show` they are unset. By default a marked
element washes its face with `--rig-face`, darkens it a little toward the top
and more toward the bottom with stepped inset `box-shadow`s of `--rig-shade`
sized to its height (`--rig-h`, written by the stage), so the brightest band
sits over the middle of the face, behind its content, at no more than about one
and a half times the face's dimmest band, and spills `--rig-spill` a little
past its edge; all of it sits over the background and under the content. The
default sits in `:where()`, so it has no specificity: an area restyles its own
lit face with one ordinary rule that reads the same properties, and an element
that already has a `box-shadow` composes the light into it that way. The
stage marks a lit face `data-rig-lit`, and its landing animates `--rig-lit`
and `--rig-flare` (`rig-land`); the stage keeps each lit face's colours, and
the face the light leaves keeps them while `--rig-lit` falls to zero
(`data-rig-leaving`, `--rig-was`, `--rig-was-shade`, `--rig-was-spill`). Each
animation starts from the level the face had when the mark moved
(`--rig-from-lit`, `--rig-from-flare`, `--rig-from-ink`). An unmarked panel keeps its own colour.

**Text steps down with its light.** While the light names an object and an
object is marked, the board sets `--rig-ink` to 0.6 and a marked object sets
it back to 1; it inherits, and a marked object's change runs over the same
swing as its face. Text that should step down with its light mixes chalk by it,
`color-mix(in oklab, var(--chalk) calc(var(--rig-ink) * 100%), transparent)`,
so a panel's text sits at 60% while another panel holds the light. Text the
moment needs outside any object, such as a headline, keeps full chalk. With no
mark, and on the quiz board without marks, `--rig-ink` is 1. Text set on a lit face is `--chalk`, not the light's colour: an area
that marks an object turns its name, count or label there to chalk, because
the light's colour on its own lit face loses contrast.

**Light inside a match.** Inside `.board--match` the light's weight sits on the
object, not on the way to it: a shaft is faint near its fixture and strongest
where it meets the object, so it passes behind a headline or a column of text
only faintly, the fixture glows drop to faint, and the floor glow is dimmed.
With a marked object, the pool takes the beam's colour, so the landing is one
light, and it is kept dim enough that no area outside the object (a gap, the
floor, an edge) is brighter than half the lit face. The pool and the lit face
carry the moment.

A `spot` inside a match with no marked object falls back to standby's level:
shafts and pool no stronger than standby's, and no face. A shaft's strongest part begins where it enters its object (`--rig-l-enter`,
`--rig-r-enter`).

Layers, back to front, all `aria-hidden` and taking no pointer events: the
floor glow, the key pool, the two beams, a glow at each fixture, a vignette
and the grain. The fixtures hang inboard of the corner labels, at
`--rig-fixture-l` and `--rig-fixture-r` (percent of the wall's width, in
`anim:tunables`), so a shaft traced upward ends on its lamp and not on a chip
or the bill; the glows, the shafts, their aim and the gather all read those
two tokens (`FIXTURE` in `client/rig.ts` is only their fallback). Colours are tokens mixed toward transparent; the leader's
colour reaches the rig as `--rig-id` on `.board`. Each beam and its fixture
glow read their own side's colour (`--rig-beam-l`, `--rig-beam-r`), which is
the light's `--rig-beam` unless the beams are split or cut.

How it moves:

- A beam is an element holding a static soft cone, rotated around its fixture
  by `transform` and widened by `scaleX`. A sweep or a re-aim never repaints
  the wall. Nothing in the rig uses a blend mode.
- The aim that lands the beams on the hero is computed in CSS from the wall's
  own shape (`atan2()` on container units), so it holds at any aspect ratio.
  Each light sets how far the beams splay from that aim.
- Aim changes arrive on `--slam` (`--rig-aim-dur`), and pool size changes take
  `--rig-wash-dur`. Light shifts, cuts and gather dims stay on the GPU
  compositor (`transform` and `opacity`) with no per-frame gradient or mask
  repaints.
- The spot's beams keep the leader's colour at its full chroma, a little
  lighter, so they read as that player's light on any identity hue, and they
  fade out just past the name. The gold light is brass warmed with tungsten,
  because dark pure brass reads olive.
- The idle sweep (`house` and `show` only) is a second rotation whose reach
  eases to zero in the still lights (`--rig-settle-dur`), so a beam caught
  mid-sweep finishes exactly on the name. The two beams run on different
  periods, both nine seconds or longer. While the scores beat is up the sweep
  stands still, so both beams end on the beat's object.
- The `open` light breathes by fading its key and floor (`--rig-breathe-dur`,
  `--rig-breathe-low`).

**The buzz-in takeover** is the biggest moment of a question, and five things
land together: a white-hot flash across the wall that is at full strength on
its first frame and gone in `--rig-flash-dur`; the beams snapping onto the name
in the leader's colour; a short decaying shake of the wall's content
(`--rig-shake-dur`, `--rig-shake-amp`), never the sidebar or the rig; sparks
thrown from the name (`<Burst kind="sparks">`); and a plate in the leader's
colour wiping out from the centre under the name (`.board__plate`,
`--rig-plate-dur`). The flash and the shake fire once per attempt, even when
the lead changes hands inside the collection window; the name, its sparks and
its plate arrive per name. A miss takes a second, tally flash
(`--rig-miss-dur`, `--rig-miss-peak`), shakes the name hard
(`--hero-shake-amp`) and puts the plate out. Both flashes and the shake rest
invisible and still, and are removed outright under reduced motion.

Every rig tunable is in `anim:tunables`, and each moment has a scenario in the
Stage family of the motion harness (`client/anim/stage-scenarios.tsx`).

### Interest kit

Reusable effects for adding interest anywhere: entrances, exits, idle loops,
hits, text effects, and particles. The classes live under `FX` in `style.css`;
`<Letters>`, `<Burst>`, `<CountUp>` and `<Glitch>` live in `client/fx.tsx`. Every effect has
a scenario in the motion harness (`npm run motion`) to preview and tune it.

**Rules**

- One effect class per element. Each owns `animation` and `transform`, so nest
  a wrapper to combine two. `fx-ripple` is the exception: it draws on `::after`.
- Effects animate only `transform`, `opacity` and `filter` (`fx-shine` also
  moves its background), so they never shift layout.
- Particles never take taps.
- One-shots finish in about 600ms or less; celebrations (`fx-tada`, confetti)
  may run longer. Loops take at least 1.2s per cycle, except `fx-jitter`,
  whose whole point is a fast twitch.
- Measurements stay still: cyan readouts and timing numbers never get effects.
  The board's countdown numeral is the exception, because its last seconds are
  a call to the room; its rail is the measurement and stays still.
- Colour: multicolour effects use the effect palette below; glows and sparks
  stay tungsten, brass and hot, except the board hero's glow, which follows
  its verdict tone (so a miss flares tally). Use a player's `--id-*` colour only when the
  effect is about that player (`--fx-color: var(--id-3)` on their name). Never
  cyan, with one exception: `<Glitch>` uses pure cyan, magenta and yellow
  (Display-P3 where the screen has it), because a channel split only reads as
  one in the printer's primaries.
- Tune one element with `--fx-dur`, `--fx-amp`, `--fx-color`, (slides,
  rises and fades) `--fx-ease`, and (fades) `--fx-delay`. Defaults live in
  `anim:tunables`. An override also reaches effects nested inside it.
- A one-shot replays when its class is removed and re-added, or when the element
  remounts with a new `key`. A keyed re-sort that moves the element in the DOM
  replays it too, so a re-sorting list (the board's standings) drops its
  entrance class once it has played. An exit leaves the element invisible but in place;
  unmount it on `animationend`.
- Reduced motion is handled globally in `tokens.css`; `<Burst>` renders nothing
  and `<CountUp>` shows its value at once. The global rule sets every
  animation and transition to 0 s, not 1 ms: a 1 ms one still paints its first
  keyframe for a frame (a flash's bright start, an entrance's empty one), while
  at 0 s the first frame is the end state. Delays still hold, so the order of
  a moment's parts survives as cuts, and `animationend` still fires; a
  transition with no delay fires no `transitionend`, so the rig also
  re-measures on class changes under reduced motion.
- Adding an effect: its rule under `FX`, its defaults in `anim:tunables`, its
  scenario in `client/anim/scenarios.tsx` (dial names written out in full,
  since `client/tunables.test.ts` scans that file for them), and its row below.

**Effect palette** — `--fx-1` … `--fx-8` in `tokens.css`: coral, orange,
amber, olive, sage, periwinkle, lavender, rose. One shared lightness and a low
chroma keep them matte, and each is mixed toward `--tungsten` so it sits under
the same lamp as the set. Hues 180–230 are left out so cyan still only means a
measurement. `--fx-light`, `--fx-chroma` and `--fx-tint` in `anim:tunables`
move all eight; tune them in the harness's Palette scenario.

**Entrances and exits** — once, on mount (exits on a class arriving).

| Class | `--fx-amp` | Use for |
|---|---|---|
| `fx-fade` / `fx-fade--out` | —; wait from `--fx-delay`; rate from `--fx-ease` (reversed for the out, so a long out takes a symmetric rate) | Anything that should arrive quietly |
| `fx-pop` | overshoot scale | Chips, badges, a new item |
| `fx-drop` | fall distance | Something landing: a card dealt, a token placed |
| `fx-rise` | distance; rate from `--fx-ease` | Text coming up into view |
| `fx-slide` | distance; side from `--fx-from` (-1/1); rate from `--fx-ease` | Rows joining a list |
| `fx-flip` | — | A reveal: a card turning over |
| `fx-zoom` | start scale | A title slamming in from the camera |
| `fx-shrink` | — | Leaving quietly |
| `fx-poof` | — | Leaving with a puff; pair with `<Burst kind="dust">` |

Slides take one of three rates, curves in `tokens.css`:
`fx-slide--glide` (`--rate-glide`, the default: fast then slow, arrives and
settles), `fx-slide--charge` (`--rate-charge`: slow then fast; it ends at full
speed, so put something at the stop, like dust) and `fx-slide--even`
(`--rate-even`: eases both ends, for moving between two places).

**Idle loops** — while a state lasts.

| Class | `--fx-amp` | Use for |
|---|---|---|
| `fx-bob` | height | Something waiting to be pressed |
| `fx-float` | reach | Decorative idle drift |
| `fx-breathe` | peak scale | A live control at rest |
| `fx-heartbeat` | peak scale | Time running out |
| `fx-sway` | angle | Something undecided |
| `fx-wiggle` | angle | Asking for attention every few seconds |
| `fx-glow-pulse` | glow radius; colour from `--fx-color` | Whose turn it is |
| `fx-spin` | — | Waiting, loading |

**Hits** — once, on an event.

| Class | `--fx-amp` | Use for |
|---|---|---|
| `fx-shake` | distance | Wrong, refused, locked out |
| `fx-squash` | squash | A press landing |
| `fx-flash` | — | A value changing |
| `fx-flash--tint` | also flashes the text to `--fx-color` | A score going up (brass) or down (tally) |
| `fx-ripple` | end scale; colour from `--fx-color` | A tap, a ping |
| `fx-nudge` | distance | A small acknowledgement |
| `fx-wobble` | skew | A comic miss |
| `fx-tada` | scale | A win |

**Text** — per-letter classes go on `<Letters text="…" class="…">`.

| Class | Per-letter | `--fx-amp` | Use for |
|---|---|---|---|
| `fx-wave` | yes | height | Celebrating a name |
| `fx-rainbow` | yes | — | A winner's name, cycling the effect palette |
| `fx-cascade` | yes | — | A title arriving |
| `fx-jitter` | yes | twitch | Nerves, a close call |
| `fx-type` | yes | — (`--fx-dur` is time per letter) | A line being typed out |
| `fx-shine` | no | — | Brass and awards; not for emoji |
| `<Glitch text>` | no | shove | A steal, a bust: hits of stutter (1–3× `--fx-glitch-dur`, 300ms, random per hit) then a breather (`--fx-glitch-rest`, ±20%: 2–3s by default) with one to four single flashes bunched near its ends, so it wanes and waxes. Cyan/magenta/yellow channels flicker through quadrant windows and a band of the letters tears, with a new cut every hit |
| `fx-neon` | no | — | A sign switching on |
| `<CountUp to from ms>` | — | — | A score rolling up; never a measurement |

`--fx-stagger` sets the delay between letters for `fx-wave` and `fx-cascade`.
`fx-rainbow` always puts each letter one palette step behind the last.

**Particles** — `<Burst kind glyph count from angle spread>` inside an element
with `fx-anchor`. `from` is where particles start: `center` (the default),
`edge` (the whole outline, spread by each side's length), one side (`top`,
`bottom`, `left`, `right`) or a list of them (`{['left', 'bottom', 'right']}`).
They go toward `angle` (degrees, 0 is right, 90 is down) if given, outward for
`edge` or a list, and in the kind's own direction otherwise;
`spread` fans either side of it (60° by default). Distance is `--fx-amp`.

| Kind | Looks like | Use for |
|---|---|---|
| `sparkle` | warm glints around the element | Something good appearing |
| `dust` | grey puffs to either side | Landing, leaving |
| `confetti` | effect-palette pieces, thrown and falling | A win |
| `embers` | sparks drifting up | Heat, a streak |
| `stars` | brass stars flung out | Points, a bonus; the board's award stamp |
| `sparks` | small glowing dots thrown every way, in white-hot, tungsten and the element's `--id` | An impact: the leader's name landing |
| `emoji` | any `glyph` flung up | Reactions |

`tint` gives two particles in three one colour, for a burst that is about one
player (a join sparkles in the joiner's identity colour).

Put the burst inside the element it celebrates. It sizes itself from that
element's font, so a burst on a hero name is hero-sized and one on a chip is
chip-sized. For an exit, put it beside the leaving element rather than inside,
or it shrinks away with it.

```tsx
<p class="board__hero fx-anchor">
  {name}
  <Burst key={round.id} kind="confetti" from="top" />
</p>
```

**Helpers** in `client/fx.tsx`: `useFlip(listRef)` slides a list's children
to a new order (children need `data-key`; it moves them with `translate`, so
they can wear a transform effect too). Given a second argument,
`useFlip(listRef, onClimb)` also marks each row that gained places with
`data-climb="<places>"` and calls `onClimb` once per reorder, not once per
row. A row that carries `data-score` only counts as climbing when that score
rose, so the rows a faller drops past are not lifted. `useDelta(value)` gives a number's last
change and a count to key a replay on. `<ScoreChange score>` counts to a new
score and flashes brass going up, tally going down; still on first render.
`<ScoreChange delta>` also stamps the change beside the score for
`--fx-delta-dur` (`.fx-delta`: "+400" on brass, "−200" on tally).

### Sound

One family: warm studio hardware and a small band. Synthesized mallets (a
sine with a short FM strike and a quick upper partial two octaves up), bells
(the same, struck off the whole numbers, with bar partials), wood and relay
ticks and felt thuds; recorded brass, glockenspiel, vibraphone, marimba,
timpani, snare and cymbal. Everything pitched sits in C major and its
relative A minor, so any two cues that overlap, and any cue over either bed,
are consonant. Short and high means go; low and long means bad news.

Related cues are one phrase: a call and its answers. A question is a phrase in
C. `open` asks: it climbs C to G and stops short of home. The buzz-in slam
holds a suspended chord on G. `award` finishes the climb, G up to C, and
`penalty` answers the same call the other way, stepping down E to A onto the
relative minor in the bells' rhythm. `time-up` is the penalty's cousin, struck
instead of buzzed: marimba bars falling C to A over thumps that fall E to A,
landing on the countdown bed's A. The
phone plays the phrase small and an octave up: `phone-open` is the C the
board's call starts on, `phone-up` is the whole call, C to G, when the round
locks to you, about a second after the slam, and the verdict answers it as the
board does: `phone-award` finishes G up to C and `phone-out` steps down E to A.
A phone's verdict waits until the board has told it and lands on the board's
first verdict note (`VERDICT_NOTE_MS` after the thud), so a phone doubles the
room and never runs ahead of it. Timbre carries meaning across surfaces: a
bell means right, rough brass means wrong, and a call is a plain mallet. Every two-note cue in the phrase keeps one
rhythm, the second note 110 ms after the first, so a call and its answers are
heard as the same gesture; `time-up` alone steps slower, 170 ms apart. A cue that can sound inside another takes a note of
the other's chord: an overtake swishes in under the award's first bell and its
mallet lands on the E of the award's second strike, and a late buzz's knock
falls G to C. A late buzz's knock waits 300 ms after the slam, until its crack
and kick have cleared, and later knocks keep the timeline's stagger. Where two of
the board's band phrases would speak over each other, the later one waits
until the first has landed.
Tug of war's award waits 800 ms behind the winning side's stab, the chord that
ends a Poker match 900 ms behind the final bust, and the blinds' bell 700 ms behind a bust. The finale is a second phrase, F, G, then the
fanfare's C with C as its top note, and each podium step opens in the fanfare's
pickup rhythm, two short notes 130 ms apart, then the stab. No cue is a bare square blip.

Ticks, taps, thuds, whooshes and air are synthesized in the recipe, and so are
the sketch game's right-answer bells, whose notes the game picks as it plays. A
phrase a band would play (the fanfare, the podium steps, the slam's stab, the
wrong answer's falling fifth, the all-in, the end of a Sketch match, the poker
drumroll) and the struck bells and bars (the award and the phone's, the
phone's buzz-in chime, the poker level and the poker win's landing, time up) are band audio: a
rendered file played as one layer of the cue's recipe. The file carries the
notes, the instruments, their articulation and where each sits between the
speakers; the recipe keeps the layers that are ours (the crack, the kick, the
sub, the thud, the air), the level and the room and hall sends, so a band phrase
sits in the same room as every other cue. New files are made in the sound
studio, `tools/foley/`, from recordings, sampled orchestra instruments and
synthesis ([tools/README.md](../tools/README.md#toolsfoley)). A short chime (the join, the
buzzers opening, the phone's open, the sketch and poker signals) stays a
synthesized tone, a click at its front and a buttery body; not every sound
needs an instrument. The tension is synthesized by `music.ts`, which keeps the
beat. The groove is one tune played from loops.

A hero is built in layers, each in its own band with its own envelope, so the
ear hears a sequence and not one block: a crack above 2 kHz that is gone in
20 ms, a kick near 100 Hz, a sub under 60 Hz that rings on after the hit (the
slam's falls about 5.5 dB every 100 ms, under its chord), the
body that names the cue (a brass chord, a bell, a rough fall), a tail, and a little air
over the top. The buzz-in slam has no lead-in: the wall flashes on its first
frame, so the crack lands on it. A crack is noise alone, with no click on it,
and the air on a strike is a band around 9 kHz rather than everything above
6 kHz: the top octave makes peaks between samples, which the limiter cannot
see. Every noise layer of a
hero or event cue names its starting place in the engine's one table of noise
(`head`), so the cue is the same samples on every play and its peak is known;
the countdown's ticks, a late buzz's stamp (it lands inside the slam) and the
card table's detent, sweep and pot push are fixed the same way. Foley that
repeats in a run (a typed chunk, chips, cards) draws its place, so two in a
row differ. A cue made of one layer that fills every
band for its whole length reads as a buzzer: a hit falls away from its first
moment, the kick peaks a few milliseconds after the crack so the two do not
stack into one spike, and a filter closes as its note fades (a layer's sweep
runs over the layer's whole life, so a rising sweep brightens a dying note).
Two layers on one pitch start together, because a few milliseconds between
them hollows the tone. Every note is struck, plucked or blown and then dies:
no synthesized layer holds a level and is then let go, and a file layer is a
flat gate over a recording that carries its own fall. A layer's envelope is relative to
its own peak and ends 60 dB under it, so its fall is the same whatever its
`gain`, and re-levelling a cue never changes its shape. A layer falls from its strike for
its whole `decay` to a `level` far under its peak, with no `sustain`, and its
`release` only finishes the fall at about the same rate, so the
note fades out rather than stopping 20 or 30 dB under its peak. A note that falls peaks higher for its loudness
than one that holds, so a player on another pitch (the penalty's C, the low
trombone under its A) starts a few milliseconds after the note it joins, off that
note's first edge. Layers that beat against each other fall at one rate, so
a rough note is as rough dying as struck, and a note that colours another
(the penalty's C) falls a little faster than it, or it is heard as the note.
A thud is a fast drop, about 40 ms, onto a fixed driven low note of the key
(C for the award, A for the penalty), the same level under both and well under
the bells, so neither answer opens with a falling pitch. The sub is a fixed note of the key, quiet enough that
a television, which plays little under 100 Hz, loses nothing it needs: the
weight a small speaker hears is the octave above it. Bad news stays rough but keeps
its energy above 150 Hz, where a television speaker can play it, so wrong
sounds as loud as right on any speaker. The roughness is in the file: each
note of the penalty is a distorted trombone against a second trombone a
semitone above it, nearly as loud, over a third an octave under it; the
phone's wrong answer and the poker bust are muted trumpets against a trumpet
a semitone above, about half as loud. The penalty states its minor with a
quiet C over the A. Only bad news is rough, and roughness is partials a few tens of
hertz apart, so the slam's chord has no such pair: horns and a tuba hold the
G, trumpets and a horn the F, and trumpets the C in two octaves, whose
partials fall on each other; the D is the kick's third harmonic.

The board's cues sit in a room. A struck or synthesized phrase tells
direction across the stereo field: one that rises moves left to right and one
that falls moves right to left. `open`'s C sits left of its G, the award's
first bell left of its second, `time-up`'s C right of its A, and an overtake
swishes in from the left to a note on the right. A brass phrase sits as its
section sits, in the same seats in every cue: trumpets left of centre, horns
in the centre, trombones and tuba right of it, timpani in the centre. The
penalty's trombones spread either side of the centre. Air sits widest, as two
noise layers far left and far right. The synthesized low end (subs, kicks,
thuds) is centred and dry, so it folds to one speaker whole and no reverb
smears it; the band's low players sit only a little off centre, and a cue
loses less than 2 dB folded to mono.

The room grows with the event. Foley (`stamp`, `climb`) has a small room
(a send of 0.15), signals (`open`, `join`) a little more (0.2 to 0.25), and the
body of a hero or an event has the room and a hall where its phrase lands.
A band phrase is one layer and takes its hall whole: 0.12 on the slam's
chord, 0.15 on `time-up`, 0.2 on the podium's stab and the award's bells, 0.3
on the fanfare.
`penalty` has the room and no hall: bad news is short and close beside an
award that rings. A cue that repeats inside a second (`tick`, `tick-last`,
`type`) is dry and centred, because a tail on a tick reads as a longer tick.
Phone cues are centred with a trace of room (0.06). The board builds both
reverbs on its first gesture, so the first slam already has its hall.

Drive is for the low hits: the slam's and the podium's kicks, the thud under
`award` and `penalty`, the award's low C and `time-up`'s thumps, so a small
speaker plays their third harmonic where it cannot play the note. A driven
layer stays near its peak for longer, so the slam's kick rises more slowly
than an undriven one to stay clear of the crack. A band layer is not driven;
the penalty's growl is its file's own distortion. A struck note has an FM strike where a bare sine would be: mallets at
ratio 4, index 1.1, gone in 55 ms; bells at ratio 3.5, index 0.8, gone in 150
to 170 ms.

Loudness is a tier, not a taste: hero for the buzz-in and the winner, event for
a result, signal for information, foley for anything that repeats, air for
cards in flight. A tier is a level as a listener hears it (phon, where 10 more
is twice as loud), not as a signal meter reads it. Hero is 74, event 71, signal
68, foley 64: the loudest cue is at most twice as loud as one that repeats, and
in any one moment the payoff stays closer than that to the steps that lead to
it. A few clicks are too short to reach their tier under the limiter and carry
a trim down. Air sits apart at 49, where the card cues were tuned by ear. A recording he
supplied plays at its own level, a number in place of a tier, and its game's cues are set around it. Tests
hold all of this, for each cue and for each named moment.

A question's reveal is one phrase from its countdown to its points. The
countdown is in A minor. The game's own objects lead away from it one beat at a
time, with space between them, and never sound home early. The right answer is
home: a C chord on an electric piano over one bass string (`home` in
`tools/foley/band.py`), the loudest thing in the reveal. A short encore over
home follows for the winners. When nobody was right, home sits for about a
second and a quieter falling phrase ends on it again (`sigh`): sad, and still
a conclusion.

Silence is a beat too. A hold is a second or more of true silence while the
picture moves toward something, and a sound ends it. Pin it holds on the map
before the true spot lands, and again while the ring hunts for the next pin. A
reveal lists its holds with its timings, nothing plays in them, and an answer that
breaks one stands out without being loud. Any other long quiet is dead air.

| Cue | Plays when | Tier |
|---|---|---|
| `leader` | A player buzzes in first, and nothing else: a crack, a kick with a sub under it, and a brass stab on a clean suspended chord, trumpets on F and C over horns and a tuba on G | hero |
| `award` | A right answer is scored: a thud onto a low C with a tick of air, then a glockenspiel rising G to C with a vibraphone blooming under it, over a low C | event |
| `penalty` | A wrong answer is scored: the same thud onto a low A, then distorted trombones stepping down E to A, each note buzzing against a trombone a semitone above it, a quiet C over the A | event |
| `fanfare` | The winner is named: a brass call up the C chord to C on top, the last chord hit and ringing down into its hall over a timpani note, a cymbal and a wash of air | hero |
| `podium` | A finale step (3rd, then 2nd): two pickup notes on C, then a kick and a brass stab with F on top that falls from its strike | event |
| `time-up` | A countdown reaches zero: two marimba bars, C then A, over two low thumps falling E to A | event |
| `join` | A player joins the room: one mallet note on C | signal |
| `open` | The buzzers open: two quick mallet notes, C to G, the second left ringing | signal |
| `tick-last` | Seconds 3, 2 and 1 of a countdown: the tick, a third higher, falling E to A, with weight | signal |
| `rumble` | The mountain shakes before a landslide's rocks fall, and before the sweep: low noise swelling over the last three seconds | own level |
| `rockfall` | A landslide's rocks come down: one long rush of noise with separate thuds in it, left and right | event |
| `stamp` | A mark lands on the timeline, or TRUE or FALSE on a landslide's statement: a dry key click with a small thud under it, falling G to C | foley |
| `type` | The spoken line types a chunk | foley |
| `choice-out-1` to `-5`, `choice-lit`, `choice-won`, `choice-none` | Multiple choice, a rack of stage lamps with a bass and an electric piano: each wrong lamp is a switch and one bass note, numbered back from the last so every rack ends on the countdown's own A, F, G; the right one is home, a C chord over a bass string pulled hard; as the names light, a climbing tune over home for the encore, or the piano falls sadly onto home again when nobody was right | signal, `choice-lit` event |
| `closest-guess`, `closest-truth`, `closest-won`, `closest-none` | Closest guess, a measuring wire: a pluck per guess, climbing from G, a crowd as loud as one; the truth is wound up as it slides and is home when it stops; three notes climb over it for the nearest guess, or, when nobody guessed, the slack wire falls sadly onto home again | signal, `closest-truth` event |
| `order-turn`, `order-place-1` to `-4`, `order-lost`, `order-row`, `order-near`, `order-none` | In order, wooden tiles: a tile turns, then its place's bar, F, G, A, B, held until the next; two tiles knocked over where the last perfect row falls, once; the finished row is home and its bars run up, or settle on the home chord when nobody had it all, or, when nobody is paid, sit a beat and fall sadly onto home | signal, turns and `order-lost` foley, `order-row` event |
| `link-card-3` to `-5`, `link-lands`, `link-bare`, `link-none` | Missing link, cards on a harp: each clue adds a note to an open G9; the link closes it home to C and the harp climbs as the right names light; nobody had it, home alone, then the harp falls sadly onto home again | signal, `link-lands` event |
| `name-claim-1` to `-6`, `name-missed`, `name-won`, `name-full` | Not said yet, a wall of tiles: a note per player, climbing when one of them is on a streak; the tiles nobody said riffle over with no note, three or fewer in silence; then home and a short climb as whoever named the most lights up; every one named, home, and the notes run up the wall | signal, `name-missed` foley, `name-won` and `name-full` event |
| `answer-home` | The answer to a question nobody got, in a format with no home of its own: the home chord on an electric piano over a low C, as the answer shows | signal |
| `duel-lights`, `duel-versus` | A Duel seats its players: two spotlights on one switch, then a low hit as the names meet, held by the cellos | signal, `duel-versus` event |
| `ink-channel`, `ink-warm`, `ink-key`, `ink-stop`, `ink-brownout`, `ink-win` | Phantom Ink, two old televisions: the pair is picked, a set warms up for a clue, a key per letter, a relay stops it, a wrong letter browns the mains out, and the win is an organ chord that rises with the word | signal, `ink-key` foley, `ink-brownout` and `ink-win` event |
| `poker-final` | A Poker match is won: the last chips slide home, a bar piano chord lands 900 ms after the bust, and one chip is set on top | event |
| `pin-drop` | A guess lands in Pin it: one recorded dart, once per pin | own level |
| `points-pour-1` to `points-pour-3`, and `-light-` and `-heavy-` | A player's points count up: beans poured into a sack for as long as the number climbs, one pour per player who scored. When players gain different amounts, more than 70% of the biggest gain pours heavy beans and under 35% light ones. However many score at once, the pours together stay as loud as three (`pourCues`) | own level |
| `scores-open`, `scores-step-1` to `-12`, `scores-rise`, `scores-lift`, `scores-leader`, `scores-tie`, `scores-settle` | The scores beat as one phrase in C (`scoresCues`), for harp, mallets, soft strings and low bells: home as the rows rise; a new chord and a higher note for each player counted, numbered back from the last so the final one always leads on; the dominant as a harp run while the rows climb, or a short lift when none do; home again as the call lands, wide for a new leader, with no third and two answering bells for a new tie, small when the lead stands. A loss is its note an octave down with no beans. Leaving rows are silent under the ring | foley, the leader and tie signal |
| `pin-truth` | The brass pin lands on the true spot: the same dart over a glockenspiel, harp and piano C | own level |
| `pin-catch-1` to `pin-catch-3` | Pin it's ring catches a guess, nearest first: a soft piano and glockenspiel note, falling G, E, C, the third repeating | own level |
| `tick` | Seconds 10 to 4 of a countdown: a wood tick, 12 dB down at 10 and firmer each second, so the clock grows out of the music | foley |
| `climb` | Sketch's lead changes: a swish into the award's first bell and a mallet note on the E of its second strike | foley |
| `phone-up` | Your phone, when you won the buzz and the round locks: the board's call an octave up on a vibraphone, two notes, C to G | event |
| `phone-award` | Your phone, when your answer is told right: the award's glockenspiel and vibraphone, small, G to C | signal |
| `phone-open` | Your phone, when the buzzers open: one mallet note on C, where `phone-up` is two | signal |
| `phone-press` | Your phone, when your press registers | signal |
| `phone-out` | Your phone, when your wrong answer is told, or at once when you are locked out with no verdict: muted trumpets stepping down E to A, each note buzzing against a trumpet a semitone above it as the board's trombones do | signal |
| `phone-refuse` | Your phone, when you press a buzzer that is not open: a dull tick | foley |

A layer can be produced four ways. A layer that uses none is one dry voice in
the centre.

| Field | Range | Use it for |
|---|---|---|
| `drive` | 0 to 24 | Weight and density. A sub or bass layer gains odd harmonics (three and five times its pitch) that a television or phone speaker can play, and a pure tone thickens. 1 to 2 warms, 4 is plainly saturated, past 8 is nearly square. It follows the envelope: the strike bends, the tail cleans up and rings longer. |
| `pan` | -1 to 1 | Width. Spread pairs (the air's two noise layers, the two bells of a sting) and scatter small hits; keep a cue's low layers and its main note centred. |
| `room` | 0 to 1 | A short bright room, 0.35 s. Glue and size for ticks, knocks and mallets, at 0.1 to 0.3. |
| `hall` | 0 to 1 | A long dark hall, 1.5 s. For a moment that should hang: a sting's bell, a fanfare's last chord. Not on a cue that repeats, and not on a sub: the hall plays little under 180 Hz. |
| `fm` | `ratio` 0.25 to 16, `index` 0 to 24, `decay` in ms | A sine layer only. Bells and mallets: ratio 3.5 or 4, index about 1, a decay shorter than the layer so the strike is bright and the ring is pure; from an index of about 1.4 the note itself drops 5 dB under its strike. Growl: ratio 2, index 3 to 8. At ratio 1 one sideband lands on 0 Hz, a thump under every note, and an index of 3 or more leaves the third harmonic louder than the note. `decay` is the time the index takes to fall 80 dB, so it is a tenth of its start after a quarter of it. Without `decay` the index holds. |

`drive` keeps a tone within about 2 dB of its clean level up to 4 and 4 dB at
any setting, and never raises its peak. It flattens the envelope's top, so a
driven hit holds its level for longer and can stack on a layer it used to
clear. `pan` raises a layer in its near channel, 0.9 dB at 0.15, 1.6 dB at 0.3
and 3 dB at 1, so a panned stack peaks higher than the same stack centred. A
filtered noise layer sits far under
full scale, so drive raises it before it bends it: bring its `gain` down after.
The shaper is not oversampled, so a driven tone above about 2 kHz folds
harmonics back as hiss; drive is for the low and middle layers. A send of 1
returns about the layer's own energy again. A pure tone that outlasts a reverb
rings one mode of it in each channel, so its tail is louder or quieter by its
pitch (often 5 dB either way) and leans to one side; it is the same on every
play, so judge it note by note, and prefer sends on struck, noisy or `fm`
layers. A phone plays one speaker: a hard-panned layer there is 3 dB down and
a tail loses its width, so phone cues stay centred and nearly dry. Loudness is
measured after all of it, so a cue that gains a tail or a drive is rescaled
onto its tier like any other.

Successive joins climb the C pentatonic by rate (1, 1.122, 1.26, 1.498, 1.682,
2), and the 2nd-place podium plays at 1.122, so the finale walks F, G, then the
fanfare's C. Phone cues keep their energy between 600 Hz and 4 kHz, which is
what a phone speaker plays. A phone plays every cue 6 dB under the
board: it sits in the player's hand, several sound in one room at once, and
the cues tuned by ear on a phone were tuned at that gain. The tiers are set
for the board, and a phone plays the whole ladder that much lower.

The minigames play the same phrase, and a minigame cue that means what a main
cue means quotes it, no louder. In Sketch a turn starts on the board with
`phone-open`'s single mallet on C, while the drawer's phone plays `phone-up`'s
call, and drawing starts with `open` itself. Each guess that lands rings a
bell on G, the award's first note, a step up the C pentatonic for each later guesser (G,
A, C, D, E, then G), and the guesser's own phone finishes it with two
bells, as the award does, starting on the bell the board rang for them and landing on the C
above it, without the thud. When the last guess ends the turn, the board's
`sketch-all` plays 110 ms after that bell and completes it up the C chord, C,
E and G to a C on top over a low C, starting from the first chord tone above
the bell. A near guess is G falling a step
to F, which does not resolve; a hint is one mallet on D; a wrong guess in the
chat is a dry knock on A, at the foley tier because it repeats; seconds 5 and
4 tick with `tick` and 3, 2 and 1 with `tick-last`, as the main countdown does;
time running out is `time-up` with less of its hall; a pass falls from the
drawing call's G through E to A over a low A, landing off home like every
cue where nobody scores; and the end of the match is the fanfare's pickup on G and a small
brass C chord. In Poker, all in is the call: two brass and timpani hits, C, then G 110 ms
later, the second a small slam on G. The win climbs the C chord in mallet
pings in the phrase's 110 ms steps to a glockenspiel C and E over a low C, and
a bust is the penalty's fall, E down to A, on muted trumpets over a trombone,
buzzing as the phone's wrong answer does, without the thud. A refused action
is `phone-refuse`'s tick with a second one a fourth under it, the clock acting
for you is two plain mallets falling E to A, a reaction is a pop up to a mallet
on G, the blinds rising are two vibraphone strikes on G (700 ms after a bust that lands
in the same moment, so they do not strike on its fall), the board's shot clock
ticks with `poker-tick` and its last three seconds with `tick-last` while a
phone's clock is silent, and a run-out's
drumroll is a snare roll that quickens and grows. Cards, chips and the pot are foley: a transient, a body and a short
tail, unpitched apart from the dealer button's knock on C and a check's double
knock falling from a low C. A card's sound in flight keeps its length, because
the table fits it to the flight. A card in flight is one low, soft whoosh: noise through a lowpass
under 400 Hz that swells and dies, with no bright layer and no held level,
because a bright band or a steady floor reads as static. The dealt card, the
fold and the turned card sit on the air tier, which is set where they were
tuned by ear, and the puft of a peeked card dropping back has its own level
for the same reason; a test holds the four to that shape. Tug of war's
knock is `stamp` a fourth up, C to F. Everything that plays on a phone (Sketch's
turn, guess and near-guess cues; Poker's tick, clock, refusal, reaction,
check, chips and cards) is centred and nearly dry; the board's cues follow the
stereo and room conventions above.

Two beds, and both follow the room. `groove` is the lobby: 90 BPM, a 16-bar
tune of ninth chords in C on a phased electric piano, a handchime ting
ringing into a long room, a felted marimba melody with a hook that comes back
every four bars, a fingered electric bass, a drum-machine kick as the beat
head, a soft shaker with a little swing and a click on the backbeat, played
from loops a layer per sound. Its intensity is how full the room is:
chords, ting and a sparse melody for one player, then the bass, then the beat
head, the shaker and a busier melody, then the whole pattern with its pushes,
ghost notes, fills and click, changing only at a bar line. `tension` is a
countdown: a pulse at 120 BPM with a clock tic on the backbeat, three seconds
on A and a fourth walking F, F, G, G back to it, and
its intensity is time running out, spread evenly over however long it lasts: the
pulse's filter opens the whole way down and something joins at every fifth, each
fading in over the fifth it starts. An octave joins half the off-beats, then the
other half, then the tic doubles, then a riser climbs the A minor pentatonic to
zero. The
pulse sits on the A below middle C, not an octave lower, because a television
speaker plays little under 150 Hz and the rise has to be heard on one. Both
beds are spread around a centred low end. In the groove the three chord tones
sit left, centre and right, the melody runs left to right by pitch, the shaker
alternates sides, and the bass and beat head are centred, the bass lightly
driven. In the countdown the pulse is centred and its octave, the tics and the
riser move either side of it. The chords, melody, shaker, click, pulse and tics
share the cues' small room, and the ting and the riser have the hall. Music is
levelled by its loudest moment as heard: the groove reaches 61 to 63.5 phon and
a countdown climbs from 52 to 63.5 in a straight line, mostly by getting brighter. A bed's
loudest moment stays at or under the foley tier, so a tick, a stamp or a join
over it is heard, and the riser is a quiet wash, because the last three ticks
play through it. A hero or event cue ducks it for its
own length. A countdown hands `tension` its whole length once, as a ramp,
starts it on a second, so the bed's pulse and the countdown's ticks share one
clock, and starts it on the step of its four-second pattern that ends the
pattern at zero: the last second is always F, F, G, G, `time-up`'s A resolves
it, and the last `tick-last` falls to A over the F.

The room's mix is one volume, a music switch and a mute. A limiter at -2 dBFS,
acting on the first sample over, guards the master; no cue's true peak reaches
it alone, and cues that can coincide (a late slam over `time-up`, a slam with
late knocks after it) stay under -1 dBTP through it.

---

## 5. Components

### Eyebrow — `.eyebrow`

The structural label above a block. Uppercase, tracked, `--dim`, with a rule that
runs to the end of the container.

```html
<p class="eyebrow">Standings</p>
```

The rule is the structure. **Do not number sections `01 / 02 / 03`** — nothing on
these surfaces is a sequence, so numbering would encode something untrue. The one
place ordinal position is real is the buzz order, and that is drawn as a
timeline, where position carries the actual milliseconds.

### Chip — `.chip`

A small piece of state. Never a control, never clickable.

```html
<span class="chip">6 players</span>
<span class="chip chip--open">Open</span>       <!-- a buzz is possible -->
<span class="chip chip--armed">Standing by</span> <!-- the arm delay of a buzz question -->
<span class="chip chip--won">Winner</span>
<span class="chip chip--barred">Amy out</span>
<span class="chip chip--data">150 ms window</span>
```

On the board the two come from `Wall.chip`: Open only while a press would be
taken, so never on a choice or closest question, after the countdown's zero,
or in a duel where both seated players have missed.

If it does something when you press it, it is a `.btn`, not a chip. There is no
hover state on a chip, and that is how you tell.

### Lamp — `.lamp`

Connection, at a glance. The dot carries the state and the word says it out
loud — a dot alone is ambiguous from across the room.

```html
<span class="lamp">
  <span class="lamp-dot is-on" /> Connected
</span>
<span class="lamp"><span class="lamp-dot is-off" /> Reconnecting</span>
```

A bare `.lamp-dot` (no word) is only for repeating rows, like the per-player
list on the host panel, where a word on every line would be noise.

A player whose phone is gone is **away** on the board standings, the lobby
roster and the phone dial: the name and score go `--dim`, the identity bar
halves, and an `away` chip (`.chip--away`) joins the row, all after a 2s grace
so a phone that blinks mid-question does not flicker. Away players keep their
rank; their score is still in the race. The board's players chip reads "2 of
10 players" when the two numbers differ.

### Readout — `.readout`

Any number that is data. Tabular figures and slashed zero. Add `--ms` when the
number is a duration, which turns it cyan.

```html
<span class="readout">1400</span>
<span class="readout readout--ms">+20 ms</span>
```

Scores are `.readout` but **not** `--ms` — a score is drama, not measurement.

### Votes — `.votes`

A nomination tally, counted in heads rather than digits: one dot per vote, drawn
from `<Votes voters={…} />` so all three surfaces count the same way. The dot is
CSS (`currentColor` with a soft glow of itself), never a glyph, because an
emoji has no face on every device. It sizes off the type it sits beside —
room-scale on the board, thumb-scale on the phone — and takes the colour of the
row it sits in rather than a swatch of its own, because "a crowd" is neither
drama nor measurement and the palette should not grow a third register for it.

```html
<span class="votes"><span class="vote"></span><span class="vote"></span></span>
```

A vote is never a `.readout--ms`; nothing about it is a duration. The host desk
is the one place a digit rides alongside, because that screen calls the close.

Each figure animates on mount (`fx-vote-drop-glow`), which is why `Votes` keys by
voter id: the arriving vote must be the element that mounts, and taking a vote
back must not restart the ones that stay.

### Setlist rail and builder — `.desk-rail`, `.setlist`

The setlist has two very different readers, so it gets two very different
treatments. The rail (`.desk-rail`, in the desk's top bar) says where the room
is right now — the block and its game, its beats (title, questions, scores) and
the blocks after it — and is always in view, because a host who has to open a
disclosure to learn what round it is will not do it. The builder (`.setlist`,
inside `SetlistPanel`) is setup, not play: it lives in the Games drawer, one block per row with its own game — a quiz
mode, or a minigame, which is one visit and drops the quiz fields — and for a
quiz block its question count, value, pack and duel rule,
reordered with `↑`/`↓` rather than drag, because a game night's setlist is short
enough that two buttons beat a pointer library. The block the room is running
rails brass (`.setlist__block.is-here`) — the same colour the board uses for a
leader — so scrolling the builder mid-game still shows which row is running.

The board gets one chip, not the strip. It names the mode and the actual
positions: `Quizbowl-lite · Block 2/3 · Question 1/2`. A minigame block names
the minigame and block without a question count. This chip is 1.2 times the
board chip size and in chalk rather than dim, but stays at the top-left edge
so it does not compete with the question in the middle of the stage.

### Button — `.btn`

```html
<button class="btn">Next question</button>
<button class="btn btn--primary">Arm</button>       <!-- tungsten -->
<button class="btn btn--go">Correct +100</button>   <!-- brass -->
<button class="btn btn--no">Wrong −100</button>     <!-- tally -->
<button class="btn btn--ghost">Undo</button>
```

Add `.btn--major` for the three controls the host presses all night. They get
display type and roughly triple the visual weight of everything else on the
panel. **At most three majors on a screen** — if everything is major, nothing is.

### Key hint — `.key`

Rides inside a button and names its shortcut. Every host control that has a key
shows it; a shortcut nobody can discover isn't a feature.

```html
<button class="btn btn--major btn--primary">Arm<span class="key">Space</span></button>
```

### Field and input — `.field`, `.input`

```html
<label class="field">
  Value
  <input class="input input--num" type="number" />
</label>
```

Inline, the label is uppercase and tracked like a chip; the input resets to
sentence case, because you type into it. This is the form for a control riding
in a bar or a setlist block, where the label is a tag on the control.

Inside a game fold (`.host__game`) the same class is the desk grammar: one row
per control, the label a sentence in chalk at `--t-sm`, the control in one
column for every fold, and the reason or unit a dim `--t-xs` line beneath.

```html
<div class="field">
  <label class="field__label" for="answer-window">Answer window</label>
  <span class="stepper">…</span>
  <span class="field__hint">Seconds; 0 means you end a stall by hand</span>
</div>
```

`NumberField`, `ToggleField` and `ChoiceField` (`client/GameSettings.tsx`)
render it; an option's `hint` in its schema is where the reason lives, so a
fold and a setlist block read the same spec. The row is a `<div>`, not a
`<label>`, because a label's click lands on its first button.

### Toggle — `.toggle`

A checkbox drawn as a switch: a short rail with a square knob that slides
right and turns brass when on. Tight corners like every other control, so it
reads as equipment rather than a phone setting.

```html
<input class="toggle" type="checkbox" />
```

### Stepper — `.stepper`

A number you adjust far more often than you retype. Both the buttons and the
field stay live — the buttons for speed, the field for a big correction.

```html
<span class="stepper">
  <button class="btn btn--ghost">−</button>
  <input class="input input--num" type="number" />
  <button class="btn btn--ghost">+</button>
</span>
```

Score steppers move by the current question value, not by a fixed 100, because
that is the amount a host is actually correcting.

### Row — `.row`

One competitor, one line. The left border is the identity colour and is the only
place identity colour appears in a list.

```html
<li class="row" style="border-left-color: var(--id-3)">
  <span class="row__label">Bea</span>
  <span class="row__score readout">1400</span>
</li>
```

`.row.is-lead` for first place: brass border, warm fill. Wrap rows in `.stack`,
which handles the list reset and gaps.

### Standings dial — `.dial`

Phone only. Three rows through a recessed window: you and the players directly
above and below. First place shows the top three, last place the bottom three,
and a phone that is not in the standings shows the top three. The window never
scrolls, because a list that scrolls beside a buzzer steals presses, and it is
always three rows tall, so the housing under it never moves when the order does.

```html
<div class="dial">
  <ol class="dial__list">
    <li class="dial__row is-mine" style="--id: var(--id-3)">
      <span class="dial__rank rank rank--2">2nd</span>
      <span class="dial__name">Bea</span>
      <span class="dial__score readout">1400</span>
    </li>
  </ol>
</div>
```

Identity colour is the left border, same rule as `.row`, and scores are
`.readout` but never `--ms`. Each row leads with its ordinal in the whole
field, not in the window: 1st, 2nd, 3rd in brass, silver, and bronze, the rest
in `--dim`. Players tied on points share one place. Your own row (`.is-mine`) is larger, in `--chalk`, on a raised
band; the neighbours are `--chalk` mixed toward the stage. A row that changes place slides
(`useFlip`), and one that enters the window pops. While the finale is being
called the rows are held back and the window reads "Watch the board", so the
phone never names a place before the board does.

### Scores beat — `.beat`, `.beat-phone`

The standings moment that closes every block (`ScoresBeat`, `ScoresPhone`).
Each step has one subject and the eye runs down one path (§1, "How a frame is
read"). While it is up the
board's sidebar is off screen, as at the finale and on a title card, and the
rows sit on the wall's centre axis under the beams; it comes back already at
the new scores when a question next takes the wall.
The corner's block chip is hidden for the beat, so the wall never names the
next block before its title card does. The corner's players chip is hidden on
a title card, for the beat and at the finale: the cast, the rows and the
podium already say who is in (§1, "One fact, one home").
Up to six rows stand in one column; seven to twelve in two, filled top to
bottom. A row is a `.row`: the shared place, the name in Big Shoulders over
its identity bar, the score as a readout. Gain chips share one x and scores
one right edge.

| Step | What shows |
|---|---|
| `rows` | "After Tug of war" over the standings (mono at 1.3× the board chip, `--chalk-rest`, so it reads from the sofa) as they stood before the block; rows rise in top to bottom. After a match the first rows lit are the match winner's (several winners light together), so the result the room just saw lands on its rows before any gain counts; the leader's row lights at the climb |
| `count` | One row at a time, from the lowest final score up, so the row that ends highest counts last and the eye is on it when the climb starts: its chip pops ("+700" brass, a loss tally) and its score counts up, and once the count has landed the chip steps down to an outline in the same colour; its name and score are full chalk while it counts, and a counted row keeps a brass tint until the step ends. Each row counts for at least 0.3 s (`countSlotMs`), so the step lasts as long as its gainers need |
| `climb` | Rows slide to their new places, the one landing highest landing last; a row wears its new place from the start of the climb, so the row travelling up already says "1st", and shows ▲n or ▼n (half the row's size) as it lands; `scores-rise` runs up with them. From the climb on only the chip marks a gain, so the top is the one lit plate. From the start of the climb the light is on the row that ends on top and rides up with it, so the eye travels with the riser; the row it overtakes gives up its brass as the climb starts. Only the row that ends on top lifts as it travels; every other row slides flat, so two columns never show two lifted plates at once. Climbing rows are drawn in the order they land, the highest over the rest, so of two rows that pass each other the one climbing further is on top; a row that drops in rank dims while it is passed (`--beat-sink`), so a half-covered name never reads as a second name. A block that changed no row's position skips this step (`still` on the beat) |
| `call` | One call directly above the top row. The call rises in as the light swings to it, so the beam never lands on empty wall, and the call hits (the name's slam, `scores-leader` and confetti) as it lands (`BEAT.swing`). The name slams down from its top edge, so it never crosses the line over it. A new sole leader: "New leader" over the name at hero scale in its colour, under the gold light, with a small confetti burst from both sides of the name. A tie at the top: "Tied at the top" over the names, gold, `scores-tie` when the tie is new. A climb of two or more ("Cy climbs to 2nd") or the plain state ("Ada leads by 400") is one line under the show light, `scores-settle`, at the match winner's line size (0.6 of the beat's hero, fitted to the wall), so the call is the largest type on the wall in every form. In a call, the names carry the colour and the joining words ("&", "climbs to 2nd") stand at 60%; a match winner's "won the match" is full chalk, because that line is the whole call. The gain chips and rank moves of rows the call does not name dim, so only the called row's ▲ reads at full brass |

**Light** (§1, "The light lands on its object"). The beat marks its object for
the rig (`data-rig-target`, §4 "The rig"): after a match the whole table until
the climb (a beam on a lower row ends on the rows above it, so it would read
as theirs), otherwise the top row, then the call. The top row takes the beam only while it
leads with a score above zero, so a wall where nobody is above zero has no beam
and no brass. The beams end on whatever occupies the band under them and never
on the empty band. A row's name and score are full chalk (`is-lit`) only on
the match winner's rows until the climb, on the top row before the call (every
row tied at the top, and they share one lit face; after a match, from the
climb), on a row while its
score counts, and on the rows the call names; every other row's stand at 60% (`--beat-unlit`). A row the call does not name is quiet and carries no frame; under a match winner's call the leader's row lights as the top once the call has landed (`BEAT.swing`), so a lit plate always means the lead and the win is read first, and the winner's row carries its name in the winner's colour, the same word in the same colour as in the call. The row that climbs to the top travels above every other row, and the call's small line stands over its confetti. The call
takes the gold light as a soft bloom behind its words, with no panel edge, and
"After Tug of war" fades as a leader or tie call lands directly under it.

A block that paid nothing plays `rows` then `call` only, and its call names
the match's winner over "Standings unchanged". The winner's line is the largest type on the wall (0.6 of the beat's hero size, fitted to the wall's width) and the rows under it are sized from the wall's width at 3.75vw, so a row name stays about two thirds of the line on every wall and the eye takes the win before the lit top row. "Standings unchanged" is full chalk, because it is the line that squares the winner above with the leader below. About 1.3 s before the beat
ends the rows leave from last place to first (in two columns the right column goes before the left, so the last rows standing are the leaders and never two unrelated tops), the call stands alone, and the next moment
takes the wall when the beat is over.

The phone shows one column under its bar: the gain at the largest size, whole
and at the cut, so the phone is never nearly empty ("+700", or "No points this block"; when the block paid
nobody, "You won the match" in the gain's gold, or "Bo won the match" as a small line so the player's own place leads), then the place and
its move once the wall's rows have finished re-ordering in `climb` ("2nd ▲2"), then the gap in words at `call` ("400 behind
Ada"). The gain does not count up on the phone: the count is the wall's. The dial is hidden and the bar holds the old total until the player's own gain has counted in, then shows the new one without animating, so
one thing moves at a time. A team night shows the team's line.

Reduced motion: rows do not travel or rise (they come up together, so the
beam never lands on a row not yet drawn) and each step simply appears, on
the same clock and in the same order. In `count` each row still takes its turn
from the lowest final score up, its chip and its new score cutting in at its
slot with no count, and a phone's bar changes at its own row's slot.

### Spoken line — `.board__spoken`

What the judge heard, quoted on the board: the transcript of the leader's
spoken answer, in curly quotes, in the display face at `--t-xl` like the rest
of the stage (a body-face size reads across a room as a footnote). It types
out a chunk at a time in `--dim`, holds `--verdict-hold`, and only then eases
to brass (`is-hit`) when it earned the points or tally (`is-miss`) when it did
not; the award stamp lands on that same instant (`settleMs`). A colour on the
first chunk would give the verdict away before the room has read the line. An
empty transcript reads as "no answer", which is itself a verdict.

```html
<p class="board__spoken is-hit">“photosynthesis”</p>
<p class="board__spoken is-miss">“respiration”</p>
```

It lives in `board__above`, above the award stamp, because evidence belongs
with the payoff: the room reads what was said and what it scored in one
glance. The three-band layout keeps the hero name pinned at centre, so the
line arriving or leaving never moves it. And it outlives a rebound the way
the award does — a wrong answer hands the question to the next in the order, the
collection window is gone, but what the first player said is still the story
the room is reacting to. It stays up until the rebound's first press, when it
would sit above the new answerer's name, or until a held rebound opens, when
the clue resumes under it; the next arm clears it in any case.

### Chat — `.sketch-chat`

A stream of what the room is typing, the way a stream's chat overlay runs:
Sketch's guesses on the board. `SketchChat` in `client/SketchParts.tsx`; the
rules it runs on are pure functions in `client/sketch.ts`.

**How it looks.** Its own column beside the drawing, as tall as it (the
drawing takes the width it leaves), so the room guesses from a clean picture.
It holds wrong guesses only; a right guess is a plate in the got-it rail above
it. Each line is one line tall (a long guess ends in an ellipsis): the name in
its identity colour, bold display caps, then the text. Every line sits on its
own backing of `--stone` at 55%, translucent over the wall. The type
scales with the column's height.

```html
<div class="sketch-chat">
  <ol class="sketch-chat__list">
    <li class="sketch-chat__line"><span class="sketch-name" style="--id: …">Bo</span> barn</li>
  </ol>
</div>
```

**How it moves.** One list, bottom-anchored, and it moves like a train of
carriages:

- **Deque.** `pushChat` adds new lines to the back; past ten it drops the
  oldest. Order never changes, and nothing fades mid-column. The column shows
  whole lines only: a line that no longer fits under the rail fades out
  (`.is-cut`), with no mask at the top.
- **Train.** A new line pushes every line above it up one slot together. Each
  line slides from wherever it is drawn right now (`chatStarts`), so a line
  arriving mid-slide continues the motion instead of restarting it. A new
  line joins exactly one gap behind the line it follows, even while that line
  is still moving.
- **Wipe, not fade.** A dropped line leaves the flow but stays in the list
  where it was, finishing its slide. Each frame it is cut off at the top edge
  of the line rising into its slot (`wipeCut`), so the two never overlap and
  nothing lingers. It is removed when the slide ends: a line is gone when it
  has slid out, not when the deque lets go of it.
- **Timing.** A slide is 260 ms on `--ease`. One that starts mid-slide ends
  about when the current one would, plus a quarter slide, never longer than
  260 ms and never shorter than 90 ms (`chatSlideMs`). A burst moves faster
  and still settles on time.
- **Measure against what does not move.** Positions are read against the chat
  column, never the list: a bottom-anchored list moves as a whole while it
  fills, and a line's place in it does not, so measuring against the list sees
  no motion and snaps. Start a transition's first value before the forced
  reflow, or the browser has nothing to animate from. Frames arrive many times
  a second; only a change to the lines may start a slide, or every frame
  restarts it.

**How to test it.** The rules are pure, so they are unit-tested by simulation:
`client/sketch.test.ts` models bottom-anchored slots on the real `--ease`
curve, runs seeded random bursts through `pushChat`, `chatStarts`,
`chatSlideMs` and `wipeCut`, and checks every 5 ms of simulated time. Lines
never come within the gap of each other, a new line starts one gap behind the
line it follows, a dropped line never reaches its neighbours, and everything
comes to rest. When changing the rules, break one on purpose and see the test
fail. The simulation cannot see the DOM layer (what is measured against what,
transition start values, frame ordering); a change there still wants one live
look under `npm run sim-sketch`.

Reuse it for any list the room watches fill in real time.

### Sketch board — `.sketch-frame`

From the first drawer's choice to the match's end the board is one picture
(`.board.sketch-turn`, `Wall` in `SketchBoard`; parts in
`client/SketchParts.tsx`, rules in `client/sketch.ts`): a head row, the canvas
under it and one column to its right, each in the same rectangle in every
step, so nothing cuts to another layout. The head row stops at the canvas's
right edge and carries who draws, the blanks and the seconds left. The blanks
are centred on the canvas whatever the drawer's name is, and a hint letter
stands on its blank in the display face, uppercase, as the reveal word will
(`.sketch-blanks`, on the phone too). Beside the canvas `.sketch-column` runs
the wall's full height: the got-it rail or the Sketch points on top, the chat
under the rail, the small join code at the foot. Only the ready screen before
the match ("Next up") is another layout, with the night's standings beside it
(`SketchStandings`).

- **Choosing** (`.sketch-frame.is-idle`). The canvas is empty and unlit, and
  the drawer's name is chalked on it in the drawer's colour
  (`.sketch-easel__who`, entering with `fx-rise`). The head row's left slot is
  empty. In the clock's place stand "Choosing a word" at 60% chalk and the
  count as the numeral in half-strength cyan (`.sketch-wait`), right-aligned in
  a two-digit box, so the numeral ends where the drawing clock will stand and
  the label holds still as the count drops to one digit. The column
  holds the Sketch points at rest. At the cut from a reveal the canvas
  changes first: the drawing and its band are wiped in one cut and the name
  rises on the empty canvas. "Choosing a word" and a lit leader's row coming
  to rest follow two beats later (`--base` twice), as cuts under reduced
  motion.
- **The drawer's name.** It stands in one place at a time. When the word is
  picked the work light comes up on the canvas first and the clock starts,
  with the name still on the canvas and the head slot still empty. The
  Sketch points hold the column for that first beat (`justPicked`, whose
  `PICK_HOLD_MS` equals `--base`), then the got-it rail and the chat take
  their place, the rail fading in at the swap (`fx-fade`), so the column is
  never empty. At the first stroke the canvas name fades and "EVE draws" comes up in
  the head row's left slot in the same instant and over the same time
  (`.sketch-who`, `.is-gone` on whichever is out); under reduced motion it is
  a cut. The move happens once a turn: clearing the canvas later does not
  bring the canvas name back. At the reveal the head slot says "EVE drew"
  only when something was drawn and the drawer did not pass, since a pass
  names the drawer on the band.
- **Got-it rail** (`SketchGot`, `.sketch-plate`). Each right guess stamps in a
  plate (`fx-rubber-stamp`) on an opaque `--raise` ground with a brass edge,
  one line: the place, the name in its identity colour, the time as a grey
  readout with no plus sign (a plus reads as points), and `+points` in brass.
  Cyan belongs to the clock alone.
  A plate's size follows how many rows have landed, not how many players are
  in the room (`plateStep`): large to six rows, mid to nine, then dense, where
  the place and the time drop out and the plates' brass edges step down to a
  hairline, so a full stack never outweighs the drawing or the holdout. All
  plates step down together. The rail
  takes the room of its rows and the chat takes the rest. The last row names
  who is still guessing (`.is-rest`, chalk on `--panel`); two or fewer stand
  in their colours on a row of the first plate's height however many plates
  are above it (`.is-few`), and past four names it counts them
  (`whoLine`). The row has one form at every count: centred, names joined by
  a dot, then "still guessing". The easel pulses brass once for each right guess
  (`.sketch-easel__pulse`).
- **Clock** (`SketchClock`). The seconds at the right of the head row are the
  one statement of the time (section 1, "One fact, one home"); no bar repeats
  it. While more than a third of the turn is left the numeral rests at half
  strength (`.sketch-frame.is-rest`); it stands in full cyan for the last
  third, beats on each of the last five seconds and turns `--tally` for 3, 2
  and 1 (`LAST_SECONDS`).
- **Reveal** (`.sketch-call`, `revealTone`). The word slams on a solid
  `--panel` band across the foot of the picture, so no stroke shows through a
  letter, with the outcome's stamp on the band's top edge. The drawing
  shrinks to 62% from the canvas's top edge (`.sketch-ink__art`), so the whole
  picture stands above its word. One thing
  first:
  the head row's blanks clear at the reveal, so the band states the word once
  (§1, "One fact, one home"). When the last right
  guess arrives in the same frame as the reveal, its plate stamps first and
  the band waits one stamp and a beat (`.is-late`, `--sketch-late`); the
  drawer's plate then waits for the band, so the word lands before it. Tone
  follows the outcome. Somebody got it: brass word,
  a brass "N got it" stamp, a brass edge. Time ran out on nobody: chalk word,
  a `--tally` stamp and edge. The drawer passed: the word at 70% chalk and a
  dim line, no gold and no red, so a skipped turn sits below a scored one. After 400 ms the drawer's payout joins the rail as its own
  plate (the pen, "drew"); after a time-up the last row names who missed, dim
  (`.is-missed`). At the reveal the rail's heading drops its count, which the
  stamp on the band states: it reads "Points this turn", or "No points this
  turn" when nobody scored. The stamp stands clear of the word's cap tops by
  at least half its own height, and on a board under 800 px tall the drawing
  shrinks to 54% so the stamp never touches it.
- **Sketch points** (`SketchPoints`, `.sketch-tally`). The match's totals
  stand in the got-it plates' slots and sizes (`plateStep` by row count) as
  quiet rows: `--panel` ground, a hairline edge, the name at 80% so every
  identity colour still reads, the place and the total in `--chalk-rest` (at the rows' 60%) so they
  stand below the darkest identity colour and the names lead each row.
  The first three places are marked once any score is above 0, tied scores
  share one (`placed`), and the densest step drops the places. While no row
  has a place (every score 0) the place column closes, and it opens as the
  rows slide, its places fading in once they have slid (`.is-unplaced`). The column's
  row gap never falls under `--s4`, and on a board up to 640 px tall the
  densest slots shrink a little, so twelve rows stand clear of the join code. A total never
  wears a plus sign (section 1, "Every act runs in four beats").
- **Count** (`revealBeat`, `turnBefore`). The standings beat runs inside the
  reveal step. The turn's plates stand until they have been read (2.4 s into
  the step); then the column changes once, from the plates and the guesses to
  the Sketch points as they stood before the turn. From 3 s the totals count
  up to what the turn paid (`ScoreChange`) and the rows slide to their new
  order (`useFlip`), at rest about a second before the step ends. A plate's
  place ("1st") changes when its row arrives (`--rank-slide-dur`), as the
  newly lit row does: a plate whose place changes shows none while it travels,
  so no plate shows a place it is leaving or one it has not reached. The word
  stays on its band throughout, and hands the light over when the column
  changes: the band darkens (its stamp and edge to 45% brightness, the word to
  35%, kept opaque so the edge never shows through the stamp), the drawing goes
  to 50%, the canvas's edge to 60% and its glow goes, and "EVE drew" in the
  head row steps to 60%, so the column leads (`.sketch-frame.is-counted`). The beat is read from the frame's clock, so a
  board that loads mid-reveal lands in the right half, and at the cut to the
  next drawer the column is already at rest and does not count again.
- **Lead change** (`leadChange`, `.sketch-plate.is-lit`). When the count puts
  a player into first place who was not there before the turn (every newly
  first player on a tie; on the first turn whoever leads once a score is above
  0), that row lights as it arrives: a brass edge and wash, the name at full
  strength, the place in brass, the total in `--brass-lit`, and one
  `fx-flash`. It stays lit until
  the reveal step ends and rests with the others when the next drawer
  chooses. It has no sound of its own. Under reduced motion the row lights with
  the totals, with no flash at all.
- **Win** (`.sketch-frame.is-win`, `.sketch-win`, `winLine`). The match ends
  on the same wall. The canvas's drawing is wiped, and its panel, edge and
  wash fade out together with the Sketch points and their heading (the same
  `SketchPoints`, faded to 0, so no row remounts, lights or flashes on the
  way out). The win stands alone on the dark wall, and the night's scores
  beat that follows carries the standings. The join code stays in its corner
  at its usual 45%. The call reads name first: the winner's name stands on
  the wall's centre line (the middle of the screen, where the night's scores
  beat rises next) in `--brass-lit`, centred by its ink rather than its letter boxes (a name
  like "CY" whose first letter carries more side space is moved by half the
  difference, `inkShift`), at the smaller of twice `--t-hero` and
  what fits the wall's width less `--s6` each side, landing with the hero
  slam the reveal word uses, so a long name stands much smaller than a short
  one. Its line lands under it a beat later, on the same axis, at the
  stamp's own size, and states the margin over second place ("Wins Sketch by
  72"; "Wins Sketch" for a lone player; "Share the win" on a tie for first).
  A shared win stacks the names one per line in the one element, with no
  "&", all at the size the longest name allows, and the stack is also capped
  so it fits between the join code's top and that height mirrored above
  (`--lines`), which keeps a two-name tie clear of the join code on a small
  board. A name of several words wraps at its spaces, balanced. When every
  score is 0 "Match over" stands alone on the same centre in chalk, with no
  line. The name, or "Match over", carries `data-handover-headline`. The
  win starts on the match's last frame (the `over` step), the one that plays
  its cue, and the results that follow change nothing on the wall. A phone
  on that frame says "Match over" with no turn outcome under it.
- **Light.** Sketch is a drawing board with a room guessing at it, and it has
  no stage rig (section 1, "Each game is its own world"). While the drawer
  draws, the canvas takes a work light in the drawer's colour: a wash that is
  strongest at the top and a small spill at the edge. Each right guess pulses
  the easel brass, the last seconds turn the numeral `--tally`,
  and at the reveal the work light goes out: the easel's edge and the band's
  wash take the outcome's colour, and a pass stays neutral. While a drawer
  chooses the canvas is unlit, and at the win it goes dark. Text off the
  lit object steps down to about 60%: the Sketch points, the guesses, the
  places and times on the plates, "still guessing" and the holdout row past
  two names.

### Sketch phone

- **Drawer, sideways** (`.sketch-side`). Beside the canvas, top to bottom: the
  bar with the clock in it (`PhoneClock`: chalk seconds and a dim "SEC",
  `--tally` in the last five), the word in brass, the got-it pips, the latest
  wrong guess as one line that swaps in place (`MissLine`), two small hold
  keys (clear, pass), and Undo as the largest key at the bottom where the
  thumb rests. Every part has its height from the first frame.
- **Got-it pips** (`GotPips`, `.sketch-pip`). "Got it · 3 of 5" and a pip for
  each guesser in a stable order: an outline until that player has the word,
  then filled in their colour with one pop. Up to six guessers a pip carries
  the name; past six it is a dot.
- **Guesser** (`GuessForm`). A wrong guess of the player's own shakes the
  field once; the line under it keeps the last three tries as struck-through
  text with no box (a box reads as a key), or "So close: word" in tungsten for
  two seconds. The field and Send never move. A right
  guess replaces the form with `+points` at hero size in brass, counting up,
  over the place and the time (`RightGuess`); until the turn ends the picture
  stays live above the pips and the room's latest wrong guesses (`MissFeed`).
- **Page.** Every screen but the sideways drawer's is a state of the title
  phone's page, as in the other minigames: the bar, then the title sheet
  (`TitleSheet`: eyebrow, the game's name, the stakes) whose line says what
  the board says and what to do now ("Choosing a word" over the drawer's
  name on the card, "Eve draws.
  Type your guess.", "You got it. Wait for the reveal."), then the clock and
  the card.
- **Word choice.** The sheet's line is "Choose a word to draw"; the sideways
  note sits in the card above the three words, in chalk: it warns of a full
  turn of the screen.
- **Reveal and results.** The sheet's line is the board's call in its tone:
  "3 got it" in brass, "Nobody got it" in `--tally`, "Eve passed" in chalk,
  and the word under the picture is brass only when someone got it, as on
  the board. Under the picture this player's own result stands in one line: a
  guesser's points and place at title size in brass (`+81 · 2nd`), "Missed
  this one" dim, "No points this turn" after a pass, or for the drawer
  "+60 for your drawing". The results are `MatchResult`, as in the other
  minigames, with "Match over" when nobody scored.
- Blanks wrap between words, never inside one (`wordSpans`).

### Title card — `.title-card`, `.title-phone`

The card that opens every block, quiz or minigame, on the board and every
phone at once: `TitleCard` in `client/TitleCard.tsx` and `TitlePhone` in
`client/TitlePhone.tsx`, both drawn from `Wall.title`.

**What it shows.** On the board, inside the quiz wall under the `house` light
with the rig, status chips and sidebar in place: the running order strip
(done blocks ticked and dimmed, the current one outlined, a window of
seven with `+N` either side), the eyebrow ("First block", "Block 3 of 9",
"Next"), the name at hero scale in tungsten (the one focal point, sized to fit
the wall on one line), the goal, the stakes chip, then the cast: one plate per
player in their colour with a Ready lamp, grouped under each side's name and
colour ("vs" between two sides, crews in a grid of even columns whose rows stand about three times as far apart as a crew's own two plates, so each crew reads as a pair; a group with no colour keeps the space of a side's rule, so its plates stand level with the sides'), a member's
role as a small word on the plate. A coloured side's name stands over a rule
in that colour as wide as its plates, because plates wear player colours and
only the rule says whose side they are on. A stakes line with a comma breaks
at the comma, on the board and the phone (`Clauses`). The foot says what the card waits for, led by the Ready
count while the match collects Ready: then the count is full tungsten and
larger, and the name steps down to 0.7 of its size, because the room is now
waiting on the plates and the count. An away player's plate keeps its colour
at half strength and says "Away" in `--chalk-rest`. The setlist chip hides while the card is
up. On the phone: the bar, eyebrow, name, the player's side directly under the
name ("You’re on Red with Ada and Nia", "Crew 2 · gunner, with Ada"), the
phone line and the stakes, then the plunger: lit "Ready?" while the match collects Ready, unlit "Wait"
with the card's wait line otherwise. The phone's stakes are a brass line with no outline, so an outline on the phone always means a button. The phone's name lands with `fx-zoom`
from its left edge when the card's block changes. It fits 360×640 without scrolling, the
plunger as large as the lobby's Test buzzer.

**Ready.** The card collects Ready when `readyAsked` (`shared/legality.ts`) says
phones have a Ready button: the night runs itself and the game is not Poker.
The desk's count follows the same function, so the two agree. With a host
driving, plates carry no lamp, the foot has no count and the phone's plunger
is the unlit "Wait". The plunger asks "Ready?" and, once pressed, says "Ready"
on a sunk dark dome (`placed`, latched), with no sunburst, so it reads as
pressed down rather than as a second invitation. A press toggles the player's Ready. On the board the plate fills
in its colour and is pressed in place (`fx-squash`: a plate already on the
wall never leaves it to light), its lamp goes hot and the count steps; each
new Ready plays one `stamp` through `playSpaced`, and the card plays no other
sound. Where a cast has coloured sides and a group still to pick one, a phone
in that group has an unlit plunger that says "Pick a team" over "Join a team above" and its
part's buttons are the lit ones; once the player has a side, the part's
selected buttons are outlines, so the plunger is the phone's one filled warm
shape.

**Eye path** (§1, "How a frame is read"). Everything sits on one vertical axis, the centre of the whole wall
under the point where the beams meet: the sidebar is off screen while the card
is up, and the join code keeps the bottom-right corner. The name is the largest and brightest
thing on the wall; goal and stakes stack tight under it; the cast is one
balanced mass under those (two sides flank the axis with "vs" on it, crews
and the Poker table centre on it); the foot is last. The stakes chip is the
only brass on the wall, plates carry colour with less light than the name,
and the running order is the quietest thing: small, unlit, above the name.
Nothing off the path moves or shines: the join code is small and dim (Board, §7).
The name is the rig's object (`data-rig-target`; §1, "The light lands on its
object"), and it alone is at full strength: the goal and the foot stand at
about 60% chalk while the card is up.

**Entrance.** Three beats when the card's block changes: the name lands first,
whole and on the axis (`fx-zoom`, from `--title-name-at`), while the running
order and eyebrow fade in place; the goal and stakes rise under it; the cast rises
from the axis outward from `--title-cast-at`, `--title-cast-step` apart, and
the foot follows the last plate. The cast starts after the stakes have risen.
A card that follows a scores beat skips the name's wait (`--title-early`), so
the stage the beat clears holds its next name at once: the name is whole and
sharp in the card's first frame and flares (`fx-flash`) instead of zooming in
from a blur, so the lit stage is never empty where the call stood.
A card a match hands to directly (a match that paid nothing and named no
winner has no scores beat) waits for the match's held call to leave
(`--title-lead`, the close's dim and rise; Handover below): then its running
order, eyebrow and name come in together, the name whole where the call stood,
so the call never reads as the card's name under its eyebrow. A state update, or the match opening under a
card already up, does not replay it: the cast regroups into its sides in
place. Under reduced motion the card is simply there.

**What a game adds.** Its registry row in `client/minigames.tsx` may carry
`title`: `under` (a part under the goal on the board), `cast` (its own cast
layout, placing the shared plates) and `phone` (a part under the phone's name,
in place of the phone line and side). Poker draws the cast round an oval
table in seat order and three gesture pictograms (`client/PokerTitle.tsx`);
Phantom Ink puts its team pick on the phone.

### Handover — `.handover`

The change between the stage and a game's world (§1, "Each game is its own
world") is one device for every game, and both layers cross on opacity only:
no slide, no zoom, no per-game rule.

**Title card to match.** The wall dims to black around the block's name
(`HANDOVER.narrow`), then the game's world comes up under the name
(`HANDOVER.cross`), which stands whole over it, as a film's title stands over
its opening shot, and leaves last in a short fade (`HANDOVER.leave`). The
world stays dark in a soft ellipse around the held name, so the name stands on
quiet ground and nothing of the world touches it. The
world is dark while the stage is lit. The count-in waits for the opening on
the board and the phones alike (`countIn`): no numeral while the name stands,
then 3, 2, 1 in even steps over what is left of the countdown, and the phone
reads "Starting" until its first numeral. The match clock and the cues do not
wait for it.

**Match to scores beat.** The game's world dims to black around its headline
(`HANDOVER.dim`), the stage and its beams come up under the held headline
(`HANDOVER.rise`), and the headline fades over the end of that rise
(`HANDOVER.drop`), so it has gone when the first standings row is drawn: a
name is never replaced in place by another player's row. The rows of a beat
that follows a match wait for the stage to rise (`scoresLead`). While they
wait, the beat marks the held headline's box for the rig, so the light comes
up on the headline wherever its game drew it, and leaves it as it starts to
fade (`HANDOVER.drop`), so the pool reaches the table with its first row.

While a headline is held it is the only thing of its side still drawn.

The headline a game's result is held on is its largest line of type, or the
one element it marks `data-handover-headline`. Bow, Tank battle, Tug of war, Sketch and Poker
mark their whole call, the winner's name first with the line that says what
they did under or beside it ("Red / wins at the mark", "Cy / Wins Bow by 40",
"Bo & Cy win", the champion's name with "Takes the table"), or the line that
stands for it ("No hits"), so a held name always carries its verb. A Tank
draw holds "Draw" with the crews and their scores under it, so the lit word
never stands alone and reads as an order to draw.

**Phone.** One dissolve of `HANDOVER.phone`: the next page is whole under the
old one as it fades. No light.

Under reduced motion, and in a frozen review, both boundaries are cuts, and
the scores beat's rows are there at the cut. The rows' wait runs from the
board's own change, so a board that gets the close late still sees the stage
rise first, and a row still rising when the count begins finishes its rise; a
board that joins a beat after its rows were due (a reload) has no change to
wait for and brings them up at once. A board that joins during the count
takes each row up where the wall has it (counted, partway, or still to come,
with no chip popping for a count already under way), and one that joins
during the call shows the call already landed.

### Set dressing — props on the studio floor

The studio has props. A game that needs a world of its own (a minigame keeps its
own table rather than the quiz's frame) builds it from these, in the house's
parts and colours, rather than inventing a new look. Each recipe below carries
the rules that make it read right.
Phantom Ink is the reference build (`client/InkParts.tsx`, `client/style.css`).

#### CRT screen — `.ink-screen`, `.ink-set`

A television in the studio: content shown as signal on a tube. Layers, bottom to
top:

| Layer | What it is |
|---|---|
| Tube | `--screen`, a dark radial, inside curved corners and an inset shadow. |
| Signal | The content. Ink and lettering carry a faint phosphor glow (`--phosphor`). |
| Snow | One noise layer across the whole tube (`::after`). |
| Live | The glow and refresh band of whatever is live right now. |
| Glass | Scanlines, an overhead sheen and a vignette over everything (`::before`). |

- **One tube, one layer.** Whatever belongs to the tube spans the glass edge to
  edge and is feathered on every side. A glow or band cut to an element's box
  shows the box, and the eye reads it as an overlay.
- **Bound to what reads, not to the box.** A row reads from the baseline above
  to its own baseline; its box sits lower. Place the live layer to match what
  the eye sees, and let a band fade out at the line.
- **Light is overhead and centred.** An off-centre sheen makes everything under
  it look lopsided. Measure brightness left against right when something looks
  off.
- **Snow is no signal.** One layer, thick where nothing has been written and a
  faint grain (`--snow-floor`) under what is on air, the change feathered over
  half a row. Never snow in separate boxes.
- **Signal arriving** opens like a CRT line and settles with a slip
  (`ink-tune`), once.
- **Live** is a slightly brighter tube and a soft refresh band: thin, one
  peak, rolling slowly (5.2 s). A block cursor blinks only where slots are
  fixed, as with typed letters; freehand has no next slot, so it shows the beam,
  a white-hot dot at the pen's tip, only while ink is going down.
- **Lettering on the tube** goes through the pixel grid (`#ink-px`), so it
  reads as the set's own type without a third face.
- **The set** is a bezel with a chin: a label, a roster, and a pilot lamp lit
  tungsten when it is that side's turn. Angle sets a few degrees toward the
  room. The chin never widens the set (`contain: inline-size`): a name
  shortens, and names that do not fit become "+N".
- On a phone the screen stands bare and takes the height that is left, its
  rows sized to fit; a lone row is its own glass.
- Snow, tune-in, band and blink hold still under reduced motion.

Tunables sit together in `style.css`: `--scan-alpha`, `--snow-alpha`,
`--snow-floor`, `--phosphor`.

#### Paper and pencil — `DiscardSlip`, `.ink-slip`

Paper props on the set: notes, slips, cards.

- **Paper is a prop, kept dim** (`--paper`) so it never outshines a screen.
  Type is `--typed`, pencil is `--graphite`.
- **Torn, not cut.** A `clip-path` edge: small teeth where it was ripped along a
  perforation, bigger bites where it tore freehand. The shadow goes on a
  wrapper as `drop-shadow`, because `clip-path` cuts off a `box-shadow`.
- **Typed** in Plex Mono with a slight bleed: a typewriter without a third face.
- **Scribbled out** in pencil: a few loose passes back and forth, drifting down
  the text, through `#ink-pencil` (the line wobbles on the paper's tooth and the
  grain breaks it up). The text stays just legible under it. A scribble reads as
  thrown away; a single strike line reads as picked, so never use one for a
  discard.
- **Seeded from the content** (`mulberry32` in `shared/random.ts`), so its tear,
  tilt (±4°) and scribble hold still across renders.
- **A pile** stacks newest on top at full brightness, older ones darker behind
  it, fading out at the bottom rather than pushing anything.
- **Handwriting** is freehand strokes: chalk with phosphor on a tube, graphite
  on paper. Fake hands (sims, fixtures) print stroke capitals, one letter to a
  slot, each point wobbled a little (`GLYPHS` in `tools/sim-ink.ts`).

The filters live in `InkDefs`, mounted once per surface. They carry Ink's
names; when a second game uses them, move them to a shared defs component.

#### Phantom Ink

Each team's page is a CRT set; each team's discarded prompts stack as paper
slips on its set's outer side. The board keeps clear wall above its highest
element and below its lowest, 44 px at 1080 and in proportion at other
heights (`.ink-board` padding in `vh`); the sets give up the room, the monitor
keeps its size. The small join code stands in the bottom-right corner in every
frame of the match, its right edge on the game chip's right edge, and Moon's
discard column ends above it; it fades out with the sets at the win. Sun and Moon are `--team-sun` (`--id-1`) and
`--team-moon` (`--id-3`): identity hues, never signal ones. Set `--team` from
the `--sun`/`--moon` modifiers. A peek letter is written in the page's team
colour, and a peek row carries an eye. Typed guess letters are Plex Mono through
the `#ink-px` grid, so every letter takes one width (the condensed display face
leaves a hole beside an I). Nothing moves under a writing finger: lobby columns
pad with empty seats, the lobby button says one word, and the writer's Stop
alert is always laid out and only hidden.

**On the board.** The live row is the subject. A row is live while a clue is
written, a guess spelled or a peek letter added, and for the second a wrong
letter holds (`liveRow` is the only source). `.ink-head` is a band of fixed
height (`--ink-band`), so the sets under it never move. While a row is live
the band shows the monitor (`InkMonitor`, `.ink-monitor`): one tube with that
row at `--ink-sig` height, its bezel in the colour of the set that holds the
row, opened with `ink-tune`. A typed guess stands as tall as the call and steps down for a
long word (`signalType`). The call stands stacked at the monitor's left: the
team in its colour, then the action. While a team votes ask or guess, or
picks prompts, the band shows the ballot in the monitor's place (`InkBallot`,
`.ink-ballot`): the same bezel in the acting team's colour, the same
footprint, the call stacked at its left. So the head always reads who and
what on the left and the act itself in the device on the right. With neither
a live row nor a vote the band shows the call alone, centred on one line. One
dim line of names (`callLine`) sits under the band. The call, the bezel and
the lit set's ring change together in one fade (`--fx-fade-dur`).

The ballot is the vote as it stands (the frame's `ballot`; `ballotCells` is
the only source of its cells). The tube holds the act only; the line under
the head (`callLine`) says what is awaited. Ask or guess gets one cell per
option the step offers (`inkChoices` in `shared/ink.ts`, the same rule the
server refuses by): Ask only while the team holds two prompts, Redraw only
while the team may still redraw. Without Ask the call reads "Guess or redraw"
or "Vote to guess" (so the call never repeats the lone cell's word) and the line
starts "Too few prompts to ask."; with Ask the line names every option offered; a lone Guess is
still a vote, with one cell. Each cell holds the option's word
in the display face and under it the names of the guessers who chose it,
each in the player's colour, popped in once as the vote lands (`fx-pop`).
The words are as wide as their letters and spread with equal space between
them and at the tube's ends; names are centred under their word and never
widen it, and every row of names is as tall as the guesser count sets, so
a landing vote moves no word. Before any vote every word is full chalk;
once a vote stands, the option a hold would take is the one bright word,
with a rule in the team's colour, and every other word stands at 60%
chalk. The line names the guessers still to vote, then reads "Split vote:
hold to take Ask" once all have voted and disagree, so a guesser is named
once at a time: in the tube once voted, in the line while awaited. Prompts
are the team's secret, so while they are picked the ballot shows no prompt:
one plate per guesser, outlined and dim until that guesser has picked a
pair and filled in the player's colour after. Up to four plates stand in
one row; more stand in two rows, the second centred under the first (a
grid of half-plate tracks, `.is-two-rows`). The line says each guesser
picks two prompts, then "Different pairs: hold to take the leading pair".
Each option fits its own names (`ballotNames`): they start at the size for
the guesser count (`ballotStep`), step down to a floor while they are wider
than the option's room (its word plus the space beside it), and past that
the first names that fit stand with "+N" at 60% chalk, so names never run
under a neighbour's. The vote
stands centred in the tube, clear of the glass above and below. The vote that
decides is the moment the room watches: the deciding name lands as any vote
does and the ballot holds for `VOTE_HOLD_MS` (0.6 s, `heldVote`, from the
frame's `decided`) with the taken option the one bright word (for a pick, the
plates as they ended), under the step's own call, with the line under it empty
(what it said, "Waiting for Fay.", stopped being true as her name landed).
Then the head makes the next call. A board that loads after that moment
skips it. A vote decided inside a wrong letter's hold waits for the hold to
end, and a second decision inside a hold waits for the first (`queueVote`
keeps the decisions a board has seen), so each reaches the wall in turn;
two decisions inside one server frame show only the later, since the frame
carries one. A redraw opens the
ballot again as a new act with two options.
Every size in the ballot is a share of `--ink-sig` (`--u`), so it scales with
the monitor. During a vote the ballot is the brightest thing in the frame and
the acting set keeps its full ring as the next step of the eye path (section
1, "How a frame is read"). A peek pick has no ballot: its rows are the vote.

The sets are the memory. The set on turn wears a ring and an underglow in its
team colour (`.ink-set.is-on`), at 45% while the monitor is live; the other
takes `.is-dim` (a translucent `--stage` shade, never `filter`, so its clues
stay readable). Both are neutral during the word choice. The live row carries
a small mark in its team's colour, and no row on Moon's set wears Sun's
orange. A peek is the peeking team's turn and another set's row: the call
reads "Peeking" for the pick and for the letter. While the team picks, its
own set keeps its ring, as in a vote, and neither set is dimmed; the clues
that can be picked glow on both sets and the other rows drop to 35%
(`.is-target`). While the letter is added, the monitor's bezel takes the
peeking team's colour, the one the call names; the letter keeps the colour of
the set that holds the row, and that set wears the ring. Before a guess
has its first letter the monitor is empty, so the guessing set keeps its clues
at full brightness (`.ink-head.is-blank`). A discard column shows its label
once it holds a slip. A player's touch on a row shows on the wall as a ring
in their colour around that row's number, never over the letters and with no
name.

Stop is a hit: the call's second line cuts to "STOP" with one pop and no
fade, and the monitor's bezel flares once and stays chalk until the writer
ends the clue (`.is-stop`, `call.stop`).

A wrong letter holds for a second (`MISS_HOLD_MS`; `--ink-hold` is set from
it): the frame carries the last miss and its time, and while it is fresh
(`heldMiss`) the monitor shows the guess with the wrong letter struck in
`--tally` under "MISSED", with a red bezel, one flare and one shake, then the
board crosses to the other team. After the hold the struck letter stays on its
set in dim red. A board that loads after the hold shows the turn as it stands.
A win clears the wall: the band, both sets, the discard columns and the join
code fade out, so the word stands alone on flat `--stage` with no gradient
under it. The secret word is spelled at the centre in `--brass-lit`, letter by
letter, the brightest thing in the frame; then the team's name lands and its players'
names rise one after another (`InkWin`). When the pad fills with no winner the
word appears at once in chalk under "Nobody found it". The frozen workbench
mounts the win finished.

**On the phone.** The match page is a state of the title phone's page, as
in the other minigames: the bar with the night's score, then the title sheet
(`TitleSheet`: eyebrow, the game's name, the line, the stakes, and the
player's side, "Sun · guesser, with Ada and Cy"), then the step's controls.
The line is the now sentence in the display face (`.ink-phone__now`): at
full chalk with a thick team edge when the step waits on this player, at
60% chalk otherwise. `nowLine` is the only source of those sentences, and
they say what the board says: a guesser who has voted reads the board's
vote line ("Waiting for Cy.", "Split vote: hold to take Ask.", "Different
pairs: hold to take the leading pair."), and a vote lists every option on
the ballot, Redraw included. At the end the sheet drops its line and stakes,
and the result stands under it. A writer's secret word stands under the sheet.
The sideways writing screen keeps the now card (`NowCard`, `.ink-now`): the
"Your move" tag in the team's colour or "Waiting", then the sentence, with
the secret word in the bar. A filled block is a control and a label is an
outline: the letter key ("First letter", "Next letter") has a face tinted in
the team's colour with a chalk label. A vote is a
whole row (`VoteRow`, at least 3.5rem tall): a check slot, the body, and a
fixed gutter at the right for teammates' pips and touch names, so a touch
never covers a label and a vote never moves a target; a teammate's touch
shows their name once. A clue offered for a peek carries its set's name in
that set's colour. Prompts shown to a player who cannot pick them are plain
text beside a rule, never a boxed card. In a list of clues to peek every
stroke is chalk; the row's label carries its set's colour. Force says what it does ("Hold 2 s: take the leading
vote"), is dark and dim until a vote exists, then takes a face tinted in the
team's colour with a team-colour edge, and stays pinned at the foot of the
screen under a long list of prompts (`.ink-vote__foot`, marked `data-overlap`
because the list passes under it). Hold keys set `touch-action: none`, so a
drifting thumb does not scroll the page mid-hold. The pad steps aside while
the team picks a clue to peek. The writer adding a peek letter gets Done only
once a stroke is added. Stop carries a dim line on why to press early; once
pressed it stays as a dark red plate with "Stopped" readable at 60% chalk.
For as long as the last miss shows, it leads the line at full chalk with
the wrong letter struck in `--tally`. While a guess is spelled, the strip under the line carries
the blinking cursor after its last letter. Peek eyes on the pads take their
row number's grey. The over card
shows the secret word in brass with a brass edge and glow only on the winning
team's phones; on the other team's phone and after a match nobody won the
line that says who won leads in larger type and the word steps down to 60%
chalk. Both teams' rows stay on screen under
the step's controls as two compact tubes with the row in play tinted. The
writer's strip and every row share one aspect (`ROW_ASPECT`), and "End clue:
answer complete" sits at the far end of the strip from Undo and Done. When
Stop is called the strip's edge turns chalk with a glow, as the board's monitor
does, and "End clue" steps down so Done is the one lit key.

**Light.** Phantom Ink is a dark room with two sets and a tube, and it has no
stage rig (section 1, "Each game is its own world"). The room's light is its
glass: the monitor's bezel and glow while a row is live, the ballot's while a
team votes, the acting set's outline otherwise, `--tally` on the monitor for the second a wrong letter
holds, and the word's own bright brass at the win. Text off the lit object steps down
to about 60%: the set behind a live monitor and the other team's set, where
a past guess's heavy letters drop to 55% so they never outweigh the lit set's
thin clues. A discard column (`.ink-discard`) sets its slips and its label apart:
beside a lit set the slips stand at 22% and the label at its own level,
bright enough to read and still below the set's outline; beside an unlit set
(`.is-dim`) they step down to about 60% of that (slips 13%, label 29%),
so the other team's discards stay readable while their set is unlit. Both change in the sets' fade, and every slip
but the newest is darkened to 40% of the slips' level. Beside a lit set
nothing in a column is brighter than the set's outline and no slip is
brighter than its row lines. Beside an unlit set a slip stands a little
above that set's dim outline, since anything under it cannot be read, and
well under the lit side's slips (brightest pixel on the 1920 frame: 31 against 46). The level is set by measuring a
frame, the column's brightest pixel against the set's outline and row lines,
and is measured again whenever either changes.

#### Poker — the late room (`.felt`, `.poker-card`, `.poker-rail`)

A card room after midnight: one lamp over the table, felt to every edge, dark
all round. There is no rail and no table border on either surface. On the phone
the cloth runs off the screen and a vignette drops it into `--felt-rim`, so the
table feels bigger than the screen. On the board the cloth (`.felt--stage`, `.felt__cloth`) fades out at its
edges into the dark room, and the lamp is the table's only key. The felt is
layered, not flat: `--felt-grain`
(fine noise), `--felt-nap` (a faint directional sheen) and `--felt-mottle`
(slow blotches), all inline SVG noise, over a `--felt` to `--felt-deep`
gradient. A warm lamp pool sits over the middle; on the board a second pool
in the actor's colour follows the player to act, and on the phone the lamp
over your cards brightens in your colour on your turn.

Marks on the cloth are paint soaked into the pile, never UI type or a flat
film: `FeltMark`, `FeltArc` and the betting line take `--felt-ink` casino
gold through the `--paint-fibre` mask, so the paint takes on most fibres and
misses some and the green shows through, as paint does on turf. Where it took,
the paint still has the pile's texture: `--paint-grain` fibre noise is
overlaid on it, and the felt's own grain and nap lie over it at the felt's
scale (`PaintPile` does the same inside SVG), so a painted stroke is never a
flat colour. A soft
`--felt-press` shadow of the surrounding pile seats it in the cloth. The phone carries its two instructions on arcs, the way a table
carries "insurance pays 2 to 1". The board has a painted betting line; the
Party Buzzer mark is painted on the table only while no hand is out, and
gives way to the centre line during a hand. No printed mark ever crosses
another.
Every noise tile's frequency times its size is whole, so tiles meet without a
seam, and the slow mottle is one untiled sheet.

Cards are poker size (63 × 88 mm), radius 5.6% of the width, with ivory
`--card-face` stock, a hairline and a `--card-edge` cut edge, and a shadow
that falls away from the lamp. Corner indices (rank over a drawn suit pip)
read when cards overlap; `--suit-red` and `--card-ink` print them. Face cards
carry simple two-ended portraits in the same suit ink: a feathered cap for
the Jack, a low tiara and long outward-curling hair for the Queen, a crown and
beard for the King. Suit symbols stay in the corner indices.
Ivory cutouts define the faces and collars, with no frame around the portrait.
Backs are a
white margin around an oxblood `--card-back` diamond lattice. A card has both
sides, so turning it over is a real flip. Suits are drawn SVG, never glyphs.
Chips are casino chips in five `--chip-*` inks with edge spots, stacked by
`chipStack`: the exact amount in at least four chips from the largest chip
that can, biggest at the bottom, up to ten chips; a bet ten chips cannot hold
shows the most the ten can. The pot fills its stacks out to the
side and away from the board cards first. Slightly oval tops, the table seen a little from the front, sit above thin striped edges, every chip the
same size, each raising the top of the stack by a small amount; a stack stands
on its spot and rises from there. Shadow length conveys height without a long
extrusion. A call or raise lands on top of the bet already there. The pot is a
corral of stacks round its middle, and a swept bet usually lands on a stack
already there. The edge facing away from the lamp stays near black across its far quarter and
softens around the sides into the lit edge. Chips run a little more saturated than their inks, and tops are matte: a faint,
soft hotspot on the side facing the lamp, fainter the further the stack stands from it. One shadow per stack falls away
from the table's centre lamp; taller stacks cast it further. The pot lays every
shadow on the felt under every chip, and draws its stacks back to front, so a
nearer, taller stack covers the tops behind it. A taller stack also shades the
top of a lower neighbour on the side away from the lamp: its chip-sized column
drawn out into an oval, one chip step per chip of drop, clipped to that top. A tight dark
contact edge and a lightly softened cast shadow give the stack weight.
CSS layers fake the depth without
3D geometry or a blur on every chip. The dealer puck is a disc of card cream marked
Dealer, a step darker than the cards and the lit seat so it never outshines
them, and darker again during the winner's call. The phone's
actions sit on a stitched leather rail (`--leather`) as plaques; reactions
are printed tokens on the cloth. On the phone, win % and the shot clock stay
cyan readouts without effects.

The motion dials in `client/toss.ts` don't carry their units in their names: times (`*Ms`, `skidTau`, `tapGap`, `spreadLag`) are ms; angles (`*Rot`, `stackTwist`, `heading`, `bend`) are degrees, `bend` at a full sideways flick; spins (`spin`, `spinQuiet`, `spinWild`) are deg/ms, signed, `spinFriction` deg/ms²; `skidFriction` is px/ms²; `tapDepth` is a share of the card's size.

Motion follows hands and cloth, not keyframes: `client/toss.ts` moves a card
in two phases. In the air it is fast and loses little speed, spinning freely;
at touchdown the cloth takes over, drag slows it exponentially and a little
constant friction finally stops it, so it crawls the last stretch. Touchdown
bites into the spin and the cloth drags the rest off faster than the slide, so
a card spins in flight and barely turns once it is skidding. How much it spins
comes from the throw: a dealer's pitch, or how hard a player flicked. A soft
flick or a timeout pushes the cards instead: they ride the hand, speed up, and
are let go straight into the skid. Chips are pushed the same way. Dealt cards are not placed: each lands loose where its pitch leaves it
(`scatter`), up to half a card off its place and turned up to 22°. Once the
second is down, the player takes a moment (150–450 ms, their own), gathers
the pair still a little askew, and taps it twice from above with a
fingertip, pressing it into the cloth, square halfway then square (`receive`,
tuned by `RECEIVE`); no two players tap with quite the same depth or rhythm.
The dealer keeps no metronome either: `dealSchedule` varies the gap before
each card, and every pitch leaves the fingers at its own speed and spin. Cards come to rest a few degrees off square,
fixed per card. The flop lands face down and turns together; a fold is a light
fingertip toss, low and short, that always stops a few card widths short of
the board cards, and from a seat above or below them short of the pot row and
the line (`KEEP_CLEAR`); seats sit far enough back to leave it room.
Its spin varies widely but mostly low, and now and then one card of the pair,
never both, gets away and spins (`wildCard`). A fold lies where it stopped
for a beat, then pops away there (`fx-poof`); there is no discard pile on
the table and no folded card rests by the pot row. Every card is pitched
from the dealer puck, the dealer's place, never from the room's edge, so a
dealt card never crosses a name; before a button is out the deal comes from
the top of the betting line. A card waiting for its pitch is not shown, so the
only backs by a seat are its own landed cards and a card leaving the puck. Bets slide to the line and are
swept into the pot as a street closes; the pot slides to the winner. A swept
bet and the winner's pile bow round the board
cards (the winner's pile also round the winner's hole cards) instead of
crossing them (`bowAround`), and pass beneath the lettering: the pot row, the
call and the line sit above every chip and card. A level
change prints over a dark oval so it reads over the play.

A player out of the tournament is stamped, not announced: a thin boxed word in
faded `--stamp-ink`, masked by `--stamp-wear` so the rubber takes unevenly,
across the lower edge of their dimmed name. It never floats on a plate or a
shadow, because by then it is the least important thing on the table. Only
during the bust's own beat is it fresh ink: full tally, unworn, at the stack's
size, under a tally lamp at the seat. Tunables live in `TOSS`; the harness's Poker
scenarios preview the deal and the three kinds of fold.

**The hand's moment.** One pure function, `pokerMoment` in `client/poker.ts`,
names where the hand is from facts every surface has: the deal, a player to
act (and their last five seconds), an all in, the runout, the hands turning
at a showdown, the winner's call, a bust, heads-up. Board, phone and the
light all read it; no surface keeps its own ladder, and hole cards a phone
must not see never enter it. The frame carries when a timed phase ends
(`phaseEnds`), so the beats inside a showdown are read from the frame and the
clock.

**The board's centre.** Wall type on the table is 48 px or more at 1080.
Two slots hold everything the room must read. The call slot, above the board
cards, shows the pot (every chip in play, gathered or still in front of a
seat, counting up as bets land; one total, with no main and side
breakdown during play) as one
block on the board cards' axis: the pot's chips at its left end, then "Pot",
then the number, so no chips lie right of the board cards; the pile grows
leftward, away from the word. The slot gives way to a hero line when the table has something to call: "All in" in tally,
blinds going up and "Heads up" in tungsten, the winner's name in their
colour. The line, below the board cards, says the last action with the
player's name in their colour ("Cy raises to 240"), then about 1.2 s later
crossfades to the decision in hand (`toAct`): "Bo to call 240", what that
player must add capped by their stack, or "Bo to act" with nothing to call. A
shove's line holds for its 900 ms and passes with the lamp. With no seat to
act it keeps the last action, until the hands are face up: through a runout
and while a showdown's hands turn the line is blank. At the winner's call it says the hand and the
amount in brass, with any other winner and their amount beneath. The gold oval is the betting line: hole cards lie on it or outside,
and a bet's chips are pushed across it, between the seat and the pot, just
inside the line. A seat at or near the top or bottom centre has a slot in
that lane, so its chips sit beside its own cards instead, on the side away
from the axis (right of the cards at the centre, away from the "Pot" label);
the two placements blend by how far the seat is from the vertical axis. The
amount sits against its chips and never shares a row with the pot or the
line: above them for a seat in the lower half, below them for a seat in the
upper half, beside them for a seat at the top or bottom centre. It is centred
on the chips, or leans toward the centre or away from it, whichever keeps it
inside the gold line and clear of the board cards, the pot row, the line and
the other amounts; a seat with no such place takes the side toward the
centre. The dealer puck sits by its own
seat's cards on the side away from that seat's bet, never in the gap between
two players' things (section 1, "How a frame is read": nothing almost
touches). A bet's amount shows when its chips land, and a call that
closes the betting slides once, from the seat into the pot; a bet still
sliding when the street closes finishes its slide and is then swept, once. A seat is a
name and a stack at wall size. It carries no note of what it did: chips
with a number say a bet or a blind, the line says a check or a fold, and a
folded seat is dim with no cards. "Away", the "+N" stamp and the win % hang
below the stack at the stack's size, so the name and stack never move.

**The header** reads from four metres: "Blinds 10 / 20" at 34 px or more at
1080 in a heavier weight, then the level clock as "Up in 1:37" at 30 px or
more in dim chalk, both scaling with the viewport. The hand number is not
shown.

**Whose turn.** The pool at the actor's seat takes their colour, their name
steps up, and a shot-clock disc beside the name runs with their clock: a
table object in the dealer puck's family, a dark face whose brass rim burns
down, with an edge and a shadow on the felt. It sits level with the name on
the side away from the table, anchored to the name's box so any name fits:
left of the name for seats on the left half and on the vertical axis, right
of it for seats on the right half. It gets louder as it empties: calm, the
brass rim drains on a dark face with no digit; in the last five seconds the
face lights tungsten, a heavy display numeral fills it, the rim turns tally
red and pulses once a second (`fx-heartbeat`), and the seat's lamp steps up,
so the last state is the brightest thing at the seat. The board ticks once
a second through those five seconds; a phone's clock makes no sound. An away seat's short clock has neither.
For 900 ms after a live all in the shover keeps the stepped-up name and the
pool in their colour, and the next actor's pool, name step and ring wait;
only the board's hand-off waits, not the actor's clock.

**All in and the runout.** A shove slams "All in" in the call slot with its
cue, holds for the shove's 900 ms and fades out (`fx-fade--out`) as the lamp
passes to the next player or the runout takes the slot, and the seat wears an all-in plaque, at the stack's size, in place of
its stack: a table object in the dealer puck's family, red acrylic with an
edge, a bevel and a shadow on the felt, and engraved chalk letters. The
newest shove of the hand (`newestShove`: its last all in, or a blind that put
its seat all in when no shove follows) has the lit plaque, full tally with a
glow; earlier all-ins have unlit plaques, darker red with no glow. Once a
runout's hands are face up every plaque steps down to one quiet level, dimmer
than the leader's chance and lamp, so the leader holds the only warm light. The plaque
reads the stack before the payout, not the paid stack, so every
player who is all in wears it, and their phone's "All in" plate, until the
winner's call and no plaque tells the result early. A runout gives the call a beat: the chips go in, then the hands turn
up one at a time at the showdown's rhythm, the lowest chance first and the
leader last (`runoutOrder`), every hand up before the next board card lands. A turned-up pair, in a runout or at a showdown, turns over where it lay
and then slides apart so both faces show whole, slightly fanned and a quarter
larger than a face-down card (`SHOW` in `client/toss.ts`). Each pair takes the
nearest place to its own seat that is clear of every name, the pot row, the
line, the board row, the dealer puck and the other pairs; a table too crowded
for that steps every pair down to 1.15 or 1.06 times. In a runout the folded and out seats dim. The board's chance
is a table object: once the last hand has turned, each live seat shows its %
in dim chalk numerals over a brass bar on a dark inset track (the bar 0.32 em
tall), and the leader's (`runoutLeaders`, every leader on a tie) is 1.4 times
larger with brass-lit numerals and a full-strength bar. It hangs under the
stack, or beside the name for a seat too low on the screen for that. Each %
waits until the card that changed it has turned face up.

**The showdown's beats** fit inside the showdown the server already times.
Hands turn one seat at a time with the winner last (a runout's hands are
up before the river); the line is blank until the call. Then the
winner's name lands in the call slot with the hand and amount on the line
and a gold lamp (`--lamp-gold`) at each winner's seat, a tight pool brightest at its centre that reads as one lit seat; a winner of a side pot only has a weaker pool than the main winner. Once the name has landed, the
winner's two hole cards slide in from the seat and lie beside the board row
at the board cards' size, a third of a card from it, so the seven cards read
as one hand: left of the row for a winner on the left half or the axis, right
of it for a winner on the right half, so the pair never crosses the call's
lines on the way. A split between two winners puts one pair on each side, the
winner seated further left on the left; three or more winners, or a win by
folds, leave the cards at the seats. A hand won by folds centres
its call and line on the board cards dealt so far, and keeps them there if the winner shows. The pairs at the seats keep clear of both
of those places from the moment they are shown. The pot slides to them a beat later,
and their stack counts up and takes a brass "+N" stamp when the chips land, not when the
frame arrives. A split pot names both winners; side pots name each winner
with their amount at the stack's size, and under the main line ("Two pair
+940") each other pot's winner reads in the same order, "Bo · Two pair +520":
the name in the player's colour, a middle dot, the hand, the amount. Only the cards that actually make the winning hand (the pair, two pair, trips, quads, single high card, or all five on a straight, flush, or full house, via `madeCards`) lift with a glowing rim and soft halo (neutral warm-white on community board cards, the winner's identity colour on their travelled hole cards); kickers and unused cards dim down. Hole cards that travelled
to the centre follow the same rule for their own pot's five, and a winner
whose cards stay at the seat shows them plain at the turned-up size, so only
the centre carries win marks; a losing hand dims one step only, so the room can still read what it
lost with. A bust takes the last beat: the seat is stamped with its
place under a tally seat lamp before the next deal, at least 150 ms after the
winner's stack has finished counting up, however many hands turned
(`showdownBustMs`: the call, the pay's wait, its slide and the count, each a
`POKER_BEATS` length the board keeps to). The win cue plays with the
call and the bust cue with the stamp.

**The match's end.** The stakes grow toward the champion: blinds going up
are the smallest call (two thirds of the hero's size), a bust is its fresh
stamp at the seat, "Heads up" takes the full hero size with the finalists'
names, and the champion is the largest type the table shows. When one player
holds every chip the table gives way to the champion's call: the name at
`--t-hero` in its colour under a gold pool, "Takes the table" in brass
display caps under it, and the other places in one quiet row beneath
("Bo 2nd"), names in their colour above the quieter ordinals, the rail's grammar. A blinds call still queued when
"Heads up" lands gives way to it. The name and its line are the call the handover holds into the scores beat;
as the dim closes in, the felt, its cloth and its lamps darken with it, so the call is held on the stage's dark.

**Heads-up is a final.** When exactly two seats are live, they sit at the two
ends of the table's long axis, facing each other across the centre: name,
cards, bet, then the board (`seatPlaces` in `client/poker.ts`). The seat that
was further left takes the left end. A match that starts with two players sits
this way from its first hand. The players who are out leave the rim for a
quiet rail: one row along the board's bottom edge, centred, best finish first,
each a small name in the player's colour at low strength beside its place
("Fay 3rd") in dim chalk, no larger than the header's small print, with no
stamp and no tilt. With more than two live seats an out seat keeps its place
and its stamp.
The hand after the bust that leaves two, the finalists glide to the ends and
the out seats to the rail over `HEADS_UP_GLIDE_MS` (600 ms, placed at once
under reduced motion); the bust stamp stays at the old seat until its hand
ends. The blinds slide in and the deal goes out after the glide: the server's deal
phase for that hand is longer by the glide, and `dealTimes` shifts the usual
two-seat schedule to start at the glide's end, so the last card has the same
time to land inside the phase as any deal; the board and the phone read the
same schedule. In this layout a bet's chips sit
under the seat's cards on the board's lower side, with the amount beneath
them, and the dealer puck sits above the cards, so the lane from the puck to
either pair crosses no chips, name or amount.
The call: "Heads up" lands in the call slot when the seats' glide ends, and
under it, at the centre, the two names stand large (two thirds of the hero's
size, display face), each in its colour and on its own player's side of a
small "v". The title holds until the last card of the hand's deal has landed,
so a frozen frame holds the call; the names stay through the deal and leave when the
line names the first decision (`headsUpCalled`, from facts every surface
has). A card dealt across the table bows under the two names, never over
them.

**Poker's light** is the table's own (section 1, "Each game is its own
world"): the stage's rig, its fixtures and its lit floor are left out of the
match, so the board has no `light` function on its row. One lamp hangs over
the felt. Every seat lamp, and the phone's lamp on my turn, adds light to the
cloth (`mix-blend-mode: color-dodge`), so the felt under it brightens and
takes the lamp's hue instead of lying under a film of colour. A winner's lamp and the
champion's pool take `--lamp-gold`, tungsten leaning to tally, because brass added to green
cloth turns lime; a bust's tally lamp lies over the cloth unblended, so it stays quieter
than the winner's light. The lit seat's name keeps a dark halo, so it reads on a pool of its own colour. The seat to act is lit in its player's colour and is the only lit
seat while a decision is open, so a seat that is all in shows its plaque and
takes no lamp while another player answers; in a runout the leader's seat
is the lit seat, in its colour, once the chances show, and the other live
seats are marked by their face-up cards. When a card changes the lead the
lamp travels to the new leader with the chances, after the card has turned;
when the river has turned, the river is the call: each seat whose hand wins a
pot (a side pot too) takes the lamp at once with its chance reading "100%"
(each winning seat reading "Split" on a tie), and every other seat goes to rest with no lamp and
no chance (`chanceWords`); a winner's seat is lit brass at the call and a bust's seat tally under
its stamp. While one seat is the moment, the text on the seats that wait
steps down, bet amounts sit a step under the stacks, folded seats lower
still, and a seat that is out is the quietest thing on the felt with its old
stamp faded.

Every Poker surface takes the first frame it sees as its baseline: nothing older
is animated or cued, a dealt hand is not dealt again, and board cards already
out lie face up and still, so a reload replays nothing. A phone reads the
board's deal times (`dealTimes`) and turnover direction, and a street card waits
for the board to turn it, so no phone shows a card before the room sees it. In
a runout each street's odds, the river's exact ones included, are held on each
surface until their card has turned (`oddsShown`), so no surface names a
winner while the river lands.

Nothing on the phone's table moves under a thumb: five board-card slots are
always laid out, the raise sheet rises over the rail rather than replacing it,
the painted call keeps its room, and the slider is inset from the screen's
sides, where an edge swipe changes apps. A raise is sized in big blinds while
preflop is unopened, otherwise against the pot. `GESTURE` and `PEEK` in
`client/poker.ts` are calibration set on real phones, not derived values;
retune them on one.

**The phone's read.** One subject: my cards. On my turn the move is the first
words read: the call line ("Double tap to call 120") is chalk at full strength
with no paint wear and larger than any other print, the pot and stack meters
and the rail's plaques step down under it, and when the turn arrives the
cards lift and settle once with the turn's buzz. Above it the stakes line
("Call 120 · win 340") is the brightest paint, and each meter prints its label
and value on the felt over a thin gauge, never on its own fill. Off my turn
the felt is quiet and the line says who acts ("Cy to act"), in unworn paint at
least as bright as the banter chips; while cards are dealt it says "Dealing",
or "Heads up against Cy" for the final's first deal, so a seated player's
phone always carries a line.
A hand I lose names the winner and the hand under my cards ("Bo wins · Two
pair", "Bo wins" for a hand won by folds, both names for a split), from the
winner's call on (`lostLine`, the largest pot's winners).
The phone's plates over the cards share one build, the brass win plate's:
dark ground, a coloured edge and letters (brass for a win, tally for all in),
clear of the card tops by a visible gap. In a runout the all-in plate's
second line is the chance, "Win 51%", a brass readout over a brass bar on a
dark track, the board's materials; a live player who is not all in gets the
same chance line alone on a plate with a quiet paint edge, since the tally edge
means all in; the rail view shows each live seat's chance
the same way and only the leader's readout is brass-lit. When the river has
turned, as on the board, only the winning hand keeps a chance, "100%" (or
"Split" on a tie); every other seat and plate drops its chance.
The win plate's second line is my stack counting up to its paid total, so
the payoff lands at the cards; the header steps to the paid stack without
counting. When I bust, my cards stay where they lay as unlit objects, darkened and
flattened rather than see-through, under the tally "Out" stamp. When the clock folds me, my cards pop away and a tungsten "Folded by
the clock" plate lands where they lay for 900 ms before the rail view takes
over; a fold I flick myself goes straight to the rail once the cards have
flown.

A player without cards in the hand (folded, out, or not seated) gets the rail
view: the table at the phone's width, a seat per player (name over stack, at
the header's name size) and the board's five slots across the screen, with
the pot under them, then one line: the last action, settling after 1.2 s to
the board's decision line ("Cy to call 120", the name in the lit seat's
colour) while someone is to act; once the hands are face up the line is blank
until the call, as on the board. It has no leather rail, since it has
no actions. Its foot says why I am watching: "Folded, next hand after this
one", or, for a player who joined after the match began, "Watching, you join
the next match".

---

## 6. The signature

Spend boldness in one place. Everything above is deliberately quiet so this
can carry the design.

### The timeline — `.timeline`

The buzz order is a measurement, so the board draws it as one. Each mark sits at
its real millisecond on a shared scale: the room *sees* that Bea beat Amy by
20 ms instead of reading it. Cold colours only — this is instrumentation, and the
warm hero name above it is the drama.

```html
<div class="timeline">
  <div class="timeline__rail" />
  <ol class="timeline__marks">
    <li class="timeline__mark" style="--at: 18%; --id: var(--id-2)">
      <span class="timeline__pin" />
      <span class="timeline__name">Amy</span>
      <span class="timeline__ms readout">+20</span>
    </li>
  </ol>
  <div class="timeline__scale"><span>0 ms</span><span>112 ms</span></div>
</div>
```

**The scale is fixed at 0–1000 ms**, never autoranged. Collection always runs
exactly one second, so the rail always means the same thing: a photo finish
reads as a photo finish instead of being stretched across the wall, and two
questions can be compared by eye.

**Marks stack into rows.** Each mark sets its name and millisecond delta side by
side on one baseline (first place's delta is blank: it is the datum the rest are
measured from) and drops to the next row down whenever its label would collide
horizontally with what is already beside it. Pins render in a layer behind the
labels so a connector passing behind an upper name never strikes through it.
When three or more rows stack, lower rows tuck up by ~20% over the bottom edge
of the row above with a dark top veil shadow — keeping every name recognizable
while fitting crowded photo finishes inside the screen without clipping. Any
crowd beyond six rows folds into a `+N more` chip. The scale sits above the
rail, because the last mark can land at full scale and would collide with it
underneath.

**Marks land as a run.** The Hub publishes the first 150 ms of buzzes in one
packet and later ones a packet each, so the board gives each new mark the next
free slot, `--mark-stagger` apart, and spaces their stamp sounds by the same gap
on the audio clock. The rail still plots every mark at its true millisecond;
only the telling waits.

**One window, ordered by press time.** Collection runs for a full second after
the first buzz, and every buzz inside it is a contender: the clamped press stamp
alone decides the order, so a slow phone carrying an early stamp still takes the
lead — even after a faster packet has already been shown in front.

Shown only when two or more people buzzed — a timeline with one mark is noise.

---

## 7. Surfaces

Every frame of every surface is laid out by section 1, "How a frame is read":
one subject, a designed eye path, and a change that carries the eye.

### Board — read from across the room

Grid: the wall (`.board__wall`) on the left, a `clamp(17rem, 23vw, 26rem)`
sidebar on the right. The rig (section 4) shares the wall's cell and sits
behind it; the wall has no fill, and the sidebar is an unlit panel. Type on the
wall is `--t-xl` or larger, except the status chips, which sit top-left at
`--t-chip-board` so the centre stays clear for the moment that matters. On a
board under 1440 px wide the chips wrap before the left lamp's glow (they end
at least 4.5% of the wall short of `--rig-fixture-l`), and "Open" or
"Standing by" comes last, under the player count and the block chip, so the
chips already up never change line when it arrives. There the block chip
stands its parts one under another, a step smaller, so it keeps to that
column.

The wall is three bands (`minmax(0, 1fr) auto minmax(0, 1fr)`) at the
screen's full height: the equal outer bands pin a middle lane one hero line
tall at the exact centre whatever mounts above or below, and each outer band
grows away from it. The band above holds three lanes (what was said, the
stamp, the answer), each held open while another is up, so one arriving never
pushes another along. Who is out is status and stands with the stake, top
right: one line in the strip line's type under the stakes chip, at the chip's
step-down (opacity 0.8), not full chalk ("Ada out", "Red, Blue out", `Wall.out`), so a rebound's lockouts never move the
timeline and leave the foot to reactions. It goes with the stake at the call,
and a duel never shows it, since its pair or its strip's cast marks who is out.

States, in priority order:

1. **Result** — hero name in tungsten while they answer, under the `spot`
   light, timeline beneath; brass with the brass stamp under `gold` once the
   host has scored it, tally with the tally stamp under `red` on a miss.
2. **Buzzers open** — "Buzz" in tally with a tally glow, under the breathing
   `open` light. The `open` cue plays as the wall turns to that light, so on a
   rebound it waits for the miss to have its dwell, and it never plays for a
   choice or closest question, which has no buzz. A rebound that keeps its miss
   on the wall (a scoreless mode) still turns to the open light, with its cue
   and its countdown, once the dwell has passed. A duel's rebound takes the miss
   down once it has had its dwell and returns the pair, under the open light,
   with its countdown.
3. **Arming** — whatever was up holds until the buzzers open: the next-question
   card, or the miss on a rebound.
4. **Welcome** — before the night's first arm the wall is the show's sign,
   "Party Buzzer" (`.board__sign`, `fx-neon`), over the line "Scan to join ·
   your phone is the buzzer" (`.board__lead`), under the `house` light. A
   scoreless mode keeps its blank wall. Once a question has been armed the
   sign, the house light and the groove stay away between questions, whatever
   the scores, until the standings are wiped (`round.played`).

The hero is keyed on the name: a new name slams in (a rebound taking the stage
from the miss is an arrival), while the same name being judged only recolours.
Its glow rides an inner element keyed on the tone, so a verdict arrives already
lit in brass or tally instead of the old glow cooling in the wrong colour. The
arrival is the takeover described in section 4; the plate under the name stays
in the leader's colour through an award and goes out on a miss. In teams the
name wears an eyebrow, the team's name at `--t-xl` in dim chalk caps after a
small square pip in the team's colour (`.board__hero-team`), never the team
colour or the miss red as text, hung above it without adding height to the
middle lane; the band above sits that much higher while it is up.

**Verdicts are told by the light as well as the stamp.** An award turns the rig
gold, throws stars off the stamp and one light volley of confetti from the
wall's lower corners (the finale's cannons are the heavy ones), only for a
gold result that lands while the board is watching: a board that loads with a
gold award or reveal already up shows it without the volley; the name, the
answer and the spoken line take `--brass-lit` there, so brass type
stays brighter than the gold-lit wall. The standings wait for the verdict too:
while a spoken line is still typing they hold the scores the wall last showed,
so the sidebar never tells the room first. A miss is the tally flash,
the name shaken hard and the beams cut away. A question nobody answers, by time
up with no buzz or by a miss nobody follows, is a dead act and its answer is
its call: the lights go down to `standby` and the tungsten stamp "Nobody
got it" (`.board__award.is-none`) goes up in the band above the middle, where a
verdict's award stamp sits, over the question while the reader's question is on
the wall. Once the answer is shown it lands directly under the stamp as the
call's headline in tungsten at hero scale, replacing the question cleanly:
stamp, answer, top to bottom. In a choice reveal (or a dead duel pair above
the stamp), the line that gives way steps back one way:
chalk at 0.8 of its size and 0.7 opacity (`--aside-scale`, `--aside-opacity`
on `.board__wall`). The stamp does
not move when the answer lands, because the middle lane keeps its verdict
height (`.board__wall.is-dead`) and a two-line answer runs down from its top.
Ready never shows over a dead question. One that dies after a miss shows the miss for its dwell first.

**The bill and the call** are two of an act's four beats (section 1, "Every
act runs in four beats"). Both are plain data on the wall (`Wall.bill`, `Wall.call` in
`shared/wall.ts`, ids and words, never colours) and two board components in
`client/Act.tsx`, `<Bill bill colorOf />` and `<Call call colorOf />`, which
read only what they are handed, so a minigame board can bill and call its own
act from a hand-built object and its own `colorOf`. The wall's middle word
(Buzz, Ready, the welcome sign) is its prompt (`Wall.prompt`), not a call.

- The **bill strip** (`.bill`) hangs at the top right of the wall, in the
  chip row, right-aligned where the stakes chip sits; the status chips own
  the left of that row and reach past its centre once the setlist chip is
  up. The title is tungsten at `--t-xl`, and under it run two chalk rows:
  the stake and the cast in their identity colours (a cast member who may not
  act now turns `--dim` and is struck through; a cast of two has a dim
  lower-case "vs" between them), separated by a middle dot, then
  the line on its own, so no dot ever starts or ends a row. The stake is drama, not a measurement, so it stays in Big
  Shoulders, in tungsten as the question's value. While a bill with a stake is up the stakes chip stands down; a
  bill without one hangs under the chip, and a milestone hangs under the
  bill. On a board under 50rem tall with the band above in use, the rows
  drop and the title stays.
- **The corner clears at the call.** Once an act is called (an award with its
  stamp, a dead call, a choice or closest reveal's call once it lands, a
  duel's win or both missed) the top right is empty: no strip and no stakes
  chip, since the stamp states the gain and a stake beside a dead question
  invites a wrong link (`calledAt` in `shared/wall.ts`). The strip, the chip
  (a picture reveal's too) and the out line under it fade out
  (`fx-fade--out`) as the call lands, a cut under reduced motion, and a
  milestone new at the call rises in only once they have gone; one already
  up stays. A miss with a rebound to come
  is not a call and keeps the stake.
- The **bill marquee** (`.bill--marquee`) is the middle lane, which then
  sizes to its content with the outer bands at 0.8 to 1.2, as it does for a
  call: the title at
  hero size, the stake as a tungsten stamp (a value, not a result), the cast at `--t-mega` in colours,
  the line at `--t-xl`.
- A bill rises in once per title (`fx-rise`); a new line alone turns over
  (`fx-flip`) in place.
- The **call** (`.call`) is one centred column for an act with no buzz hero:
  the headline (a brass letter tile and the thing that was right, as large as
  two lines allow between 1.5 × `--t-xl` and `--t-hero`, each line no taller
  than a fifth of the screen, two lines at most; brass-lit under gold, tungsten when nobody had it), the
  names in chalk on their identity plates (at hero size when there is no
  headline, shrinking by count; under a headline `--t-mega` for up to four,
  stepping down so seven fit on one or two rows), the stamp
  (`.board__award`, tungsten `is-none` when nobody won) and the rest, who fell
  for what, in one chalk row of up to two lines. The parts arrive in that
  order, each on `animation-delay: var(--call-at)` built from
  `--call-headline-at`, `--call-names-at`, `--call-step` and `--call-rest-gap`, which a caller
  sets to retime them; under reduced motion they are all up at once.
- On the quiz board a call never moves the hero: with a hero up, the award
  stamp reads the call's stamp. With no hero the call is the middle. A
  stamp stays where it first stood, so its place follows the order the call
  lands in. A dead act's stamp is up before its answer, in the band above,
  alone or over the question; the answer lands under it as the headline and
  a question on the wall fades up above the stamp 300 ms after the headline.
  When stamp and answer reach the wall together (autoplay sends the answer
  with the time-up), the stamp lands first and the headline 800 ms after it
  (`.has-late-answer`, `--dead-answer-at`), with `answer-home` as it lands; under reduced motion both are up at once. A reveal that lands its
  headline first, as a choice does, puts the stamp after it in the names'
  row, beside any names. A call may have a headline and no stamp, and a
  lone stamp stays at award size, so it does not change size when an answer
  lands under it.
- Words are not a face. The call's headline and a duel's name seats carry
  `data-rig-target`, so the beams end on them and the pool sits under them,
  and they keep their own glow with no wash behind them (`box-shadow: none`
  over the rig's default lit face).

**A duel** is an act, told by its bill (`billOf` in `shared/wall.ts`) from
opening to ending, each step with one subject:

- Open with nobody nominated: the bill is the marquee under the `house`
  light, Duel at hero size, the stake stamped, and a line saying how the
  room picks ("Vote on your phone: who plays?", "Tap I'm in on your phone",
  "The host picks two").
- Nominating: the bill steps up to a quiet strip of title and stake, and the
  **nominations** take the middle, centred on the wall's height, a list at
  room scale in the standings' row vocabulary, each row edged in its player's
  colour, two columns from four names. How the room picks ("Vote on your
  phone: who plays?", the volunteer wording) stands directly over the list as
  its heading, on its left edge (`Wall.nominations.line`). The list is the
  rig's subject: it carries `data-rig-target`, so under the `standby` light
  both beams end on it and its pool sits under it. Only names with a vote or
  an "In" are listed. The leading pair is the brightest thing in the list:
  each leading row keeps its colour edge and its warm fill and comes first,
  in seat order, while the other rows follow by votes with names and dots
  stepped down to `--dim`; with no leading pair every row is full chalk. Vote
  dots are one colour, chalk at the row's level. The names lit as leading
  come from `willSeat`, the host desk's prediction of what the close will
  seat, never simply the top two; in teams each side nominates in its own
  equal column, empty or not, because the seat takes the top of each.
- Seated: the pair is the middle (`FaceOff`) and the strip keeps the title
  and the stake. Who may buzz is the pair's line (`Wall.pairLine`), one
  chalk line in the strip line's type centred under the pair ("Only they may
  buzz", "Rebound: Rick may buzz"), placed outside the pair's box so nothing
  moves when it comes or goes; it shows only while someone may buzz and turns
  over (`fx-flip`) when it changes. A duel's strip casts the pair, with that
  line, only while no name stands in the middle (a clue up), so a frame never
  names the pair twice (section 1, "One fact, one home").
  Each name is in chalk on its
  colour's plate and glow, sized so two eight-letter names fit, with a small
  chalk "vs" that pops in once both have landed. Each name charges in from
  just off its own edge of the wall, and the pair is clipped to the wall so a
  name never crosses the standings. The beams split, the left on the
  first seated and the right on the second (each name's seat, the still box
  it lands in, carries `data-rig-target`, so both beams wait there while the
  names charge in), at the `standby` level until the host arms. When the
  buzzers open the beams, pools and names rise to full in the first third of
  the rig's settle, and a name that may buzz takes a hot core inside its
  colour's halo, the look a rebound's survivor has, so a seated name and a
  live one differ in a still. A name's chalk, core and halo are all read from the rig's level, so
  name and beam rise on one curve, and each name blooms once inside that rise
  (reduced motion: a cut), so the arm is one hit at the names, not only the
  Open chip. The level drops to its seated value at once and only its rise is
  eased, so a beam never shows at full on a name that is held back.
- A duellist answering is the hero under today's spot; a miss is the red miss.
  The out line stands down for the whole duel, since the middle or the
  strip's cast already marks who is out.
- The rebound comes in two steps, because a miss is a call and the rebound is
  play resuming. Once the miss has had its dwell the pair returns in place:
  both names fade up where they stood, with no charge from the edges and no
  dust, since the pair is already seated. The misser is dim and unlit with
  their beam cut (the misser's seat drops `data-rig-target`, so the rig aims
  at the survivor alone); the survivor stands at the seated level while the
  red clears, with no line under the pair. `REBOUND_HOLD_MS` later
  (`client/useReveal.ts`) the survivor's beam, pool and name rise to full as
  on an arm, and "Rebound: Rick may buzz" turns in under the pair. The server opens the
  rebound at once: the Open chip stays lit through the hold, and a press in
  it counts and takes the stage at once, cutting the miss's dwell short. The
  phone opens first and the wall holds the call for the room: a phone has no
  dwell, so the survivor's dome shows who missed and what it cost for
  `REBOUND_HOLD_MS` alone, live to a press, then turns to Buzz while the
  board is still on the miss. Reduced motion: the same two steps as cuts. A
  rebound line never says steal (Steal is an item).
- A win is the hero in gold whose stamp is the call's, "+400 · wins the duel".
  As on any award, the answer line between the stamp and the hero keeps a
  clear gap to each.
- Both missed is a dead act: a tungsten "Both missed" stamp where a dead
  question's "Nobody got it" stands, over the pair in its slots, both names
  dim and struck; both beams cut, `standby`, no Open chip. Once the answer is
  shown it lands under the stamp as the headline and the pair steps up above
  the stamp as one small struck row (`.board__pair-aside`, the dead
  question's aside), and the stamp neither moves nor changes size. It stays
  Both missed when the host calls time. Time running out on a seated pair is
  the same call with "Nobody got it": the pair stays in its slots, dim, the
  one who missed struck.

**Reactions** (`.board__pills`) float over the lower band: each is a pill in
its sender's identity colour that rises from above the foot row
(`fx-rise`), holds, and fades (`fx-fade--out` on its slot) under the timeline,
at most six up, one column each, with a `+N` chip at the band's foot for the
rest, which never take a column. The type is chip type and a half because six
"Too slow" must fit across the wall. A pill never rests over a timeline name
or delta: the board measures the band under the lowest readout. Where it is too
short for a pill above the foot row (a two-row timeline on a 720p board), the
pills rest in the foot row, shrinking toward the
deltas' 1.2× type and leaving the count chip's lane free; shorter still, every
reaction counts in the chip instead. A pill keeps the lane it was born in, and
one whose band shrinks below that lane fades early where it is. They are never stage content: the hero,
the stamp and the timeline sit where they always do.

A **choice question** keeps the three bands, but lifts the middle one
(`.board__wall.is-choice`, a 0.55 : 1.45 split, the lane sized to the question)
for the whole question so the grid has room. Before the arm, the Next question
card names the upcoming kind (`Multiple choice`, `.board__next-sub`, with the
reader speaking `"Next question. Multiple choice."`) and the phone echoes it in
its waiting sub-line. When a loaded pack has varied `V:` point values, `NextBill`
places a clean, tickless Studio Warm semicircle gauge above the stake value;
on `high` and `peak` bands, a feathered white-hot wave washes the numeral from
`--tungsten` into `--stake-high` or `--stake-peak` as the needle settles. Flat
packs and manual direct play stay plain. From `choice:listening` through `choice:picking`, the
top-right bill strip names **Multiple choice** and the stake (with no sub-line
change, clearing at the call), while the lower band holds a dimmed placeholder
grid of lettered tiles (`A`, `B`, `C`, `D`, ...) under `Listen · choices after
the question` until the question has been read. The options then rise in as a
two-column grid of raised, lettered panels (`.board__choices`, `fx-rise`) in
the same band.
While picking, a row above the grid holds a pill bar (`.board__slots`)
with a room-scale slot per player, filling in that player's colour when they pick, in pick
order, so the room sees who is still out but never what anyone chose, and the
countdown is the seconds left, huge and faded behind the whole wall
(`.board__countdown`); the grid is one sheet of smoked glass with outlined
cells, so the numeral shows through it whole. Sketch's seconds sit in its head
row, while its drawer chooses a word and while drawing. The row keeps its space at the reveal so the grid never
moves. When the last pick lands, or the countdown runs out, the bar warms to
brass for a beat (`.is- closed`, with a brass `fx-ripple`) so the room sees
that everyone is in before it is told who was right. The reveal is the
question's call, told in three beats, one subject each, on the schedule
`choiceTimes` in `shared/choice.ts` (`CHOICE_REVEAL`), which the board, the
phones, the light and the reader's dwell all read:

1. The grid. The wrong options leave one at a time, top to bottom, skipping
   the right one (`fx-poof`), and the one left flashes and lights: brass when
   somebody had it, tungsten when nobody did.
2. The right option. It leaves its cell and travels to the middle of the
   band, growing into the call's headline (`--rate-even`) as the grid fades.
   The right option turns uppercase, heavy and glowing when it lights, its
   letter as heavy as the headline's tag, so case, weight and glow never
   change at the hand-off; the headline starts at
   the option text's size and place, its tag starts on the letter tile's box
   and narrows to its place beside the text over the travel, and the cell's
   tile and text go out the instant the headline appears, so there is one
   object. An option whose text spans two lines cannot hand off exactly (the
   headline's second line runs under its tag), so its cell and the headline
   cross-fade over the travel's first 150 ms instead. The gold light arrives on
   the landing, with the headline's flare and the award's confetti. The
   question stays above it and steps back as a dead question's does. The
   headline carries `data-rig-target`.
3. The names. Whoever had it lands one by one under the headline on their
   plates, 240 ms apart, closer for more than five so that all of them take
   at most 1.2 s (`choiceTimes` returns the step), then the stamp one step
   after the last name ("+400" for one, "+400 each" for several, the
   tungsten "Nobody got it" for none), then, 480 ms after the stamp however many
   names there were, the rest: each wrong option somebody
   picked, by its text without its letter ("Mercury: Sam, Bo"), with who picked it, then "No pick" and who did not, in the stepped-back question's chalk at `--aside-opacity`, so it reads below the question. Then the frame
   holds still.

The call hangs from the top of the grid's place (`.board__choices > .call`),
so nothing above it moves. Under reduced motion every part is up at once in
its final place. The standings, the milestone and the phones keep the old
picture until the reveal has played and 800 ms more, so the room reads the
last line before they change (one reveal hold, `useRevealHold`, shared with
the closest question; under reduced motion a choice reveal is up at once and
holds nothing on the board and the phones alike, while the closest line keeps its timing and its hold on both): a phone shows its pick locked, or "Time's up ·
Watch the board", until then. Its moments are `choice:listening`, `choice:picking` and
`choice:reveal`; there is no hero. The option box (`.choice__cell`,
`.choice__letter`) is shared with the phone, which shows the same panels as its
pick buttons and the seconds left above them (`.player__countdown`). Option
text clamps to two lines, balanced, and cell type is bounded by viewport height as well
as width, so a short board shrinks the grid rather than cropping it. On the
board every option's cell is sized from the start for its lit form (a hidden
uppercase, heavy copy), so no cell grows when the right one lights and the
grid's heights give no tell before the reveal.

**A countdown builds tension.** It is up for choice picking, closest guessing
and the autoplay buzz window (`Wall.countdown`). From five seconds the numeral
comes forward, brighter each second with one heartbeat per second
(`--count-beat-dur`, `--count-beat-amp`), and turns tally for 3, 2 and 1. The
last seconds are a prompt to the room, like "Buzz", not a readout, which is why
they may be warm and may beat; the measurement is the thin cyan rail
(`.board__rail`), which drains across the wall's top edge on one CSS animation
started from the time left when the countdown appeared, and is hidden under
reduced motion. The board plays `tick` on each second from
10 down to 4, `tick-last` on 3, 2 and 1 and `time-up` at zero, each scheduled
on the audio clock for the second boundary of the synced clock, with the
numeral changing on that same boundary, and the
`tension` bed for as long as the countdown runs. Everyone answering early
fades the rail, returns the numeral to its faint resting state and silences
the ticks, the `time-up` and the bed.

A **closest question** uses the same lifted split, the same Next question kind
label and cue (`Closest guess`), the same top-right **Closest guess** bill strip
(clearing at the call), a dimmed cyan line over `Listen · guess after the
question` while reading (`closest:listening`), and then the same slot bar over
an empty cyan line (`.closest__line`: a scale, so it is cold) that says "Guess
in steps". Nothing on the board shows a number while the room is guessing, and
the bar warms to brass when everyone is in, as a choice question's does. At
the reveal every guess drops onto the line in its player's colour (`fx-drop`,
staggered), its name and number in a lane above it, centred on its dot, so
close guesses stack rather than overprint; guesses of the same number share
one label. The line covers the answer and the middle of the guesses, and a
wild guess is parked at an end with an arrow beside its number. The line
holds a beat, then the answer's tick and number run in from the right-hand
end (`fx-slide--even`) and hang below the line. Then the nearest's label fills
brass and tadas (`.is-won`), a half-paying second fills silver (`.is-second`),
the rest dim to 0.75 so their names still read, and the brass stamp above names
the winner: "Ed +200 · 15 off" ("spot on" for an exact hit, "each" for a tie,
"3 tied" past two, and "Nobody" in the tungsten stamp when nobody won). The schedule is
`CLOSEST_REVEAL` in `shared/closest.ts`, applied as inline delays; phones and
the standings keep the old picture until it has played, so nobody's hand tells
the room first. Its moments are `closest:listening`, `closest:guessing` and
`closest:reveal`. The phone shows an in-app number pad (`.pad`), because a
numeric keyboard is missing on some phones and covers half the screen on the
rest: the typed
value large with its unit and **Lock in** beside it, then four columns of keys
in three rows. Its verdict is **Nearest** (brass), **Exact**, **Second**
(placed), or how far off it was.

A **landslide** fills the wall with one painted scene (`LandslideScene`, a
canvas), and its moments are `landslide:listening`, `landslide:climbing` and
`landslide:reveal`. The mountain has a True face on the left and a False face
on the right, and the climbers wear their players' colours. The scene says what
is going on and words don't: the only text over it is the statement, its number
and the 3, 2, 1, and what the crack says. The statement never leaves for
its answer. When the rocks have landed, an ink stamp (`.ink-stamp`, worn like
Poker's) lands on it, green TRUE or red FALSE. Its box darkens the words behind it just enough for
the stamp to read first, and they still show through. The word on that face
lights brass. Nothing moves before the last three seconds;
then the mountain shakes, with pebbles, on the board's one clock. The rocks rush down
and brake over the bottom ledges, where they pile up. They reach a climber's
ledge at the moment the climber is knocked off it, and the climber lands flat and
bounces three times, each lower than the last. Once somebody is on the summit, the
mountain cracks open under the snow and the crack reads “Two more questions”,
then, deeper, “Last question”. It splits to the foot as the sweep takes both
faces, everyone below the summit tumbling from ledge to ledge, and the standings
hold until it has passed. The ending belongs to the mountain, not to the quiz: the
statement, the stamp and both words go as the sweep starts, and there is no
confetti, gold light, headline or award sound. Whoever is left on the summit jumps, and once
their whoop has landed (`LANDSLIDE_MS.payAfter`) what the summit paid them rises over their name. The phone is
two pads, True and False, under the climber's ledge and running total, with the
same statement and the same stamp. Reduced motion keeps the count, the stamp and
the ledges, and drops the rocks, the shake and the tumbling.

An **in order** question (`K: order`) uses the lifted choice split and keeps
the direction prompt (`Oldest first`) up through all three moments
(`order:listening`, `order:ordering`, `order:reveal`). While reading, four
textured dark card backs sit quietly below the prompt. When the 25-second
window opens, the four items drop in as a 2×2 grid in one shared shuffled order
that is never the true one, under the room's lock-in slot bar and behind the
countdown. On the phone, four stacked tactile cards stamp `1` to `4` on tap
(tapping a stamped card takes its number back without moving the rest, and the
next tap fills the lowest gap); every tap saves as a draft so a part-finished
order counts at close, and **Lock in** locks all four early. At the reveal, the
wall shows places `1` to `4` face-down above the players' name plates and turns
places over starting with the one most people got right (the last two turn
together; when nobody is perfect, starting with the most missed and turning the
rest at once if the last perfect name falls). Each revealed card carries its
fact in `--cyan` Plex Mono, with the newly turned card lit in warm brass, while
missed players drop out of the survivor plates below. Perfect lists light the
rig `gold` with double value; partial hits pay a quarter value per right place.
The phone keeps the player's stamped cards visible read-only while the reveal
holds, then shows its verdict.

A **pin it** question (`K: pin`) keeps the question up through all three
moments (`pin:listening`, `pin:pinning`, `pin:reveal`). Below the prompt sits a
coloured Natural Earth world atlas in muted cartographic tones with subtle paper
grain and coastal depth. While phones aim, the board shows only who has locked
in the slot strip above the atlas, never where. On the phone, an orthographic
globe in the atlas's colours with borders and no names spins under a stationary
centre pin: the point under the finger stays under it, a flick glides from the
last 90 ms with a 650 ms decay constant, a touch stops it dead, pinch zooms
1× to 9× with north up and poles stopping at 85°, and no aim help or snapping
intervenes. A moved globe saves drafts and counts at time-up; an untouched
globe does not. At the reveal, the pins are thrown in at world scale and land
one by one in a quick splatter, each stopping dead on its own hit and quivering;
the order is shuffled so it never gives away who is near. Names appear once
their pin has landed. The map holds for two seconds, then the atlas zooms to the
true spot as country names appear, a larger brass pin lands there, and a true spherical distance ring in `--cyan` expands to catch pins with their
distance in Plex Mono and points in `--brass-lit`. Natural Earth 110m and 50m
data load only for packs containing a pin question. With no pins thrown there is
no hold: the empty ring gives way to the true spot half a second in.

A **picture reveal** keeps the ordinary buzz layout, with the picture above
the question in the middle band, drawn as a mosaic (`.board__reveal`, a canvas
inside the `.board__image` limits, its box the picture's from the first frame).
It starts six cells across and refines on a fixed 250 ms step, never per
frame: about 10 cells at the end of the first quarter, 19 at the midpoint, 42
at three quarters and 88 on the last step of a ten-second reveal, and the whole
picture lands on the step where the value drops to plain (`client/reveal.ts`). The stakes chip
says what a buzz is worth now. While that is more than the plain value it is
lit in tungsten at full strength, and each drop flashes it toward tally
(`fx-flash--tint`); once someone has the floor it reads what they are playing
for, and drops back to the dim chip. A buzz holds the picture on the step it
landed in; the hero
takes the middle while they answer, and a rebound brings the picture back
where it stopped and sharpens on from there. Once the question is over it is
drawn sharp. A live picture goes whole only a grace after its window
(`REVEAL_WHOLE_GRACE_MS`), because the board learns of a press a network trip
late and would otherwise show the whole picture and pull it back. The stakes
chip flashes only on a fall; a rise is a late press correcting the price.

**The leader shows early, the field fills in.** A beat after the first buzz
(150 ms — long enough for the true photo finish to land) the board lights up
with the provisional leader, and the timeline keeps filling for the rest of the
second as the room trickles in. The lead can still change hands on a slow packet
carrying an earlier stamp; that is the race, watched live.

**The result outlives the button that caused it.** Scoring a question sets an
award and leaves the order on screen; only arming the next question clears it.
The room looks at the board *after* the host scores, not before, so the payoff
has to still be there. That is also why the host's Correct and Wrong go dead
once a question is scored — the order is still up, so the buttons have to be
the thing that stops.

**The verdict waits for the sentence.** While the transcript types out, the
stamp, the name's tone and the thud hold until the line lands. A penalty
retires after `--penalty-dwell`, because a rebound is the same question still
being read and the stamp must not sit over it; a payoff never retires. The
rebound dwell under autoplay (`autoplay.reboundSec`, 4 s) is sized to that
whole beat: at 2 s the voice comes back while the penalty is still landing.

The QR is full size, bright and pulsing only while the room is arriving (nobody
yet, the lobby), with the join address printed under it for a phone that will
not scan, scheme included, since a bare host typed into a phone tries http
first and the server is https. From the first block's title card on it sits
small in a corner at 45% (`.board__qr.is-dim`) and does not pulse, on the quiz
wall and on every minigame's board: a white square is the brightest thing in
any frame it is in, and a late phone still scans it. The finale's code, which
points at the recap, is small and at full strength. The full-size code is the
lobby's object for the rig (`data-rig-target`); the finale marks the place
being called. The standings win the sidebar: a
long lobby roster shrinks the code, never the list.
Between questions it is still there for latecomers, just not eating the wall.
A minigame board places the same small code (`JoinCode`) inside its own layout,
clear of its field: shown throughout an untimed match, and at results of a
timed one. During a match it rests at 45% of full white, so it is never the
brightest thing on the wall and a phone held close still reads it; on a results list (Tank
battle, Tug of war) it stands in the wall's bottom-right corner, outside the list, so the eye
running down the scores does not end on it. Bow keeps its gallery centred on the wall, with
a column the code's width on each side, and the code stands in the right one.

**An action match shares one frame.** Bow, Tank battle and Tug of war put
the game's name small at the top left and the clock at the top right
(`MatchClock` in `client/MatchClock.tsx`): the seconds left in display type,
shown only while the match plays, with `stamp` as play starts. Its strength
rises in four steps. At rest it is `--chalk-rest`, so the field, not the
corner, is where the eye enters. The last ten seconds turn it full chalk. The
last five also grow the numeral and pop it once a second to a `tick`, and each
of those ticks pulses the game's own light once (`.match-pulse`, keyed by
`lastSecond`, opacity only): Bow's floor strip warms, Tug of war's centre
tick flashes and Tank battle's timber rim catches the lamp, so the field builds with
the clock; reduced motion shows no pulse. At zero
it goes out to `--dim` without a pop. Before play, the count (`MatchCount`) is one huge chalk numeral on the
field, popping each second. Tug of war hides the clock once a
side is decided. When nobody scored there is no place and no brass: the Bow wall reads "No hits"
in chalk in its gallery, a Bow phone reads "No hits"
in chalk, and Tank battle and a level Tug of war pull read "Draw".

**Bow is a gallery.** The field and a plate band under it keep one shape
(1600 by 1010) and scale whole into whatever box the board gives them. A rail
runs along the top and the floor and a post stands at each side, where a wide
shot sticks; targets hang on wires from the top rail. A face shows only the zones that score: a chalk ring (10), a dark
inner ring (20) and a brass bull (30). Each archer's bow stands on the floor,
drawn in their colour, its limbs bending and its string following the draw,
with a chalk arrow nocked that fades while the bow reloads. An arrow in the
air carries its archer's colour on the shaft and a chalk head; an arrow that
scored stays in the ring it scored, and a landed arrow dims once its moment
has passed, so the fresh hit stands out. Under each bow a plate (`.bow-plate`) carries the
archer's name in their colour over the live score, with a colour edge on top.
Every archer sharing the top score above zero leads, so a tie lights every
tied plate. Scores sit a step under full chalk (`--chalk-rest`), so the plates
that are lit are the brightest things in the band.

The gallery has no rig: its picture is an archery gallery in the dark, and its
light is its own ([Each game is its own world](#each-game-is-its-own-world)).
A target flashes when it is hit, and each leader's plate is lit: its face is
the archer's colour darkened toward a neutral black, so it keeps the hue of
their bow, line and stamp, and it glows at its edge, its name and score turn
full chalk and it wears a brass edge.

Every board event comes from `bowEvents`, and each is drawn where it
happened:

- **A hit.** A stamp (`+20`) in the archer's colour pops just above the
  target, clear of the arrow in its face, rises and fades in under a second; the target's face kicks along the arrow's
  line, and the archer's plate takes the new score with a brief brass tint
  that comes a quarter second after the hit, once the stamp has popped, so
  the two changes follow each other along the eye's path.
  A target that hangs too near the top rail for a stamp above it takes the
  stamp at its side, the side nearer the middle of the field, so no stamp
  crosses the rail, and stands a third of its height clear of the face.
  Stamps that land on one target together stack straight above the first
  while there are rows above it, then go down its side nearer the middle,
  then its far side. When the stamps under one retire it eases down to the
  lowest place left free (200 ms); under reduced motion it stays where it
  landed. No stamp sits nearer another target's centre than its
  own, so a target crowded by its neighbours shows fewer. A target shows
  three stamps at most: a hit past that inside the moment retires the
  oldest. A stamp's dark outline fades before its colour, so a fading stamp
  never reads as a dark shape on its halo, and the colour holds full until
  the last sixth of the moment, then goes in one quick linear fade, so a
  dimming stamp is not read as a darker archer's colour. The target flashes: a halo in the archer's colour comes up behind
  its face with the hit and fades with the stamp, larger for a bullseye.
- **A bullseye.** The same, a larger stamp, small bright brass sparks that
  leave the face at once, and the `award` cue.
- **A new leader.** An archer who scores into the top, alone or level with
  those already there, gets a soft line of light in their colour, with no
  bright core and no head so it cannot pass for an arrow, grows from just
  under the struck target down into their plate, passing behind the bow, and
  then draws in after itself into the plate, the eye trace of [How a frame is read](#how-a-frame-is-read). The
  line carries the score: while it travels, its archer's plate holds the
  score it had and the plates already lit stay lit, so the lit plates are
  always the top of the scores shown (`bowLit`). When the line lands the
  plate takes the new score, squashes under it (`fx-squash`), lights and
  `climb` plays, beside any plate already lit for a tie, and a plate whose
  archer fell out of the top goes dark in the same instant. A leader who
  pulls ahead alone gets no line: their plate stays lit as the others go
  dark with the hit. Each archer who takes the top in the same frame gets
  their own line in their colour, and each plate holds its old score until
  its own line lands. A lead taken while lines are flying replaces them: the
  old lines go out and their archers' plates take their scores at once, lit
  if they still share the top. A line whose archer falls
  out of the top before it lands goes out where it is, so no line ends on a
  dark plate.
- **An arc.** A drawn bow lays a dotted arc in its archer's colour along the
  path its arrow would take, the dots shrinking and fading along it, the whole
  arc stronger as the draw grows.
- **A clank.** Arrows that knock, two in the air or one striking an arrow
  that has landed, throw a short puff of small sparks (under 200 ms) in the
  striking arrow's colour where they meet; the landed arrow wags about its
  tip.
- **Time.** While the last arrows land after the clock runs out, "Time" is
  called where the count stood, in its type at half its size, and pops once
  (`fx-pop`). The bows drop to half strength, as do the halos of the hits that
still land, and the arcs go; lit plates
  stay lit, and arrows already in the air land and score as always. No cue
  plays.
- **The ending.** The results stay in the gallery, drawn from the last frame
  the board saw: "Time" and the clock's zero leave, arrows in the air or
  stopped at a wall or the rail go, the arrows lodged in targets stay, and
  the target faces drop to half strength. Where "Time" stood the winner's name
  pops in brass display type, stepped down to fit a long name, with the stamp
  "Wins Bow by N" under it (N over the runner-up; "Wins Bow" alone with one
  archer), so the eye enters on the name and reads down. A soft brass line
  runs once from under the stamp to the winner's plate, and as it lands the
  plate turns gold with its total one size larger: the total stands only
  there. The winner's bow returns to full strength in their colour. A tie
  reads the tied names ("Di & Eve", or "N archers" past three) over "Share
  the win", with a line and a gold plate for each. When nobody scored the
  gallery reads "No hits" in chalk, with no stamp, line or gold. A board that
  loads during the results has no frame: it draws the empty gallery with the
  plates spread along the rail and the same call.

Under reduced motion the stamp stands still, the target does not kick, and no
sparks fly and no streak runs: the edge moves to the new leader at once and `climb` still plays.

**Tank battle is a sand table.** A model battlefield seen from straight above
in a dark room, under one lamp hung a little up and left of the table; it has
no rig ([Each game is its own world](#each-game-is-its-own-world)). The field
keeps its shape (1600 by 900) and its place on the wall through play.

- **The table.** Packed sand, warm dark khaki with a fine grain, brightest in
  a wide pool around the middle and falling off toward a dark timber rim. The
  sand runs past the field's edge in an apron as wide as a base ring's
  overhang, so a tank parked in a corner has its whole base ring, and the
  leader's brass ring, on sand inside the rim. The rim's top and left edges
  catch a thin line of light and throw a shadow onto the sand inside them.
  The table's bottom margin on the board equals its side margins.
- **One light.** Everything raised throws a short shadow down and to the
  right. The tanks are the brightest things on the sand. Cover is sandbag
  walls one step above the sand's value: a deep cast shadow, a dark side, a
  top close to the sand with a lit up-left edge, the top carrying the sand's
  grain at half strength, so a wall reads by its shadow side, not its top. A blast bites the cover in 10-unit cells, and the drawing
  follows the cells on the diagonal (`coverOutline` in `client/tank-board.ts`),
  so a bitten wall reads as chewed, never as stairs.
- **A tank is a model on a round base.** The base and hull are in the
  driver's colour, the turret and barrel in the gunner's, with dashes along
  the gunner's aim that stop at the first wall they meet. The base's ring is the health gauge, full colour for the
  health left; a small pointer on it shows where the driver is steering. A
  dashed chalk ring stands outside the base while a respawned tank is safe;
  a destroyed tank is a dark wreck on a scorch until it returns, with a faint
  ring in the driver's colour where its base was. The leading tank wears a
  thin brass ring, a full circle 3 units wide, about 3 units outside its base
  ring, or outside the safety ring while that shows. No names on the field.
- **The plate rail.** Between the title and the clock, one plate per tank in
  tank order, standing on the far rim. The rail rests during play: each plate
  has a dark face, a top edge in the crew's two colours, the names each in
  their player's colour and the score in resting chalk, one step smaller
  than the leader's, taking each change with a brass tint. The leader has one
  small device in two places: on its plate a brass top edge and the score in
  lit brass at the larger step, on the field the brass ring round its tank.
  Every crew level on the top score above zero carries both; with nobody
  above zero there is no brass. The leaders are always the top of the scores
  shown, so a crew that drops off the top loses its brass in the frame the
  new leader's plate takes its score. A wrecked crew's plate stands at half
  strength.
- **The lamp.** It is low through the count-in, the numeral full chalk over
  the table, and comes up as play starts. The count-in dims the sand, the
  walls and the rim only: the tanks keep full strength, since those seconds
  are when a player finds theirs.
- **Time.** When the clock runs out the lamp drops to its count-in level and
  "Time" stands in the count's place in full chalk while the last shells
  land. Aim dashes and steering pointers go; shots in the air, bursts and a
  kill's line still play and score. The ending follows once the last shell
  has landed; after a last kill the plate's final score stands for most of a
  second before the ending appears.

Fire is the table's own light: warm, white-hot at the core and brass toward
the edge, never a player's colour, landing on the sand, walls and tanks around
it. A player's colour marks whose event it is: the ring, the stamp, the line
of light and the plate. Each board event is drawn where it happened:

- **A cannon shot.** A short warm flash at the barrel's tip with a small pool
  on the sand under it; the shell is a bright dot trailing a fading tail.
- **Machine-gun fire.** Each round is a bright head with a long fading tail.
  While the gun fires its muzzle holds one small steady glow and the gunner's
  aim dashes stand down, so a burst reads as rounds in flight, never as a
  dashed line, and the table never flashes.

Where fire lands it is ranked, a kill above a hit above a miss:

- **A miss.** A shell that lands on a wall or the sand with no tank in reach
  makes a small puff: a short pale core, a few pale sand-coloured sparks and
  a small scorch, no pool of light. Where it bites a wall, the missing cells
  are the mark. A machine-gun round lands as a small spark.
- **A hit.** A hit shows on its target: the arc its base ring loses flashes
  white-hot as it goes, for about 300 ms, for a shell and for each gun round
  that lands. A shell that hits makes the cannon burst: a white-hot core at
  the point, a soft pool of warm light out to twice the blast's reach that is
  brightest at once and fades evenly over about half a second, lying only on
  the sand inside the rim; sparks that are small points thrown wide, gone in
  about a third of a second and never past the rim; and a dark scorch on the
  sand that fades over about five seconds. A burst near one still fading
  restarts that pool rather than stacking a second. A shell hit that does not
  kill stamps its gain small at the target in the scorer's driver colour
  (`+30`, about 60% of a kill's stamp), two shells from one crew on one tank
  in a frame stamping their sum, with no ring and no line; the plate takes
  it at once with the brass tint alone. The board draws hits from the
  frame's `hits` list.
- **A kill.** A larger burst of sparks opens from the wreck, a ring of light
  in the scorer's driver colour opens once from just outside the wreck's base
  ring, so the wreck never wears the scorer's colour, and a stamp in that colour
  with the killing shot's whole gain from that tank, its damage and the kill's
  points (`+80` for a 30-point hit that kills), pops above it (below it near the top rim), holds, rises and fades. About
  150 ms later a soft line in the scorer's driver colour, with no bright core
  and no head, grows from just outside the wreck's ring, clear of the stamp,
  to the bottom edge of their plate and lands within about 450 ms of the
  kill. The line carries exactly the stamp's points: while it travels the
  plate shows the score less the points still in the air, so one shot moves
  the plate once, by the stamp's number. A line landing is the plate's
  moment: in that frame the plate takes those points, squashes and fills
  with the driver's colour, and the fill settles back to the resting face
  within about a second, leaving the leader's brass if the crew is on top;
  the line then draws in after itself into the plate. A line
  whose crew is not on top still delivers the score. Two kills by one crew
  run two lines, each bringing its own points. A tank that destroys itself
  gets the burst and the wreck, no stamp or line.
- **The ending.** The table stays, the lamp low and the tanks gone. Over the
  middle the call names the winning crew in their colours with "win" in chalk
  ("Rex & Ivy win", "Ivo wins" for a solo tank); a shared top score is "Draw"
  over the tied crews' names, and a scoreless match is "Draw" alone. Under it
  each crew has one row, place, names and points, equal points sharing a
  place; the first place stays at full strength and the rest step down. The
  call and the list sit on near-black ground that fades out at its edges, so
  no wall shows through a glyph and the table still shows around them.

Under reduced motion the stamp stands still, no light or sparks fly, no arc
flashes, no plate squashes and no line runs: the plate takes the score and
the lead at once, and the scorch stands until it goes.

**Tug of war is one picture.** The field under the header is a 1600 by 760
wall with the rope across its vertical middle. Two posts in the sides'
colours stand about 400 px either side of the centre at 1920 wide, each from
a little above the rope to the flag's foot, with the side's name standing
once above it; a dimmer chalk tick of the same height marks the centre. The
contest runs between the posts: there the wall holds only the rope, the
tick, the knot with its chalk flag, the count numeral and the call. The knot
travels from the centre (level) to a post (the server's flag at 1), drawn
as a damped spring chasing the server's flag, and the swing cues and a win
at the mark follow the drawn flag, never the frame, so sound and crossing
are one event. The teams stand outside the posts: each player is a name
plate on a cord about a plate's height long, stations running from the post
out to the wall's edge and alternating above and below the rope (one or two
on a side hang in one row below it). A plate's edge and cord carry the
side's colour, its name is chalk, and a small knot in the player's own
colour sits where cord meets plate; names size to the room a side has
between its post and the wall's edge, under the side's name at one or two a
side and down to the floor at six, plates grow with them, and six a side
reads at 1280x720. Stations are fixed. A pull kicks its plate toward
its own edge and back within 150 ms and sends one bright segment along the
rope, the side's colour turning toward chalk at its head with a glow, from
the cord through the post to the knot; one pulse per player is in flight at
a time, and reduced motion shows neither. The rope from the centre to the
knot takes the leading side's colour, and a post glows as the knot covers
the last fifth of the way to it. In the last five seconds the posts stay at
rest and the centre tick flashes with the clock. During the count-in the
tick is drawn only below the rope, so no line joins the numeral and the
knot.

A win at the mark stops the knot at the winner's post, lights the post in
full and turns the whole rope the winner's colour. A win on time leaves the
knot where it stood with the colour from the centre to it, and "Time" stands
on the centre line for 900 ms first. Then the call takes the count's place,
name first: the side's name large in its colour over one line in the
eyebrow's mono capitals, "wins at the mark" or "wins on time"; a level pull
reads "Draw" in chalk over "level at time". A low wash of the winner's
colour falls off from their edge of the wall and is gone before their post,
so the stretch under the call stays dark. The winner's plates kick together
and stay lit while the losers' dim, and every plate shows its player's pulls
(each tap weighted by fatigue, the number the desk's rows show) as a plain
number under the name, chalk on the winning side and
`--chalk-rest` on the losing one; no count shows during play. The results
phase keeps this picture when the board saw the match, since every name is
already on it; a board that loads during results shows the verdict and each
side's names on black instead. What the night gained is counted at the
scores beat.

The `groove` bed plays from the board while the room is gathering: on the
welcome screen, in the lobby and over an introduction (`groovesAt`), and while
a minigame sits ready, unless that game draws its own lobby on the board
(`lobbyOnBoard`). It is as full as the room, reaching the whole pattern at
six connected players. Ordinary play between questions has no bed: keyed on an
idle round it would swell back between every pair of questions.

Sound starts on the first key press, click or touch on the board ("Press any
key for sound" until then), since a television board may only have a keyboard.
The room's mix comes from the host desk; the board carries one quiet control,
a mute button in the sidebar's foot (`.board__mute`, also the `M` key).
Connection state sits beside it as a `.lamp` reading Connected, Connecting or
Reconnecting, the same three words the phone and the host desk use — the room
never needs it, but the host glancing at the wall does.

**The standings climb.** The standings mark
the podium with `.rank` medals (1st/2nd/3rd in brass, silver, bronze); below
third the place is in `--dim`. Names are Big
Shoulders and scores are readouts. Once anyone has points the top row is
brass-lit (`.row.is-top`), and so is every row tied with it. A row whose score
changes takes a wash across the whole row (`--row-flash-dur`, brass up, tally
down) while its number flashes, and stamps its delta beside the score for about
a second. A row that
overtakes another is lifted for the length of its slide (`--rank-lift`, a
shadow and a brass edge) and wears a rank chip, "▲2", that pops and fades
(`--rank-chip-dur`); `climb` plays once per reorder. A row that only moved up
because another fell is not lifted.

**A join is an arrival.** A player the board watches join drops into the
standings, and into the lobby roster while it is up (`fx-drop`), with a
sparkle in their identity colour, and `join` plays one pentatonic step higher
for each player already in the room. A board that loads into a full room plays
none of it, and a known player reconnecting is not a join.

**The milestone is a murmur, the recap is the encore.** A milestone (`.board__milestone`)
is one line in the stakes corner, under the chip, for the question or match
it belongs to; it never enters the middle band and never covers the hero. It
waits for a choice or closest reveal to finish playing, as the standings do. The
lead is a standings fact, so its call lives on the rail, not the stage
(`Wall.newTop`): when the sole top above zero changes hands, whatever moved
it, a miss below included, the brass moves to the new top row and a brass
tag "New leader" (`.row__tag`, at the rank's size) stamps onto that row's
top-left corner, standing mostly above its top border, once the row has finished its climb. It stays for the
question or match, as a milestone does, then fades. It is not called again
while that player keeps the lead, and with nobody above zero there is no
leader, no tag and no brass, as the standings place nobody.

**The finale is a podium.** The server stamps the spend (`setlist.spentAt`),
and every surface reads the ceremony's step from that stamp on its own synced
clock (`finaleStep` in `shared/wall.ts`): the brass build, then 3rd in bronze
and 2nd in silver each take the middle lane (`.board__finale-step`: the place
over the name, the score under it, the hero's slam and glow) to a `podium`
cue, the second a step higher, then the winner arrives to the `fanfare` with
confetti thrown from both sides of the name, so it never crosses the brass line
over it, under a brass line that says what they are ("Winner of the night",
"Winners of the night" for a tie). The whole ceremony plays under the `show` light—dim on build, striking on per step in bronze (3rd) and silver (2nd), and on 1st holding the same wide podium cone geometry (`1.15 × 0.66`), staying dim through the first half of the fanfare buildup, pacing two crisp gold flickers on the rising pickup notes (390 ms and 650 ms), then flaring past full brightness and width on a wider `32°` white-gold opacity overdrive cone through and past the 870 ms–2.25 s final blare as the winner slams in and confetti fires, before exhaling slowly back to steady gold by 3.4 s—and a board that loads mid-ceremony plays no cue for a step it did
not watch. After holding the solo winner under steady gold until 4.3 s, the winner glides smoothly onto the rising gold `1st` pedestal in one unified move with the standings sidebar sliding in and `2nd` (silver left) and `3rd` (bronze right) rising into Olympic podium order, the steady gold spotlights melt seamlessly into chasing twin rainbow-prismatic beams on a continuous sine sweep, and a staggered celebratory bounce loop plus periodic sparkle/confetti encores begin (disabled under reduced motion). Long names and ties scale down cleanly to fit their column.
About 5.5 s after the name appears, a recap band
(`.board__recap`) sits cleanly under the podium, each card a
small panel with its title tight over its own name at `--t-xl`, so a card never
reads as a caption of the winner or its points as the winner's total, and cycles the night's recap cards, one every
4 s, each rising in. Cards are only positive or neutral facts (no slowest, no
most wrong): a recap that embarrasses a guest is not a keepsake. The sidebar stays off-screen until the winner is up, and
the phone's dial is blank until then, so the standings never call a place first,
while the bar keeps the player's own score. A tie shares a step, and a step with
nobody on it (a tie for 2nd leaves no 3rd) is skipped. A phone says "Final"
with no place until the wall calls its tier; 4th and below are called with the
winner. "Replay finale" on the host desk re-stamps the spend and plays it all
again; a board or phone that mounts after the ceremony shows the settled
finale, with the sidebar and the recap band in place at once. Under reduced
motion the build is the brass spot fading up and out at one size, with no
white flash, and each step cuts in at its time: the place, then the name, then
the score. The sidebar's
code then points at `/recap` ("Scan to keep the night"), so a phone can keep
the cards and the final standings.

### Arrival — the lobby and the introduction

Two moments that sit above everything else. The **lobby** is a Test buzzer:
the phone shows one buzzer ("Test buzzer", sub "Practice only · no points"),
the board lists the roster with a Tested/Not yet chip, and a press lights the
name for a moment with `fx-flash`, rings the card with an `fx-ripple` in the
player's colour and plays a `stamp`. The **introduction** is the block's
title card (§5) on every surface. The same card stays up after the
introduction closes, or appears on its own with a host driving, and through a
match waiting on Ready, until the block's first arm or its match starts. No
game draws its own ready screen. Neither is a round: no points, no new keyframes.
The board covers its old content while one is up; the QR and identity bars stay.
Each surface claims only what the server saw: the board takes names and colours
from the roster, never from practice receipts, and a phone says "Buzzer tested"
only from its own receipt. The host's arrival block gates nothing on readiness.

### Host — a control room driven by the keyboard

The host is at a laptop and runs the night from the keys. The desk is one
window with no page scroll: a top bar, three columns and a bottom strip. It is
read the way section 1 says a frame is read ("How a frame is read"), its
subject is the go (section 9), and it holds section 1's "One fact, one home":
a fact is stated once in a frame, and amber is the live Space action and no
other thing. It holds section 1's clock rule ("A clock is the subject only
when time is") this way: a wait the room is watching takes Space off the desk
and its count stands in the plate; a time the desk does not wait on is a
plain line.

**Left: what the room sees** (`.desk-wall`). The band (`.desk-band`) is a
small monitor of the board: it names the board's moment in canon words, lit
by the board's light (`data-light`) in the board's own colours; while a
player has the floor it shows that player's name in their colour, as the
board does. Its sub-line drops any part the band's own title or the centre's
eyebrow or headline already says, so after Correct it reads `Correct` alone. The band
carries no clock. Every title card is `Title card` here, whether the block is
at rest, its introduction is up or its match waits for a start, and the
scores beat is `Scores`. Under it, only while a question can be asked, one line: the
question's place and kind, or `Points for this question`, with the mode's
chip and the value stepper. On first open and while the lobby is up a
checklist sits here: the board open on the TV, phones joined, tonight's plan
with Change. The pack question follows, the heard part in chalk and the rest
dim, a choice question's options with the right one marked and their picks,
and the answer in bold chalk, a step larger than the text around it, marked
`only on this desk` until the board shows it. The question, the value stepper
and the mode's chip show only when the moment can be a question: not during a
match, a block that is a match, or after the setlist is spent, so the column
never offers an answer to a question that is not in play. The reader (Pause,
Stop, Read) and the typed line for the wall sit at the foot. With a drawer
open the band drops to house light, since the host is not looking at the room
through it.

**Centre: what the host does next** (`.desk-go`). The card (`.desk-now`) names
the moment: an eyebrow, a headline, short lines, and facts such as the answer
and what was heard. While a block's title card is up and its match is not
open the eyebrow reads `Now · the title card is up`; once the match is open
and waits it reads `Now · the match waits to start` and the headline names
what the room sees, `Title card`, with the count the start waits on
(`Title card · 0 of 5 ready`). The headline is full chalk in every state and the card's
left edge is the neutral rule in every state: whether Space is live is the
slot's job alone, and a player's colour beside a verdict would read as the
verdict. The answer appears on the card only for the question in play; a pack
question the room has not been asked stays in the left column under `Up
next`. A running match may put one meter on the card (Tug of war: each side's
name at its end of a thick bar that always carries the rope's marker,
centred while the rope is level and offset toward the side ahead, the bar
filled from the middle to the marker in that side's colour; the word `Level`
stands beside the marker only while it is level), so who is ahead is a
picture. A number beside the bar states only the quantity that decides the
match; the rope is moved by pulls per player, so a side's summed pulls stand
on its rows and not beside the bar.

Under the card, always at the same place and height, sits the slot: either
the slab or the plate. The slab (`.desk-slab`) is the go: one amber button
carrying its `Space` cap, and `N` too when N calls the same step. While an
answer is judged, Wrong stands beside it outlined in tally red with its
penalty and `W`. For a moment after the go or the answering player changes
the slab is a paler amber and the line under it says it is asleep, so a
double tap cannot skip the step that just appeared. The plate (`.desk-plate`)
is dashed and unlit, is headed `Space does nothing now` in every state where
Space does nothing, in small sentence case at 60% chalk so it reads as a fact
and not an alert, and carries one line under the heading:

- **A reason**: why Space is off or what ends the wait (the room can buzz,
  the podium is running, a duel has no pair yet). A go the server would
  refuse is this same plate with the refusal's reason. The reason repeats
  neither the headline nor the card's sub-line.
- **The countdown**, while a clock runs: what happens at zero, the word `in`
  and the time in cyan at headline scale, its unit small in chalk beside the
  digits (`Match ends in 11 s`, `Picking closes in 0:45`, `Turn ends in
  48 s`). This is the clock's one home while the desk waits on it. A game's
  own clock line names what happens at zero in the same form. While the slab
  is live and a clock runs (an answer being judged inside its window) the
  same sentence is one body-size line of the card instead, so a clock is
  stated once in every state. A timed fact the desk does not wait on
  (Poker's blind level) is a plain line of the card with small cyan digits
  and never the plate's countdown, by section 1's rule for when a clock is
  the subject.

A refusal is one sentence in bold chalk that flashes once (`fx-flash`): a
press of a refused step's key or a click on it sends no message and puts the
reason in the plate's line for a few seconds, or on the line under the steps
while the slab is live or the plate holds a countdown. A refused press of
Space itself adds no sentence: the plate's line as it stands flashes. No
refusal is boxed or lit.

Directly below the slot: the other steps (`.desk-also`) with their key caps,
in a row that keeps its place whether or not it holds a step. While the slab
is live they are small buttons, cancel and close as ghosts. While the plate
shows, the likely next acts (Time up, Close picking, Draw two, the match the
scores lead to, the night's three choices) stand as equal buttons across a
row at a hand's height, chalk on a paper border, never amber; one the server
would refuse is dim and answers a click with its reason. The ways out and
aside (Cancel match, Cancel duel, Open a duel, Skip block) stay small plain
buttons in the row under it, so the wide outlined place means the likely
next act and is empty during a match. Under the rows is the line saying what happens next (`.desk-then`).
Undo has one home, the bottom strip: the centre never repeats which step Z
would take back. A dashed frame is kept for what does nothing: the plate and
Undo while it is off. Open a duel is a menu in the row once a player is in
and until the setlist is spent, and Skip block a button. When the night is
over the plate says ending a night is never one stray tap and the three
choices are the row under it, equal in width and weight, one line each.

The scores beat between two blocks is a wait like the podium: Space is off,
the plate counts it down to what the board shows next (`Title card in 6 s`),
the headline says whose
scores they are (`Scores after Trivia`), and the step Space will hold next
stands in the row, where a click, or the step's own letter key where it has
one, still takes it early: Space is off because Space is the reflex, and a letter is a
deliberate press. The rail keeps the
block that paid as the current block with its Scores chip lit and the block
that follows in its Next slot, so the card does not name what follows. On a
match block the
title card is up before the match is open, so Space there is `Open match`,
then `Start match` once it waits; `Start match` stands only where the press
starts play. On the block's introduction the go names what the press does:
`Question 1` on a quiz block, `Open match` where the box opens the match on
the press, and `End introduction` where the press ends the introduction and
the title card stays (autoplay off, or Poker). Under autoplay the
waiting match's sub-line says who starts it: the box once everyone is ready
or after a minute, Space alone when the box did not open the match, and
that the box cannot start it yet while the start would be refused.

**Right: the room** (`.desk-room`). The head names what the list is sorted by
(`Room · by score`, `Room · match`, `Room · votes`) and how many are here. The
number column is headed by what it counts: the game's own unit during a match
(`pulls`, `points`, `chips`), `score` outside one, `ready` while the room
readies for a match (the rows then stand in join order, a team night's blocks
in team order, with each row's ready
tag under the header in place of a number, so
the line naming who is not ready lists them in the same order), and no
header over a column with no number. Each row is a player: rank, lamp, name, tag, the last
award's delta and the number, edged in the player's identity colour; an away
player dims. The rank is the shared place the board and phones show (`placed`
in `shared/scoring.ts`): a tie shares its place, nobody is placed until
someone is above zero, and on a team night the teams are placed. A tinted row means the
moment is about that player: answering, in the pair a vote would seat,
seated, drawing, to act: one player, never a whole side. In a match with its own teams (Tug of war's two
sides, Phantom Ink's Sun and Moon) the row's edge is the side's colour and
the side's name stands beside the player's in that colour, an idle member
included; the teams stand as one block per side, in score order inside it,
and a player outside the match has no edge colour and sits dim. Where a game
says one side has the move (Phantom Ink between turns) that side stands
first and both sides keep the same plain rows, since a block of lit rows
makes the other side read as out; the headline names the side and the step
and, during a vote, what is voted on in the board's words
(`Sun's turn · ask or guess · 2 of 3 voted`, `voteTitle` in `shared/ink.ts`), a member who has voted carries a small
`voted` tag and each side's writer, who casts no vote, a plain `writer`
tag, so the bare rows are the votes still owed. No name dims for waiting its turn. A Tank battle
crew is one row naming both members (`Kai & Rex`), edged in the tank's
colour; a solo tank is one name. On a team night the list stands one block
per team: a quiet head line carries the team's name, place, last delta and
its score at a player's score size, its members stand under it as their own rows with their own tags,
edged in the team's colour, and players with no team stand below the last
block under a head line of their own, `No team`, with the gap a team gets
and no place. A player's own colour appears nowhere on a
row that stands on a side. The tags:

| Tag | Means |
|---|---|
| Chalk, outlined | The player the go waits on: not tested, no pick yet, no vote yet, no team, not ready. Outlined only while some rows differ; when every player carries the same one it is plain paper, since the headline already counts them. A running match waits on its clock, so an idle player's word there (`no shot yet`) is plain paper. A player's state is said here and not in the centre: the card counts (`2 of 5 picked`) and the rows say who. A row holds one fact, so a player who leads a vote shows the votes, and only then does the card's sub-line name that player as not having voted |
| Paper with a check | Done: tested, picked, guessed, ready |
| Bold chalk, on a tinted row | Has the floor (`answering`), or is in the pair a vote would seat, or seated, or has the turn in a match (`drawing`, `to act`) |
| Brass | Points: `correct` for an answer the room got right, by a verdict or a choice pick; first place where a game's results give places |
| Paper, tabular figures | A measurement or a count: `buzzed +40 ms`, a place below first, a vote count, a match word |
| Paper | Watching a seated duel |
| Paper, on a dim row | Out of play: locked out of the question, missed in a duel, out of a match, folded, destroyed |

Red on the room list is a negative delta, points lost, and no other thing. A
match's result is the points gained, as the gold delta; a place is tagged
only where the game itself gives places, so a row never carries two. A row's
word never repeats the number beside it or the headline: Tug of war's rows
are a name, a side and pulls, Phantom Ink's a name, a side and `writer` or
`voted` where it applies.

While a duel waits for its pair, the rows are buttons and the plate's line
says so (`or click two names`); two picked rows offer Seat them.

**Top bar** (`.desk-top`). The desk's lamp, the board's lamp (`No board open`
when no TV has it), the setlist rail (`.desk-rail`, section 5), and the Games
(`G`) and Players (`L`) buttons, brass while their drawer is open.

**Bottom strip** (`.desk-tape`). Undo with its `Z` cap names the step it takes
back, with the next steps after it in muted text. Each time a new step becomes
the one Z takes back, the button flashes once (`fx-flash`). Once the box confirms an
undo, `Took back …` stands beside it for a few seconds and Undo stays
pressable. It is off during a match and offline, and says so. Mute (`M`), volume and music sit at the right.

**Undo is server-side**, goes back 20 host actions, and names the one it takes
back (`Correct · Bea +100`, `Removed Bea`, `Value 300`), in the terms of
what the screen shows: a Next or a match's close that ended a block is
`Ended block 1 · Trivia`,
since the scores and the next title card stand where a question was. A run of one setting
(the value, one score, one player's name, the answer window, choice or reveal
time, autoplay) is one step, so clicking the value stepper five times takes one
Undo. Awarding points to the wrong player is the mistake a host actually makes.

**Drawers** (`.desk-drawer`). Games and Players slide over the centre and right
columns and leave the left column in view. The head names the drawer, says
which keys are off and which still work while it is open, and has Close with
`Esc`; Space presses the focused button or fold inside it. A line under the
head says what is on the desk and what Space will do once the drawer closes;
while a player has the floor that line is larger, in chalk with a chalk
edge: `Bea has the floor. Esc to judge.` The drawer holds no amber: Space
presses none of its buttons. Games holds how the night runs, the setlist builder and one fold
per game (`.host__game`), its labels in one column left of their fields and
the setlist as a table under one header row; a refusal that covers the whole
drawer (a round in flight) is said once at its top and the fields dim. Players
is one row per player: lamp, name field, score stepper and a dim Remove, then
a `Removed Bea` row with its own Undo while that removal is the newest
step, then Play as teams with its team rows, Open lobby for a late phone, and
Clear night. Clear night and Clear setlist are drawn quieter than the
controls around them. `#games` and `#players` in the
URL open them. The drawer spaces its blocks itself, so no control inside it
sets its own margin. The teams switch and Add team sit together; a control
separated from the switch that enables it reads as belonging to neither.

**Offline.** When the desk loses the box, every column dims and the card
alone stays at full strength: it reads `Desk offline` in chalk, how long ago
and that the game carries on in the box; the plate is headed `Every key is
off`; Undo says it is off while offline; the top lamp reads `Desk offline` in
chalk with a hollow dot.

**Keys.** One table (`client/hostKeys.ts`) binds them, and every button shows
its key's cap from it:

| Key | Action |
|---|---|
| `Space` | The go |
| `N` | Call it: Time up, Close picking, Close guessing, No verdict, Next question |
| `R` | Again: Open the rebound now, Redo this question, Put both back in, Play again, Replay finale |
| `A` | Arm by hand |
| `C` | Correct |
| `W`, `Shift` | Wrong, with the penalty |
| `X` | Wrong, no penalty |
| `P` | Pause or resume the reader |
| `G`, `L` | Open or close Games, Players |
| `Esc` | Close the drawer |
| `Z` | Undo |
| `M` | Mute |

`N` and `R` fire whichever of their steps the desk offers. `Shift` scores
Wrong only when it is pressed and released alone within a second: another key
down while it is held (`Shift`+`Tab`, a capital letter), a click, or a longer
hold cancels it, so tabbing backward through the desk never scores a player.
Keys never fire
while focus is in a text field, a select or a `contenteditable`, never with a
modifier held, and never while offline. With a drawer open only `Z`, `M`,
`Esc`, `G` and `L` act.

### Phone — one object in one hand

The buzzer is a physical object: a domed arcade plunger in a housing (`Buzzer`
in `client/Buzzer.tsx`, `.plunger` in `client/buzzer.css`), lit from inside when
it is live. Light is the state language, as it is on the board, and the whole
screen takes a wash and an edge glow in the state's colour (`.player[data-mood]`),
so the corner of an eye is enough.

Top to bottom: the status bar (name in identity colour, so you can tell whose
phone you picked up; the link lamp; the score only while the standings window
is away or holds no row of yours, since your row already carries it), the standings window (see
`.dial`), the mirrored question or picture, the duel line, the pick countdown,
then the housing filling the rest of the screen down to the safe area, with the
reaction tray and items under it. The thumb's best ground belongs to the dome.

**Nothing moves under a thumb.** Every state lays out the same boxes: the
reason plate at the top of the housing is a fixed two lines, the standings
window is always three rows, the mirrored question is a fixed three-line slot
pinned to its newest words, and on a buzz round the reaction tray keeps its
slot when it is hidden. The dome is sized from its own cell with container
units and the label from the dome (`face` in `client/dome.ts`, then a measured
shrink for wide letters), so any name fits at any housing height.

| State (`data-mood`) | Dome | Around it |
|---|---|---|
| waiting | Unlit smoked glass, dim ink | No wash. Locked wears this too when you lost the race or someone else is answering: you are not out |
| open | Lit tally, `--hot` ink, a breathing halo | Tally wash; chevrons on the plate when no reason is printed |
| placed, pressed | Latched down, tungsten ink | A tungsten ring fills over the collection second (`COLLECT_MS`) |
| first | Brass, dark ink, turning rays | Brass wash |
| barred | Dark oxblood, hatched housing | The label shakes once on arrival. Only for being out of the question: Out, Frozen, sitting out a duel, or a wrong answer in a test (`WON_BY`); in a contest nobody is wrong, so a guess that did not win rests in waiting |
| verdict | A display, not a key: a flat, recessed dark disc with no lift, gloss or halo, the name in brass or tally and the reason under it inside the disc, so the line stands with the name; the plate is left blank | A faint wash in the verdict's tone, so right and wrong differ by light as well as hue |
| lost (`data-lost`) | Unlit, tungsten ink, a turning broken arc (never the solid count ring) | Dashed tungsten housing, no wash |
| primary | Lit tungsten | The lobby's Test buzzer and the join control: tungsten is the primary action, red stays for the real open. A confirmed test pulses brass without rays, which stay for You're up |

Every state says *why* in a printed line on the plate (the verdict prints it under the name instead), in sentence case and
`--chalk` (tungsten while the link is down), because a dead control with no
reason is the worst thing this app can do. The quiz buzzer's label, reason and
mood come from `phoneOf` in `shared/wall.ts`; `Player` only swaps the barred
dress for the waiting one on Locked, and the component adds the link's dress
and the type. A reason that is a
measurement (`+997 ms`) is printed large in cyan. When the line changes while
the plate stays up, the new line rises in (`fx-rise`, keyed by its text), so a
changed reason is seen to change; a plate's first line is simply there, and
under reduced motion the change is a cut. The nomination card's plate does the same.

| State | Label | Reason |
|---|---|---|
| Idle | Wait | The host has not armed yet |
| Delay | Wait | Any moment |
| Open | Buzz | — |
| Pressed, still collecting | In | Counting the rest of the field |
| Won | You're up | Answer it |
| Lost the race | Locked | +20 ms |
| Locked out | Out | Wrong answer — you sit out the rest of this question |
| Team locked out by a teammate's miss | Out | Your team missed · Red is out for this question |
| Sitting out a duel | Duel | Only they may buzz |
| Sitting out a duel's rebound | *The misser*, in tally | Missed · −200 · Rick may buzz |
| A duellist, the beat after the other's miss | *The misser*, in tally | Missed · −200 |
| Duel, both seated players missed (seated or not) | Nobody, in the waiting dress | Both missed · no winner, until the answer is shown; then Both missed · the answer is on the board |
| Nobody answered | Nobody | Watch the board, until the answer is shown; then The answer is on the board (the dome already says nobody got it, so the plate does not repeat it) |
| Pick or guess in, still open or revealing | Locked | Your pick · Saturn; Your guess · 1,700 steps |
| Locked, no press | Locked | Someone else is answering; in a duel, the other duellist's name: Ada is answering |
| Correct answer | Right | The points actually awarded, including a mode bonus; in a duel, +400 · you win the duel |
| Someone else scored | *Their name*, in brass | +400 · right; in a duel, +400 · wins the duel, for the loser and everyone sitting out |
| Someone else missed | *Their name*, in tally | −200 · wrong, rebound opening |
| Link down | The last known label | Connecting, Reconnecting, or Reconnecting — your press is saved |

**The press has no lag.** On `pointerdown` the pressed attribute is set on the
element before any state update, with no transition on the way down, so the
dome is down in the frame the thumb lands; a thin ripple grows from the touch
point and is gone inside `--plunger-ripple-dur`, before the next state; the
dome springs back in `--plunger-rise`. The whole housing is the target. An
accepted press latches the dome down while the field is counted, which is a
state, not an animation, so it reads with motion reduced. When the round locks
the dome springs back up as You're up or Locked. The ring is timed from the
first buzz, not from your press: a phone that pressed into a count already
running draws no ring until the server shows its place, then draws it at the
true phase.

**Never `disabled`.** A disabled button swallows pointer events, which is the
dead feel. The plunger carries `aria-disabled`, and a press on one that is not
open is answered: a small shake of the well, the `phone-refuse` tick and a short
haptic, at most once every `REFUSE_GAP_MS` so mashing does not machine-gun. A
latched dome, a brass one and a placed one (your pick or guess is in) stay
silent: the press was taken, and good news is never answered with a refusal.
A pick tapped after the countdown has closed gets the refuse tick, not the
press.

**The link is said at once.** The lamp (`.player__lamp`, shared by the minigame
phones through `PlayerBar`) reads Connected, Connecting or Reconnecting, with a
blinking tally dot when it is not connected, and the housing takes the lost
dress with the reason on the plate, the talk dome included. The dome keeps its last known label, and a
press on an open buzzer is still taken and held: "your press is saved". There is
no grace period on the phone.

The **join screen** is the front door: the title as a lit sign (`fx-neon`), the name field,
and a join control that is the first press of a plunger. The join fires on the
click, never on `pointerdown`, because only an activation can unlock audio
(ADR 0017). The screen sizes itself from the visual viewport, so it holds with
the keyboard open; under 420px tall the sign drops to one line and the reason
sits beside the dome. Returning players get "Play as <name>".

Under the housing, a phone that cannot buzz gets the **reaction row**
(`.react-row`, four `.btn` with a brighter edge and face than a plain button, since they are the screen's only action): Ooh, No way, Too slow and Legend, while someone
else answers and while a verdict is up. A tap disables the row for its three
seconds, so a dropped tap is never silent. The row is a flag beside the mood,
not a state of the buzzer, so it sits under the verdict too. It is stowed for
every player who can still buzz while a round is armed, a rebound included.

The verdict is the one state about someone else: the whole room is being told
it at once, and a phone face-down learns nothing from the dial. The name takes
the tone the board's hero takes. The name waits for the board to finish typing
the transcript, so it never names the result ahead of the line; a payoff stays
until the next arm, a miss only while a held rebound waits. The player who
answered keeps Right or Out. Only the name takes the tone; identity colour
stays off its letters and the edge, which carry state here (an identity red
would read as a miss).

The locked-in leader answers by holding the same dome, held down while they
talk. A hold under a quarter second is refused as too short and leaves the
window open, one past six seconds sends what it has so a stuck finger cannot
hold the round hostage, and dragging down cancels (the dome goes dark, tally
ink). The housing sets `touch-action: none`, because a scroll that claims the
gesture fires `pointercancel`, which must never read as release. With no mic
(denied, or plain http, which is no secure context) the phone shows "Say it out
loud" in a dashed housing with an unlit dome, since a lit dome on an inert
surface reads as a button that stopped working. Talking plays no cue and no
haptic: both would land in the recording.

While a duel is nominating by vote or by volunteers there is no buzz to make, so the nomination card
takes the housing's place and there is no dome: its plate says what to do
("Vote: who plays the duel?", "Who plays the duel? Tap I'm in"), says
whether you are in or whom you voted for, and under it the nominee keys sit in
two columns that share the housing's height, each between 56px and 96px
tall and set directly under the plate, the spare height left below them, so
the message and the keys read as one block; six fit at 360x640 with the plate
and the standings window, and nothing scrolls. "I'm in" is one key with two states, and the key carries them,
since the eye rests on it: before the tap a live key with a tungsten edge and
label on its dark ground; after it a latched key, filled tungsten with dark
ink, reading "You're in" in the same place with "tap to back off" under it, so
the key says both what you are and what a tap does, and the plate says no more
than the key: "Who plays the duel?", or "Or vote: who plays the duel?" when
votes are open too. The latched key is lit like a lamp, not printed: lighter at
its upper edge, as the domes are lit from above, with a soft tungsten spill on
the housing round it. Under the label of a key that is not in, a small mono line counts who is in ("2
in"), its space held while it is empty so the label never moves. Under a rule
that draws two from everyone in, more in than seats is no trouble: the line
reads "3 in · a draw picks 2", on a key that is in "3 in · a draw picks 2 · tap
to back off" (two lines at most, broken after a dot), and nothing else changes. Under the back-off rule it
is news, and it lands on the key: a key that is in drops from the full lamp to
a half-lit one (a dimmer fill inside the full tungsten edge, with a faint spill, still filled, because the fill is
what says "in"; the same bevel and top light as the full lamp, so it still reads as a key; a squash as it turns over), still "You're in", its line now "3 in ·
2 seats · tap to back off" in a heavier weight, while the plate adds only
"Too many in". A key that is not in dims its "I'm in" and its edge, its line reads
"3 in · 2 seats" in a heavier chalk weight with a tada as it turns over (tungsten on this key is kept for the invitation),
and the plate stops inviting: "Too many in · someone has to back off". The
count stands on the key alone.
The key's box and its label's baseline hold still through every state. A
readout of two parts breaks after its dot, never inside a part. When the host picks the
pair, the phone keeps its dome: Wait, "The host is picking". Once the pair is
seated every phone gets one line over the dome naming the pair in display type,
each in their identity colour with a dim "vs" (a missed name dim and struck),
with no frame. The line keeps its place through the duel, so the dome does not
grow under a hovering thumb at the arm. Inside a duel Locked names the other
duellist as the one answering. A player who is not seated reads Duel on a
dormant dome in the waiting dress, "Only they may buzz", and never Open: the
barred dress and its stripes are kept for a player who is shut out or wrong, so
watching a duel never wears the penalty's look. While a rebound is open that
phone shows the miss and who may still buzz. When both
missed, every phone, seated or not, shows Nobody in the waiting dress, as a
dead question's phone does. On a choice or closest question the phone keeps the
quiet `waiting` wash (no tally-red buzzer wash or red border) and does not play
`phone-open` or the buzzer's `open` haptic when the controls appear, so a
player watching the board does not reflex-tap for a buzz. On a choice question,
picking is two-step (`.player__choice-panel`): a 100 ms mount guard ignores a
stray tap as the options replace the Listen dome, a first tap highlights an
option in tungsten (`.is-selected`, recorded as a draft pick) and lights the
full-width **Lock in** button beneath the grid (`.btn--major`, unlit and labelled
`Tap an option` with `aria-disabled` until an option is chosen so taps play the
refuse cue instead of feeling dead), and tapping **Lock in** commits the pick.
If time runs out or the host closes picking while an option is highlighted, the
server commits that draft pick automatically. The countdown's row is held before
the countdown starts; its seconds are chalk, tally for the last three, and at
zero they dim and the unselected cells and Lock in button go dark with them
while any highlighted choice stays marked and taps get the refuse cue. The nomination card prints that tapping your pick again
takes the vote back: a gesture that is its own undo is one nobody guesses.

"In" is the phone knowing something the room does not. It is purely local — the
room sees nothing for the first 150 ms, and a buzzer that looks unchanged after
a press feels broken. The placing appears when the round locks, even though the
board has been filling in live.

Feedback is layered, since a phone may be face-down on a knee. Haptics are one
table, `PATTERNS` in `client/haptics.ts`, played through `navigator.vibrate`;
iOS Safari has no Vibration API, so there `haptic()` clicks a hidden
`<input type="checkbox" switch>` for a system tick, which works only inside a
gesture: called without an activation (a touch `pointerdown` is not one), it
ticks on the `pointerup` that follows. A newer haptic replaces one still
waiting, as `navigator.vibrate` replaces a pattern.

| Event | Haptic | Cue |
|---|---|---|
| Buzzers open | `open` `[40, 40, 40]` | `phone-open`: one high mallet note |
| You buzzed, joined, or tested | `press` `[60]` | `phone-press`: a plunger thock with a bright edge |
| You picked, guessed, or reacted | `pick` `[30]` | `phone-press` for a pick or a guess |
| You are the leader and the round locks | `up` `[30, 50, 90]` | `phone-up`: the call, two vibraphone notes |
| Your answer is told right | `award` `[30, 50, 30, 50, 90]` | `phone-award`: the award's bell, small |
| Your wrong answer is told, or you are locked out with no verdict | `out` `[120, 60, 120]` | `phone-out`: muted trumpets stepping down a fifth |
| A press on a buzzer that is not open | `refuse` `[12]` | `phone-refuse`: a dull tick |
| Someone else's verdict | `verdict` `[20, 70, 20, 70, 20]` | — (the room hears the board) |

Sketch and Phantom Ink play from the same table: `pick` as a stroke starts,
on a vote row, a sent guess and a sent letter; `press` on Stop and when a hold
completes; `award` on a right Sketch guess and on an Ink win; `refuse` on a
wrong Sketch guess; `out` for the team whose letter was wrong.

Low and long means bad news; short and high means go. You can tell them apart
from another room. The cues are in [Sound](#sound).

**Frantic taps.** The player route sets `html.phone` (`client/main.tsx`): no
pinch or double-tap zoom, no text selection or callout outside inputs, no
long-press menu, no pull-to-refresh or rubber-banding, and the quiz phone and
the join screen are fixed to the viewport. The host desk and the board are not
touched.

**Playing host lip and shade.** A player who unlocks the session PIN (`Host
controls (PIN)` on the join screen or the quiet `Host` button in the top-right
corner) gets a tap-only twin lip (`.host-lip`) tucked into the top-right of the
status bar across both quiz and minigame surfaces, avoiding OS edge-swipe
zones. Its left button is a 1-tap instant **Pause / Play** toggle (filled
tungsten `Play` when paused), and its right button opens a compact spoiler-free
control shade (`.host-shade`, `transform: translateY`) over a dimmed backdrop.
Between games (lobby, title cards, scores, idle) the lip stays quiet (`Host ▾`)
and opens without pausing; during active play (`isMidGame`), the lip lights up
with a tungsten rim, softly pulsing pip (or brass dot when a speech miss or
locked floor waits), and `Host · pauses ▾` label to show that opening the shade
auto-pauses the room and closes to auto-resume (with a `Keep paused` hold
button inside). Inside the shade sit Pause/Resume, Rewind Q, Undo, a live
context box (judge the locked leader, one-tap Award on a recent wrong speech
call, or the next spoiler-free go), earlier undo steps for Jump back, an
expandable Scores stepper, Mute, Next question and Lock. When the room pauses
(`State.pausedAt`), active speech and groove beds wind down in pitch and gain
while the board smoothly eases back and dims (`.board[data-paused="true"]`),
gliding in the translucent **Paused** plaque (`.board__paused`) on a slight
stagger, and phones mirror the gentle dim veil (`.phone-paused`) underneath the
host shade.

Minigame phones keep the bar: name, link lamp and, where the game scores,
the score (Poker carries name and lamp in its felt header). Sideways controls (the Tank controller, the Ink writer, the Sketch drawer)
hold the phone with its left edge down whatever autorotate does, so the field
gets the long side. Sketch's guess field sits just under the drawing near the
phone's middle, so the keyboard opens below it; a phone that shrinks for its
keyboard shrinks the drawing, never the field.

**The Bow phone is a bow.** It is drawn in your colour at your phone's size,
and a touch anywhere on it takes the string: the nock follows your thumb, the
limbs bend and the string follows the nock. The draw ticks through detents
that close up toward full draw, and a hard stop (`stop`) meets the thumb at
full draw and at the side limit. The nocked arrow is dim while the draw is too
short to shoot, chalk once it will, and its head glows brass at full draw.
Let go short and the bow eases back upright with a small tick, the arrow
still on it, and the top line reads "Draw further back" in the verdict's
face and chalk, a step smaller than a result, for about a second;
let go past it and the arrow flies off along its line (`loose`) while the
string snaps back; the bow holds its aim for a tenth of a second as the arrow
leaves, then stands upright and empty. The bow stays empty
until the shot's verdict has cleared or the next touch, so a shot never looks
like a draw that was cancelled. The ring at the nock is full chalk while the
bow can be drawn, and the whole bow dims to half when it cannot; the arrow on
the string says whether a release will shoot. A release with no arrow on the
string, while the bow reloads or after time is up, lets the string down: the
limbs ease back and no arrow flies. The verdict
lands where the arrow left
the screen, at the top of the bow's panel, for about a second: a
hit pops the points it paid ("+20", brass, a size step larger than a miss)
over a wash of your colour with the `award` haptic, a miss reads "Miss" in
chalk, with no brass and no wash, and a light tick. The panel's strip, where
the title phone asks for Ready, says where your bow stands on the board
("Your bow: 3rd from the left", "in the middle") beside a swatch of your
colour.

**Bow and Tug of war phones are the title phone in another state.** The head,
the block eyebrow, the game's name, the stakes and the side line ("You're on
RED with Bo") stay where and as the title phone sets them (`TitleSheet`); the
title's line gives way to the match's status line, and the control stands in
the Ready dome's panel. A match opened outside a setlist, whose title card
reads "Next", reads "Now" once it runs. The Tug of war pad is a dim wash of the side's colour
with the count-in numeral large in chalk, then lights full with "PULL", and the flag's position runs along the panel's foot.

**Every action phone waits and ends in the same words.** The status line comes from `client/match-words.ts` before play: "Tap Ready
when you are set", "Waiting for the others" or "The host starts the match" at
ready, "Starting" through the opening and "Starts in 3" through the count. A phone that is not in the match reads
"Watching this match" over "You play the next one", which Bow and Tug of war
phones set in the middle of the control's empty panel. At the end each phone
shows `MatchResult`: its place in the field ("2nd of 8", a Tank crew placed
as one), brass for the winner, or Tug of war's verdict ("Red wins") in the
side's colour, with the match's points under it as a total ("100 points": a
total wears no plus sign) or "No points this match". A Tug of war phone
with no frame at results still shows its side's result, never a place: the
winning team's name in its colour when that is known, otherwise "Your side
wins" or "Your side lost the pull", and "Draw" for a level pull. A watcher reads "You watched this one", a step smaller than a
place, and no points line.
Through play and the results the bar on a Bow or Tank phone carries the
match's own score, 0 before the first frame; a phone with no frame reads it
from the results (a Tank crew's for either member), and the night's total
returns with the scores beat. The Tug of war phone has no match score and
shows the standing.

---

## 8. Writing

**Name things by what the player controls.** "Buzz", not "Submit". "Remove", not
"Kick" — you are managing a party, not moderating a forum.

**Keep the verb through the round.** The button says "Arm"; the board says
"Standing by"; the chip says "Open". Each names a different moment, so each gets
its own word — but "Arm" always means arm, everywhere.

**Sentence case everywhere** except eyebrows, chips, and key hints, which are
uppercase because they are labels rather than sentences. Display type on the
board is uppercased in CSS, not in the string, so the data stays readable.

**Explain the dead end.** Never show a disabled control with no reason. "Out" is
useless; "Out — wrong answer, you sit out the rest of this question" tells the
player exactly what happened and when it ends. The reason is a printed line
beside the control, never a `title`: a disabled button fires none of the
pointer events a tooltip needs.

**No apologies and no exclamation marks.** The tally light is doing the shouting.

---

## 9. Canon words

One word per thing, one thing per word. These are settled; when something
needs a name, check here before minting one, and when prose here and code
disagree, the code is what gets renamed.

- **round / question / block** — a round is one arm-to-verdict cycle; a
  question is the pack content being read; a block is one segment of a
  setlist. A round is not a question is not a block.
- **title card** — the card that opens a block: its name, goal, stakes, the
  **running order** (the setlist drawn as a strip, never "the order"), the
  **cast** (the players it names, grouped into sides where the game has them)
  and what it waits for.
- **scores beat** — the standings moment that closes a block: what each row
  won in it, the climb, and one call.
- **value / points / score** — `round.value` is what is at stake,
  `award.points` is what was awarded, `state.scores` is what has accumulated.
- **pick / buzz** — a pick is a player's answer on a choice question
  (`round.answers`); a buzz is a press for the floor. A choice question has no
  buzz and no leader.
- **order / standings** — `round.order` is the buzz order. The score ranking
  is the standings, never "the order".
- **tier / step** — a tier is the people sharing one place on the podium; a
  step is where the finale's ceremony is (build, 3rd, 2nd, winner).
- **leader / hero** — the leader is `order[0]`, a fact about the round; the
  hero is the `Wall`'s big name, a thing on the screen.
- **read** — the box reads; nothing else does. `Reader`, `state.reading` and
  `act:read` own the word. Reading a file is prose, never an identifier.
- **open** — one sense only: a thing becoming available (`useOpen`,
  `openRebound`, `openDuel`). The arm countdown is the **delay**
  (`ARM_DELAY_MS`), and **lead** is only a position in the buzz order — the
  lead changes hands, it is never a duration.
- **live** — retired as a label. The buzzers-open chip is `.chip--open` and
  reads "Open"; nothing on screen says "Live".
- **cue / recipe / layer / bed / clip** — a cue is what a moment plays; a
  recipe is its layers; a layer is one source under an envelope; a bed is a
  loop; a clip is a rendered file. A "sample" is just a file-sourced layer.
- **go** — the desk's one lit step: the action that moves the night forward
  now (`goOf` in `shared/go.ts`).
- **band / loop** — band audio is what instruments play, rendered to a file. A
  loop is one layer of a tune rendered to repeat, as the groove's are.
- **the show / kit** — the show's sounds mean the same thing in every game (buzz
  in, right, wrong, time up, ticks, standings). A kit is one game's own sounds,
  made of one material in one place; its files live in
  `client/public/sounds/<kit>/`.
- **part / note / intensity** — a part is one instrument's line in a bed; a
  note is one part's recipe at a time; intensity, 0 to 1, is how full a bed
  plays. Beds count in sixteenths and bars, never steps: a step is the
  finale's.
- **mix / bus / duck** — the mix is the room's volume, music switch and mute;
  a bus is where cues (sfx) or beds (music) sum; a duck is the music dipping
  under a hero or event cue. A sting is such a cue, in prose only.
- **reveal** — a choice, closest, in-order or pin-it question's reveal is its answer going up
  (`choice:reveal`, `closest:reveal`, `order:reveal`, `pin:reveal`), a landslide's is the sweep and who
  is left on the summit (`landslide:reveal`), and a Missing link's is the link
  landing above its five cards with gold winners and quoted misses
  (`link:reveal`); a picture reveal is the `K: reveal`
  question, whose clock is `round.reveal`. The picture is held, never paused
  or frozen: frozen is the item effect.
- **race / test / contest** — how a question is won (`WON_BY`). A race goes to
  the first right buzz, a test marks each player right or wrong, and a contest
  goes to whoever did best. In a contest nobody is wrong, so nothing on the wall
  or in the sound says they were.
- **ledge / summit / wave / sweep** — a landslide's words. A ledge is one step
  of the climb, the summit is the sixth; the first wave is everyone who gets
  there on the statement that first puts somebody up, the second everyone
  after; the sweep takes whoever is left below.
- **hold / sustain** — the hold is the beat a miss holds the wall before its
  rebound opens (`round.held`); sustain is an envelope segment. The envelope
  never holds and the verdict never sustains.
- **segment** — attack, decay, sustain and release are an envelope's four
  segments. "Stages" for them is retired.
- **mode / grouping** — the mode is the game module (`setMode`,
  `server/modes/`); solo vs teams is the grouping. The old warning about two
  things called "mode" is retired by this line.
- **setlist** — the ordered blocks a night plays through, and the strip that
  shows them. "Flow" for this is retired; a flow is a river's.
- **pool / seated / buzzable** — the pool is a duel's nominees, the seated are
  the pair facing off, the buzzable are who may buzz right now
  (`round.buzzable`). Nobody is a finalist.
- **duel / rebound** — a duel is a question only the seated pair may buzz on;
  "Heads-up" for it is retired. A rebound is a question opening again after a
  miss. Neither is a steal: Steal is an item.
- **act / bill / call / prompt** — an act is one thing the night does: a
  question, a duel, a minigame, a block change. Its bill says what is about to
  happen, for what stake and who may act (`Wall.bill`); its call says how it
  came out (`Wall.call`). A prompt is the word in the middle of the wall that
  asks the room for something (Buzz, Ready, the welcome sign; `Wall.prompt`),
  never an outcome.
- **spoken / answer** — spoken is the player's transcript (`round.spoken`,
  `POST /spoken`); the answer is the revealed correct one (`round.answer`).
- **wall / stage** — `board__wall` renders the `Wall`. `--stage` is only the
  backdrop colour, and the word belongs to the theatrical metaphor, never to
  a region or a position in a sequence.
- **match / minigame / field** — a match is one synchronized minigame
  start-to-results cycle; a minigame is the kind of play; its shared 2D space
  is the field. A match is not a question, and the field is not the stage.
- **side / mark / flag** — Tug of war splits the room into two sides; a side
  wins when the flag passes its mark. A side is not a team: a teams grouping
  fills each side with whole teams.
- **gallery / plate / arc / clank** — Bow's field is the gallery; a plate is
  an archer's name and score under their bow; an arc is the dotted path a
  drawn bow shows on the board; a clank is two arrows knocking. A plate is
  not a standings row. "Time" is the gallery's call when the clock runs out.
- **street / hand / table** — in Poker a street is one betting round (preflop,
  flop, turn, river), a hand is one deal to its pot, and the match is the whole
  tournament. The table is Poker's field. None of them is a round. Pressing the
  cards to see them is a **peek**, and folded cards pausing mid-table
  **linger**; neither is a hold. Players still contesting a pot are "in the
  hand", never live. The hand's **moment** is where the hand is (deal, act,
  all in, runout, showdown, win, bust, heads-up). On the board the **call
  slot** is the hero line above the board cards and the **line** is the one
  below; a bare "call" in Poker is the bet, so the table naming a winner is
  always "the winner's call".
- **guess / drawer** — a guess is a typed answer in Sketch or Phantom Ink, or
  a player's number on a closest question (`round.answers`), never a pick or a
  buzz; the drawer is the player drawing this Sketch turn.
  A Sketch turn is not a round.
- **plate / got-it rail / holdout** — a plate is one right Sketch guess on
  the board (place, name, time, points); the got-it rail is the column of
  them; a holdout is a guesser who has not got it yet, named in the rail's
  last row. The chat holds wrong guesses only.
- **Sketch points / count / lead change** — the Sketch points are the match's
  totals, shown in the plates' slots; the count is the part of a reveal where
  they catch up with the turn; a lead change is a player newly in first place
  at a count.
- **call / live row / monitor / now line** — in Phantom Ink the call is the
  board's headline for the turn (team, action, names); the live row is the
  one being written, spelled or added to; the monitor is the large tube at the
  top of the board that shows it; a set is one team's tube of eight rows. The
  now line is the phone's sentence for the step, under the game's name
  (on the sideways writing screen, the now card: "Your move" or "Waiting",
  then the sentence). The ballot is the vote as the board shows it in the
  monitor's place while a team chooses or picks prompts (`InkBallot`, the
  frame's `ballot`); a vote is one guesser's choice in it. A miss is a wrong letter in a guess; the hold is the
  second the board keeps it.
- **night / fact / milestone / recap card** — the night is the ledger of what
  happened since the room was last cleared; a fact is one entry in it; a
  milestone is the one-line recognition shown mid-night ("First correct: Dee"),
  and the new leader's call is its tag on the standings rail;
  a recap card is one finale card (title, name, detail). A milestone's "leader"
  is the top of the standings, not `order[0]`, and only appears in its copy.
- **game / quiz** — a game is anything in the host's Games drawer: the quiz or a
  minigame. The quiz is the buzzer play, whichever mode it runs; "trivia" is
  one of those modes, never the whole quiz.

Poker motion costs (peek meshes, shadow masks, texture caps) live with their audit evidence in
[docs/audits/poker-animation/README.md](audits/poker-animation/README.md#poker-motion-costs).

---

## 10. Seeing it move

Static screens lie about a design that only exists over time. `npm run sim`
fills the room with bots that buzz like people — uneven skill, uneven reflexes,
uneven wifi — and plays real questions against a running server, so you can
watch the board and a phone across a game instead of guessing.

```
npm run sim                 # against http://localhost:8080
npm run sim -- 5            # stop after five questions
npm run sim -- 5 2          # five questions, half speed, for looking closely
```

It is an ordinary client: real sockets, real protocol, real clock sync, no
test-only hooks in the server. Question difficulty varies, so you get gimmes
(six marks inside 100 ms) and stumpers (one mark, or nobody) in the same run —
which is the only way to know the timeline works. Wrong answers trigger real
rebounds and lockouts. Ctrl-C removes the bots.

You can join from a phone mid-run and play against them.

The motion harness (`npm run motion`) loads `client/style.css` unmodified, and
its own chrome never styles the preview, so a dial drives the rule the board
runs. An entrance is judged against the frame it interrupts: each scenario
renders a lead frame with everything but the new subject sitting still, then
the moment, and only the subject animates.

**What it revealed:** with collection ending at 150 ms, the board almost always
showed a single mark — everyone slower than the winner's first 150 ms was
dropped before the room ever saw them. Collection now runs a full second so the
board shows the room instead of the one fastest thumb, and the provisional
leader appears 150 ms in so the room is not staring at a dead stage while it
fills.

---

## 11. Adding something new

1. Can an existing component do it? Use it.
2. Is it drama or measurement? That answers the colour and the typeface.
3. Does it need a token that doesn't exist? Then either it's wrong, or the
   system is missing something real — add it to `tokens.css` and to this
   document in the same commit.
4. Nothing may reference a CDN, a webfont service, or a remote image.
5. Every surface is one screen with nothing colliding: no scrolling, every
   box inside the viewport, and no two boxes overlapping unless one holds the
   other. `npm run test:review` checks this on every review scenario at two
   board and three phone sizes (`tools/review/fits.spec.ts`). An overlap that
   is the point, like the faded countdown behind the wall, carries
   `data-overlap` in the markup; decoration that is `aria-hidden` is exempt.
   Player names have no length limit, so every place a name shows lays out one
   of any length; the review deck keeps long-name scenarios for it.

Before shipping, remove one thing.
