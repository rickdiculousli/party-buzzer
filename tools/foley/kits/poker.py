"""Poker: the winner rakes in the last chips, a small bar piano lands under the name, and one chip is set on top."""
from kits._common import ring
from bench import band, mix, note, recording, room


def table_won():
    """The chips slide home for 0.6 s; the chord lands then."""
    rake = [(at, g, band(recording(f"chips-{take}", 0, None, down), 180, 5500), pan) for at, g, take, down, pan in ((0, 0.45, "handle-1", -3, -0.4), (0.12, 0.5, "collide-1", -4, 0.35), (0.26, 0.6, "handle-4", -4, -0.15), (0.38, 0.7, "collide-3", -5, 0.2), (0.54, 0.9, "stack-3", -4, 0))]
    piano = [(0.6 + 0.018 * i, g, note("piano", m, 2.4, 0.9)) for i, (m, g) in enumerate(((36, 0.7), (48, 0.6), (55, 0.5), (64, 0.5), (69, 0.45), (74, 0.45), (79, 0.4)))]
    answer = [(0.98 + 0.16 * i, 0.42, note("piano", m, 2.0, 0.7)) for i, m in enumerate((76, 79, 84))]
    bass = [(0.6, 0.6, note("pizz", 48, 1.4, 0.5)), (1.3, 0.45, note("pizz", 48, 1.2, 0.5))]
    last = band(recording("chip-lay-1", 0, None, -2), 200, 5000)
    return ring(room(mix(3.2, *rake, *piano, *answer, *bass, (1.62, 0.5, last, 0.1)), 1.2, 0.15, 3600, 0.3), 0.6)


SOUNDS = {
    "poker-final": table_won,
}
