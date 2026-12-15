"""End-to-end orchestration for one Short: synthesize audio, measure its
real length, then invoke the Remotion CLI to render the final MP4.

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
TRAILING_BUFFER_SECONDS = 1.0
MIN_DURATION_SECONDS = 26.0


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

    vo_path = public_dir / "vo.mp3"
    sfx_path = public_dir / "sfx.wav"

    print(f"[1/3] Synthesizing voiceover for {slot_id}...")
    synthesize_voiceover(props["audio"]["voiceoverText"], vo_path)
    vo_duration = probe_duration_seconds(vo_path)
    audio_duration_frames = round(vo_duration * FPS)
    print(f"      voiceover duration: {vo_duration:.2f}s ({audio_duration_frames} frames)")

    print("[2/3] Building procedural SFX bed...")
    sfx_duration = max(MIN_DURATION_SECONDS, vo_duration + TRAILING_BUFFER_SECONDS)
    hit_timestamps = props["audio"].get("sfxHitTimestampsSec", [0.05, 3.0, 8.0, 13.0, 18.0, 22.0])
    build_sfx(sfx_duration, hit_timestamps, sfx_path)

    render_props = dict(props)
    render_props["audioDurationFrames"] = audio_duration_frames
    render_props_path = output_dir / f"{slot_id}.render-props.json"
    render_props_path.write_text(json.dumps(render_props, indent=2), encoding="utf-8")

    concurrency = max(1, min(4, os.cpu_count() or 2))
    output_path = output_dir / output_name
    print(f"[3/3] Rendering via Remotion (concurrency={concurrency})...")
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
