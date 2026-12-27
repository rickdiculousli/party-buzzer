"""In order: four wooden tiles. Each place is a step up toward home, and the finished row is home."""
import functools

from kits._common import FLIP, WOOD, bow, ring
from band import home, keys, play, sigh, tape
from bench import band, mix, note, recording, room, shape

PLACES = (65, 67, 69, 71)
ROW = (72, 76, 79, 84)


def tile_knock(pitch=0.0):
    return mix(0.35, (0, 0.8, recording(WOOD + "1_mp_1", 0.018, 0.3, -3 + pitch)), (0.004, 0.4, band(recording("Wooden Treasure Chest Close", 0.03, 0.3, 5 + pitch), 160, 3500)))


def tile_turn():
    brush = band(recording(FLIP, 0.545, 0.2, -3), 250, 3500)
    return ring(room(mix(0.5, (0, 0.18, shape(brush, (0, 0.2), (0.1, 1), (0.2, 0))), (0.03, 0.9, tile_knock())), 0.7, 0.1, 3500, 0.15))


def tile_place(i):
    """The bar, and a soft string on its note that keeps the row waiting until the next tile turns, 1.25 s later."""
    waits = ((0, 0), (0.25, 0.7), (0.8, 1), (1.2, 0.3), (1.35, 0))
    return ring(room(mix(1.35, (0, 0.85, note("marimba", PLACES[i], 1.2, 0.4)), (0, 0.55, note("marimba", PLACES[i] - 12, 1.2, 0.35)), (0, 0.25, tile_knock(2 * i)), (0, 0.2, bow("viola", PLACES[i] - 12, 1.35, *waits)), (0, 0.16, bow("cello", 55, 1.35, *waits))), 0.9, 0.14, 4000, 0.15), 0.2)


def tile_row():
    """Home as the row is finished, then its four bars run up for the encore."""
    bars = [(0.24 + 0.1 * i, 0.36 + 0.04 * i, mix(1.4, (0, 0.8, note("marimba", m, 1.3, 0.45)), (0, 0.6, note("marimba", m - 12, 1.3, 0.4)))) for i, m in enumerate(ROW)]
    return ring(room(mix(2.1, (0, 1, tape(shape(home(1.9), (0, 1), (0.9, 0.8), (1.9, 0)))), (0, 0.3, tile_knock()), *bars), 0.9, 0.1, 4200, 0.2), 0.35)


def tile_near():
    """Nobody had the whole row: home, quietly, and the bars stop one short of the top."""
    bars = [(0.24 + 0.1 * i, 0.5, note("marimba", m - 12, 1.0, 0.35)) for i, m in enumerate(ROW[:3])]
    return tape(mix(1.6, (0, 1, home(1.5)), *bars))


def tile_lost():
    """The last perfect row is gone: two tiles knocked over, low."""
    held = ((0, 0), (0.3, 1), (0.9, 0.8), (1.3, 0))
    return ring(room(mix(1.35, (0, 0.8, tile_knock(-5)), (0.13, 0.9, tile_knock(-9)), (0.13, 0.5, note("marimba", 53, 0.5, 0.15)), (0.1, 0.3, bow("cello", 41, 1.2, *held)), (0.1, 0.2, bow("cello", 48, 1.2, *held))), 0.8, 0.12, 2800, 0.15), 0.25)


def tile_none():
    """Nobody had any of it: home as the row is finished, left to sit, then the bars fall and settle on it."""
    bar = lambda m: mix(1.4, (0, 0.8, note("marimba", m, 1.3, 0.4)), (0, 0.3, tile_knock(-6)))
    return tape(mix(4.0, (0, 1, play("bass", 36, 1.2, "f", 3, off=0.4)), (0, 0.8, keys((48, 55, 60, 64), 1.3, 3, 0.008)), (1.14, 0.62, mix(2.86, *sigh(bar)))))


SOUNDS = {
    "order-turn": tile_turn,
    **{f"order-place-{i + 1}": functools.partial(tile_place, i) for i in range(4)},
    "order-row": tile_row,
    "order-near": tile_near,
    "order-lost": tile_lost,
    "order-none": tile_none,
}
