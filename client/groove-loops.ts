export type Size = 'quiet' | 'bass' | 'drums' | 'full'
export type Loop = { name: string; sound: string; sizes: Size[]; bars: number; pan: number | null | 'stereo'; send: { kind: 'room' | 'hall'; amount: number } | null }

export const loopFile = (name: string) => `/sounds/lobby/groove.${name}.flac`

export const LOOPS: Loop[] = [
  {
    "name": "chords",
    "sound": "chords",
    "sizes": [
      "quiet",
      "bass",
      "drums",
      "full"
    ],
    "bars": 8,
    "pan": "stereo",
    "send": {
      "kind": "room",
      "amount": 0.2
    }
  },
  {
    "name": "chords_full",
    "sound": "chords",
    "sizes": [
      "full"
    ],
    "bars": 16,
    "pan": "stereo",
    "send": {
      "kind": "room",
      "amount": 0.2
    }
  },
  {
    "name": "ting",
    "sound": "ting",
    "sizes": [
      "quiet",
      "bass",
      "drums",
      "full"
    ],
    "bars": 8,
    "pan": "stereo",
    "send": {
      "kind": "hall",
      "amount": 0.25
    }
  },
  {
    "name": "melody_quiet_bass",
    "sound": "melody",
    "sizes": [
      "quiet",
      "bass"
    ],
    "bars": 16,
    "pan": "stereo",
    "send": {
      "kind": "room",
      "amount": 0.25
    }
  },
  {
    "name": "melody_drums",
    "sound": "melody",
    "sizes": [
      "drums"
    ],
    "bars": 16,
    "pan": "stereo",
    "send": {
      "kind": "room",
      "amount": 0.25
    }
  },
  {
    "name": "melody_full",
    "sound": "melody",
    "sizes": [
      "full"
    ],
    "bars": 16,
    "pan": "stereo",
    "send": {
      "kind": "room",
      "amount": 0.25
    }
  },
  {
    "name": "bass",
    "sound": "bass",
    "sizes": [
      "bass",
      "drums",
      "full"
    ],
    "bars": 16,
    "pan": "stereo",
    "send": null
  },
  {
    "name": "beat_head",
    "sound": "beat head",
    "sizes": [
      "drums",
      "full"
    ],
    "bars": 1,
    "pan": null,
    "send": null
  },
  {
    "name": "beat_head_full",
    "sound": "beat head",
    "sizes": [
      "full"
    ],
    "bars": 16,
    "pan": null,
    "send": null
  },
  {
    "name": "shaker_beat",
    "sound": "shaker",
    "sizes": [
      "drums",
      "full"
    ],
    "bars": 1,
    "pan": "stereo",
    "send": {
      "kind": "room",
      "amount": 0.1
    }
  },
  {
    "name": "shaker",
    "sound": "shaker",
    "sizes": [
      "drums",
      "full"
    ],
    "bars": 16,
    "pan": 0.55,
    "send": {
      "kind": "room",
      "amount": 0.1
    }
  },
  {
    "name": "shaker_full",
    "sound": "shaker",
    "sizes": [
      "full"
    ],
    "bars": 16,
    "pan": 0.55,
    "send": {
      "kind": "room",
      "amount": 0.1
    }
  },
  {
    "name": "click",
    "sound": "click",
    "sizes": [
      "full"
    ],
    "bars": 1,
    "pan": 0.35,
    "send": {
      "kind": "room",
      "amount": 0.2
    }
  }
]
