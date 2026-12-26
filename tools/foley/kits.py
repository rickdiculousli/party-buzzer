# /// script
# requires-python = ">=3.12,<3.15"
# dependencies = ["dawdreamer==0.9.0", "numpy", "pedalboard==0.9.26"]
# ///
"""Each game's own sounds, one kit per game. usage: uv run tools/foley/kits.py OUT [name ...]"""
import functools
import sys

import numpy as np

from band import home, keys, play, tape
from bench import SR, band, faust, mix, n, note, recording, render, room, shape

TOGGLE = "Breville Electric Juicer, Toggle Switch"
WALL = "Light Switch, Wall_"
STAB = "Pencil, Stab In, Out of Paper"
FLIP = "Newspaper, Page Flip"
WOOD = "log_drum/slitdrum"


def ring(x, sec=0.06):
    """Fades the last `sec` seconds, for a sample that is cut while it still rings."""
    length = x.shape[1] / SR
    return shape(x, (0, 1), (length - sec, 1), (length, 0))


# Multiple choice: a rack of stage lamps and its breaker panel, with a bass and an electric piano.
def lamp_out(k):
    """Counted back from the last lamp to go, so every rack walks the countdown's own A, F, G up to home."""
    pitch, take = ((43, 13.645), (41, 9.565), (45, 5.545), (48, 9.565), (50, 5.545))[k]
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
    """Nobody was right: the encore's notes come back down, C, A, G, E, onto the countdown's A minor."""
    beat = 0.26
    tune = [(beat * i, g, keys((m - 12, m), sec, 2)) for i, m, sec, g in ((0, 60, 0.3, 0.7), (1, 57, 0.28, 0.65), (2, 55, 0.5, 0.6), (4, 52, 1.5, 0.75))]
    sag = play("bass", 45, 1.5, "f", 3, ((0, 0), (0.55, 0), (1.3, -1.6)), 0.8)
    low = [(0, 0.7, play("bass", 41, 0.5, "f", 1, off=0.15)), (4 * beat, 0.85, sag)]
    return tape(mix(2.7, *tune, *low, (4 * beat, 0.4, keys((45, 48), 1.4, 2))))


# Closest: a measuring wire. A guess is a pluck at its place on the wire; the truth is wound up to the mark and stops against steel.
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
    """Nobody guessed: the wire is let go and sags off home onto the countdown's A."""
    x = recording("pizzT_C3_v2_RR1", 0, 1.6)
    fall = np.cumsum(2 ** (np.interp(np.arange(n(1.0)) / SR, (0, 0.15, 0.5), (0, 0, -3)) / 12))
    slack = np.stack([np.interp(fall, np.arange(x.shape[1]), ch, right=0) for ch in x]).astype(np.float32)
    return ring(room(mix(1.2, (0, 0.8, shape(slack, (0, 1), (1.0, 0))), (0.45, 0.8, play("bass", 45, 0.75, "f", 3, off=0.4)), (0.45, 0.45, keys((45, 48, 52), 0.75, 2))), 1.0, 0.14, 3000, 0.2), 0.3)


# In order: four wooden tiles. Each place is a step up toward home, and the finished row is home.
PLACES = (65, 67, 69, 71)  # F G A B, up to the C of the finished row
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
    return tape(mix(1.6, (0, 0.8, play("bass", 36, 1.3, "f", 3, off=0.6)), (0, 0.6, keys((48, 55, 60, 64), 1.5, 3, 0.008)), *bars))


def tile_lost():
    """The last perfect row is gone: two tiles knocked over, low."""
    held = ((0, 0), (0.3, 1), (0.9, 0.8), (1.3, 0))
    return ring(room(mix(1.35, (0, 0.8, tile_knock(-5)), (0.13, 0.9, tile_knock(-9)), (0.13, 0.5, note("marimba", 53, 0.5, 0.15)), (0.1, 0.3, bow("cello", 41, 1.2, *held)), (0.1, 0.2, bow("cello", 48, 1.2, *held))), 0.8, 0.12, 2800, 0.15), 0.25)


def tile_none():
    """Nobody had any of it: home as the row is finished, then the tiles topple down onto the countdown's A minor."""
    fall = [(0.62 + 0.13 * i, 0.45, mix(1.0, (0, 0.5, tile_knock(-3 - 2 * i)), (0, 0.7, note("marimba", m, 0.9, 0.3)))) for i, m in enumerate((64, 60, 57))]
    last = [(1.01, 0.55, play("bass", 45, 1.1, "f", 3, off=0.6)), (1.01, 0.32, keys((45, 48, 52), 1.1, 2)), (1.01, 0.5, tile_knock(-9))]
    return tape(mix(2.2, (0, 0.8, play("bass", 36, 0.7, "f", 3, off=0.2)), (0, 0.6, keys((48, 55, 60, 64), 0.8, 3, 0.008)), *fall, *last))


# Missing link: cards that each add a note to a chord that won't sit still, G9. The link is the C chord it was asking for.
CARDS = (67, 71, 74, 77, 81)  # G B D F A


def card_turn(i):
    paper = band(recording(FLIP, (0.545, 0.825)[i % 2], 0.24, 2), 350, 7000)
    before = [(0.028 * k, 0.16, note("harp", m, 1.1, 0.35)) for k, m in enumerate(CARDS[:i])]
    return ring(room(mix(1.4, (0, 0.45, paper), *((0.05 + s, g, x) for s, g, x in before), (0.05 + 0.028 * i, 0.8, note("harp", CARDS[i], 1.2, 0.5))), 1.1, 0.15, 4000, 0.3), 0.25)


def link_none():
    """Nobody got it: the hand closes and the chord folds back down onto the countdown's A minor."""
    paper = band(recording(FLIP, 0.825, 0.3, -5), 200, 3000)
    fold = [(0.03 + 0.11 * i, 0.7 - 0.05 * i, note("harp", m, 1.3, 0.45)) for i, m in enumerate((72, 67, 64, 60))]
    return tape(mix(2.0, (0, 0.35, paper), *fold, (0.47, 0.8, play("bass", 45, 1.4, "f", 3, off=0.7)), (0.47, 0.45, keys((45, 48, 52, 57), 1.4, 2))))


def link_lands(got=True):
    """The latch, and home, the chord the cards were asking for. The harp climbs as the right names light. Nobody right: only home."""
    latch = band(recording("Jewerly Box, Unlatch, Latch", 8.54, 0.25, -4), 160, 5500)
    climb = [(0.56 + 0.11 * i, 0.4, note("harp", m, 1.6, 0.7), (i / 5 - 0.5) * 0.7) for i, m in enumerate((60, 64, 67, 72, 76, 79))] if got else []
    held = home(2.0 if got else 0.9)
    return tape(mix(2.3 if got else 1.0, (0, 0.6, latch), (0.01, 1, held), *climb))


# Not said yet: a wall of tiles. Every player has a note of their own, so the race is heard.
VOICES = (72, 79, 84, 76, 81, 74)


def claim(i):
    clack = band(recording("wood_click_mp.wav", 0, 0.12, -4), 250, 3200)
    return ring(room(mix(0.55, (0, 0.55, clack), (0.004, 0.8, band(note("xylo", VOICES[i], 0.5, 0.12), 200, 3500))), 0.6, 0.1, 4500, 0.15))


def missed():
    """The unclaimed tiles turn over down the wall as one riffle, 0.75 s, and the last one stops it."""
    rng = np.random.default_rng(4)
    parts, at = [], 0.0
    clicks = [band(recording(f"wood_click{s}.wav", 0, 0.1), 220, 3500) for s in ("2_mp", "3", "_mp")]
    while at < 0.72:
        k = at / 0.75
        parts.append((at, (0.75 - 0.45 * k) * rng.uniform(0.7, 1), clicks[len(parts) % 3], rng.uniform(-0.3, 0.3)))
        at += rng.uniform(0.042, 0.062)
    paper = shape(band(recording(FLIP, 0.545, 0.7, -5), 200, 2500), (0, 0.6), (0.3, 1), (0.7, 0))
    stop = mix(0.8, (0, 0.8, tile_knock(-6)), (0, 0.8, play("bass", 36, 0.75, "f", 2, off=0.35)))
    return ring(room(mix(1.4, *parts, (0, 0.25, paper), (0.78, 0.9, stop)), 0.9, 0.13, 3000, 0.2), 0.25)


def wall_full():
    """Every name was said: home, and the players' notes run up the wall for the encore."""
    run = [(0.24 + 0.075 * i, 0.45, mix(1.6, (0, 0.5, band(note("xylo", m, 0.6, 0.15), 200, 3500)), (0, 0.8, note("marimba", m - 12, 1.5, 0.5))), (i / 5 - 0.5) * 0.7) for i, m in enumerate(sorted(VOICES))]
    return tape(mix(2.4, (0, 1, shape(home(2.0), (0, 1), (1.0, 0.8), (2.0, 0))), *run))


# Pin it: an atlas on a dartboard. The guesses land as one dart; the truth is a brass one that rings.
def dart():
    """The recording's first throw. CC BY 4.0: credit doline.h wherever this ships."""
    return shape(recording("766373 doline.h", 1.013, 0.3), (0, 1), (0.2, 1), (0.3, 0))


def brass_dart():
    head = mix(1.4, (0, 0.4, note("glock", 84, 1.3, 0.3)), (0, 0.6, note("harp", 72, 1.3, 0.5)), (0, 0.7, note("felt", 48, 1.3, 0.35)))
    return ring(mix(1.4, (0, 1, dart()), (0.05, 0.45, room(head, 0.7, 0.1, 4200, 0.3))), 0.2)


def catch(i):
    m = (79, 76, 72)[i]
    return ring(room(mix(0.8, (0, 0.35, band(note("glock", m, 0.7, 0.14), 200, 3500)), (0, 0.8, note("felt", m, 0.7, 0.25))), 0.8, 0.12, 4200, 0.2))


# Points: beans poured into a sack, once for each player who scored. They fall thick at first and thin out as the count settles (`countAt`, 600 ms).
def struck(name, semis, sec):
    """The recording from its loudest strike on, slowed like tape."""
    x = recording(name, 0, None, semis)
    level = np.abs(x).max(0)
    at = max(0, int(np.argmax(level > 0.5 * level.max())) - n(0.002))
    x = x[:, at:at + n(sec)]
    x = np.pad(x, ((0, 0), (0, max(0, n(sec) - x.shape[1]))))
    return shape(x, (0, 0), (0.002, 1), (sec * 0.4, 0.7), (sec, 0))


# How far each pour's beans are slowed, their thud (Hz, gain, decay s) and how long one lasts: a player who gained more pours heavier ones.
BEANS = {"light": (-9, 290, 0.4, 0.006, 0.02), "": (-17, 190, 0.7, 0.009, 0.03), "heavy": (-24, 115, 1.1, 0.016, 0.045)}


def pour(weight, take):
    semis, hz, thump, decay, sec = BEANS[weight]
    chance = np.random.default_rng(100 + take)
    parts = []
    t = np.arange(n(0.09)) / SR
    for k in range(46):
        at = 0.6 * (1 - (1 - (k + chance.uniform(0.1, 0.8)) / 46) ** 0.5)
        size = chance.uniform(0.35, 1) * (1 - 0.4 * at / 0.6)
        pitch = hz * 2 ** chance.uniform(-0.45, 0.45)
        thud = np.sin(2 * np.pi * pitch * (t + 0.004 * np.exp(-t / 0.006))) * np.exp(-t / decay) * np.minimum(1, t / 0.0015)
        knock = struck(f"maraca{chance.integers(4) + 1}.wav", semis + chance.uniform(-3, 3), sec)
        for _ in range(3):
            knock = band(knock, 150, 8000)
        parts.append((at, size, mix(0.09, (0, 1, knock / np.abs(knock).max()), (0, thump, np.stack([thud, thud]))), chance.uniform(-0.3, 0.3)))
    return ring(room(mix(0.75, *parts), 0.4, 0.08, 1500, 0.05), 0.1)


# The scores screen: one phrase for harp, mallets, soft strings and low bells. Home, a chord for each player counted, the dominant while the rows climb, home again.
def bow(instrument, midi, length, *points):
    """A held string note with its own volume curve, its highs kept soft."""
    return shape(band(note(instrument, midi, length), 60, 3200), *points)


def roll(notes, gap, length, damp, gain=0.5):
    return [(i * gap, gain, note("harp", m, length - i * gap, damp), (i / max(1, len(notes) - 1) - 0.5) * 0.5) for i, m in enumerate(notes)]


def scores_open():
    swell = ((0, 0), (0.25, 1), (0.6, 0.8), (1.1, 0))
    return ring(room(mix(1.1, *roll((48, 55, 60, 64, 67), 0.06, 1.1, 0.35), (0, 0.5, note("felt", 48, 1.1, 0.35)), *((0, 0.3, bow(who, m, 1.1, *swell)) for who, m in (("cello", 48), ("cello", 55), ("viola", 64)))), 1.6, 0.16, 3200, 0.4), 0.3)


# From the last player counted back to the twelfth from last: the note they get, and the chord under it, low to high.
STEPS = ((77, (50, 57, 60, 65)), (76, (53, 57, 60, 64)), (72, (45, 55, 60, 64)), (71, (52, 55, 59, 62)), (67, (48, 55, 60, 64)), (65, (50, 57, 60, 65)), (64, (45, 52, 57, 60)), (62, (43, 50, 55, 59)), (60, (48, 52, 55, 60)), (59, (52, 55, 59, 64)), (57, (53, 57, 60, 65)), (55, (48, 52, 55, 60)))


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


# Duel: two spotlights thrown on two people with one switch, and one low hit between them.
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


# Phantom Ink: two old television sets that type. Keys strike, the tube zaps, a relay stops it, a wrong letter browns the mains out.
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
    word = 0.33  # the winning word starts to appear this long after the match ends
    return ring(room(mix(2.9, (0, 0.5, relay), (word, 0.45, band(organ, 120, 3500)), (word, 0.8, struck), (0, 0.22, glow)), 1.2, 0.16, 3500, 0.4), 0.3)


# Poker: the winner rakes in the last chips, a small bar piano lands under the name, and one chip is set on top.
def table_won():
    """The chips slide home for 0.6 s; the chord lands then."""
    rake = [(at, g, band(recording(f"chips-{take}", 0, None, down), 180, 5500), pan) for at, g, take, down, pan in ((0, 0.45, "handle-1", -3, -0.4), (0.12, 0.5, "collide-1", -4, 0.35), (0.26, 0.6, "handle-4", -4, -0.15), (0.38, 0.7, "collide-3", -5, 0.2), (0.54, 0.9, "stack-3", -4, 0))]
    piano = [(0.6 + 0.018 * i, g, note("piano", m, 2.4, 0.9)) for i, (m, g) in enumerate(((36, 0.7), (48, 0.6), (55, 0.5), (64, 0.5), (69, 0.45), (74, 0.45), (79, 0.4)))]
    answer = [(0.98 + 0.16 * i, 0.42, note("piano", m, 2.0, 0.7)) for i, m in enumerate((76, 79, 84))]
    bass = [(0.6, 0.6, note("pizz", 48, 1.4, 0.5)), (1.3, 0.45, note("pizz", 48, 1.2, 0.5))]
    last = band(recording("chip-lay-1", 0, None, -2), 200, 5000)
    return ring(room(mix(3.2, *rake, *piano, *answer, *bass, (1.62, 0.5, last, 0.1)), 1.2, 0.15, 3600, 0.3), 0.6)


SOUNDS = {
    **{f"choice-out-{i + 1}": functools.partial(lamp_out, i) for i in range(5)},
    "choice-lit": lamp_lit,
    "choice-won": lamp_won,
    "choice-none": lamp_none,
    "closest-guess": wire_pluck,
    "closest-truth": wire_truth,
    "closest-won": wire_won,
    "closest-none": wire_none,
    "order-turn": tile_turn,
    **{f"order-place-{i + 1}": functools.partial(tile_place, i) for i in range(4)},
    "order-row": tile_row,
    "order-near": tile_near,
    "order-lost": tile_lost,
    "order-none": tile_none,
    **{f"link-card-{i + 1}": functools.partial(card_turn, i) for i in range(2, 5)},
    "link-lands": link_lands,
    "link-bare": functools.partial(link_lands, False),
    "link-none": link_none,
    **{f"name-claim-{i + 1}": functools.partial(claim, i) for i in range(6)},
    "name-missed": missed,
    "name-full": wall_full,
    "pin-drop": dart,
    "pin-truth": brass_dart,
    **{f"pin-catch-{i + 1}": functools.partial(catch, i) for i in range(3)},
    **{f"points-pour-{weight + '-' if weight else ''}{i + 1}": functools.partial(pour, weight, i) for weight in BEANS for i in range(3)},
    "scores-open": scores_open,
    **{f"scores-step-{k + 1}": functools.partial(scores_step, k) for k in range(len(STEPS))},
    "scores-rise": scores_rise,
    "scores-lift": scores_lift,
    "scores-leader": scores_leader,
    "scores-tie": scores_tie,
    "scores-settle": scores_settle,
    "duel-lights": spotlights,
    "duel-versus": versus,
    "ink-warm": ink_warm,
    "ink-key": ink_key,
    "ink-stop": ink_stop,
    "ink-channel": ink_channel,
    "ink-brownout": ink_brownout,
    "ink-win": ink_win,
    "poker-final": table_won,
}

def narrow(make, width=0.5):
    """Recordings made wide lose their low end on one speaker, so every sound keeps half its width."""
    x = make()
    middle, side = (x[0] + x[1]) / 2, (x[0] - x[1]) / 2 * width
    return np.stack([middle + side, middle - side])


if __name__ == "__main__":
    out, *names = sys.argv[1:]
    render({name: functools.partial(narrow, make) for name, make in SOUNDS.items()}, out, names)
