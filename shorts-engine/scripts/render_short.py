"""End-to-end orchestration for one Short: synthesize each slide's narration
separately, size that slide's on-screen duration to its real spoken length,
build the SFX bed with hits timed to the real slide boundaries, then invoke
the Remotion CLI to render the final MP4.

This only renders the video file -- it never touches YouTube. Uploading is a
deliberately separate, main-repo step (scripts/upload-short.ts) that reuses
the production YouTube upload code instead of duplicating it here.

Usage:
    python render_short.py <content/some-short.json> [output_name.mp4]
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from build_audio import build_sfx, probe_duration_seconds, synthesize_voiceover  # noqa: E402

ENGINE_ROOT = Path(__file__).resolve().parent.parent
FPS = 60
SLIDE_KEYS = ["slide1Text", "slide2Text", "slide3Text", "slide4Text", "slide5Text", "slide6Text"]
# Floor so a slide with very short narration still holds long enough for its
# pop-in animation to play and for a viewer to actually read it.
MIN_SLIDE_DURATION_SECONDS = 2.2
# Breathing room after each slide's own speech ends, before the next slide's
# audio starts -- the continuous SFX bed covers this gap so it never reads
# as dead silence.
SLIDE_GAP_SECONDS = 0.3
# Extra tail after the final slide's speech, so the video doesn't cut the
# instant the last word ends.
TRAILING_BUFFER_SECONDS = 0.75


def resolve_npx() -> str:
    npx = shutil.which("npx")
    if not npx:
        raise RuntimeError("npx (Node.js) is not installed or not on PATH -- required to run the Remotion CLI.")
    return npx


def main() -> None:
    if len(sys.argv) < 2:
        print("Usage: python render_short.py <content.json> [output_name.mp4]", file=sys.stderr)
        sys.exit(1)

    content_path = Path(sys.argv[1]).resolve()
    props = json.loads(content_path.read_text(encoding="utf-8"))
    slot_id = props["meta"]["slotId"]
    output_name = sys.argv[2] if len(sys.argv) > 2 else f"{slot_id}.mp4"

    public_dir = ENGINE_ROOT / "public"
    output_dir = ENGINE_ROOT / "output"
    public_dir.mkdir(parents=True, exist_ok=True)
    output_dir.mkdir(parents=True, exist_ok=True)

    print(f"[1/3] Synthesizing {len(SLIDE_KEYS)} per-slide voiceover clips for {slot_id}...")
    speech_seconds: list[float] = []
    for index, key in enumerate(SLIDE_KEYS, start=1):
        text = props["audio"][key]
        vo_path = public_dir / f"vo_slide{index}.mp3"
        synthesize_voiceover(text, vo_path)
        duration = probe_duration_seconds(vo_path)
        speech_seconds.append(duration)
        print(f"      slide {index}: {duration:.2f}s of speech -- \"{text[:60]}{'...' if len(text) > 60 else ''}\"")

    slide_seconds: list[float] = []
    for index, speech in enumerate(speech_seconds):
        is_last = index == len(speech_seconds) - 1
        buffer_seconds = TRAILING_BUFFER_SECONDS if is_last else SLIDE_GAP_SECONDS
        slide_seconds.append(max(MIN_SLIDE_DURATION_SECONDS, speech + buffer_seconds))
    slide_frames = [round(seconds * FPS) for seconds in slide_seconds]

    hit_timestamps: list[float] = []
    cumulative = 0.0
    for seconds in slide_seconds:
        hit_timestamps.append(cumulative)
        cumulative += seconds
    total_duration = cumulative

    print(f"[2/3] Building SFX bed ({total_duration:.2f}s, hits at {[round(t, 2) for t in hit_timestamps]})...")
    sfx_path = public_dir / "sfx.wav"
    build_sfx(total_duration, hit_timestamps, sfx_path)

    render_props = dict(props)
    render_props["slideDurationsFrames"] = slide_frames
    render_props_path = output_dir / f"{slot_id}.render-props.json"
    render_props_path.write_text(json.dumps(render_props, indent=2), encoding="utf-8")

    concurrency = max(1, min(4, os.cpu_count() or 2))
    output_path = output_dir / output_name
    print(f"[3/3] Rendering via Remotion (concurrency={concurrency}, {sum(slide_frames)} frames total)...")
    npx = resolve_npx()
    subprocess.run(
        [
            npx, "remotion", "render", "src/index.ts", "ConferenceHypeShort",
            str(output_path),
            f"--props={render_props_path}",
            f"--concurrency={concurrency}"
        ],
        check=True,
        cwd=str(ENGINE_ROOT)
    )

    upload_manifest = {
        "slotId": slot_id,
        "videoPath": str(output_path),
        "youtubeTitle": props["meta"]["youtubeTitle"],
        "youtubeDescription": props["meta"]["youtubeDescription"],
        "hashtags": props["meta"]["hashtags"],
        "relatedVideoTitle": props["meta"]["relatedVideoTitle"],
        "relatedVideoUrl": props["meta"]["relatedVideoUrl"]
    }
    manifest_path = output_dir / f"{slot_id}_upload.json"
    manifest_path.write_text(json.dumps(upload_manifest, indent=2), encoding="utf-8")

    print(f"Done. Rendered: {output_path}")
    print(f"Upload manifest: {manifest_path}")


if __name__ == "__main__":
    main()
