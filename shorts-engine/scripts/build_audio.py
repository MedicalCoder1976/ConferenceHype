"""Builds the two deterministic audio tracks for one Short from a ShortProps
JSON file: public/vo.mp3 (neural TTS voiceover) and public/sfx.wav
(procedural broadcast sound design). Also writes public/audio_meta.json with
the measured voiceover duration so render_short.py can stretch the final
slide to cover the real narration length instead of a fixed guess.

Usage:
    python build_audio.py <props.json> <public_dir>
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from scipy.io import wavfile

VOICE = "en-US-AndrewNeural"
RATE = "+6%"
SAMPLE_RATE = 44100
MIN_DURATION_SECONDS = 26.0
TRAILING_BUFFER_SECONDS = 1.0
TTS_MAX_ATTEMPTS = 4
TTS_RETRY_BACKOFF_SECONDS = 5.0


def synthesize_voiceover(text: str, out_path: Path) -> None:
    # Argument list, never a shell string -- medical narration routinely
    # contains hyphens, percent signs, and apostrophes that break shell
    # quoting if interpolated into a command string instead.
    edge_tts = shutil.which("edge-tts")
    if not edge_tts:
        raise RuntimeError("edge-tts is not installed or not on PATH. Run: pip install -r requirements.txt")

    # edge-tts is an unofficial client around Microsoft Edge's TTS service and
    # intermittently drops the connection before sending audio (seen on
    # GitHub-hosted runner IPs) -- retry a few times with backoff before
    # giving up, since a second attempt from the same process routinely
    # succeeds.
    last_error: subprocess.CalledProcessError | None = None
    for attempt in range(1, TTS_MAX_ATTEMPTS + 1):
        try:
            subprocess.run(
                [edge_tts, "--voice", VOICE, "--rate", RATE, "--text", text, "--write-media", str(out_path)],
                check=True
            )
            return
        except subprocess.CalledProcessError as error:
            last_error = error
            if attempt < TTS_MAX_ATTEMPTS:
                wait_seconds = TTS_RETRY_BACKOFF_SECONDS * attempt
                print(f"edge-tts attempt {attempt}/{TTS_MAX_ATTEMPTS} failed, retrying in {wait_seconds:.0f}s...", file=sys.stderr)
                time.sleep(wait_seconds)
    raise RuntimeError(f"edge-tts failed after {TTS_MAX_ATTEMPTS} attempts") from last_error


def probe_duration_seconds(media_path: Path) -> float:
    ffprobe = shutil.which("ffprobe")
    if not ffprobe:
        raise RuntimeError("ffprobe is not installed or not on PATH (ships with ffmpeg).")
    result = subprocess.run(
        [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(media_path)],
        check=True,
        capture_output=True,
        text=True
    )
    return float(result.stdout.strip())


def build_sfx(duration_seconds: float, hit_timestamps: list[float], out_path: Path) -> None:
    sample_count = int(duration_seconds * SAMPLE_RATE)
    t = np.arange(sample_count) / SAMPLE_RATE

    # Continuous low ambient bed so there is never sterile digital silence
    # between sentences -- a slow 0.5Hz swell keeps it from reading as a
    # static drone under a full-length narration.
    bed = 0.025 * np.sin(2 * np.pi * 55 * t) * (0.7 + 0.3 * np.sin(2 * np.pi * 0.5 * t))

    mix = bed.copy()
    for hit_time in hit_timestamps:
        if hit_time >= duration_seconds:
            continue
        hit_samples = int(0.35 * SAMPLE_RATE)
        start = int(hit_time * SAMPLE_RATE)
        end = min(sample_count, start + hit_samples)
        lt = np.arange(end - start) / SAMPLE_RATE
        freq = 92 * np.exp(-lt * 6.5) + 38
        phase = 2 * np.pi * np.cumsum(freq) / SAMPLE_RATE
        envelope = 0.30 * np.exp(-lt * 9) * np.sin(np.pi * np.minimum(lt / 0.015, 1.0))
        mix[start:end] += envelope * np.sin(phase)

    stereo = np.column_stack([mix, mix])
    clipped = np.clip(stereo, -1.0, 1.0)
    pcm16 = (clipped * 32767).astype(np.int16)
    wavfile.write(out_path, SAMPLE_RATE, pcm16)


def main() -> None:
    if len(sys.argv) != 3:
        print("Usage: python build_audio.py <props.json> <public_dir>", file=sys.stderr)
        sys.exit(1)

    props_path = Path(sys.argv[1])
    public_dir = Path(sys.argv[2])
    public_dir.mkdir(parents=True, exist_ok=True)

    props = json.loads(props_path.read_text(encoding="utf-8"))
    voiceover_text = props["audio"]["voiceoverText"]
    hit_timestamps = props["audio"].get("sfxHitTimestampsSec", [0.05, 3.0, 8.0, 13.0, 18.0, 22.0])

    vo_path = public_dir / "vo.mp3"
    sfx_path = public_dir / "sfx.wav"

    synthesize_voiceover(voiceover_text, vo_path)
    vo_duration = probe_duration_seconds(vo_path)

    sfx_duration = max(MIN_DURATION_SECONDS, vo_duration + TRAILING_BUFFER_SECONDS)
    build_sfx(sfx_duration, hit_timestamps, sfx_path)

    meta = {
        "voiceoverDurationSeconds": vo_duration,
        "sfxDurationSeconds": sfx_duration
    }
    (public_dir / "audio_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(json.dumps(meta))


if __name__ == "__main__":
    main()
