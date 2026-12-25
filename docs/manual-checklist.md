# Manual checklist

Automated tests cover buzz ordering, the timestamp clamp, and reconnection.
These need real hardware — run them once before a real game night.

## Review workbench

- [ ] `npm run review` opens both a board and phone preview without a game server
- [ ] Switching scenarios and phone identities updates both frozen previews
- [ ] Clicking a buzzer that is not live creates an editable note and does not activate it
- [ ] Reloading retains draft notes; **Refresh previews** retains them while remounting frames
- [ ] Sending to a disposable Codex conversation creates captures in `.review/batches/`
      and progresses from submitted to acknowledged and then ready or blocked
- [ ] A visual change appears after **Refresh previews**; use the device checks below
      for behavior that depends on clocks, sound, speech, microphones, or networking

## Per phone (test at least one iPhone and one Android)

- [ ] Scanning the QR from the camera app opens the join page
- [ ] Scanning the QR shown on `/board` works from across the room
- [ ] The join screen holds with the keyboard open: the sign, the name field
      and the join plunger are all on screen, and nothing scrolls
- [ ] After joining, the plunger housing fills the screen below the standings
      with no scroll, bounce or pull-to-refresh
- [ ] Pinch, double tap and long press do nothing on the phone: no zoom, no
      text selection, no callout or menu
- [ ] The dome sinks the instant a thumb lands, anywhere on the housing, and
      an accepted press stays down with "In" while the ring fills
- [ ] Pressing the buzzer vibrates (Android)
- [ ] **iPhone, iOS 17.4 or later**: the join tap, a buzz and a press on a shut
      buzzer each give a system tick (the hidden switch fallback in
      `client/haptics.ts`); iOS has no vibration, so opens, lockouts and
      verdicts that arrive outside a tap give none
- [ ] A press on a buzzer that is not open gives a small shake, a dull tick and
      a short haptic; mashing it does not machine-gun
- [ ] Each state reads from the corner of an eye by the screen's colour alone:
      red open, brass You're up, dark hatched Out
- [ ] Pressing the buzzer makes a sound — **the iOS case**: audio must work on
      the first buzz of the night, proving the join tap unlocked the audio
      context
- [ ] The screen does not dim or sleep while the buzzer page is open
- [ ] Locking and unlocking the phone returns to a working buzzer within a
      second or two
- [ ] Lock the phone for a minute with a question open, unlock and press at
      once: the board shows the press at its real margin behind an earlier
      buzz, never ahead of it at 0 ms (a stale clock would stamp it early)
- [ ] Lock the phone for a minute, unlock, then switch to another app and
      back: each return shows Connected within about two seconds
- [ ] A phone switched to airplane mode shows away on the board, and Reconnecting
      on the phone's lamp and plunger, within about six seconds; a buzz meanwhile
      shows as taken at once, with "your press is saved"
- [ ] Airplane mode off while that question is still open: the held buzz lands
      on the board with the time it was pressed, not the time it arrived
- [ ] Airplane mode off after the host has moved on (a rebound or the next
      question): the held buzz does not appear and the phone is back on BUZZ
- [ ] Walking out of WiFi range and back reconnects automatically, keeping the
      same name and score
- [ ] Reloading the page keeps the same identity
- [ ] With phones, the board and the host connected, stop the server, change
      client code, `npm run build`, start it again: every surface reloads once
      on its own. Phones return to "Play as <name>" and keep name and score
      after the tap; the board shows "Press any key for sound" until a key
      press, click or touch
- [ ] "Add to Home Screen" produces a working full-screen app with a black
      status bar and no white flash on launch

## Arrival (iPhone and Android)

- [ ] Open lobby on the host: the board and every phone show Test buzzer; the
      join tap has already unlocked audio, so the first test press is audible
- [ ] Pressing Test buzzer vibrates, plays the press sound, and shows "Buzzer
      tested" only after the server confirms it
- [ ] Two or three phones pressing at once all light their names on the board
- [ ] A phone that loses WiFi shows Reconnecting and cannot test; reconnecting
      keeps it marked tested and replays no old pulse
- [ ] Renaming or removing a player updates the roster and tested count
- [ ] Arm, or Close lobby, works with players who never tested
- [ ] A fresh setlist shows the introduction on the board and phones; Read,
      Arm, and Open are disabled with a reason until Continue, and the last
      setlist's verdict or choice reveal does not come back after it
- [ ] Undo after Continue brings the introduction back; the old Continue is
      refused
- [ ] A minigame first block shows its introduction, Continue, then Open
- [ ] Autoplay on: between blocks the board and phones show "Next: ..." with the
      block's count or "Tap Ready when the match opens", and a performing voice reads it
- [ ] The first block's introduction never dismisses itself, even under
      autoplay; Continue begins the block. Later introductions dismiss
      themselves after the Introductions-last seconds; pressing Continue
      earlier dismisses it once, and the block then begins
- [ ] A minigame block opens itself after its introduction; Ready on every
      phone (or 60 s) starts it, and its results close and advance the setlist.
      The Ready bar sits below the game with nothing hidden under it (Sketch,
      Ink Volunteer, Tank, Bow), and is absent with autoplay off
- [ ] The phone arrival screens fit a small phone with no scroll

## Room

- [ ] `/board` is readable from the far side of the room
- [ ] Ten or more phones joined at once, all appearing on the host panel
- [ ] While one phone answers, the others show Ooh / No way / Too slow /
      Legend under the card; a tap greys the row for three seconds and a pill
      in that player's colour rises at the foot of the board under the
      timeline; several phones tapping at once never cover a name or the stamp
- [ ] Two players buzzing near-simultaneously produce a plausible winner and a
      believable millisecond gap
- [ ] Host laptop sleeping and waking does not lose scores

## Duels

Two paced walkthroughs, each one command that runs about a minute and puts the
room back afterwards. Every `wait` in them is a beat to look at all three
screens at once, so watch the board and the host panel with your phone in your
hand. Both end in a `clear`; if you stop one early, run `npm run probe -- clear`
yourself.

### The room votes — `npm run walk-duel`

Nine players nominate each other while you watch from a tenth phone. Join under
any name first; nobody in the script is you, so your buzzer and your vote are
yours to drive.

```bash
npm run walk-duel
```

The arc is three lead changes: Bo takes an early three, Fen catches him, then
two of Bo's backers cross to Gus and Bo drops out of contention entirely. His
last backer withdraws and he sits at zero with his name still on the board.
Gus then overtakes Fen outright. The seat goes to Gus and Fen; a spectator
presses and only their own phone answers, with the refuse shake; Fen answers wrong and Gus takes the rebound.

- [ ] Votes land one at a time on both the board and your phone, never in a lump
- [ ] The board's brass rail follows the lead as it changes hands
- [ ] Bo's tally counts **down** as backers leave, and his name stays at zero
      rather than vanishing
- [ ] You can vote from your phone and take it back by tapping the same name
- [ ] Your phone shows the seated pair, and says you sit this one out, before
      the host arms
- [ ] Arming opens only the seated pair's buzzers — your press leaves no mark on
      the board, and your phone answers with the refuse shake and tick
- [ ] A wrong answer hands the rebound to the other seated player alone, and the one
      who missed is dead-thumbed for the rest of the question

### Teams — `npm run walk-teams`

Eight players, four a side. **Join from your phone as Ada first** — probe
borrows the Ada already in the room rather than minting a second one, so your
phone is Red's seated player and the rebound is yours to press.

```bash
npm run walk-teams
```

Each side nominates its own. Red splits two-two between Ada and Bo while Blue
settles on Eve, so Red holds both of the top spots on votes — and the seat
cannot take two from one team, so it reaches past Bo to Eve. That skip is the
thing to watch, and the two columns are what make it obvious.

Before it settles, each column reorders both ways: Bo passes Ada and Fen passes
Eve, then both drop back. The names slide, and the heads stay where they are.

- [ ] The standings switch to Red and Blue, and your phone shows its team colour
- [ ] Your nomination list is **your own team only** — no Blue name is on it,
      and the hint says your team picks its own
- [ ] Nobody who cannot be seated is on that list: join a second phone, leave it
      off both teams, and it appears on nobody's roster while being told it is
      not on a team yet
- [ ] The board is two columns, one per side, headed in the team's colour — an
      empty column stays up, so you can see which side has not decided
- [ ] The top of **each** column is railed brass. Bo is second in Red's column
      and dark, which is the seat reaching past him made visible
- [ ] `unvote:Gus` drops Eve to one, and the pair that gets seated changes with it
- [ ] Closing seats Ada and Eve; the host panel shows the pair and a Cancel
- [ ] Cy's press leaves no mark on the board (his phone gives the refuse shake) —
      he is Ada's teammate, not her second
- [ ] Eve answering wrong locks out **all of Blue**, not just Eve, and narrows
      the question to Ada alone
- [ ] Red's score moves, not Ada's

### The setlist — `npm run walk-setlist`

Four players build a three-block setlist and play the first two: two trivia
questions, then two quizbowl questions each opened as a duel vote, then
`jump:0` puts the setlist back at the top before the trailing trivia block is
ever reached. The point isn't any one buzz — it's the strip and the standings
surviving the mode switch, and the setlist itself surviving a jump back to
block 1.

```bash
npm run walk-setlist
```

- [ ] The host strip counts `Q1 of 2` → `Q2 of 2` and then rolls to block 2
- [ ] The scores from block 1 are **still there** after the mode switches
- [ ] Each question in the duel block opens its own nomination window
- [ ] `resetRound` (the host taking a question back) does not spend a question
- [ ] The board's chip tracks the strip and never grows past a chip
- [ ] Skip block jumps forward; the setlist sits at "Setlist complete" at the end
- [ ] At "Setlist complete" the board calls 3rd, 2nd, then the winner, and each phone shows its place at the same step; Replay finale plays it again; a reloaded board shows the settled winner
- [ ] Saving, clearing and loading the same setlist returns the same blocks
- [ ] `clear` leaves the room with no setlist

### Reading a pyramid — `npm run walk-read-quizbowl`

Three players, one pack (`packs/walk-c.txt`), autoplay on. Nobody presses N and
nobody judges: every answer is **spoken out loud** and scored by the judge, so
this is the one walkthrough that exercises `say` → STT → the fuzzy matcher end
to end. Roughly a minute and a half.

Answers are rendered by `say` in a voice of its own and cached beside the
reader's clips, so the first run pays for three short clips and every run after
posts files that are already there.

```bash
npm run walk-read-quizbowl
```

**It needs the judge.** No `swiftc`, no `server/stt/stt.swift`, and no window
ever opens — the run stops on "no answer window for Ada" rather than hanging.

- [ ] The voice **stops mid-word** on the buzz — no trailing syllable, and the
      rest of that clue is never read after the correct answer
- [ ] Ada says "the Pacific Ocean" — a whole phrase, in a different voice from
      the reader's. The board shows what it heard, in brass, and scores it
- [ ] The payoff sits for four seconds and the next question arms itself, with
      **the winner's name** on the stage for that whole dwell — the half-read
      clue does not come back up under the stamp; that question is over
- [ ] Bo answers "Rosalind Franklin" on the Curie question. The transcript goes
      up in red and the matcher refuses it — the machine is doing the judging
- [ ] After that wrong answer the miss holds the wall — red name, red stamp, no
      value — with **the buzzers shut** for three seconds. Nothing
      opens on the verdict itself
- [ ] During that hold the host's Correct button reads **Reopen now**. Pressing
      it (or R, or C) opens the rebound early; leaving it alone lets the reader
      open it on its own beat, exactly as before
- [ ] Cy's answer is judgeable **by hand** — C and W are live on the retake even
      though Bo's −300 is still on State. Judging it with the mouse scores the
      same as letting the machine do it
- [ ] Then the buzzers reopen, and the clue picks back up from the start of the
      fragment the buzz cut *as* the buzzers open, not seconds after
- [ ] Cy lets **two more sentences** go by before buzzing, and says "Marie
      Curie". That gap is the point: a rebound is a live question again, not a
      handover
- [ ] Bo's red transcript is up for the whole hold and **comes down as the
      buzzers open** — the clue resumes on a clean wall, not underneath it
- [ ] The clue does **not** flash back onto the wall while a transcript is
      typing. Bo's name holds the middle from his buzz through to his stamp,
      one continuous thing
- [ ] Cy buzzing takes Bo's −300 stamp down with it, the same way it takes the
      red transcript down. Nothing of the miss is left above Cy's name
- [ ] Nobody buzzes the third question: it reveals its answer and passes
- [ ] The pack runs out, **autoplay switches itself off**, and the room is left
      playable by hand
- [ ] Scores end Ada 200, Bo −300, Cy 300 — the same three numbers every run.
      Different numbers with the same words spoken means STT drifted, and the
      transcripts on the board say which one

### A landslide

Pick `landslide.txt`, press **Read**, and climb with two or more real phones.

- [ ] The voice finishes each statement before the count starts
- [ ] A tap hops your climber at once, right up to the end of the count
- [ ] The rumble and the rocks can be heard over the room without hurting
- [ ] From the couch, you can find your own climber and tell who is where
- [ ] A phone that sleeps and wakes mid-climb is back on its own ledge

### Reading plain trivia — `npm run walk-read-trivia`

Shown trivia, one multiple-choice question and one closest question
(`packs/walk-trivia.txt`): three players, autoplay on, every buzz answer spoken
and judged, the choice picked and the numbers guessed from the players' own sockets. Needs the judge, like the pyramid walk. About a
minute.

```bash
npm run walk-read-trivia
```

- [ ] Each shown question is up **whole** on the board the moment it arms, and
      the voice still reads it; nothing is revealed clause by clause
- [ ] Ada buzzes during "Which planet is known as the Red Planet?", says
      "Mars", and scores 200
- [ ] Bo buzzes the Einstein question mid-sentence and says "Isaac Newton"; the
      matcher refuses it and the miss holds the wall with the buzzers shut
- [ ] The rebound re-reads the interrupted clause, and Cy buzzes two seconds
      after it opens and says "Albert Einstein" for 300
- [ ] The moons question: the question is up and read first, then the four
      choices **rise in** on the board and the phones and the voice reads them;
      phones show **Listen** until then, not a buzzer
- [ ] Ada, Bo and Cy pick while the options are still being read — Ada and Cy
      pick C, Bo picks D. The picker bar fills, and a beat after the last one
      lands the bar goes brass and pings before the answer. Saturn lights, Ada's and Cy's dots sit on
      it, and the stamp reads "+400 · 2 right"
- [ ] The Eiffel Tower question: once it is read, phones show the number pad
      with "steps" and the board an empty line. Ada, Bo and Cy guess 1,700,
      1,200 and 1,500; the slots fill without showing a number. The guesses drop
      onto the line, it holds a beat, then 1,665 slides in from the right; Ada's
      1,700 lights brass and the stamp reads "Ada +200 · 35 off". Phones and
      standings change only once the stamp is up: Ada's phone reads **Nearest**
      "+200 · 35 off", Bo's "465 off"
- [ ] Nobody buzzes the Everest question: it reveals its answer and passes on
      its own
- [ ] Scores end Ada 800, Bo −300, Cy 700

### Pictures — `npm run walk-images`

Two picture questions and one picture reveal (`packs/walk-images.txt`), mirror
on: three players, autoplay on, every answer spoken and judged. Needs the judge.

```bash
npm run walk-images
```

- [ ] The flag and the road sign are up sharp above their question from the
      arm, on the board and (mirror on) on the phones
- [ ] The camel question arms as a mosaic six cells across and sharpens in
      a visible step every quarter second.
      The stakes chip reads 400 pts, lit, and flashes down a quarter at a time
- [ ] Cy buzzes three seconds in, while the chip reads 350, and says "a
      horse": the miss holds the wall, and the rebound brings the mosaic back
      exactly as coarse as Cy left it before it sharpens on
- [ ] Ada buzzes two and a half seconds into the rebound, says "a camel", and
      the stamp reads +300, the number the chip showed when she pressed
- [ ] Once Ada is paid the board draws the camel whole. No phone shows it
      while it is a mosaic; once she is paid, the phones show it sharp

### Two packs in one setlist — `npm run walk-packs`

Five questions across three blocks and two packs: trivia from A, two quizbowl
from B, then back to A. Nothing is read twice.

```bash
npm run walk-packs
```

- [ ] The mode changes at each block boundary and the standings survive it
- [ ] The pack changes with it, and there is **no pause at the boundary** — both
      were synthesised before question one
- [ ] Block 3 returns to pack A and continues it: question two, not question one
- [ ] The setlist ends, the reader stops, and `clear` leaves no setlist and no
      players behind
- [ ] Run it twice back to back. The second run is identical to the first —
      that is `rewind` doing its job

### Left over from either

- [ ] Both seated players missing says so on the board rather than reading "Buzz"
- [ ] `clear` leaves the room in the solo grouping with none of probe's players on it

## Reading

- [ ] Pack selected and rendered before guests arrive (first render is ~30s and
      caches; a re-read is instant)
- [ ] Mirror setting matches the game — off for quizbowl, on only if the room
      cannot see the board
- [ ] A buzz cuts the voice mid-word — no trailing syllable, and the rest of the
      clue is not read after a correct answer
- [ ] A wrong answer re-reads the fragment the buzz cut, from its start
- [ ] Autoplay on: the answer sits for the dwell you set and the next question
      arms with nobody touching the keyboard
- [ ] Autoplay on: a question nobody buzzes passes itself rather than hanging
- [ ] Autoplay on: the rebound pause is long enough to call the miss out loud
      before the voice starts again, and the buzzers stay shut for all of it —
      a phone tapped during the miss gets nothing
- [ ] Autoplay **off** (or reading by hand): a wrong answer still rebounds
      instantly, the way it always did. The hold is the reader's, not the rule
- [ ] Autoplay off: nothing advances without your N — the check that the dwells
      cannot leak into a hand-driven game
- [ ] The pack running out switches autoplay off by itself, and the room still
      plays by hand from there
- [ ] A block asking for more questions than its pack holds says so in amber on
      that block, and is still allowed to be built
- [ ] Setup offers Direct play or Setlist and never both sets of controls: no
      Game or Pack picker under a setlist, no Setlist panel under direct play
- [ ] A setlist whose blocks name two different packs reads each from its own,
      with no pause at the boundary — both were rendered before question one
- [ ] A block returning to an earlier pack continues it rather than restarting
- [ ] A block naming no pack stops the reading and hands you the question

### Spoken answers

- [ ] First boot with the judge: no `[stt]` warning; if a "Terminal wants
      Speech Recognition" dialog appeared, it was accepted once
- [ ] `npm run probe -- join:Ada,Bo act:selectPack:<pack> act:read wait:4000 buzz:Ada@0 'speak:Ada=<a real variant>'` — 200, transcript in brass on the board, points awarded
- [ ] Same with a wrong transcript — tally red, docked, rebound arms
- [ ] The banner's join URL is the `local-ip.sh` name, and a phone opens it with
      no certificate warning — a warning screen means the wildcard lapsed
- [ ] Real phone: join tap prompts for the mic once; lock in, hold to answer,
      release sends; the board shows what it heard within a second
- [ ] **No prompt at all means no secure context** — check the phone is on the
      `local-ip.sh` url and not the raw IP. On http the talk button is replaced
      by "Say it out loud", which is the correct fallback, not a bug
- [ ] Kill the wifi's internet and reboot the server with `.cert/` deleted: it
      says it is serving http without a mic, and the room still plays
- [ ] Drag down while holding cancels; nothing is sent, hold again to redo
- [ ] Drag-down cancel while a scrollable page could claim the gesture: pointercancel must not send a partial answer
- [ ] Answer window at 0: no countdown, and silence costs nothing until the
      host presses W
- [ ] Answer window at 5: say nothing — the lapse scores a wrong on its own
- [ ] Host W mid-answer: the judge's late verdict does not double-dock
- [ ] A machine mistake is one undo away: Z restores the pre-verdict state

## Poker

- [ ] Real phone: flick the cards up folds, and they fly off the top; a short
      or slow push springs back
- [ ] Double tap checks or calls what the bottom line says; a single tap does
      nothing
- [ ] Press and hold shows the cards; letting go hides them
- [ ] Out of turn: a flick springs back with a shake, a double tap does nothing
- [ ] Folded by flick and by the clock: the phone says which, shows the street's
      cards and the pot, and Raise and All in fade away without moving the
      reactions; busted, it says your place the same way
- [ ] If flicks or double taps misfire, tune `GESTURE` in `client/poker.ts`
- [ ] Board on the TV: folded cards fly in, linger, and land on the pile; seats
      and cards stay clear of each other at seven or more players
- [ ] Stop the server mid-tournament, start it again: the host's Start reads
      Resume from hand N and the table picks up with the same stacks
