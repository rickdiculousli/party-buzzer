# Continuous Real-Time Play & Custom Music Loops

Load for continuous real-time minigames driven by live server events and custom
`openChannel()` audio directors rather than `planMoment()` reveals.

- **Audit the live server-to-director numeric range**: whenever a client
  director gates cues by intensity or cooldown, measure the actual `n` values
  and cadence emitted during a real match (min, median, max). A threshold that
  passes synthetic unit tests can silently drop live cues.
- **Retry custom looping music on audio unlock**: `openChannel()` returns `null`
  while `AudioContext` is cold (for example, when a TV refreshes onto an active
  match before any user gesture). Retry starting any wanted music loop on the
  first user gesture (`pointerdown`/`keydown`) or cue call, remove the listeners
  on teardown, and always close channels via `channel.close()` (disconnecting
  intermediate gain/duck nodes too).
- **Scripted sound-in-action tour beside match film**: a short random bot clip
  often misses rare hazards or edge cues. Pair one tight scripted real-server
  tour clip hitting every sound on-camera (mixed with the game's live director,
  gains, and ducking) alongside a real match clip so every cue can be judged
  against its visual action in one pass.
- **Lifecycle silence**: verify music starts on play, goes silent on pause,
  resumes cleanly without duplicate tracks, and fades out at results.
