"""The sound workbench: recordings, Faust and Surge XT in, one mixed file out. Every signal is stereo float32 at 48 kHz, shape (2, n)."""
import functools
import re
import struct
import subprocess
from pathlib import Path

import dawdreamer as dd
import numpy as np
import pedalboard

SR = 48000
LIBRARY = Path.home() / "audio-library"
VENDOR = LIBRARY / "sonniss"  # licensed for the finished game only: never committed, not even edited
FREE = (("designers-choice", "*.flac"), ("vsco2", "*.wav"), ("freesound", "*.wav"), ("kenney-casino", "*.ogg"))  # CC0, except freesound: freesound/SOURCES.txt has each licence and credit
vendor = {"on": False, "used": False}
SURGE = str(Path.home() / ".vst3/Surge XT.vst3")
PRESETS = Path.home() / ".local/share/surge-xt"
JUCE64 = ".ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+"


def n(sec):
    return int(round(sec * SR))


@functools.cache
def _read(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).T


def recording(name, start=0.0, length=None, semis=0.0, sonniss=None):
    """Part of the one library recording whose path contains `name`, slowed or sped up by `semis` like tape, peak at 1.
    `sonniss` is (name, start, semis) of a Sonniss recording that takes its place in the local render."""
    if sonniss and vendor["on"]:
        name, start, semis = sonniss
        vendor["used"] = True
        found = sorted(p for p in VENDOR.rglob("*.wav") if name in str(p))
    else:
        found = sorted(p for root, kind in FREE for p in (LIBRARY / root).rglob(kind) if name in str(p))
    assert len(found) == 1, f"{name!r} matches {len(found)} recordings: {[p.name for p in found][:5]}"
    rate = 2 ** (semis / 12)
    audio = _read(found[0])
    at = n(start) + np.arange(n(length) if length else int((audio.shape[1] - n(start)) / rate)) * rate
    out = np.stack([np.interp(at, np.arange(audio.shape[1]), ch, right=0) for ch in audio]).astype(np.float32)
    return out / max(1e-6, np.abs(out).max())


# Each instrument's files in vsco2, and how many semitones above the note in its file name it sounds.
INSTRUMENTS = {
    "marimba": ("Percussion/Marimba/Marimba_hit_Outrigger_*_loud_01.wav", 12),
    "glock": ("Percussion/Glock/glock_medium_*.wav", 12),
    "xylo": ("Percussion/Xylo/Xylo_Medium_*_ff_01_far.wav", 12),
    "harp": ("Strings/Harp/KSHarp_*.wav", 0),
    "pizz": ("Strings/Cello Section/pizzT/pizzT_*_v2_RR1.wav", 12),
    "piano": ("Keys/Upright Nr1/UR1_*_mf_RR2.wav", 12),
    "felt": ("Keys/Upright Nr1/UR1_*_pp_RR1.wav", 12),
    "cello": ("Strings/Cello Section/susvib/susvib_[A-G][0-9]_v1_1.wav", 12),
    "viola": ("Strings/Viola Section/susvib/ViolaEns_susvib_[A-G][0-9]_v1_1.wav", 12),
    "violin": ("Strings/Violin Section/susVib/VlnEns_susVib_[A-G][0-9]_v1.wav", 12),
    "tremolo": ("Strings/Violin Section/Trem/VlnEns_Trem_[A-G][0-9]_v1.wav", 12),
}


@functools.cache
def _voices(instrument):
    files, above = INSTRUMENTS[instrument]
    steps = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
    named = [(re.search(r"_([A-G])(\d)_|_([A-G])(\d)\.wav", p.name), p) for p in sorted((LIBRARY / "vsco2").glob(files))]
    return [(steps[m[1] or m[3]] + 12 * (int(m[2] or m[4]) + 1) + above, p) for m, p in named]


def note(instrument, midi, length, damp=None):
    """One struck or plucked note, peak at 1, starting on its attack. `damp` is the seconds in which its ring dies by e."""
    root, path = min(_voices(instrument), key=lambda v: abs(v[0] - midi))
    audio = _read(path)
    loud = np.abs(audio).max(0)
    start = max(0, int(np.argmax(loud > 0.08 * loud.max())) - n(0.002))
    at = start + np.arange(n(length)) * 2 ** ((midi - root) / 12)
    out = np.stack([np.interp(at, np.arange(audio.shape[1]), ch, right=0) for ch in audio]).astype(np.float32)
    if damp:
        out *= np.exp(-np.arange(out.shape[1]) / SR / damp).astype(np.float32)
    return out / max(1e-6, np.abs(out).max())


def faust(code, length, through=None):
    """Runs a Faust `process` for `length` seconds, over the signal `through` when it takes one."""
    engine = dd.RenderEngine(SR, 64)
    unit = engine.make_faust_processor("unit")
    unit.set_dsp_string('import("stdfaust.lib"); at = ba.time/ma.SR; env(a,d) = min(1, at/a) * exp(0-max(0, at-a)/d); ' + code)
    graph = [(unit, [])]
    if through is not None:
        graph = [(engine.make_playback_processor("in", fit(through, length)), []), (unit, ["in"])]
    engine.load_graph(graph)
    engine.render(length)
    out = engine.get_audio()[:, : n(length)]
    return np.repeat(out, 2, 0) if out.shape[0] == 1 else out


def surge(preset, notes, length):
    """Plays (second, seconds, MIDI note, velocity 1-127) notes on the one Surge XT preset whose path ends with `preset`, such as "Pads/East.fxp".
    A preset file can't be loaded as such through VST3, so its patch goes in as the plugin's saved state."""
    found = [p for p in PRESETS.rglob("*.fxp") if str(p).endswith(preset)]
    assert len(found) == 1, f"{preset!r} matches {len(found)} presets"
    data = found[0].read_bytes()
    patch = np.frombuffer(data[60 : 60 + struct.unpack(">I", data[56:60])[0]], np.uint8)
    bits = np.unpackbits(patch, bitorder="little")
    sixes = np.pad(bits, (0, -len(bits) % 6)).reshape(-1, 6) @ (1 << np.arange(6))
    synth = pedalboard.load_plugin(SURGE)
    state = synth.raw_state
    text = f"{len(patch)}." + "".join(JUCE64[i] for i in sixes)
    xml = re.sub(rb"(<IComponent>).*?(</IComponent>)", lambda m: m[1] + text.encode() + m[2], state[8:].rstrip(b"\0"), flags=re.S)
    synth.raw_state = state[:4] + struct.pack("<I", len(xml)) + xml + b"\0"
    lead = 0.05  # Surge drops notes while it takes in a patch
    midi = [event for sec, dur, note, vel in notes for event in (([0x90, note, vel], lead + sec), ([0x80, note, 0], lead + sec + dur))]
    out = synth(midi, duration=lead + length, sample_rate=SR)[:, n(lead) :].astype(np.float32)
    assert np.abs(out).max() > 0, f"{preset} made no sound"
    return out


def fit(x, length):
    return np.pad(x, ((0, 0), (0, max(0, n(length) - x.shape[1]))))[:, : n(length)].astype(np.float32)


def shape(x, *points):
    """Volume over time: (second, gain) points joined by straight lines."""
    sec, gain = zip(*points)
    return x * np.interp(np.arange(x.shape[1]) / SR, sec, gain).astype(np.float32)


def band(x, low=20, high=20000):
    return faust(f"process = _,_ : par(i,2, fi.highpass(2,{low}) : fi.lowpass(2,{high}));", x.shape[1] / SR, x)


def drive(x, amount):
    return np.tanh(x * (amount / max(1e-6, np.abs(x).max()))) / np.tanh(amount)


def room(x, size=1.2, wet=0.2, dark=4000, tail=1.0):
    length = x.shape[1] / SR + tail
    return faust(f"process = _,_ <: (_,_), (re.zita_rev1_stereo(12,200,{dark},{size},{size},48000) : *({wet * 5}),*({wet * 5})) :> _,_;", length, x)


def mix(length, *parts):
    """Lays (second, gain, signal) or (second, gain, signal, pan -1..1) parts on one timeline."""
    out = np.zeros((2, n(length)), np.float32)
    for sec, gain, x, *pan in parts:
        at, side = n(sec), pan[0] if pan else 0
        x = x[:, : max(0, out.shape[1] - at)] * gain * np.array([[min(1, 1 - side)], [min(1, 1 + side)]], np.float32)
        out[:, at : at + x.shape[1]] += x
    return out


def save(path, x, peak=0.89, loop=False):
    """Fades the last 20 ms unless it is a loop, sets the peak and writes a file: 24-bit for .wav, 16-bit FLAC for .flac."""
    x = x * (peak / max(1e-6, np.abs(x).max()))
    if not loop:
        x[:, -n(0.02):] *= np.linspace(1, 0, n(0.02), dtype=np.float32)
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", *(["-c:a", "flac", "-sample_fmt", "s16"] if str(path).endswith(".flac") else ["-c:a", "pcm_s24le"]), str(path)], input=x.T.astype(np.float32).tobytes(), check=True)


def render(sounds, out, names, loops=()):
    """Writes each sound to `out` from free recordings, and to the gitignored `out`/local when a Sonniss recording changes it."""
    for name in names or sounds:
        vendor.update(on=False, used=False)
        save(f"{out}/{name}.flac", sounds[name](), loop=name in loops)
        vendor["on"] = VENDOR.is_dir()
        local = sounds[name]() if vendor["on"] else None
        if vendor["used"]:
            save(f"{out}/local/{name}.flac", local, loop=name in loops)
