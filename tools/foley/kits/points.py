"""Points: beans poured into a sack, once for each player who scored."""
import functools

import numpy as np

from kits._common import ring
from bench import SR, band, mix, n, recording, room, shape


def struck(name, semis, sec):
    """The recording from its loudest strike on, slowed like tape."""
    x = recording(name, 0, None, semis)
    level = np.abs(x).max(0)
    at = max(0, int(np.argmax(level > 0.5 * level.max())) - n(0.002))
    x = x[:, at : at + n(sec)]
    x = np.pad(x, ((0, 0), (0, max(0, n(sec) - x.shape[1]))))
    return shape(x, (0, 0), (0.002, 1), (sec * 0.4, 0.7), (sec, 0))


BEANS = {"light": (-9, 290, 0.4, 0.006, 0.02), "": (-17, 190, 0.7, 0.009, 0.03), "heavy": (-24, 115, 1.1, 0.016, 0.045)}


def pour(weight, take):
    semis, hz, thump, decay, sec = BEANS[weight]
    chance = np.random.default_rng(100 + take)
    parts = []
    t = np.arange(n(0.09)) / SR
    for k in range(46):
        at = 0.6 * (1 - (1 - (k + chance.uniform(0.1, 0.8)) / 46) ** 0.5)
        size = chance.uniform(0.35, 1) * (1 - 0.4 * at / 0.6)
        pitch = hz * 2 ** chance.uniform(-0.45, 0.45)
        thud = np.sin(2 * np.pi * pitch * (t + 0.004 * np.exp(-t / 0.006))) * np.exp(-t / decay) * np.minimum(1, t / 0.0015)
        knock = struck(f"maraca{chance.integers(4) + 1}.wav", semis + chance.uniform(-3, 3), sec)
        for _ in range(3):
            knock = band(knock, 150, 8000)
        parts.append((at, size, mix(0.09, (0, 1, knock / np.abs(knock).max()), (0, thump, np.stack([thud, thud]))), chance.uniform(-0.3, 0.3)))
    return ring(room(mix(0.75, *parts), 0.4, 0.08, 1500, 0.05), 0.1)


SOUNDS = {
    **{f"points-pour-{weight + '-' if weight else ''}{i + 1}": functools.partial(pour, weight, i) for weight in BEANS for i in range(3)},
}
