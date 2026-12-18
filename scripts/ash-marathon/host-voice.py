"""Speaks one short host line with Kokoro for the marathon broadcasts.

Usage: python3 scripts/ash-marathon/host-voice.py --voice af_heart --text "..." --out intro.wav

Operator rule (2026-12-18): the host introduces themselves once per block by
voice, instead of a slide listing the voices.
"""
from __future__ import annotations

import argparse
import warnings

import numpy as np
import soundfile as sf
from kokoro import KPipeline

SAMPLE_RATE = 24000


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--voice", required=True)
    parser.add_argument("--text", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--speed", type=float, default=1.0)
    args = parser.parse_args()
    warnings.filterwarnings("ignore")
    # Kokoro reads the camel-case brand oddly; say it as two words.
    text = args.text.replace("ConferenceHype", "Conference Hype")
    lang = "b" if args.voice.startswith("b") else "a"
    pipeline = KPipeline(lang_code=lang, repo_id="hexgrad/Kokoro-82M")
    chunks = [np.asarray(audio, dtype=np.float32) for _, _, audio in pipeline(text, voice=args.voice, speed=args.speed)]
    if not chunks:
        raise SystemExit("Kokoro returned no audio")
    pause = np.zeros(int(SAMPLE_RATE * 0.25), dtype=np.float32)
    audio = np.concatenate([np.concatenate([chunk, pause]) for chunk in chunks])
    # Half a second of quiet on each side so the line never starts or ends abruptly.
    edge = np.zeros(int(SAMPLE_RATE * 0.5), dtype=np.float32)
    sf.write(args.out, np.concatenate([edge, audio, edge]), SAMPLE_RATE)
    print(f"{args.out}: {len(audio) / SAMPLE_RATE:.1f}s")


if __name__ == "__main__":
    main()
