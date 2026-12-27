"""The scores screen: one phrase for harp, mallets, soft strings and low bells."""
import functools

from kits._common import bow, ring, roll
from bench import band, mix, n, note, recording, room, shape

STEPS = (
    (77, (50, 57, 60, 65)),
    (76, (53, 57, 60, 64)),
    (72, (45, 55, 60, 64)),
    (71, (52, 55, 59, 62)),
    (67, (48, 55, 60, 64)),
    (65, (50, 57, 60, 65)),
    (64, (45, 52, 57, 60)),
    (62, (43, 50, 55, 59)),
    (60, (48, 52, 55, 60)),
    (59, (52, 55, 59, 64)),
    (57, (53, 57, 60, 65)),
    (55, (48, 52, 55, 60)),
)


def scores_open():
    swell = ((0, 0), (0.25, 1), (0.6, 0.8), (1.1, 0))
    return ring(room(mix(1.1, *roll((48, 55, 60, 64, 67), 0.06, 1.1, 0.35), (0, 0.5, note("felt", 48, 1.1, 0.35)), *((0, 0.3, bow(who, m, 1.1, *swell)) for who, m in (("cello", 48), ("cello", 55), ("viola", 64)))), 1.6, 0.16, 3200, 0.4), 0.3)


def scores_step(k):
    top, chord = STEPS[k]
    held = 1.8 if k == 0 else 0.95
    swell = ((0, 0), (0.06, 1), (held * 0.6, 1 if k == 0 else 0.7), (held, 0))
    under = 0.5 if k == 0 else 0.28
    return ring(room(mix(held, (0, 0.9, note("marimba", top, held, 0.35)), (0, 0.25, band(note("glock", top + 12, held, 0.3), 200, 5000)), (0, 0.5, note("harp", top, held, 0.5)), *roll(chord, 0.022, held, 0.4, 0.4), *((0, under, bow(who, m, held, *swell)) for who, m in (("cello", chord[0]), ("viola", chord[2]), ("viola", chord[3])))), 1.4, 0.14, 3400, 0.35), 0.25)


def scores_rise():
    """1.6 s: the harp runs up with the rows for 1.05 s and the strings lean on the dominant until the name lands."""
    run = [m + 12 * o for o in range(3) for m in (55, 57, 60, 62, 65)] + [91]
    at = lambda i: 1.05 * (i / (len(run) - 1)) ** 0.85
    harp = [(at(i), 0.62 + 0.05 * i / len(run), note("harp", m, 1.6 - at(i), 0.4), (i / len(run) - 0.5) * 0.8) for i, m in enumerate(run)]
    lean = ((0, 0), (0.12, 0.6), (1.5, 1), (1.6, 0.6))
    bells = band(recording("BellTree_Stroke1_v1", 0, 0.8), 300, 6000)
    return room(mix(1.6, *harp, *((0, 0.55, bow(who, m, 1.6, *lean)) for who, m in (("cello", 43), ("cello", 55), ("viola", 60), ("tremolo", 65), ("tremolo", 74))), (0.95, 0.12, shape(bells[:, : n(0.65)], (0, 0), (0.5, 1), (0.65, 0.6)))), 1.6, 0.16, 3600, 0.4)


def scores_lift():
    """0.7 s: the same lean in one short harp run, for when no row changes place."""
    run = (55, 60, 62, 65, 67, 72, 74, 77, 79)
    lean = ((0, 0), (0.15, 0.6), (0.6, 1), (0.7, 0.5))
    return room(mix(0.7, *((0.6 * i / len(run), 0.4, note("harp", m, 0.7 - 0.6 * i / len(run), 0.35), (i / len(run) - 0.5) * 0.7) for i, m in enumerate(run)), *((0, 0.34, bow(who, m, 0.7, *lean)) for who, m in (("cello", 43), ("viola", 60), ("tremolo", 65), ("tremolo", 74)))), 1.6, 0.16, 3600, 0.4)


def scores_leader():
    """Home, wide and warm: nothing cracks, the strings open under rolled harp and bells and ring until the rows have left."""
    bloom = ((0, 0.25), (0.22, 1), (0.9, 0.8), (2.5, 0))
    strings = [(0, 0.42, bow(who, m, 2.5, *bloom), pan) for who, m, pan in (("cello", 36, 0), ("cello", 48, 0), ("cello", 55, -0.15), ("viola", 64, 0.2), ("viola", 67, -0.2), ("violin", 72, 0.25), ("violin", 76, -0.25))]
    bells = [(0.04 + 0.09 * i, 0.34, band(note("glock", m, 2.2, 0.8), 200, 6000), pan) for i, (m, pan) in enumerate(((79, -0.3), (84, 0.3), (88, 0)))]
    return ring(room(mix(2.5, *strings, *bells, *roll((48, 55, 60, 64, 67, 72, 76, 79, 84), 0.026, 2.4, 0.9, 0.5), (0, 0.7, note("felt", 36, 2.4, 0.9)), (0, 0.6, note("piano", 48, 2.4, 0.8)), (0, 0.6, note("marimba", 72, 1.2, 0.5))), 2.2, 0.2, 3600, 0.5), 0.5)


def scores_tie():
    """The same landing left open: no third, and two equal bells that answer each other from either side."""
    bloom = ((0, 0.25), (0.22, 1), (0.9, 0.8), (2.5, 0))
    strings = [(0, 0.42, bow(who, m, 2.5, *bloom), pan) for who, m, pan in (("cello", 36, 0), ("cello", 55, 0), ("viola", 62, 0.2), ("viola", 67, -0.2), ("violin", 74, 0))]
    bells = [(0.02 + 0.24 * i, 0.4 * 0.8 ** i, band(note("glock", (79, 86)[i % 2], 1.6, 0.6), 200, 6000), (-0.6, 0.6)[i % 2]) for i in range(4)]
    return ring(room(mix(2.5, *strings, *bells, *roll((48, 55, 62, 67, 74, 79), 0.03, 2.4, 0.9, 0.5), (0, 0.7, note("felt", 36, 2.4, 0.9)), (0, 0.5, note("marimba", 67, 1.2, 0.5))), 2.2, 0.2, 3600, 0.5), 0.5)


def scores_settle():
    """Home, small: the lead has not changed."""
    bloom = ((0, 0.2), (0.25, 1), (0.8, 0.7), (1.9, 0))
    return ring(room(mix(1.9, *roll((48, 55, 60, 64, 72), 0.04, 1.8, 0.7, 0.5), (0, 0.6, note("felt", 48, 1.8, 0.7)), (0, 0.45, note("marimba", 72, 1.2, 0.4)), *((0, 0.3, bow(who, m, 1.9, *bloom)) for who, m in (("cello", 48), ("viola", 64), ("viola", 67)))), 1.8, 0.18, 3200, 0.4), 0.4)


SOUNDS = {
    "scores-open": scores_open,
    **{f"scores-step-{k + 1}": functools.partial(scores_step, k) for k in range(len(STEPS))},
    "scores-rise": scores_rise,
    "scores-lift": scores_lift,
    "scores-leader": scores_leader,
    "scores-tie": scores_tie,
    "scores-settle": scores_settle,
}
