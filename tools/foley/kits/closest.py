"""Closest: a measuring wire. A guess is a pluck at its place on the wire; the truth is wound up to the mark."""
from kits._common import bow, ring
from band import home, keys, play, sigh, tape
from bench import band, mix, note, recording, room, shape


def wire_pluck():
    """On G, so the climb of guesses asks for home and the truth gives it."""
    nick = band(recording("claves_pp1", 0.0, 0.05), 900, 6000)
    return ring(room(mix(0.9, (0, 0.8, note("pizz", 55, 0.8, 0.16)), (0.002, 0.55, note("harp", 67, 0.85, 0.24)), (0, 0.08, nick)), 0.9, 0.12, 4500, 0.2), 0.2)


def wire_truth():
    """Wound up for 0.6 s; the mark is home."""
    clicks, at, gap = [], 0.0, 0.028
    tooth = lambda k, up: band(recording("Music Box, Single Wind", (0.025, 0.12, 0.21)[k % 3], 0.03, up), 350, 6500)
    while at < 0.55:
        clicks.append((at, 0.75 + 0.6 * at, tooth(len(clicks), 7 * at / 0.55)))
        at, gap = at + gap, gap * 1.13
    stop = mix(0.5, (0, 0.5, band(recording("wood_click_f.wav", 0, 0.15), 200, 5000)), (0, 0.25, band(recording("agogoBell_mf1", 0.012, 0.5), 300, 5000)))
    lands = shape(mix(2.0, (0, 0.4, stop), (0, 1, home(1.5))), (0, 1), (0.9, 0.9), (2.0, 0))
    strain = ((0, 0), (0.12, 0.6), (0.55, 1), (0.62, 0))
    pull = [(0, g, bow(who, m, 0.62, *strain)) for who, m, g in (("tremolo", 67, 0.45), ("tremolo", 74, 0.35), ("cello", 43, 0.4))]
    return ring(mix(2.8, *clicks, *pull, (0.6, 0.9, tape(lands))), 0.4)


def wire_won():
    """The encore: three notes climb over home, the last just ahead of the beans."""
    climb = [(at, g, keys((m - 12, m), sec, 4)) for at, m, sec, g in ((0, 67, 0.15, 0.6), (0.14, 69, 0.15, 0.7), (0.28, 72, 1.5, 0.9))]
    return tape(shape(mix(1.8, *climb, (0.28, 0.4, keys((55, 60, 64), 1.5, 3))), (0, 1), (0.7, 0.9), (1.8, 0)))


def wire_none():
    """Nobody guessed: the wire is plucked slack, falls and settles on home."""
    slack = lambda m: mix(1.4, (0, 0.8, play("bass", m - 12, 0.9, "f", 2, ((0, 0), (0.25, 0), (0.9, -0.4)), 0.6)), (0.002, 0.5, note("harp", m, 1.3, 0.4)))
    return tape(mix(2.9, *sigh(slack)))


SOUNDS = {
    "closest-guess": wire_pluck,
    "closest-truth": wire_truth,
    "closest-won": wire_won,
    "closest-none": wire_none,
}
