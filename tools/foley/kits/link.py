"""Missing link: cards that each add a note to a chord that won't sit still, G9. The link is the C chord."""
import functools

from kits._common import FLIP, ring
from band import home, sigh, tape
from bench import band, mix, note, recording, room

CARDS = (67, 71, 74, 77, 81)


def card_turn(i):
    paper = band(recording(FLIP, (0.545, 0.825)[i % 2], 0.24, 2), 350, 7000)
    before = [(0.028 * k, 0.16, note("harp", m, 1.1, 0.35)) for k, m in enumerate(CARDS[:i])]
    return ring(room(mix(1.4, (0, 0.45, paper), *((0.05 + s, g, x) for s, g, x in before), (0.05 + 0.028 * i, 0.8, note("harp", CARDS[i], 1.2, 0.5))), 1.1, 0.15, 4000, 0.3), 0.25)


def link_none():
    """Nobody got it: the hand closes, and the harp falls and settles on home."""
    paper = band(recording(FLIP, 0.825, 0.3, -5), 200, 3000)
    return tape(mix(2.9, (0, 0.2, paper), *sigh(lambda m: note("harp", m, 1.6, 0.6))))


def link_lands(got=True):
    """The latch, and home, the chord the cards were asking for."""
    latch = band(recording("Jewerly Box, Unlatch, Latch", 8.54, 0.25, -4), 160, 5500)
    climb = [(0.56 + 0.11 * i, 0.4, note("harp", m, 1.6, 0.7), (i / 5 - 0.5) * 0.7) for i, m in enumerate((60, 64, 67, 72, 76, 79))] if got else []
    held = home(2.0 if got else 1.3)
    return tape(mix(2.3 if got else 1.4, (0, 0.6, latch), (0.01, 1, held), *climb))


def answer_home():
    """A question nobody got, or a wall with a few answers left: the answer shows on its own."""
    return tape(home(1.7))


SOUNDS = {
    **{f"link-card-{i + 1}": functools.partial(card_turn, i) for i in range(2, 5)},
    "link-lands": link_lands,
    "link-bare": functools.partial(link_lands, False),
    "link-none": link_none,
    "answer-home": answer_home,
}
