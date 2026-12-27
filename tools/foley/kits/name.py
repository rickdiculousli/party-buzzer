"""Not said yet: a wall of tiles. Every player has a note of their own, so the race is heard."""
import functools

import numpy as np

from kits._common import FLIP, ring
from band import home, tape
from bench import band, mix, note, recording, room, shape

VOICES = (72, 79, 84, 76, 81, 74)


def claim(i):
    clack = band(recording("wood_click_mp.wav", 0, 0.12, -4), 250, 3200)
    return ring(room(mix(0.55, (0, 0.55, clack), (0.004, 0.8, band(note("xylo", VOICES[i], 0.5, 0.12), 200, 3500))), 0.6, 0.1, 4500, 0.15))


def missed():
    """The tiles nobody said turn over down the wall as one riffle, 0.75 s: a step to the winner, with no note of its own."""
    rng = np.random.default_rng(4)
    parts, at = [], 0.0
    clicks = [band(recording(f"wood_click{s}.wav", 0, 0.1), 220, 3500) for s in ("2_mp", "3", "_mp")]
    while at < 0.72:
        k = at / 0.75
        parts.append((at, (0.75 - 0.45 * k) * rng.uniform(0.7, 1), clicks[len(parts) % 3], rng.uniform(-0.3, 0.3)))
        at += rng.uniform(0.042, 0.062)
    paper = shape(band(recording(FLIP, 0.545, 0.7, -5), 200, 2500), (0, 0.6), (0.3, 1), (0.7, 0))
    return room(mix(1.0, *parts, (0, 0.25, paper)), 0.9, 0.13, 3000, 0.1)


def wall_won():
    """Whoever named the most lights up: home, and three notes on the wall's own bars climb to it."""
    climb = [(at, g, mix(1.5, (0, 0.5, band(note("xylo", m, 0.6, 0.15), 200, 3500)), (0, 0.8, note("marimba", m - 12, 1.4, 0.5)))) for at, m, g in ((0.26, 79, 0.4), (0.4, 81, 0.45), (0.54, 84, 0.6))]
    return ring(tape(mix(2.1, (0, 1, shape(home(1.9), (0, 1), (0.9, 0.8), (1.9, 0))), *climb))[:, : int(2.15 * 48000)], 0.04)


def wall_full():
    """Every name was said: home, and the players' notes run up the wall for the encore."""
    run = [(0.24 + 0.075 * i, 0.45, mix(1.6, (0, 0.5, band(note("xylo", m, 0.6, 0.15), 200, 3500)), (0, 0.8, note("marimba", m - 12, 1.5, 0.5))), (i / 5 - 0.5) * 0.7) for i, m in enumerate(sorted(VOICES))]
    return tape(mix(2.4, (0, 1, shape(home(2.0), (0, 1), (1.0, 0.8), (2.0, 0))), *run))


SOUNDS = {
    **{f"name-claim-{i + 1}": functools.partial(claim, i) for i in range(6)},
    "name-missed": missed,
    "name-won": wall_won,
    "name-full": wall_full,
}
