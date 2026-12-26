# /// script
# requires-python = ">=3.12,<3.15"
# dependencies = ["dawdreamer==0.9.0", "numpy", "pedalboard==0.9.26"]
# ///
"""Each game's own sounds, one kit per game. usage: uv run tools/foley/kits.py OUT [name ...]"""
import functools
import sys

import numpy as np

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


def chord(instrument, notes, length, gap=0.0, damp=None):
    return mix(length, *((i * gap, 1, note(instrument, m, length - i * gap, damp)) for i, m in enumerate(notes)))


# Multiple choice: a rack of stage lamps and its breaker panel. The wrong ones are switched off in turn; the right one is thrown on.
def lamp_out(step):
    pitch = (57, 55, 52)[step]
    clunk = band(recording(TOGGLE, (5.545, 9.565, 13.645)[step], 0.16, -4 - step), 140, 5000)
    die = faust(f"process = os.osc(118-26*min(1,at/0.3))*0.7+os.triangle(236-52*min(1,at/0.3))*0.3 : *(env(0.004,0.09));", 0.45)
    return ring(room(mix(0.75, (0, 0.8, clunk), (0, 0.35, die), (0.006, 0.4, note("marimba", pitch, 0.7, 0.26)), (0.006, 0.35, note("marimba", pitch + 12, 0.7, 0.2))), 0.8, 0.12, 3500, 0.25))


def lamp_lit():
    throw = mix(0.5, (0, 1, band(recording(WALL, 1.4, 0.2, -7), 90, 5500)), (0.012, 0.8, band(recording(TOGGLE, 13.645, 0.2, -10), 70, 3000)))
    warm = shape(band(chord("harp", (60, 64, 67, 72), 1.5, 0.0, 0.55), 100, 4000), (0, 1), (1.5, 1))
    low = note("piano", 48, 1.5, 0.5)
    glow = faust("process = (os.triangle(130.8)+os.triangle(196)*0.7+os.triangle(261.6)*0.5)*0.3 : fi.lowpass(1,700) : *(min(1,at/0.16)*exp(0-max(0,at-0.16)/0.4));", 1.5)
    return ring(room(mix(1.5, (0, 0.8, throw), (0.012, 0.6, warm), (0.012, 0.55, low), (0.02, 0.4, glow)), 1.3, 0.16, 3800, 0.5), 0.3)


# Closest: a measuring wire. A guess is a pluck at its place on the wire; the truth is wound up to the mark and stops against steel.
def wire_pluck():
    nick = band(recording("claves_pp1", 0.0, 0.05), 900, 6000)
    return ring(room(mix(0.4, (0, 0.7, note("pizz", 60, 0.35, 0.07)), (0.002, 0.65, note("harp", 72, 0.35, 0.08)), (0, 0.08, nick)), 0.7, 0.1, 4500, 0.2))


def wire_truth():
    """Lands 0.6 s in."""
    clicks, at, gap = [], 0.0, 0.028
    tooth = lambda k, up: band(recording("Music Box, Single Wind", (0.025, 0.12, 0.21)[k % 3], 0.03, up), 350, 6500)
    while at < 0.55:
        clicks.append((at, 0.2 + 0.35 * at, tooth(len(clicks), 7 * at / 0.55)))
        at, gap = at + gap, gap * 1.13
    steel = mix(1.6, (0, 0.9, note("glock", 84, 1.5, 0.3)), (0, 0.55, note("piano", 60, 1.5, 0.4)), (0, 0.5, note("harp", 72, 1.5, 0.5)), (0, 0.5, band(recording("wood_click_f.wav", 0, 0.15), 200, 5000)), (0, 0.3, band(recording("agogoBell_mf1", 0.012, 0.5), 300, 5000)))
    return ring(mix(2.3, *clicks, (0.6, 0.9, room(steel, 1.0, 0.14, 4500, 0.1))), 0.3)


# In order: four wooden tiles. Each place has its bar, and the finished row plays all four.
PLACES = (72, 76, 79, 84)


def tile_knock(pitch=0.0):
    return mix(0.35, (0, 0.8, recording(WOOD + "1_mp_1", 0.018, 0.3, -3 + pitch)), (0.004, 0.4, band(recording("Wooden Treasure Chest Close", 0.03, 0.3, 5 + pitch), 160, 3500)))


def tile_turn():
    brush = band(recording(FLIP, 0.545, 0.2, -3), 250, 3500)
    return ring(room(mix(0.5, (0, 0.18, shape(brush, (0, 0.2), (0.1, 1), (0.2, 0))), (0.03, 0.9, tile_knock())), 0.7, 0.1, 3500, 0.15))


def tile_place(i):
    return ring(room(mix(0.95, (0, 0.85, note("marimba", PLACES[i], 0.9, 0.35)), (0, 0.55, note("marimba", PLACES[i] - 12, 0.9, 0.3)), (0, 0.25, tile_knock(2 * i))), 0.9, 0.14, 4000, 0.2))


def tile_row():
    parts = [(0.09 * i, 0.7 + 0.1 * i, mix(0.8, (0, 0.8, note("marimba", m, 0.7, 0.3)), (0, 0.4, note("xylo", m, 0.7, 0.12)))) for i, m in enumerate(PLACES)]
    return ring(room(mix(1.2, *parts), 0.9, 0.14, 4200, 0.2))


# Missing link: cards that each add a note to a chord that won't sit still, G9. The link is the C chord it was asking for.
CARDS = (67, 71, 74, 77, 81)  # G B D F A


def card_turn(i):
    paper = band(recording(FLIP, (0.545, 0.825)[i % 2], 0.24, 2), 350, 7000)
    before = [(0.028 * k, 0.16, note("harp", m, 1.1, 0.35)) for k, m in enumerate(CARDS[:i])]
    return ring(room(mix(1.4, (0, 0.45, paper), *((0.05 + s, g, x) for s, g, x in before), (0.05 + 0.028 * i, 0.8, note("harp", CARDS[i], 1.2, 0.5))), 1.1, 0.15, 4000, 0.3), 0.25)


def link_lands():
    latch = band(recording("Jewerly Box, Unlatch, Latch", 8.54, 0.25, -4), 160, 5500)
    strum = chord("harp", (48, 55, 60, 64, 67, 72, 76, 79, 84), 2.0, 0.016, 0.9)
    return ring(room(mix(2.0, (0, 0.7, latch), (0.01, 0.6, note("piano", 48, 1.9, 0.6)), (0.01, 0.75, strum / np.abs(strum).max())), 1.4, 0.18, 4200, 0.4), 0.3)


# Not said yet: a wall of tiles. Every player has a note of their own, so the race is heard.
VOICES = (72, 79, 84, 76, 81, 74)


def claim(i):
    clack = band(recording("wood_click_mp.wav", 0, 0.12, -4), 250, 3200)
    return ring(room(mix(0.55, (0, 0.55, clack), (0.004, 0.8, band(note("xylo", VOICES[i], 0.5, 0.12), 200, 3500))), 0.6, 0.1, 4500, 0.15))


def missed():
    """The unclaimed tiles turn over down the wall as one riffle, 0.75 s."""
    rng = np.random.default_rng(4)
    parts, at = [], 0.0
    clicks = [band(recording(f"wood_click{s}.wav", 0, 0.1), 220, 3500) for s in ("2_mp", "3", "_mp")]
    while at < 0.72:
        k = at / 0.75
        parts.append((at, (0.75 - 0.45 * k) * rng.uniform(0.7, 1), clicks[len(parts) % 3], rng.uniform(-0.3, 0.3)))
        at += rng.uniform(0.042, 0.062)
    paper = shape(band(recording(FLIP, 0.545, 0.7, -5), 200, 2500), (0, 0.6), (0.3, 1), (0.7, 0))
    return ring(room(mix(0.95, *parts, (0, 0.25, paper)), 0.8, 0.12, 3000, 0.2))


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


# Points: a book thumbed through, one riffle for each player who scored, for as long as their number climbs.
BOOKS = {"paperback": ("79142 Razzvio", (4.7, 0.62, 8.38), 250), "crisp": ("232167 Hephaestus", (42.56, 17.22, 76.18), 350)}


def riffle(book, take):
    """Steadies a real thumb-through so no single page sticks out, then lets it ease off as the count does (`countAt`, 600 ms)."""
    name, starts, low = BOOKS[book]
    x = band(recording(name, starts[take] - 0.1, 0.86), low, 11000)
    width = n(0.09)
    level = np.sqrt(np.convolve((x ** 2).mean(0), np.hanning(width) / np.hanning(width).sum(), "same")) + 1e-3
    x = (x / level ** 0.75)[:, n(0.1):n(0.76)]
    return shape(x / np.abs(x).max(), (0, 0), (0.012, 1), (0.2, 0.9), (0.45, 0.5), (0.6, 0.22), (0.66, 0))


# Points, as things added to a pile: dozens of single hits fall thick at first and thin out as the count settles.
CHIPS = [f"chips-{kind}.ogg" for kind in ("collide-1", "collide-2", "collide-3", "collide-4", "stack-2", "stack-4", "stack-5", "stack-6")]
PILES = {
    # hits, semitones each is slowed by, top (Hz), hits in the pour, seconds a hit lasts, the thud under each: (Hz, decay s, gain)
    "chips": (CHIPS, -17, 1500, 20, 0.05, (230, 0.014, 0.8)),
    "balls": (["claves_mp.wav", "claves_mf_2.wav", "claves_mf_3.wav", "claves_pp1"], -21, 1100, 32, 0.03, (330, 0.012, 0.7)),
    "dice": (["dice-throw-1.ogg", "dice-throw-2.ogg", "dice-throw-3.ogg", "chip-lay-3.ogg"], -4, 1000, 11, 0.07, (225, 0.018, 0.8)),
    "beans": (["maraca1.wav", "maraca2.wav", "maraca3.wav", "maraca4.wav"], -17, 900, 46, 0.03, (190, 0.009, 0.6)),
}


def struck(name, semis, sec):
    """The recording from its loudest strike on, slowed like tape."""
    x = recording(name, 0, None, semis)
    level = np.abs(x).max(0)
    at = max(0, int(np.argmax(level > 0.5 * level.max())) - n(0.002))
    x = x[:, at:at + n(sec)]
    x = np.pad(x, ((0, 0), (0, max(0, n(sec) - x.shape[1]))))
    return shape(x, (0, 0), (0.002, 1), (sec * 0.4, 0.7), (sec, 0))


def pour(pile, take):
    names, semis, top, count, sec, (hz, decay, weight) = PILES[pile]
    chance = np.random.default_rng(100 + take)
    parts = []
    t = np.arange(n(0.09)) / SR
    for k in range(count):
        at = 0.6 * (1 - (1 - (k + chance.uniform(0.1, 0.8)) / count) ** 0.5)
        size = chance.uniform(0.35, 1) * (1 - 0.4 * at / 0.6)
        pitch = hz * 2 ** chance.uniform(-0.45, 0.45)
        thud = np.sin(2 * np.pi * pitch * (t + 0.004 * np.exp(-t / 0.006))) * np.exp(-t / decay) * np.minimum(1, t / 0.0015)
        knock = struck(names[chance.integers(len(names))], semis + chance.uniform(-3, 3), sec)
        for _ in range(3):
            knock = band(knock, 150, top)
        parts.append((at, size, mix(0.09, (0, 1, knock / np.abs(knock).max()), (0, weight, np.stack([thud, thud]))), chance.uniform(-0.3, 0.3)))
    return ring(room(mix(0.75, *parts), 0.4, 0.08, 1500, 0.05), 0.1)


# Duel: two spotlights thrown on two people with one switch, and one low hit between them.
def drum(length):
    """A timpani, kept under the piano that gives the hit its pitch."""
    return recording("Timpani3_Hit_v3_rr1", 0.0, length, -1.3)


def spotlights():
    throw = lambda side: mix(0.5, (0, 1, band(recording(WALL, 1.4, 0.2, -6 + side), 90, 5000)), (0.01, 0.8, band(recording(TOGGLE, 13.645, 0.2, -9 + side), 80, 3000)))
    return ring(room(mix(0.8, (0, 0.8, throw(0), -0.5), (0.022, 0.8, throw(2), 0.5)), 1.4, 0.2, 3000, 0.4), 0.2)


def versus():
    return ring(room(mix(1.8, (0, 0.6, drum(1.7)), (0, 0.8, note("piano", 36, 1.7, 0.6)), (0, 0.7, note("piano", 48, 1.7, 0.5)), (0, 0.5, note("piano", 55, 1.7, 0.5)), (0, 0.35, note("harp", 60, 1.6, 0.5))), 1.5, 0.18, 3000, 0.4), 0.3)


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


SOUNDS = {
    **{f"choice-out-{i + 1}": functools.partial(lamp_out, i) for i in range(3)},
    "choice-lit": lamp_lit,
    "closest-guess": wire_pluck,
    "closest-truth": wire_truth,
    "order-turn": tile_turn,
    **{f"order-place-{i + 1}": functools.partial(tile_place, i) for i in range(4)},
    "order-row": tile_row,
    **{f"link-card-{i + 1}": functools.partial(card_turn, i) for i in range(5)},
    "link-lands": link_lands,
    **{f"name-claim-{i + 1}": functools.partial(claim, i) for i in range(6)},
    "name-missed": missed,
    "pin-drop": dart,
    "pin-truth": brass_dart,
    **{f"pin-catch-{i + 1}": functools.partial(catch, i) for i in range(3)},
    **{f"riffle-{book}-{i + 1}": functools.partial(riffle, book, i) for book in BOOKS for i in range(3)},
    **{f"pour-{pile}-{i + 1}": functools.partial(pour, pile, i) for pile in PILES for i in range(3)},
    "duel-lights": spotlights,
    "duel-versus": versus,
    "ink-warm": ink_warm,
    "ink-key": ink_key,
    "ink-stop": ink_stop,
    "ink-channel": ink_channel,
    "ink-brownout": ink_brownout,
    "ink-win": ink_win,
}

def narrow(make, width=0.5):
    """Recordings made wide lose their low end on one speaker, so every sound keeps half its width."""
    x = make()
    middle, side = (x[0] + x[1]) / 2, (x[0] - x[1]) / 2 * width
    return np.stack([middle + side, middle - side])


if __name__ == "__main__":
    out, *names = sys.argv[1:]
    render({name: functools.partial(narrow, make) for name, make in SOUNDS.items()}, out, names)
