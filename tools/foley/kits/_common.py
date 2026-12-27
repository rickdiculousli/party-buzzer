"""Shared helpers and recording aliases for per-kit Python foley generators."""
import sys
from pathlib import Path

import numpy as np

FOLEY_DIR = str(Path(__file__).resolve().parent.parent)
if FOLEY_DIR not in sys.path:
    sys.path.insert(0, FOLEY_DIR)

from bench import SR, band, note, shape

TOGGLE = "Breville Electric Juicer, Toggle Switch"
WALL = "Light Switch, Wall_"
STAB = "Pencil, Stab In, Out of Paper"
FLIP = "Newspaper, Page Flip"
WOOD = "log_drum/slitdrum"


def ring(x, sec=0.06):
    """Fades the last `sec` seconds, for a sample that is cut while it still rings."""
    length = x.shape[1] / SR
    return shape(x, (0, 1), (length - sec, 1), (length, 0))


def bow(instrument, midi, length, *points):
    """A held string note with its own volume curve, its highs kept soft."""
    return shape(band(note(instrument, midi, length), 60, 3200), *points)


def roll(notes, gap, length, damp, gain=0.5):
    return [(i * gap, gain, note("harp", m, length - i * gap, damp), (i / max(1, len(notes) - 1) - 0.5) * 0.5) for i, m in enumerate(notes)]


def narrow(make, width=0.5):
    """Recordings made wide lose their low end on one speaker, so every sound keeps half its width."""
    x = make()
    middle, side = (x[0] + x[1]) / 2, (x[0] - x[1]) / 2 * width
    return np.stack([middle + side, middle - side])
