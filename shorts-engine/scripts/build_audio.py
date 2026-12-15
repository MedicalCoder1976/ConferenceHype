"""Audio primitives shared by render_short.py: per-slide neural TTS
synthesis (with retry on transient connection drops) and the procedural
broadcast SFX bed.

Narration is synthesized one slide at a time (not as one combined block) so
each slide's on-screen duration can be sized to match its own real spoken
length -- see render_short.py, which is the actual entry point.
"""
from __future__ import annotations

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
