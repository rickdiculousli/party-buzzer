# party-buzzer

A browser-based buzzer for trivia and quizbowl nights on a trusted LAN. One
machine hosts the game; players join on their phones by scanning a QR code.
The host controls play at `/host`, and `/board` is the shared screen for a TV.

## Run

```sh
mise install          # pinned Node version
npm install
npm run build
npm start
```

The terminal prints the join URL, QR code, and a 4-digit **Host PIN** (override with `HOST_PIN=1234 npm start`; also shown in the `/host` top bar), and opens the host and board.
Use `NO_OPEN=1 npm start` to suppress opening tabs. On macOS, Ctrl-C also tries
to close Chrome tabs pointing at this server; that requires permission to
control Chrome.

**Playing as host on a phone.** To play along on your phone without seeing
upcoming answers, enter the 4-digit Host PIN on the join screen (**Host
controls (PIN)**) or tap **Host** in the top-right corner while playing. A
tap-only twin lip appears at the top-right of the phone across both quiz rounds
and minigames (avoiding OS edge-swipe gestures): tap the **Pause / Play**
button for an immediate 1-tap room pause/resume without opening the panel, or
tap **Host ▾** to open the spoiler-free control shade. While a game or question
is actively running, the lip lights up (**Host · pauses ▾**) to show that
opening it auto-pauses the room and auto-resumes when you close it (with a
**Keep paused** toggle inside); between games (lobby, title cards, scores) the
lip stays quiet and opens without pausing. Pausing enters a gradual time-stop:
active speech and music beds slow down and fade out while the board dims and
glides in the **Paused** plaque. Inside the shade, **Pause / Resume** freezes
speech, autoplay/choice/reveal/judge timers, night transitions, and active
minigame clocks; **Rewind Q** re-reads the current question or steps back one
question; **Undo** and **Jump back** rewind to any recent step while restoring
the reader's pack cursor; a one-tap **Award** button overrides a misheard
speech-to-text call and keeps autoplay moving; **Scores** adjusts any player's
or team's points inline. Tap **Lock** to remove host controls from that phone.

Players and the server must be able to reach each other on the network.
Override the selected LAN address with `HOST_IP=192.168.1.42 npm start`, or the
port with `PORT=9000 npm start`.

The server normally uses an HTTPS address such as
`https://192-168-1-42.local-ip.sh:8080`. It obtains and caches the shared
wildcard certificate in `.cert/`; phones need working DNS to resolve the name
to the LAN address. HTTPS enables browser microphone access. If certificate
setup fails, the server falls back to HTTP; use spoken answers judged by the
host when phone microphone access is unavailable.

Game traffic and browser assets come from the host. Fonts and sounds are local.
This is a trusted-room application: host access is not authenticated, and the
certificate is a browser convenience, not an access-control boundary.

## Play

1. Join from phones, then choose direct play or a setlist in host Setup.
2. **Arm** schedules the buzzers to open together. The first accepted buzz
   starts a one-second collection window; a provisional leader appears after
   150 ms and can change as more packets arrive.
3. Judge **Correct** or **Wrong**. Correct awards points; wrong applies the
   configured penalty and lockout. Depending on mode and playback settings,
   play reopens immediately or after a rebound pause.
4. **Next question** clears the question's lockouts and advances a setlist.

While one player answers, every other phone shows four reactions under its
card (Ooh, No way, Too slow, Legend), and once the verdict is up, so does the
answerer's. Each tap rises as a pill in that player's colour from the foot of
the board; a phone gets one every three seconds, and the board shows six at a
time with a "+N" count for the rest. Reactions score nothing and are not saved.

**Open lobby** (host Play desk, in a quiet room) puts a Test buzzer on every
phone and the board. A press only lights that player's name on the board and
marks them tested; it scores nothing, never starts a round, and nothing waits on
it: **Arm** or **Close lobby** moves on whether or not anyone tested. The lobby
is runtime only, so undo does not bring it back and a restart drops it.

A fresh setlist clears the last question and opens its first block with an
introduction (board and phones say what the block is: its name, goal, and for a
quiz block the question count, value and duel rule). **Continue** dismisses it.
While it is up, Arm, Read, and opening a minigame are refused, and the host desk
says so. Next, reset, jumping, and clearing the setlist also drop it. Undo can
restore an introduction, under a new id, so a stale Continue is refused. A
restart does not restore one.

With **Autoplay** on, every later block is introduced too ("Next: Sketch. ...")
and a performing voice reads it aloud. The first block's introduction always
waits for **Continue**, which is the one press that starts the night under
autoplay. Each later introduction dismisses itself after the *Introductions
last* setting (12 s by default), or at Continue, then the block begins on its
own: a block with a pack starts reading, and a minigame block opens its match.
Phones show a **Ready** button while the match waits; the match starts when every connected player has, or after
60 s, and the results close after the answer-dwell time and move to the next
block. A pack read to its end stays spent when a later block returns to it, and
autoplay switches off there. Poker is still opened and closed by the host. A host who acts by hand in
the gaps is not fought: undo, jumping, clearing the setlist or turning autoplay
off cancels whatever was pending.

Phones estimate server time and timestamp the press locally. The server clamps
that timestamp between opening and arrival, then ranks presses. This reduces
network-jitter effects; it assumes honest clients. A timestamp from more than a
second before the opening is taken as a stalled clock and ranked by arrival. A
tie goes to the press that reached the server first. Phones receive their own placement and the total buzz
count, rather than everyone's timing.

A phone that loses the server says **Reconnecting** on its lamp and its buzzer
at once, and reconnects by itself: straight away when the page comes back into
view or the network returns, otherwise after a short, growing wait. A press
made while the link is down sinks the buzzer as usual, is held, and is sent on
reconnect if the same attempt is still open. Name, score and place survive the
drop. When the server restarts onto a new build, every open page reloads once.

**Sound.** Cues and both music beds are synthesized in the browser, with band
phrases and instruments (brass, bells, mallets, drums) rendered ahead of time from Strudel
charts into WAVs that ship with the build. The board is the room's speaker. A browser plays no sound
before the page's first key press or click, so the board asks for one and stays
silent until it gets it. The host desk's top bar has **Mute** (or the M key),
**Volume** and **Music**: Mute silences the board and every phone, Volume and
Music set the board. The three are saved with the room and are not part of
undo. Music is a lobby groove that fills out as players join and a tension bed
under each countdown, with ticks for the last ten seconds. Phones play their
own quieter cues (open, press, you're up, out) and vibrate; a phone's sound
starts with its join tap.

**Trivia** provides ordinary scoring. **Quizbowl-lite** adds configurable powers,
negs, bouncebacks, and optional item drops. **Pure buzzer** is only arm, correct,
and wrong: no points, no lockouts, and a wrong reopens the question to everyone
as often as it takes. The host desk drops everything but those keys and the
buzz order; the board stays blank except for names and a Correct!/Wrong! stamp, and a missed name stays up
until the next buzz or reset. Freeze, shield, and steal live on
players' phones. Teams and duels are separate features that compose with modes.
Changing modes normally resets scores; setlist transitions can preserve them.

A **setlist** is a sequence of blocks, each choosing a game, options, value,
duel rule, question count, and optionally a pack. A block without a pack is
read aloud by the host. Saved setlists are JSON files in `setlists/`.

Reading from paper, the host can still put the question on the wall: type it
into **Question for the wall** on the Play desk and press Enter. The board shows
it as it would a read question, phones get it when the mirror is on, arming
keeps it and Next clears it. Typed questions are not saved, and undo leaves them be.

Two starter setlists ship in `setlists/`. **quick-night** is about twenty
minutes: eight trivia questions from `game-night.txt` (spoken, closest guess and
picture reveal, mixed), a Tug of war match, and
four quizbowl questions from `quizbowl-lite.txt` with the room voting two
players into a duel before each. **full-night** is about forty-five minutes: a
three-question warm-up from `mixed.txt` that shows the shown and multiple-choice
formats, two dozen trivia questions split around a Sketch match, Tank battle,
six quizbowl questions with item drops and volunteer duels, a ten-question
trivia sprint, and a four-question quizbowl finale at a doubled power bonus. Both
read from packs, so the spoken voice or the host reads them; a test keeps each
block's count inside its pack. Poker is not in either, because a poker block
runs on its own clock; add one in Setup when the night wants it.

### Bow minigame

Bow is available as a freehand mechanics preview. Join every player before the
match, open `/board`, then open **Bow** in the host's Games drawer (`G`) and press **Start match** (`Space`).
On a phone, drag down in the bow control and release. Every phone fires into the
same server-authoritative field; target points are added to the normal scores
once the 40-second match and three-second landing grace finish.

Players who join after the host starts spectate until the next match. The host
can cancel without awarding, replay from results, or close it. A setlist block can name
Bow (or any minigame); closing it moves the setlist on. Final visual styling is
not implemented yet; the current
shapes are placeholders for testing aim, release, flight, collisions, scoring,
and simultaneous play.

### Tug of war minigame

Open **Tug of war** in the host's Games drawer and press **Start match**. The room
splits into two sides, Red and Blue: players alternate down the standings, and
under a teams grouping each team stays whole on one side (a lone team lends the
side its name and colour). Every phone is one big handle in the player's side
colour; tap it as fast as you like. Each tap pulls, but quick repeats count for
less, so mashing pays and an even rhythm pays more. The board shows the rope,
the centre flag and each side's effort. A spring sags the flag back toward the
centre, so a side that falls behind can claw it back. The first side to drag the flag past its
mark wins; otherwise the side ahead when the time runs out does, and equal
sides draw. Every member of the winning side gains the `value` option (default
100); a draw awards nothing. Options are `durationSec` (default 30) and
`value`. Players who join after the start spectate until the next match.

`npm run sim-tug` fills the room with bots that tap at their own rhythms.

### Tank minigame

Open **Tank battle** in the host's Games drawer and press **Start match**. Start pairs connected
players into random two-person crews; an odd player out drives and guns a tank
alone. Both players turn their phones sideways. The driver points a dial where
the tank should head and holds Forward or Back; the hull swings toward that
heading at a steady pace, and faint rails beside the tank on the board show the
heading it is turning to. The gunner points their own dial where they want to
fire, holds Gun, and taps Cannon. Hold the phone with its speaker/top end on the
left and charging-port end on the right; the play view compensates when screen
rotation is locked. A solo crew's dial steers only the hull and its turret stays
pointed straight forward. The turret turns with the hull, so crews have to
coordinate their aim. Shots carve the cover, destroyed tanks respawn after
three seconds, and each crew's damage and kill points are added to both members'
scores when the match ends.

### Phantom Ink minigame

Transcribe your own Phantom Ink cards into `packs/phantom-ink.txt` (gitignored):

    P: What is it made of?
    W: Apple | Calendar | Snowman | Chili | Fox | Table

`P:` lines are prompts (at least 16); `W:` lines are word cards of six words.
Open **Phantom Ink** in the host's Games drawer. Every phone picks Sun or Moon, and
anyone on a team may volunteer to write; the board shows both teams and turns a
count red when a team is over half the room. **Start match** needs everyone
picked and two per team, then draws each team's Writer from its volunteers.

Writers agree on the secret word from a shared word card. Guessers vote on
every team choice (Ask or Guess, which two prompts, which clue to peek, Redraw
hand); a choice applies when all of a team's Guessers agree, or when one of
them holds Force for two seconds. Writers write freehand in the team's row and
can undo only their latest stroke. Writing screens are sideways: hold the
phone with its left edge down (autorotation is fine). Ink may run past the
writing box; the board clips it to the row. Guessers tap Stop; the Writer finishes the
letter and taps Done, or taps End clue to add the period. A guess is typed one
letter at a time on the first Guesser's keyboard: each letter goes straight to
the server, which checks it against the secret word, wins the game on the last
letter and ends the turn on a wrong one. The Writer never judges a guess. While their team votes, a Guesser tapping an option (Ask,
Guess, a prompt card, a row to peek) shows a named ring on teammates' phones,
and on the board for peek rows; taps anywhere else do nothing. The game has no clock. A server restart
or Undo during play returns it to ready and the game is lost.

`npm run sim-ink` plays a bot game against the running server (join a phone as Ivy, Jax, Kai, Tia (Sun) or Lux, Mo, Rex, Sol (Moon) first to watch that bot's view; Ivy and Lux write, and the Guessers tap the options they vote on, split votes and Force; a guessing bot spells half the word, misses its team's first guess and wins on the second). A team with a borrowed phone types its own guesses: the bots play everything else but never send a letter, so the row stays open for you; `npm run sim-ink -- 2500` slows the bots to one round of actions every 2.5 s (default 700 ms).

### Sketch minigame

Open **Sketch** in the host's Games drawer and press **Start match**; it needs two
connected players. Each turn one player draws: their phone offers three words
(the first is taken after 10 seconds), and they draw sideways, holding the
phone with its left edge down as Ink's writers do, with Undo, plus Clear and
Pass, which both take a hold. The drawing appears live on the board, beside the
match's standings. Everyone else types guesses: they join the feed under the
drawing, a guesser's own last misses stay on their phone, a guess one letter off
shows **Close** on that phone only, and a right one shows its place and time. A
letter is revealed at half time and another at three quarters. The turn ends
when everyone has it, when time runs out, or on Pass, and the board stamps how
many got it and shows the word. The match's points join the night's standings
when it ends.

A right guess scores 50 plus up to 50 more for time left; the drawer scores up
to 100 for how many got it. **Draw seconds** (default 80) sets the draw time and
**Drawers** limits the turns (0 = everyone once, so a short setlist block can
set 4). Words come from `packs/sketch-words.txt`, one per line; a match needs
three per connected player and never offers a word twice. Every moment has a
sound cue, placeholders for now.

`npm run sim-sketch` plays a match with eight bots against the running server;
`npm run sim-sketch -- 300` speeds them up.

### Poker minigame

No-limit Texas Hold'em, one table, played down to the last stack. Open **Poker**
in the host's Games drawer and press **Start match**; it needs two connected
players, and everyone connected at Start takes a seat (no late entry, no
rebuys). The board is the table: seats, bets, the pot, the cards on the felt,
and a feed of every action. Each phone is a small felt table holding that
player's two cards, face down until pressed:

- **Fold:** flick the cards up off the top of the phone. On the board they fly
  toward the middle, lie where they stop for a beat, and pop away. Your phone
  then follows the hand (the cards on the table and the pot), says you folded,
  or that the clock did, and offers only reactions until the next deal. A
  busted phone shows the same table and your finishing place.
- **Check or call:** double tap the felt. The line at the bottom says which,
  and how much.
- **Peek:** drag up from below the dashed line on the felt (just above the
  bottom of your cards) and the pair's bottom edge bends up from under your
  finger, both cards together, levered: a short drag lifts it a long way. Let go
  to lay it down. These drags always peek and never fold, so you can look again
  and again; flick from above the line.
- **Raise** and **All in** are buttons; Raise opens a slider with ½ pot, pot and
  all-in presets.
- **Reactions** (Nice hand, Ouch, Bluff?, Wow) float up from your seat, one
  every 3 seconds, busted players included.

A shot clock acts for a slow player: it checks when that is free and folds
otherwise. A disconnected player keeps the seat, and their clock is 2 seconds.
Blinds double every level. When everyone else folds, the winner has a few
seconds to Show. When no more betting is possible, every hand turns face up and
the board deals the rest slowly with each player's win %.

Options: **Starting stack** (1500), **Starting big blind** (20), **Minutes per
level** (10) and **Shot clock seconds** (30). Poker never touches the night's
scores; results are finishing places.

A tournament survives a restart. Poker saves a checkpoint as each hand begins,
and after a server restart, or after **Cancel match**, the host's Start reads
**Resume from hand N**: that hand is dealt again from the same stacks. Opening
Poker again from the Games drawer starts a new tournament.

`npm run sim-poker` plays a fast tournament with six bots against the running
server (Fay never acts, so her shot clock plays her hands) and checks that no
chip appears or vanishes; `npm run sim-poker -- 150` speeds them up. Ctrl-C
clears the Poker session, checkpoint included. `npm run sim-poker -- solo` plays heads-up
against your phone: join first, then one bot takes the other seat at the default
options and bets and raises often, from half the pot to two and a half pots, so overbets
come up; `npm run sim-poker -- solo 3000` slows it down.

### More games

Games from other repos plug in as folders: clone one into `extensions/` and build
again. See [extensions/README.md](extensions/README.md).

`npm run update` pulls party-buzzer and every repo in `extensions/`, installs packages
and builds. It stops at a repo it can't fast-forward; sort that one out and run it again.

## Question packs and spoken play

Put `.txt` files in `packs/`, select one, and press **Read**. For example:

```text
V: 200
This state's capital is Montpelier. / It is known as the Green Mountain State.
A: Vermont | VT

Which ocean is largest?
A: Pacific Ocean | the Pacific
```

Blank lines separate questions. `V:` is optional; omitting it keeps the current
round value. ` / ` separates fragments, and additional text lines continue the
current fragment. `A:` is required; ` | ` separates accepted answer variants.
The first variant is displayed as the answer. An optional `I: images/tower.jpg`
line attaches a picture (a path inside `packs/`). The board shows it when the
question arms; phones show it only with the mirror on. Invalid questions are
skipped with diagnostics. See [the sample pack](packs/sample.txt), and
[the question styles](docs/question-styles/README.md) for how to write them.

Selecting a pack starts background speech preparation and caching. Each
question waits for its audio before arming; the entire pack does not have to
finish rendering first. The board reveals the clue as it is read. Phones see
question text only when **Mirror question text to phones** is enabled.

A buzz interrupts playback. A rebound resumes at the interrupted clause when
alignment and seeking are available, or uses the available playback fallback.
**Pause** stops speech while leaving buzzers available, and **Resume** re-reads
the clause it stopped in. **Stop** ends the read: under a setlist **Read** picks
up where it left off, and without one the pack is chosen again and starts from
its first question. **Autoplay** handles
verdict dwell, rebound pauses, and advancing through questions. With spoken
answer recognition available, the judge can also apply verdicts automatically.
The host can still judge manually.

A question can also be **shown**, **multiple choice**, **closest**, **in order**,
**missing link**, **pin it**, a **landslide** or a **picture reveal**; one pack can mix them all. `K: shown` puts the whole question on the board at the arm while the
voice still reads it, and buzzing works as usual. A `C: Mars | Venus | Saturn`
line makes a multiple-choice question: the voice reads the question, the
choices appear on the board and phones, the voice reads them, and every
player picks once. Picking closes when everyone has picked or **Choice time**
runs out after the options are read (the host can also press **Close
picking**). Every right pick scores the round value; a wrong one costs
nothing. `A:` must equal one of the choices. Shown and choice text reaches
phones whatever the mirror setting. See [the mixed pack](packs/mixed.txt).

`K: closest` with a number on the `A:` line (and an optional `U: metres` unit)
makes a closest question: once the voice has read it, every phone gets a
number pad and every player types one guess. Guessing closes when everyone has
guessed, **Choice time** runs out, or the host presses **Close guessing**; a
number typed but not locked in still counts. The
board drops the guesses onto a number line, slides the answer in, and lights
the nearest: it takes the round value, doubled for an exact hit, and players
tied share it. With six or more guessers the next-nearest takes half. Nobody
sees another player's number until the reveal. See
[game-night.txt](packs/game-night.txt).

`K: order` with four `O: item = fact` lines in their true order (and a prompt
naming the direction, like “Oldest first”) makes an in-order question: every
surface shows the four cards in one shuffled order that is never the true one.
Once the voice has read it, players have 25 seconds to tap the cards 1 to 4 on
their phone; tapping a stamped card takes its number back and the next tap fills
the lowest gap. A part-finished order still counts at close, and players with
all four stamped can tap **Lock in** early (the host can also press **Close
ordering**). Each item in its right place pays a quarter of the round value, and
all four right pay double the value instead. The board turns places over with
each card's fact while the players still perfect thin out, turning the last two
together. See [order.txt](packs/order.txt) and
[docs/question-styles/order.md](docs/question-styles/order.md).

`K: link` with five cards on one line separated by `|` (for example
`Crow | Eagles | Swift | Queen | Prince`) and the connection on `A:` makes a
missing-link question. Two cards open face-up at 2.5× the round value, then
cards 3, 4 (after a held anticipation beat) and 5 turn at 12 s, 19 s and 26 s
for 2×, 1.5× and 1× until close at 34 s (turning rapidly once every connected
player has locked). Each phone types one answer and locks it once; text left in
the box at close counts at the price then showing, and a wrong answer costs
nothing. Typed answers stay hidden from the board and other phones until the
reveal, which shows the link, lights right names in gold with their pay, and
shows wrong names with their typed words in quotes; the host desk can count a
refused answer during the reveal. See [link.txt](packs/link.txt) and
[docs/question-styles/link.md](docs/question-styles/link.md).

`K: pin` with `A: lat, lon | Place name` makes a pin-it question (with a text
prompt, an `I:` skyline/landmark image, or both): once the voice reads any
prompt, players have 25 seconds to spin a border-only globe under a fixed
centre pin (pinch zooms 1× to 9×, north stays up, poles stop at 85°). A globe
that was moved counts at time-up; an untouched globe does not. While phones
aim, the board shows only who has locked on a Natural Earth world atlas, never
where. At the reveal, every pin drops together at world scale and holds for two
seconds; the wall then zooms into the true spot, country names appear, and a
great-circle distance ring expands from it. The nearest pin pays 2.5× the round
value (500 at 200), everyone else within 1,000 km pays half of that, and if
nobody lands inside 1,000 km the ring keeps growing until it catches the nearest
pin; ties share. See [pin.txt](packs/pin.txt) and
[docs/question-styles/pin.md](docs/question-styles/pin.md).

`K: landslide` with six to ten `T:` and `F:` lines makes a landslide: a climb
over true or false statements. Each statement is up for eight seconds, and
players tap True or False on their phone to hop their climber to that side of
the mountain, as often as they like. The last three seconds are counted, then
rocks fall down the wrong side. A right call climbs a ledge and a wrong one
drops a ledge; nobody is out. Six ledges up is the summit, and it is safe. Once
somebody is up, a crack opens in the mountain reading “Two more questions”, then
“Last question”. Then it all comes down and everyone below is swept off. Each ledge held pays 10, the
first wave to the summit gets 75 more, anyone after them 50 more, and each
ledge lost to the rocks costs 5. The host can press **Drop the rocks** to end a
statement early. See [landslide.txt](packs/landslide.txt).

`K: reveal` with an `I:` picture makes a picture reveal: the board draws the
picture as a coarse mosaic that sharpens to the whole image over **Reveal
time** (10 s by default) while the voice reads the question once, and buzzing
works as usual. The earlier the buzz, the more it pays: double the round value
in the first quarter of the reveal, a quarter less in each quarter after, and
the plain value once the picture is sharp. A buzz holds the picture where it
is; after a wrong answer it carries on sharpening from there for the rebound.
Phones never see the picture while it is sharpening; with the mirror on they
get it once the question is over. See [game-night.txt](packs/game-night.txt).

Export `ELEVENLABS_API_KEY` in your shell and run `npm run start:eleven`, and
ElevenLabs v4 reads in the house voice (Buzzer Host – Dynamic;
`ELEVENLABS_VOICE_ID` picks another). Without the flag or a voice id, the key
alone spends nothing. ElevenLabs reads the
questions instead of `say`; the host's pack picker shows what each pack still
costs to render, and a rendered line is cached and never billed again. With it
on, an `S:` line gives a question a performed read —
v4 audio tags, CAPS stress, stretched words, ad-libs — spoken in place of the
fragments, which still go up on the board in time with it. The script must
say the fragments' words in order; anything around them is stepped over.
To hear scripts without starting the game, `npm run voice -- <pack.txt>` lists
each line as new or cached with its length; add `--go` to render the new ones
(this spends credits) and `--play` to hear the performed lines. Pass a quoted
line instead of a pack to try one line on its own. Takes land in the same
cache the game uses.
`say` ignores it.

Local speech uses macOS tools and optional Swift helpers. Without speech
support, text still progresses silently. Browser cues play separately on the
phones and board; the question voice plays on the server machine.

## Saving and undo

`state.json` stores versioned game settings, players, teams, scores, inventories,
setlist position (with the finale's stamp, so a restart shows the settled
finale rather than replaying it), and the night's ledger of facts behind the recap. Existing
unversioned snapshots and version 1 files (which start with an empty ledger) are
also supported. At the finale the recap is also written to `nights/<date>.json`.
Restart begins with an idle round and disconnected players until they reconnect.
It does not resume a question, answer deadline, audio, or the reader's per-pack
cursor. A saved setlist position is not a complete playback checkpoint.

Undo keeps up to 20 applied host-action snapshots in memory, each with a label
the host desk shows beside the Undo button (`Correct · Bea +100`). Repeated
edits of one setting (the value, one score, one player's name, the answer
window, choice or reveal time, autoplay on or off) share one step, so one Undo
takes back the whole run; a buzz or any other change between two edits keeps
them as separate steps. Undo preserves live connections and newly joined players, stops
automated reading, and invalidates old answer attempts. Each restored player's
lamp follows whether a socket for them is open, so undoing a removal brings
back a connected phone lit. A removed player's phone stays connected but its
buzzes, picks, votes and other input are dropped. Removal holds through a
reconnect or a reload: the phone returns to the join screen, and only a tap on
Join there brings the player back, under the same id with a score of 0. A
restart of the server forgets who was removed. A player off the roster scores
nothing, so a verdict or match result for a removed player changes no score. A
restored settled leader can be judged manually; an
unfinished collection reopens because its original timers and packets are gone.
Refused actions and unchanged settings do not consume an undo step. Playback
controls and other runtime updates are not all undoable.

To start with no saved game, stop the server and remove `state.json`. Older
pre-rename `flows/` directories must be renamed to `setlists/` manually; this is
separate from snapshot version support.

## Development

```sh
npm run typecheck
npm test
npm run boundaries     # architectural, asset, UI copy, private-extension, and doc-link checks
npm run build
npm run motion         # standalone visual/audio workbench at /anim.html
npm run poker:prints   # regenerate peek prints after card art/token/font changes (Chromium + cwebp)
npm run review         # frozen board/phone review workbench at /review.html
npm run review:serve   # same workbench on 127.0.0.1:4174, without opening a browser
npm run loudness       # every cue against the loudness tiers; -- --apply rescales off-tier cues
npm run qa:motion      # Poker moves as numbers (card widths/s, spin, air time) with physics flags
npm run qa:sound       # each cue's loudness, envelope, spectrum and phone-speaker share
npm run bench -- take <slug> --why "…"   # the sound bench: every cue, bed and scene through the real engine, as WAVs, pictures and a scorecard in .qa/sound/takes/
npm run bench:audition # audition the takes side by side at /bench.html on the dev server
npm run qa:film -- poker-flop   # motion-harness scenario as a contact sheet in .qa/ (--list for ids)
npm run qa:tour        # a scripted night on the real board, phone and host, shot at every key state into .qa/tour/
npm run qa:link        # the phone's and board's connection, cut and restored in a real browser
npm run dev            # Vite HMR; see proxy limitation below
```

Each tool's manual is [tools/README.md](tools/README.md). The reasons behind the code are in this repo's guides and [docs/adr/](docs/adr/README.md); the code carries no comments, and `npm test` holds the count to `tools/comments.baseline.json`.

The `qa:*` commands are the evidence for the `adversarial-qa` skill
(`.agents/skills/adversarial-qa/`), which sends critic agents at motion, visual
and sound changes before they are called done.

The server runs native TypeScript directly. Relative source imports use `.ts`.
`npm start` serves `dist/`, so rebuild after client changes and restart after
server changes.

The current Vite proxy expects a **plain HTTP backend on port 8080**, and proxies
only `/ws` and `/qr.svg`. A normal HTTPS server is not interchangeable with
that backend, and `/spoken` is not proxied. Use the built server URL for full
phone and microphone testing. The [architecture guide](ARCHTECTURE.md#development-and-validation)
includes a local HTTP backend recipe for HMR work.

The review workbench is a development-only way to comment on frozen board and
phone states and hand those comments to a coding agent. Install its browser once
with `npx playwright install chromium`, then run `npm run review`. The board
fills the whole window, so it renders at the proportions `/board` has in that
window; put the window in full screen for a TV. The **Notes** tab on the left
edge pulls out the scenario and phone pickers and the notes; the **Phone** tab on
the right pulls out the phone at a flagship's CSS screen size (iPhone Pro Max,
Galaxy S Ultra or Pixel Pro, picked from the buttons beside it), scaled down whole if the window is
shorter; a real phone's browser toolbars take some of that height. Both slide over the board and remember whether they were open. Choose a
scenario and phone, click an element in either preview (the notes drawer opens),
and write a suggestion.
**Send** saves an immutable local bundle under ignored `.review/batches/` and
captures the referenced previews. The status changes as the agent acknowledges
the batch and marks it ready or blocked. Clicking an element that already
has an open note returns to that note instead of opening a second box. Sent notes
leave the editable list at once, so a second **Send** cannot resubmit them, and
they fold under **Done** carrying their batch id, and the agent's outcome and
closing summary once it reports. The delivery strip clears itself then, and can be
dismissed at any point. **Reopen** puts
one back in the list and **Clear done** discards them. **Refresh previews**
remounts the same frozen state after source edits while retaining draft notes.

How the bundle reaches the agent depends on `CODEX_THREAD_ID`. With it set, the
workbench asks for the exact Codex conversation UUID and queues the bundle path
straight to that conversation; a queue timeout is shown as `delivery-uncertain`
and a confirmed command error as `delivery-failed`. The adapter was exercised
with `codex-cli 0.154.0`. Without it — Claude Code and everything else, since no
other CLI can append a message to a live session — Send copies the handoff line
to the clipboard and shows it for manual selection. Paste it into the agent and
press enter.

These static views are for visual review; use the manual checklist for timing,
audio, microphone, and multi-device behavior.
The QR in a frozen board preview is a visual placeholder and cannot join a live room.

Coding agents can explicitly invoke the repository skill as
`$review-workbench` in Codex or `/review-workbench` in Claude Code. They may
also select it from a natural-language request to inspect or annotate board and
phone states. The skill handles launch and incoming batch reports, and asks the
agent to propose a concrete workbench or script improvement when a normal review
path required repeated manual or LLM-mediated steps.

With a game server running:

```sh
npm run sim -- 5 2
npm run sim-bow -- 3 20
npm run sim-tug -- 3 20
npm run sim-tank -- 3 30
npm run probe -- join:Ada,Bo arm buzz:Ada@0,Bo@140 correct
```

These tools change the live room. The `walk-duel`, `walk-teams`, `walk-setlist`,
`walk-read-quizbowl`, `walk-read-trivia`, `walk-packs`, and `walk-images` scripts exercise longer flows. Start with
`TRACE=1 npm start` to record `trace.jsonl`, then inspect it with `npm run trace`.
Before a game night, follow the [manual checklist](docs/manual-checklist.md)
on actual phones and the room's audio setup.

## Repository guides

- [ARCHTECTURE.md](ARCHTECTURE.md): components, wiring, state ownership, and extension points.
- [AGENTS.md](AGENTS.md): shared instructions for coding agents.
- [Design system and vocabulary](docs/design.md): visual rules and canonical terminology.
