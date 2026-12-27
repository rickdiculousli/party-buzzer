"""Duel: two spotlights thrown on two people with one switch, and one low hit between them."""
from kits._common import TOGGLE, WALL, bow, ring
from bench import band, mix, note, recording, room


def drum(length):
    """A timpani, kept under the piano that gives the hit its pitch."""
    return recording("Timpani3_Hit_v3_rr1", 0.0, length, -1.3)


def spotlights():
    throw = lambda side: mix(0.5, (0, 1, band(recording(WALL, 1.4, 0.2, -6 + side), 90, 5000)), (0.01, 0.8, band(recording(TOGGLE, 13.645, 0.2, -9 + side), 80, 3000)))
    return ring(room(mix(0.8, (0, 0.8, throw(0), -0.5), (0.022, 0.8, throw(2), 0.5)), 1.4, 0.2, 3000, 0.4), 0.2)


def versus():
    """The hit, and a low string that holds the stand-off after it."""
    held = ((0, 0), (0.4, 1), (1.6, 0.8), (3.0, 0))
    return ring(room(mix(3.0, (0, 0.6, drum(1.7)), (0, 0.8, note("piano", 36, 2.6, 0.9)), (0, 0.7, note("piano", 48, 2.6, 0.7)), (0, 0.5, note("piano", 55, 2.4, 0.7)), (0, 0.35, note("harp", 60, 1.6, 0.5)), (0, 0.4, bow("cello", 36, 3.0, *held), -0.3), (0, 0.35, bow("cello", 43, 3.0, *held), 0.3)), 1.5, 0.18, 3000, 0.4), 0.5)


SOUNDS = {
    "duel-lights": spotlights,
    "duel-versus": versus,
}
