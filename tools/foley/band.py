"""The two players in the reveals: a plucked bass and an electric piano, from open sample sets in ~/audio-library/band."""
import functools
import re

import numpy as np

from bench import LIBRARY, SR, _read, band, drive, mix, n, room, shape

STEPS = {"c": 0, "db": 1, "d": 2, "eb": 3, "e": 4, "f": 5, "gb": 6, "g": 7, "ab": 8, "a": 9, "bb": 10, "b": 11}
# Files, and how many semitones above the note in its file name each set sounds.
PLAYERS = {
    "bass": ("karoryfer.swagbass/notes/*_{v}_rr{r}.wav", -11.9),
    "rhodes": ("jlearman.jRhodes3d/jRhodes3d-mono/A_*_{v}.flac", 0.04),
}


@functools.cache
def _files(who, v, r):
    glob, above = PLAYERS[who]
    named = [(re.search(r"(?:^|_)([A-Ga-g]b?)(\d)_", p.name), p) for p in sorted((LIBRARY / "band").glob(glob.format(v=v, r=r))) if "open" not in p.name]
    assert named, f"no {who} files for {v} {r}"
    return [(STEPS[m[1].lower()] + 12 * (int(m[2]) + 1) + above, p) for m, p in named]


def play(who, midi, length, v="f", r=1, bend=((0, 0),), off=0.06):
    """One note, peak at 1, let go over its last `off` seconds. `bend` is (second, semitones) points."""
    root, path = min(_files(who, v, r), key=lambda f: abs(f[0] - midi))
    x = _read(path)
    loud = np.abs(x).max(0)
    start = max(0, int(np.argmax(loud > 0.06 * loud.max())) - n(0.003))
    t = np.arange(n(length)) / SR
    at = start + np.cumsum(2 ** ((midi - root + np.interp(t, *zip(*bend))) / 12))
    out = np.stack([np.interp(at, np.arange(x.shape[1]), ch, right=0) for ch in x]).astype(np.float32)
    return shape(out / max(1e-6, np.abs(out).max()), (0, 1), (max(0, length - off), 1), (length, 0))


def keys(notes, length, v=3, roll=0.0):
    """An electric piano chord through its slow stereo tremolo, `roll` seconds between its notes."""
    x = mix(length, *((i * roll, 0.9 ** abs(i - len(notes) + 1), play("rhodes", m, length - i * roll, v, off=0.12)) for i, m in enumerate(notes)))
    sway = 0.22 * np.sin(2 * np.pi * 4.4 * np.arange(x.shape[1]) / SR)
    return drive(x * np.stack([1 + sway, 1 - sway]).astype(np.float32), 0.9)


def bwang(midi, length):
    """A low string pulled hard: it scoops up into the note, opens like a mouth, then wobbles as it dies.
    Below C2 a television plays its overtones only, and the ear hears the fifth."""
    t = np.linspace(0, length, 400)
    wobble = 0.35 * np.clip((t - 0.16) / 0.3, 0, 1) * np.sin(2 * np.pi * 5.2 * (t - 0.16))
    bend = tuple(zip(t, np.interp(t, (0, 0.1), (-2.2, 0)) + wobble))
    raw = drive(mix(length, (0, 1.0, play("bass", midi, length, "fff", 2, bend, 0.3)), (0, 0.45, play("bass", midi + 12, length, "fff", 1, bend, 0.3))), 6.0)
    raw = raw / np.abs(raw).max()
    mouth = shape(band(raw, 380, 3200), (0, 0.05), (0.025, 0.2), (0.12, 1), (0.4, 0.6), (0.8, 0.28), (length, 0.08))
    return mix(length, (0, 1.0, band(raw, 40, 380)), (0, 1.5, mouth))


def home(length):
    """Where every right answer lands: a C in the bass, pulled hard, under a full C chord."""
    return mix(length, (0, 1.0, bwang(36, length)), (0, 0.42, keys((48, 55, 60, 64), length, 4, 0.008)))


def sigh(voice):
    """A sad ending that stays home: `voice(note)` falls A flat, F, D over an F minor chord and lands on a low, soft C. (second, gain, sound) parts for `mix`."""
    fall = [(sec, 0.6, voice(m)) for sec, m in ((0, 68), (0.3, 65), (0.62, 62))]
    return [*fall, (0, 0.32, keys((53, 56, 60), 1.05, 2)), (1.02, 0.55, voice(60)), (1.02, 0.6, keys((48, 55, 60), 1.8, 2, 0.02)), (1.02, 0.7, play("bass", 36, 1.8, "p", 1, off=1.0))]


def tape(x, wet=0.1):
    """Their shared sound: one small room, a little warmth, the top rolled off."""
    return room(drive(band(x, 45, 7500), 1.3), 0.7, wet, 4200, 0.35)
