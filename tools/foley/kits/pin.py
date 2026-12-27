"""Pin it: an atlas on a dartboard. The guesses land as one dart; the truth is a brass one that rings."""
import functools

from kits._common import ring
from bench import band, mix, note, recording, room, shape


def dart():
    """The recording's first throw. CC BY 4.0: credit doline.h wherever this ships."""
    return shape(recording("766373 doline.h", 1.013, 0.3), (0, 1), (0.2, 1), (0.3, 0))


def brass_dart():
    head = mix(1.4, (0, 0.4, note("glock", 84, 1.3, 0.3)), (0, 0.6, note("harp", 72, 1.3, 0.5)), (0, 0.7, note("felt", 48, 1.3, 0.35)))
    return ring(mix(1.4, (0, 1, dart()), (0.05, 0.45, room(head, 0.7, 0.1, 4200, 0.3))), 0.2)


def catch(i):
    m = (79, 76, 72)[i]
    return ring(room(mix(0.8, (0, 0.35, band(note("glock", m, 0.7, 0.14), 200, 3500)), (0, 0.8, note("felt", m, 0.7, 0.25))), 0.8, 0.12, 4200, 0.2))


SOUNDS = {
    "pin-drop": dart,
    "pin-truth": brass_dart,
    **{f"pin-catch-{i + 1}": functools.partial(catch, i) for i in range(3)},
}
