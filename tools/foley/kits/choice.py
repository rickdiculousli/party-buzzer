"""Multiple choice: a rack of stage lamps and its breaker panel, with a bass and an electric piano."""
import functools

from kits._common import TOGGLE, WALL
from band import home, keys, play, sigh, tape
from bench import band, mix, recording, shape


def lamp_out(k):
    """Counted back from the last lamp to go, so every rack ends on the countdown's own A, F, G and none sounds home early."""
    pitch, take = ((43, 13.645), (41, 9.565), (45, 5.545), (47, 9.565), (50, 5.545))[k]
    clunk = band(recording(TOGGLE, take, 0.14, -5), 140, 4500)
    return tape(mix(0.42, (0, 0.6, clunk), (0.004, 0.8, play("bass", pitch, 0.27, "f", 1 + k % 4, off=0.12))))


def lamp_lit():
    """Home: the breaker, a C in the bass and a full C chord, ringing until the names light 1.14 s in."""
    throw = band(recording(WALL, 1.4, 0.2, -7), 90, 4500)
    return tape(mix(1.7, (0, 0.4, throw), (0.006, 1, home(1.35))))


def lamp_won():
    """The encore, as the names light: E, G, A, C in low octaves over home, F and home, fading under the beans."""
    beat = 0.21
    tune = [(beat * i, g, keys((m - 12, m), sec, v)) for i, m, sec, g, v in ((0, 64, 0.24, 0.75, 4), (1, 67, 0.22, 0.65, 3), (2, 69, 0.42, 0.8, 4), (4, 72, 2.4, 1.0, 4))]
    chords = [(0, 0.6, keys((48, 55, 60), 0.4, 4)), (2 * beat, 0.55, keys((48, 53, 57), 0.4)), (4 * beat, 0.85, keys((48, 55, 64, 67), 2.4, 4, 0.012))]
    low = [(beat * i, g, play("bass", m, sec, "f", r, off=off)) for i, m, sec, g, r, off in ((0, 36, 0.38, 0.8, 3, 0.06), (2, 41, 0.2, 0.65, 1, 0.06), (3, 43, 0.2, 0.65, 2, 0.06), (4, 36, 2.0, 0.9, 4, 1.0))]
    return tape(shape(mix(3.2, *tune, *chords, *low), (0, 1), (1.3, 0.95), (2.3, 0.35), (3.2, 0)))


def lamp_none():
    """Nobody was right: the encore's low octaves fall and settle on home."""
    return tape(mix(2.9, *sigh(lambda m: keys((m - 12, m), 1.6 if m == 60 else 0.36, 3))))


SOUNDS = {
    **{f"choice-out-{i + 1}": functools.partial(lamp_out, i) for i in range(5)},
    "choice-lit": lamp_lit,
    "choice-won": lamp_won,
    "choice-none": lamp_none,
}
