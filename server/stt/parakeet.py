import json
import os
import sys

import mlx.core as mx
import numpy as np
from parakeet_mlx import from_pretrained
from parakeet_mlx.audio import get_logmel, load_audio
from parakeet_mlx.parakeet import DecodingConfig, Greedy

MODEL_ID = os.environ.get("PARAKEET_MODEL", "mlx-community/parakeet-tdt-0.6b-v2")
PAD_SEC = 0.5
GATE_DB = 14.0
MIN_SPEECH_RMS = 0.004
MIN_BLEED_RMS = 0.008


def emit(obj: dict) -> None:
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


def isolate_loudest(audio: np.ndarray, rate: int) -> np.ndarray:
    n = len(audio)
    frame = max(1, int(rate * 0.02))
    hop = max(1, int(rate * 0.01))
    if n < frame:
        return audio
    count = 1 + (n - frame) // hop
    idx = np.arange(frame)[None, :] + np.arange(count)[:, None] * hop
    rms = np.sqrt(np.mean(audio[idx] ** 2, axis=1) + 1e-12)
    med_w = min(7, count)
    if med_w >= 3:
        pad_l = med_w // 2
        pad_r = med_w - 1 - pad_l
        win = np.lib.stride_tricks.sliding_window_view(np.pad(rms, (pad_l, pad_r), mode="edge"), med_w)
        sustained = np.median(win, axis=1)
    else:
        sustained = rms
    ref = float(np.max(sustained))
    if ref < MIN_SPEECH_RMS:
        return np.zeros(n, dtype=np.float32)

    thresh = ref * (10.0 ** (-GATE_DB / 20.0))
    active = sustained >= thresh
    if not np.any(active):
        return audio

    kept = np.zeros(count, dtype=bool)
    for i in np.flatnonzero(active):
        kept[max(0, i - 18) : min(count, i + 23)] = True

    if np.all(kept) or float(np.max(sustained[~kept])) < MIN_BLEED_RMS:
        return audio

    mask = np.zeros(n, dtype=np.float32)
    for i in np.flatnonzero(kept):
        mask[i * hop : min(n, i * hop + frame)] = 1.0

    fade = max(1, int(rate * 0.025))
    kernel = np.ones(fade, dtype=np.float32) / fade
    mask = np.convolve(mask, kernel, mode="same")
    return (audio * mask).astype(np.float32)


def main() -> None:
    check_only = "--check" in sys.argv[1:]
    model = from_pretrained(MODEL_ID)
    rate = model.preprocessor_config.sample_rate
    pad = mx.zeros((int(PAD_SEC * rate),), dtype=mx.float32)
    cfg = DecodingConfig(decoding=Greedy())

    if check_only:
        emit({"ready": True, "model": MODEL_ID})
        return

    warm_mel = get_logmel(pad, model.preprocessor_config)
    model.generate(warm_mel, decoding_config=cfg)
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
            audio = load_audio(wav, rate)
            gated = mx.array(isolate_loudest(np.asarray(audio, dtype=np.float32), rate), dtype=mx.float32)
            padded = mx.concatenate([pad, gated, pad])
            mel = get_logmel(padded, model.preprocessor_config)
            res = model.generate(mel, decoding_config=cfg)
            text = res[0].text.strip() if res else ""
            emit({"id": req_id, "text": text})
        except Exception as exc:
            emit({"id": req_id, "text": "", "error": str(exc)})


if __name__ == "__main__":
    main()
