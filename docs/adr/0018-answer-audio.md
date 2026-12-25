# Answer audio is buffered from lock-in and sent as mono WAV

Browsers record in different codecs (Safari's MediaRecorder gives AAC, Chrome Opus-in-WebM, which stock macOS cannot decode), so the phone encodes raw samples to mono 16-bit PCM WAV itself; the recogniser reads it directly and the header carries the real sample rate. `Talk` requests `autoGainControl: false` (with `noiseSuppression: true` and `echoCancellation: true`) so browser AGC does not boost distant room chatter during quiet gaps up to the phone holder's level. The recorder's worklet runs from the moment the player locks in, keeping a 10 s ring buffer: a press marks 500 ms before the touch so an answer spoken as the finger lands keeps its opening syllable, and release waits 180 ms before cutting so the final consonant is not clipped.

Where: `client/recorder.ts` (`Recorder`), `client/wav.ts` (`encodeWav`), `client/Talk.tsx` (`Talk`), `server/index.ts` (`startServer`, `POST /spoken`)
