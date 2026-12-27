"""Phantom Ink: two old television sets that type."""
import numpy as np

from kits._common import TOGGLE, WALL, ring
from bench import SR, band, mix, n, note, recording, room, shape

HUM = "CU_Ballast, Hum"


def ink_key():
    key = band(recording("Button, Rectangular, Press", 4.92, 0.12, -2), 200, 5000)
    return ring(room(mix(0.35, (0, 0.9, key), (0.004, 0.4, note("marimba", 72, 0.3, 0.05))), 0.5, 0.08, 3000, 0.1))


def hum(length, *speed):
    """The recorded mains hum of a lamp's ballast, played through (second, speed) points like a tape; at speed 1 it sits on C."""
    sec, rate = zip(*speed)
    x = recording(HUM, 1.0, 4.0)
    at = np.cumsum(np.interp(np.arange(n(length)) / SR, sec, rate)) * 0.545
    return band(np.stack([np.interp(at, np.arange(x.shape[1]), ch) for ch in x]).astype(np.float32), 90, 330)


def ink_warm():
    relay = band(recording(TOGGLE, 5.545, 0.16, -3), 160, 4500)
    glow = shape(hum(1.1, (0, 0.5), (0.35, 1)), (0, 0), (0.35, 1), (1.1, 0))
    return ring(room(mix(1.2, (0, 0.8, relay), (0.03, 0.35, glow), (0.12, 0.35, note("marimba", 72, 0.9, 0.2)), (0.24, 0.45, note("marimba", 79, 0.9, 0.25))), 0.8, 0.12, 3200, 0.2))


def ink_stop():
    return ring(room(mix(0.5, (0, 0.9, band(recording(WALL, 1.4, 0.2, -4), 120, 5000)), (0.004, 0.7, band(recording(TOGGLE, 9.565, 0.2, -5), 120, 4000)), (0.004, 0.4, note("marimba", 60, 0.45, 0.1))), 0.6, 0.1, 3000, 0.15))


def ink_channel():
    dial = [band(recording(TOGGLE, s, 0.12, k), 160, 4500) for s, k in ((5.545, 1), (9.565, 3))]
    return ring(room(mix(0.7, (0, 0.6, dial[0]), (0.11, 0.8, dial[1]), (0.115, 0.5, note("marimba", 72, 0.5, 0.2)), (0.115, 0.4, note("marimba", 67, 0.5, 0.2))), 0.6, 0.1, 3500, 0.15))


def ink_brownout():
    sag = shape(hum(0.8, (0, 1.4), (0.12, 1.3), (0.6, 0.35)), (0, 0), (0.005, 1), (0.25, 1), (0.8, 0))
    return ring(room(mix(0.9, (0, 0.5, band(recording(TOGGLE, 13.645, 0.2, -5), 120, 4500)), (0.01, 0.8, sag), (0.01, 0.5, note("marimba", 52, 0.7, 0.2)), (0.15, 0.5, note("marimba", 47, 0.7, 0.25))), 0.7, 0.1, 2500, 0.2))


def ink_win():
    keys = {60: ("Rode_Man3Open_25", 0), 64: ("Rode_Man3Open_28", 1), 67: ("Rode_Man3Open_31", 1), 72: ("Rode_Man3Open_37", 0), 76: ("Rode_Man3Open_40", 1)}
    organ = mix(2.6, *((0.11 * i, 0.4, shape(recording(name, 0.05, 2.5 - 0.11 * i, up), (0, 0), (0.015, 1), (1.3 - 0.11 * i, 1), (2.4 - 0.11 * i, 0))) for i, (name, up) in enumerate(keys.values())))
    struck = mix(2.6, *((0.11 * i, 0.6, note("marimba", m, 1.4, 0.4)) for i, m in enumerate(keys)))
    relay = band(recording(WALL, 1.4, 0.2, -5), 100, 5000)
    glow = shape(hum(2.4, (0, 0.5), (0.35, 1)), (0, 0), (0.35, 1), (1.4, 1), (2.4, 0))
    word = 0.33
    return ring(room(mix(2.9, (0, 0.5, relay), (word, 0.45, band(organ, 120, 3500)), (word, 0.8, struck), (0, 0.22, glow)), 1.2, 0.16, 3500, 0.4), 0.3)


SOUNDS = {
    "ink-warm": ink_warm,
    "ink-key": ink_key,
    "ink-stop": ink_stop,
    "ink-channel": ink_channel,
    "ink-brownout": ink_brownout,
    "ink-win": ink_win,
}
