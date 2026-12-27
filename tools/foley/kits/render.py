# /// script
# requires-python = ">=3.12,<3.15"
# dependencies = ["dawdreamer==0.9.0", "numpy", "pedalboard==0.9.26"]
# ///
"""Render per-kit studio sounds. usage: uv run tools/foley/kits/render.py OUT [name ...]"""
import functools
import sys
from pathlib import Path

FOLEY_DIR = str(Path(__file__).resolve().parent.parent)
if FOLEY_DIR not in sys.path:
    sys.path.insert(0, FOLEY_DIR)

from bench import render
from kits import SOUNDS
from kits._common import narrow

if __name__ == "__main__":
    out, *names = sys.argv[1:]
    render({name: functools.partial(narrow, make) for name, make in SOUNDS.items()}, out, names)
