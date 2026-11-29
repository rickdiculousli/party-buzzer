import type { Cue } from './sound.ts'
import { RANGE, type Layer, type Recipe, type Source } from './synth.ts'

/* cue:recipes */
export const RECIPES = {
  "stamp": [{"source": "noise", "level": 0, "sustain": 0, "attack": 1, "decay": 14, "release": 6, "gain": 0.458, "filter": {"type": "bandpass", "freq": 4200, "q": 0.6}},{"source": "noise", "level": 0, "sustain": 0, "attack": 1, "decay": 40, "release": 12, "gain": 0.143, "filter": {"type": "bandpass", "freq": 2400, "q": 1.5}},{"source": "sine", "level": 0, "sustain": 0, "freq": 329.63, "freqTo": 220, "glide": "exp", "attack": 1, "decay": 26, "release": 8, "gain": 0.0669},{"source": "noise", "level": 0, "sustain": 0, "attack": 1, "decay": 6, "release": 4, "gain": 0.134, "delay": 55, "filter": {"type": "bandpass", "freq": 4800, "q": 0.7}}],
  "type": [{"source": "noise", "attack": 1, "decay": 26, "level": 0, "sustain": 0, "release": 12, "gain": 0.159, "filter": {"type": "highpass", "freq": 2400}}, {"source": "square", "freq": 1900, "freqTo": 1100, "glide": "exp", "attack": 1, "decay": 20, "level": 0, "sustain": 0, "release": 10, "gain": 0.053}],
  "award": [{"source": "sine", "level": 0, "sustain": 0, "freq": 196, "freqTo": 65.41, "glide": "exp", "attack": 2, "decay": 190, "release": 60, "gain": 0.5},{"source": "noise", "level": 0, "sustain": 0, "attack": 1, "decay": 70, "release": 30, "gain": 0.36, "filter": {"type": "lowpass", "freq": 500}},{"source": "sine", "level": 0, "sustain": 0, "freq": 130.81, "freqTo": 65.41, "glide": "exp", "attack": 2, "decay": 120, "release": 40, "gain": 0.16, "delay": 110},{"source": "sine", "level": 0.3, "sustain": 0, "freq": 783.99, "attack": 2, "decay": 220, "release": 1000, "gain": 0.289, "delay": 260},{"source": "sine", "level": 0.3, "sustain": 0, "freq": 1046.5, "attack": 2, "decay": 220, "release": 1000, "gain": 0.289, "delay": 380},{"source": "sine", "level": 0.3, "sustain": 0, "freq": 1318.51, "attack": 2, "decay": 220, "release": 1000, "gain": 0.09, "delay": 380},{"source": "sine", "level": 0, "sustain": 0, "freq": 3135.96, "attack": 1, "decay": 300, "release": 40, "gain": 0.154, "delay": 260},{"source": "sine", "level": 0, "sustain": 0, "freq": 4186, "attack": 1, "decay": 300, "release": 40, "gain": 0.0964, "delay": 380}],
  "penalty": [{"source": "sine", "level": 0, "sustain": 0, "freq": 164.81, "freqTo": 55, "glide": "exp", "attack": 2, "decay": 190, "release": 60, "gain": 0.5},{"source": "noise", "level": 0, "sustain": 0, "attack": 1, "decay": 70, "release": 30, "gain": 0.36, "filter": {"type": "lowpass", "freq": 500}},{"source": "sine", "level": 0, "sustain": 0, "freq": 110, "freqTo": 55, "glide": "exp", "attack": 2, "decay": 120, "release": 40, "gain": 0.16, "delay": 110},{"source": "sawtooth", "level": 0, "sustain": 0, "freq": 164.81, "attack": 6, "decay": 110, "release": 30, "gain": 0.369, "delay": 260, "filter": {"type": "lowpass", "freq": 1100}},{"source": "sawtooth", "level": 0, "sustain": 0, "freq": 170.25, "attack": 6, "decay": 110, "release": 30, "gain": 0.369, "delay": 260, "filter": {"type": "lowpass", "freq": 1100}},{"source": "sawtooth", "level": 0.5, "sustain": 140, "freq": 110, "attack": 6, "decay": 200, "release": 160, "gain": 0.369, "delay": 380, "filter": {"type": "lowpass", "freq": 1100}},{"source": "sawtooth", "level": 0.5, "sustain": 140, "freq": 113.63, "attack": 6, "decay": 200, "release": 160, "gain": 0.369, "delay": 380, "filter": {"type": "lowpass", "freq": 1100}}],
  "leader": [{"source": "noise", "level": 0, "sustain": 0, "attack": 1, "decay": 60, "release": 20, "gain": 0.511, "filter": {"type": "bandpass", "freq": 3000, "q": 0.7}},{"source": "sine", "level": 0, "sustain": 0, "freq": 392, "freqTo": 98, "glide": "exp", "attack": 1, "decay": 140, "release": 40, "gain": 0.391},{"source": "sawtooth", "level": 0.8, "sustain": 470, "freq": 98, "attack": 12, "decay": 100, "release": 200, "gain": 0.177, "filter": {"type": "lowpass", "freq": 3200}},{"source": "sawtooth", "level": 0.8, "sustain": 470, "freq": 196, "attack": 12, "decay": 100, "release": 200, "gain": 0.196, "filter": {"type": "lowpass", "freq": 3200}, "delay": 7},{"source": "sawtooth", "level": 0.8, "sustain": 470, "freq": 261.63, "attack": 12, "decay": 100, "release": 200, "gain": 0.196, "filter": {"type": "lowpass", "freq": 3200}, "delay": 3},{"source": "sawtooth", "level": 0.8, "sustain": 470, "freq": 349.23, "attack": 12, "decay": 100, "release": 200, "gain": 0.0983, "filter": {"type": "lowpass", "freq": 3200}, "delay": 9},{"source": "sawtooth", "level": 0.64, "sustain": 440, "freq": 261.63, "attack": 12, "decay": 100, "release": 200, "gain": 0.295, "filter": {"type": "bandpass", "freq": 2600, "q": 0.8}, "delay": 5},{"source": "sawtooth", "level": 0.64, "sustain": 440, "freq": 293.66, "attack": 12, "decay": 100, "release": 200, "gain": 0.295, "filter": {"type": "bandpass", "freq": 2600, "q": 0.8}, "delay": 11},{"source": "sine", "level": 0.2, "sustain": 0, "freq": 196, "freqTo": 49, "glide": "exp", "attack": 12, "decay": 300, "release": 300, "gain": 0.196}],
  "join": [{"source": "sine", "level": 0, "sustain": 0, "freq": 523.25, "attack": 2, "decay": 560, "release": 40, "gain": 0.123},{"source": "sine", "level": 0, "sustain": 0, "freq": 2093, "attack": 1, "decay": 100, "release": 20, "gain": 0.0369},{"source": "noise", "level": 0, "sustain": 0, "attack": 1, "decay": 10, "release": 5, "gain": 0.0205, "filter": {"type": "lowpass", "freq": 1500}}],
  "open": [{"source": "sine", "level": 0, "sustain": 0, "freq": 523.25, "attack": 2, "decay": 70, "release": 20, "gain": 0.196},{"source": "sine", "level": 0, "sustain": 0, "freq": 783.99, "attack": 2, "decay": 150, "release": 40, "gain": 0.216, "delay": 85},{"source": "sine", "level": 0, "sustain": 0, "freq": 3135.96, "attack": 1, "decay": 30, "release": 10, "gain": 0.0393, "delay": 85}],
  "tick": [{"source": "sine", "level": 0, "sustain": 0, "freq": 1046.5, "freqTo": 783.99, "glide": "exp", "attack": 1, "decay": 30, "release": 12, "gain": 0.152},{"source": "sine", "level": 0, "sustain": 0, "freq": 2637, "attack": 1, "decay": 12, "release": 5, "gain": 0.0889},{"source": "noise", "level": 0, "sustain": 0, "attack": 1, "decay": 9, "release": 4, "gain": 0.571, "filter": {"type": "bandpass", "freq": 2200, "q": 1.2}}],
  "tick-last": [{"source": "sine", "level": 0, "sustain": 0, "freq": 1318.51, "freqTo": 987.77, "glide": "exp", "attack": 1, "decay": 40, "release": 12, "gain": 0.323},{"source": "sine", "level": 0, "sustain": 0, "freq": 3322, "attack": 1, "decay": 14, "release": 5, "gain": 0.129},{"source": "noise", "level": 0, "sustain": 0, "attack": 1, "decay": 14, "release": 6, "gain": 0.258, "filter": {"type": "bandpass", "freq": 2800, "q": 1.2}},{"source": "sine", "level": 0, "sustain": 0, "freq": 261.63, "freqTo": 196, "glide": "exp", "attack": 1, "decay": 60, "release": 15, "gain": 0.145}],
  "time-up": [{"source": "sine", "level": 0, "sustain": 0, "freq": 164.81, "freqTo": 82.41, "glide": "exp", "attack": 2, "decay": 150, "release": 40, "gain": 0.18},{"source": "sine", "level": 0, "sustain": 0, "freq": 329.63, "attack": 2, "decay": 200, "release": 40, "gain": 0.18},{"source": "sine", "level": 0, "sustain": 0, "freq": 659.26, "attack": 1, "decay": 90, "release": 20, "gain": 0.0693},{"source": "noise", "level": 0, "sustain": 0, "attack": 1, "decay": 40, "release": 15, "gain": 0.485, "filter": {"type": "bandpass", "freq": 900, "q": 1}},{"source": "sine", "level": 0, "sustain": 0, "freq": 110, "freqTo": 55, "glide": "exp", "attack": 2, "decay": 260, "release": 80, "gain": 0.208, "delay": 170},{"source": "sine", "level": 0, "sustain": 0, "freq": 220, "attack": 2, "decay": 360, "release": 80, "gain": 0.208, "delay": 170},{"source": "sine", "level": 0, "sustain": 0, "freq": 440, "attack": 2, "decay": 320, "release": 60, "gain": 0.18, "delay": 170},{"source": "sine", "level": 0, "sustain": 0, "freq": 880, "attack": 1, "decay": 110, "release": 30, "gain": 0.0693, "delay": 170},{"source": "noise", "level": 0, "sustain": 0, "attack": 1, "decay": 50, "release": 20, "gain": 0.485, "delay": 170, "filter": {"type": "bandpass", "freq": 700, "q": 1}}],
  "podium": [{"source": "sine", "level": 0, "sustain": 0, "freq": 174.61, "freqTo": 87.31, "glide": "exp", "attack": 2, "decay": 160, "release": 40, "gain": 0.324},{"source": "noise", "level": 0, "sustain": 0, "attack": 1, "decay": 40, "release": 15, "gain": 0.162, "filter": {"type": "lowpass", "freq": 900}},{"source": "sawtooth", "level": 0.3, "sustain": 20, "freq": 261.63, "attack": 10, "decay": 80, "release": 30, "gain": 0.13, "filter": {"type": "lowpass", "freq": 1000, "freqTo": 2400}},{"source": "sawtooth", "level": 0.55, "sustain": 220, "freq": 349.23, "attack": 8, "decay": 120, "release": 300, "gain": 0.162, "delay": 120, "filter": {"type": "lowpass", "freq": 1100, "freqTo": 3200}},{"source": "sawtooth", "level": 0.55, "sustain": 220, "freq": 350.452305, "attack": 8, "decay": 120, "release": 300, "gain": 0.0649, "delay": 127, "filter": {"type": "lowpass", "freq": 1100, "freqTo": 3200}},{"source": "sawtooth", "level": 0.55, "sustain": 220, "freq": 439.12, "attack": 8, "decay": 120, "release": 300, "gain": 0.105, "delay": 124, "filter": {"type": "lowpass", "freq": 1100, "freqTo": 3200}},{"source": "sawtooth", "level": 0.55, "sustain": 220, "freq": 524.2965, "attack": 8, "decay": 120, "release": 300, "gain": 0.105, "delay": 131, "filter": {"type": "lowpass", "freq": 1100, "freqTo": 3200}},{"source": "sine", "level": 0, "sustain": 0, "freq": 174.61, "freqTo": 87.31, "glide": "exp", "attack": 2, "decay": 200, "release": 50, "gain": 0.243, "delay": 120}],
  "fanfare": [{"source": "sawtooth", "level": 0.5, "sustain": 20, "freq": 392, "attack": 10, "decay": 60, "release": 30, "gain": 0.238, "filter": {"type": "lowpass", "freq": 1400, "freqTo": 3200}},{"source": "sawtooth", "level": 0.5, "sustain": 20, "freq": 392, "attack": 10, "decay": 60, "release": 30, "gain": 0.238, "delay": 130, "filter": {"type": "lowpass", "freq": 1400, "freqTo": 3200}},{"source": "sawtooth", "level": 0.5, "sustain": 20, "freq": 392, "attack": 10, "decay": 60, "release": 30, "gain": 0.238, "delay": 260, "filter": {"type": "lowpass", "freq": 1400, "freqTo": 3200}},{"source": "sawtooth", "level": 0.6, "sustain": 120, "freq": 523.25, "attack": 10, "decay": 80, "release": 40, "gain": 0.261, "delay": 390, "filter": {"type": "lowpass", "freq": 1500, "freqTo": 3400}},{"source": "sawtooth", "level": 0.6, "sustain": 90, "freq": 659.26, "attack": 10, "decay": 80, "release": 40, "gain": 0.261, "delay": 650, "filter": {"type": "lowpass", "freq": 1500, "freqTo": 3400}},{"source": "sawtooth", "level": 0.7, "sustain": 700, "freq": 783.99, "attack": 14, "decay": 200, "release": 320, "gain": 0.321, "delay": 870, "filter": {"type": "lowpass", "freq": 1800, "freqTo": 4200}},{"source": "sawtooth", "level": 0.7, "sustain": 700, "freq": 787.12596, "attack": 14, "decay": 200, "release": 320, "gain": 0.107, "delay": 877, "filter": {"type": "lowpass", "freq": 1800, "freqTo": 4200}},{"source": "sawtooth", "level": 0.7, "sustain": 700, "freq": 523.25, "attack": 14, "decay": 200, "release": 320, "gain": 0.178, "delay": 884, "filter": {"type": "lowpass", "freq": 1500, "freqTo": 3400}},{"source": "sawtooth", "level": 0.7, "sustain": 700, "freq": 659.26, "attack": 14, "decay": 200, "release": 320, "gain": 0.178, "delay": 891, "filter": {"type": "lowpass", "freq": 1500, "freqTo": 3400}},{"source": "sawtooth", "level": 0.7, "sustain": 700, "freq": 261.63, "attack": 14, "decay": 200, "release": 320, "gain": 0.178, "delay": 877, "filter": {"type": "lowpass", "freq": 1000, "freqTo": 2400}},{"source": "sawtooth", "level": 0.7, "sustain": 700, "freq": 196, "attack": 14, "decay": 200, "release": 320, "gain": 0.154, "delay": 884, "filter": {"type": "lowpass", "freq": 900, "freqTo": 2000}},{"source": "sine", "level": 0, "sustain": 0, "freq": 130.81, "freqTo": 65.41, "glide": "exp", "attack": 2, "decay": 260, "release": 80, "gain": 0.356, "delay": 870},{"source": "noise", "level": 0, "sustain": 0, "attack": 1, "decay": 50, "release": 20, "gain": 0.178, "delay": 870, "filter": {"type": "lowpass", "freq": 700}}],
  "climb": [{"source": "noise", "level": 0, "sustain": 0, "attack": 70, "decay": 60, "release": 20, "gain": 0.0902, "filter": {"type": "bandpass", "freq": 700, "freqTo": 2200, "q": 1.2}},{"source": "sine", "level": 0, "sustain": 0, "freq": 880, "attack": 2, "decay": 140, "release": 30, "gain": 0.108, "delay": 110},{"source": "sine", "level": 0, "sustain": 0, "freq": 3520, "attack": 1, "decay": 30, "release": 10, "gain": 0.0181, "delay": 110}],
  "phone-open": [{"source": "sine", "level": 0, "sustain": 0, "freq": 1567.98, "attack": 2, "decay": 260, "release": 40, "gain": 0.136},{"source": "sine", "level": 0, "sustain": 0, "freq": 3135.96, "attack": 1, "decay": 60, "release": 15, "gain": 0.034}],
  "phone-press": [{"source": "sine", "level": 0, "sustain": 0, "freq": 783.99, "freqTo": 392, "glide": "exp", "attack": 1, "decay": 130, "release": 20, "gain": 0.233},{"source": "noise", "level": 0, "sustain": 0, "attack": 1, "decay": 12, "release": 5, "gain": 0.467, "filter": {"type": "bandpass", "freq": 3000, "q": 0.9}},{"source": "sine", "level": 0, "sustain": 0, "freq": 1567.98, "freqTo": 1174.66, "glide": "exp", "attack": 1, "decay": 14, "release": 6, "gain": 0.0583}],
  "phone-up": [{"source": "sine", "level": 0, "sustain": 0, "freq": 1174.66, "attack": 2, "decay": 90, "release": 25, "gain": 0.243},{"source": "sine", "level": 0, "sustain": 0, "freq": 1567.98, "attack": 2, "decay": 260, "release": 60, "gain": 0.272, "delay": 95},{"source": "sine", "level": 0, "sustain": 0, "freq": 3135.96, "attack": 1, "decay": 60, "release": 20, "gain": 0.0485, "delay": 95}],
  "phone-out": [{"source": "sawtooth", "level": 0, "sustain": 0, "freq": 329.63, "attack": 6, "decay": 85, "release": 20, "gain": 0.192, "filter": {"type": "bandpass", "freq": 1200, "q": 0.8}},{"source": "sawtooth", "level": 0, "sustain": 0, "freq": 334.24, "attack": 6, "decay": 85, "release": 20, "gain": 0.192, "filter": {"type": "bandpass", "freq": 1200, "q": 0.8}},{"source": "sawtooth", "level": 0.5, "sustain": 180, "freq": 220, "attack": 6, "decay": 120, "release": 160, "gain": 0.192, "delay": 95, "filter": {"type": "bandpass", "freq": 1200, "q": 0.8}},{"source": "sawtooth", "level": 0.5, "sustain": 180, "freq": 223.08, "attack": 6, "decay": 120, "release": 160, "gain": 0.192, "delay": 95, "filter": {"type": "bandpass", "freq": 1200, "q": 0.8}},{"source": "sine", "level": 0, "sustain": 0, "freq": 659.26, "freqTo": 329.63, "glide": "exp", "attack": 1, "decay": 40, "release": 15, "gain": 0.128}],
  "phone-refuse": [{"source": "sine", "level": 0, "sustain": 0, "freq": 783.99, "freqTo": 523.25, "glide": "exp", "attack": 1, "decay": 22, "release": 8, "gain": 0.279},{"source": "noise", "level": 0, "sustain": 0, "attack": 1, "decay": 8, "release": 4, "gain": 0.0836, "filter": {"type": "lowpass", "freq": 1400}}],
  "sketch-turn": [{ "source": "triangle", "freq": 440, "freqTo": 660, "glide": "exp", "attack": 5, "decay": 220, "level": 0, "sustain": 0, "release": 40, "gain": 0.25 }],
  "sketch-yours": [{"source": "triangle", "freq": 660, "freqTo": 990, "glide": "exp", "attack": 5, "decay": 260, "level": 0, "sustain": 0, "release": 40, "gain": 0.216}],
  "sketch-go": [{"source": "square", "freq": 523, "attack": 2, "decay": 140, "level": 0, "sustain": 0, "release": 30, "gain": 0.182}],
  "sketch-miss": [{"source": "sine", "freq": 220, "attack": 1, "decay": 60, "level": 0, "sustain": 0, "release": 15, "gain": 0.365}],
  "sketch-close": [{ "source": "sine", "freq": 740, "freqTo": 700, "glide": "exp", "attack": 2, "decay": 120, "level": 0, "sustain": 0, "release": 20, "gain": 0.25 }],
  "sketch-got": [{"source": "sine", "freq": 880, "freqTo": 1320, "glide": "exp", "attack": 2, "decay": 180, "level": 0, "sustain": 0, "release": 30, "gain": 0.208}],
  "sketch-right": [{"source": "triangle", "freq": 988, "freqTo": 1480, "glide": "exp", "attack": 2, "decay": 300, "level": 0, "sustain": 0, "release": 40, "gain": 0.39}],
  "sketch-hint": [{"source": "sine", "freq": 1175, "attack": 2, "decay": 90, "level": 0, "sustain": 0, "release": 20, "gain": 0.262}],
  "sketch-tick": [{"source": "square", "freq": 1600, "attack": 1, "decay": 25, "level": 0, "sustain": 0, "release": 10, "gain": 0.164}],
  "sketch-all": [{"source": "sawtooth", "freq": 523, "freqTo": 1046, "glide": "exp", "attack": 5, "decay": 400, "level": 0, "sustain": 0, "release": 60, "gain": 0.375}],
  "sketch-timeup": [{"source": "sawtooth", "freq": 330, "freqTo": 165, "glide": "exp", "attack": 5, "decay": 400, "level": 0, "sustain": 0, "release": 60, "gain": 0.399}],
  "sketch-pass": [{"source": "square", "freq": 262, "freqTo": 196, "glide": "exp", "attack": 3, "decay": 250, "level": 0, "sustain": 0, "release": 40, "gain": 0.143}],
  "sketch-over": [{ "source": "triangle", "freq": 392, "freqTo": 784, "glide": "exp", "attack": 10, "decay": 700, "level": 0, "sustain": 0, "release": 80, "gain": 0.3 }],
  "poker-deal": [{"source": "noise", "attack": 90, "decay": 170, "level": 0, "sustain": 0, "release": 20, "gain": 0.213, "filter": {"type": "lowpass", "freq": 320, "freqTo": 220, "q": 0.7}}],
  "poker-tap": [{"source": "sine", "freq": 120, "freqTo": 70, "glide": "exp", "attack": 1, "decay": 36, "level": 0, "sustain": 0, "release": 20, "gain": 0.28}, {"source": "noise", "attack": 1, "decay": 18, "level": 0, "sustain": 0, "release": 8, "gain": 0.12, "filter": {"type": "lowpass", "freq": 600}}],
  "poker-flip": [{"source": "noise", "attack": 180, "decay": 180, "level": 0, "sustain": 0, "release": 20, "gain": 0.173, "filter": {"type": "lowpass", "freq": 300, "freqTo": 300, "q": 0.7}}],
  "poker-chips": [{"source": "noise", "attack": 1, "decay": 16, "level": 0, "sustain": 0, "release": 6, "gain": 0.538, "filter": {"type": "bandpass", "freq": 3300, "q": 5}},{"source": "noise", "attack": 1, "decay": 16, "level": 0, "sustain": 0, "release": 6, "gain": 0.538, "filter": {"type": "bandpass", "freq": 4200, "q": 5}, "delay": 26},{"source": "noise", "attack": 1, "decay": 16, "level": 0, "sustain": 0, "release": 6, "gain": 0.538, "filter": {"type": "bandpass", "freq": 2900, "q": 5}, "delay": 52},{"source": "sine", "freq": 2650, "freqTo": 2550, "glide": "exp", "attack": 1, "decay": 60, "level": 0, "sustain": 0, "release": 20, "gain": 0.0733, "delay": 26}],
  "poker-sweep": [{"source": "noise", "attack": 40, "decay": 220, "level": 0, "sustain": 0, "release": 60, "gain": 0.162, "filter": {"type": "bandpass", "freq": 1800, "freqTo": 1200, "q": 0.7}}],
  "poker-push": [{"source": "noise", "attack": 1, "decay": 16, "level": 0, "sustain": 0, "release": 6, "gain": 0.511, "filter": {"type": "bandpass", "freq": 3300, "q": 5}},{"source": "noise", "attack": 1, "decay": 16, "level": 0, "sustain": 0, "release": 6, "gain": 0.511, "filter": {"type": "bandpass", "freq": 4200, "q": 5}, "delay": 22},{"source": "noise", "attack": 1, "decay": 16, "level": 0, "sustain": 0, "release": 6, "gain": 0.511, "filter": {"type": "bandpass", "freq": 2900, "q": 5}, "delay": 40},{"source": "noise", "attack": 1, "decay": 16, "level": 0, "sustain": 0, "release": 6, "gain": 0.511, "filter": {"type": "bandpass", "freq": 3800, "q": 5}, "delay": 64},{"source": "noise", "attack": 1, "decay": 16, "level": 0, "sustain": 0, "release": 6, "gain": 0.511, "filter": {"type": "bandpass", "freq": 3100, "q": 5}, "delay": 90},{"source": "noise", "attack": 1, "decay": 16, "level": 0, "sustain": 0, "release": 6, "gain": 0.511, "filter": {"type": "bandpass", "freq": 4400, "q": 5}, "delay": 118},{"source": "noise", "attack": 2, "decay": 90, "level": 0, "sustain": 0, "release": 30, "gain": 0.279, "filter": {"type": "lowpass", "freq": 700}}],
  "poker-fold": [{"source": "noise", "attack": 40, "decay": 90, "level": 0, "sustain": 0, "release": 20, "gain": 0.334, "filter": {"type": "lowpass", "freq": 300, "freqTo": 200, "q": 0.7}}],
  "poker-poof": [{"source": "sine", "freq": 900, "freqTo": 1800, "glide": "exp", "attack": 1, "decay": 50, "level": 0, "sustain": 0, "release": 20, "gain": 0.159},{"source": "noise", "attack": 1, "decay": 30, "level": 0, "sustain": 0, "release": 8, "gain": 0.0793, "filter": {"type": "highpass", "freq": 4000}}],
  "poker-check": [{"source": "sine", "freq": 140, "freqTo": 90, "glide": "exp", "attack": 1, "decay": 45, "level": 0, "sustain": 0, "release": 20, "gain": 0.452},{"source": "noise", "attack": 1, "decay": 25, "level": 0, "sustain": 0, "release": 10, "gain": 0.323, "filter": {"type": "lowpass", "freq": 900}},{"source": "sine", "freq": 140, "freqTo": 90, "glide": "exp", "attack": 1, "decay": 45, "level": 0, "sustain": 0, "release": 20, "gain": 0.388, "delay": 110},{"source": "noise", "attack": 1, "decay": 25, "level": 0, "sustain": 0, "release": 10, "gain": 0.258, "filter": {"type": "lowpass", "freq": 900}, "delay": 110}],
  "poker-allin": [{"source": "sine", "freq": 70, "freqTo": 42, "glide": "exp", "attack": 2, "decay": 600, "level": 0, "sustain": 0, "release": 80, "gain": 0.343},{"source": "sawtooth", "freq": 110, "freqTo": 220, "glide": "exp", "attack": 300, "decay": 500, "level": 0, "sustain": 0, "release": 80, "gain": 0.0685, "filter": {"type": "lowpass", "freq": 400, "freqTo": 2000}}],
  "poker-drumroll": [{"source": "noise", "attack": 1400, "decay": 300, "level": 0, "sustain": 0, "release": 60, "gain": 0.703, "filter": {"type": "bandpass", "freq": 180, "q": 1}},{"source": "noise", "attack": 1400, "decay": 300, "level": 0, "sustain": 0, "release": 60, "gain": 0.112, "filter": {"type": "highpass", "freq": 3000}}],
  "poker-win": [{"source": "triangle", "freq": 523, "attack": 3, "decay": 380, "level": 0, "sustain": 0, "release": 60, "gain": 0.227},{"source": "triangle", "freq": 659, "attack": 3, "decay": 380, "level": 0, "sustain": 0, "release": 60, "gain": 0.227, "delay": 70},{"source": "triangle", "freq": 784, "attack": 3, "decay": 380, "level": 0, "sustain": 0, "release": 60, "gain": 0.227, "delay": 140},{"source": "triangle", "freq": 1047, "attack": 3, "decay": 600, "level": 0, "sustain": 0, "release": 80, "gain": 0.252, "delay": 210},{"source": "sine", "freq": 2093, "attack": 3, "decay": 600, "level": 0, "sustain": 0, "release": 80, "gain": 0.063, "delay": 210}],
  "poker-bust": [{"source": "sawtooth", "freq": 196, "attack": 8, "decay": 200, "level": 0, "sustain": 0, "release": 40, "gain": 0.308, "filter": {"type": "lowpass", "freq": 1000}},{"source": "sawtooth", "freq": 185, "attack": 8, "decay": 200, "level": 0, "sustain": 0, "release": 40, "gain": 0.308, "delay": 250, "filter": {"type": "lowpass", "freq": 1000}},{"source": "sawtooth", "freq": 175, "attack": 8, "decay": 200, "level": 0, "sustain": 0, "release": 40, "gain": 0.308, "delay": 500, "filter": {"type": "lowpass", "freq": 1000}},{"source": "sawtooth", "freq": 165, "freqTo": 150, "glide": "exp", "attack": 8, "decay": 700, "level": 0, "sustain": 0, "release": 80, "gain": 0.347, "delay": 750, "filter": {"type": "lowpass", "freq": 1000}}],
  "poker-level": [{"source": "sine", "freq": 1568, "attack": 2, "decay": 700, "level": 0, "sustain": 0, "release": 80, "gain": 0.169},{"source": "sine", "freq": 3920, "attack": 2, "decay": 300, "level": 0, "sustain": 0, "release": 40, "gain": 0.0564},{"source": "sine", "freq": 1568, "attack": 2, "decay": 700, "level": 0, "sustain": 0, "release": 80, "gain": 0.169, "delay": 180},{"source": "sine", "freq": 3920, "attack": 2, "decay": 300, "level": 0, "sustain": 0, "release": 40, "gain": 0.0564, "delay": 180}],
  "poker-tick": [{"source": "sine", "freq": 1400, "freqTo": 1200, "glide": "exp", "attack": 1, "decay": 30, "level": 0, "sustain": 0, "release": 10, "gain": 0.201},{"source": "noise", "attack": 1, "decay": 10, "level": 0, "sustain": 0, "release": 4, "gain": 0.0838, "filter": {"type": "bandpass", "freq": 3000, "q": 3}}],
  "poker-auto": [{"source": "sine", "freq": 247, "freqTo": 196, "glide": "exp", "attack": 2, "decay": 200, "level": 0, "sustain": 0, "release": 30, "gain": 0.2}],
  "poker-puft": [{"source": "noise", "attack": 12, "decay": 110, "level": 0, "sustain": 0, "release": 40, "gain": 0.16, "filter": {"type": "lowpass", "freq": 300}}],
  "poker-nope": [{"source": "square", "freq": 140, "attack": 1, "decay": 70, "level": 0, "sustain": 0, "release": 20, "gain": 0.226, "filter": {"type": "lowpass", "freq": 800}},{"source": "square", "freq": 140, "attack": 1, "decay": 70, "level": 0, "sustain": 0, "release": 20, "gain": 0.226, "delay": 90, "filter": {"type": "lowpass", "freq": 800}}],
  "poker-detent": [{"source": "square", "freq": 2200, "attack": 1, "decay": 10, "level": 0, "sustain": 0, "release": 4, "gain": 0.215}],
  "poker-react": [{"source": "sine", "freq": 600, "freqTo": 1200, "glide": "exp", "attack": 2, "decay": 70, "level": 0, "sustain": 0, "release": 20, "gain": 0.323}],
  "poker-puck": [{"source": "noise", "attack": 10, "decay": 300, "level": 0, "sustain": 0, "release": 40, "gain": 0.173, "filter": {"type": "bandpass", "freq": 900, "q": 0.8}},{"source": "sine", "freq": 520, "attack": 1, "decay": 40, "level": 0, "sustain": 0, "release": 20, "gain": 0.416, "delay": 380},{"source": "noise", "attack": 1, "decay": 20, "level": 0, "sustain": 0, "release": 10, "gain": 0.416, "filter": {"type": "lowpass", "freq": 1500}, "delay": 380}],
} satisfies Partial<Record<Cue, Recipe>>
/* /cue:recipes */

export type Tier = 'hero' | 'event' | 'signal' | 'foley' | 'air'

export const STANDARD: Record<string, Tier | 'exempt'> = {
  'poker-puft': 'exempt',
  leader: 'hero', award: 'hero', penalty: 'hero', fanfare: 'hero',
  'time-up': 'event', podium: 'event', 'phone-up': 'event',
  'sketch-over': 'event', 'sketch-right': 'event', 'sketch-all': 'event', 'sketch-timeup': 'event',
  'poker-win': 'event', 'poker-allin': 'event', 'poker-bust': 'event', 'poker-level': 'event', 'poker-drumroll': 'event',
  join: 'signal', open: 'signal', 'tick-last': 'signal',
  'phone-open': 'signal', 'phone-press': 'signal', 'phone-out': 'signal',
  'sketch-turn': 'signal', 'sketch-yours': 'signal', 'sketch-got': 'signal', 'sketch-close': 'signal', 'sketch-go': 'signal',
  'sketch-pass': 'signal', 'sketch-hint': 'signal', 'sketch-miss': 'signal',
  'poker-check': 'signal', 'poker-auto': 'signal', 'poker-puck': 'signal', 'poker-react': 'signal', 'poker-nope': 'signal',
  stamp: 'foley', type: 'foley', tick: 'foley', climb: 'foley', 'phone-refuse': 'foley',
  'sketch-tick': 'foley', 'poker-tick': 'foley', 'poker-chips': 'foley', 'poker-push': 'foley', 'poker-sweep': 'foley',
  'poker-tap': 'foley', 'poker-poof': 'foley', 'poker-detent': 'foley',
  'poker-deal': 'air', 'poker-fold': 'air', 'poker-flip': 'air',
}

export function getPath(
  recipes: Record<string, Recipe>,
  path: string,
): number | undefined {
  const [cue, index, field, part] = path.split('.')
  const layer = recipes[cue]?.[Number(index)]
  const v = part === undefined ? layer?.[field as keyof Layer] : field === 'fm' ? layer?.fm?.[part as FmField] : undefined
  return typeof v === 'number' ? v : undefined
}

export const NUMERIC = [
  'freq', 'freqTo', 'attack', 'decay', 'level', 'sustain', 'release', 'gain', 'delay', 'head',
  'drive', 'pan', 'room', 'hall',
] as const satisfies readonly (keyof Layer)[]

export const PRODUCED = ['drive', 'pan', 'room', 'hall'] as const satisfies readonly (typeof NUMERIC)[number][]
export const FM = ['ratio', 'index', 'decay'] as const

export type FmField = (typeof FM)[number]
export type NumericField = (typeof NUMERIC)[number]
export type Field = NumericField | `fm.${FmField}`

const FIELDS: ReadonlySet<string> = new Set([...NUMERIC, ...FM.map((f) => `fm.${f}`)])
const OPTIONAL: ReadonlySet<string> = new Set(PRODUCED)

export function recipeFor(cue: string): Recipe | undefined {
  return (RECIPES as Record<string, Recipe>)[cue]
}

export function setPath(
  recipes: Record<string, Recipe>,
  path: string,
  value: number,
): Record<string, Recipe> {
  const [cue, index, ...rest] = path.split('.')
  const field = rest.join('.')
  if (!FIELDS.has(field) || !recipes[cue]?.[Number(index)]) return recipes
  const out = structuredClone(recipes)
  const layer = out[cue][Number(index)]
  if (rest[0] === 'fm') layer.fm = { ratio: 1, index: 0, ...layer.fm, [rest[1]]: value }
  else if (OPTIONAL.has(field) && value === 0) delete layer[field as NumericField]
  else (layer as Record<string, unknown>)[field] = value
  return out
}

export function span(recipe: Recipe): number {
  const ends = recipe.map(
    (l) => (l.delay ?? 0) + (l.attack ?? 0) + (l.decay ?? 0) + (l.sustain ?? 0) + (l.release ?? 0),
  )
  return Math.max(1, ...ends)
}

export function clampField(field: Field, value: number, maxHead = Infinity): number {
  const range = RANGE[field.replace('fm.', '') as keyof typeof RANGE]
  if (range) return Math.min(range[1], Math.max(range[0], Number(value.toFixed(2))))
  if (field === 'level') return Math.min(1, Math.max(0, Number(value.toFixed(2))))
  if (field === 'gain') return Math.max(0, Number(value.toFixed(2)))
  if (field === 'head') return Math.min(Math.max(0, Math.round(value)), Math.max(0, Math.round(maxHead)))
  return Math.max(0, Math.round(value))
}

export function addLayer(recipe: Recipe, source: Source, durationMs = 0): Recipe {
  const layer: Layer =
    typeof source === 'object'
      ? { source, level: 1, sustain: Math.round(durationMs), release: 40 }
      : { source, freq: 440, attack: 2, decay: 160, level: 0, sustain: 0, release: 40, gain: 0.6 }
  return [...recipe, layer]
}

export function removeLayer(recipe: Recipe, i: number): Recipe {
  return recipe.filter((_, n) => n !== i)
}
