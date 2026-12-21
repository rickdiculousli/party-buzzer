import json
import os
import re
import sys

import mlx.core as mx
from parakeet_mlx import boost, from_pretrained
from parakeet_mlx.audio import get_logmel, load_audio
from parakeet_mlx.parakeet import Beam, DecodingConfig

MODEL_ID = os.environ.get("PARAKEET_MODEL", "mlx-community/parakeet-tdt-0.6b-v2")
PAD_SEC = 0.5
BOOST_WEIGHT = 1.5
BEAM_SIZE = 5
MIN_HINT_LEN = 4
STOP_HINTS = frozenset(
    {
        "that",
        "this",
        "with",
        "from",
        "they",
        "them",
        "have",
        "were",
        "been",
        "what",
        "when",
        "where",
        "which",
        "their",
        "there",
        "about",
    }
)


def emit(obj: dict) -> None:
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def hint_weights(hints: list[str] | None) -> dict[str, float]:
    if not hints:
        return {}
    weights: dict[str, float] = {}
    for phrase in hints:
        low = phrase.lower()
        for word in re.findall(r"[a-z0-9]+", low):
            if len(word) >= MIN_HINT_LEN and word not in STOP_HINTS:
                weights[word] = BOOST_WEIGHT
        joined = re.sub(r"[^a-z0-9]+", "", low)
        if len(joined) >= MIN_HINT_LEN and joined not in STOP_HINTS and "-" in low:
            weights[joined] = BOOST_WEIGHT
    return weights


def build_config(model, hints: list[str] | None) -> DecodingConfig:
    weights = hint_weights(hints)
    if not weights:
        return DecodingConfig(decoding=Beam(beam_size=BEAM_SIZE))
    machine = boost.premap(str.lower, boost.words(weights))
    lifted = boost.lift(machine, model.vocabulary)
    return DecodingConfig(decoding=Beam(beam_size=BEAM_SIZE, booster=lifted))


def main() -> None:
    check_only = "--check" in sys.argv[1:]
    model = from_pretrained(MODEL_ID)
    rate = model.preprocessor_config.sample_rate
    pad = mx.zeros((int(PAD_SEC * rate),), dtype=mx.float32)

    if check_only:
        emit({"ready": True, "model": MODEL_ID})
        return

    warm_mel = get_logmel(pad, model.preprocessor_config)
    model.generate(warm_mel, decoding_config=DecodingConfig(decoding=Beam(beam_size=BEAM_SIZE)))
    emit({"ready": True, "model": MODEL_ID})

    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            wav = req["wav"]
            hints = req.get("hints") or []
            audio = load_audio(wav, rate)
            padded = mx.concatenate([pad, audio, pad])
            mel = get_logmel(padded, model.preprocessor_config)
            cfg = build_config(model, hints)
            res = model.generate(mel, decoding_config=cfg)
            text = res[0].text.strip() if res else ""
            emit({"id": req_id, "text": text})
        except Exception as exc:
            emit({"id": req_id, "text": "", "error": str(exc)})


if __name__ == "__main__":
    main()
