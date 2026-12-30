#!/usr/bin/env python3
"""Mux captured frames + mixed audio into the final MP4 and export SRT/metadata."""

from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path

import imageio_ffmpeg

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build"
OUT = ROOT / "output"


def fmt_srt_time(t: float) -> str:
    ms = int(round(t * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--frames-dir", type=Path, default=BUILD / "frames")
    parser.add_argument("--timeline", type=Path, default=BUILD / "timeline.json")
    parser.add_argument("--audio", type=Path, default=BUILD / "final-audio.wav")
    parser.add_argument("--out-name", default="fact-spreader-video-1-en")
    parser.add_argument("--meta-file", type=Path, default=None)
    args = parser.parse_args()
    timeline = json.loads(args.timeline.read_text(encoding="utf-8"))
    total_frames = timeline["totalFrames"]
    duration = total_frames / timeline["fps"]

    missing = [
        i
        for i in range(total_frames)
        if not (args.frames_dir / f"frame_{i:05d}.jpg").exists()
    ]
    if missing:
        raise SystemExit(f"Missing {len(missing)} frame files (first: {missing[:5]})")

    OUT.mkdir(parents=True, exist_ok=True)
    mp4 = OUT / f"{args.out_name}.mp4"
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()

    cmd = [
        ffmpeg,
        "-y",
        "-framerate",
        str(timeline["fps"]),
        "-start_number",
        "0",
        "-i",
        str(args.frames_dir / "frame_%05d.jpg"),
        "-i",
        str(args.audio),
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "libx264",
        "-preset",
        "slow",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-profile:v",
        "high",
        "-r",
        str(timeline["fps"]),
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-ar",
        "48000",
        "-movflags",
        "+faststart",
        "-t",
        f"{duration:.4f}",
        str(mp4),
    ]
    print("Running ffmpeg mux...")
    subprocess.run(cmd, check=True, capture_output=True, text=True)

    srt_lines = []
    for i, cue in enumerate(timeline["subtitles"], start=1):
        if cue["scene"] in (8,) and args.out_name == "fact-spreader-video-1-en" or (args.out_name != "fact-spreader-video-1-en" and cue["scene"] == max(c["scene"] for c in timeline["subtitles"])):
            continue
        srt_lines.append(f"{i}\n{fmt_srt_time(cue['start'])} --> {fmt_srt_time(cue['end'])}\n{cue['text']}\n")
    (OUT / f"{args.out_name}.srt").write_text("\n".join(srt_lines), encoding="utf-8")

    meta = """Title:
Fact Spreader – Check Dubious Social Media Claims in Seconds (Chrome & Firefox Extension)

Description:
Saw a questionable claim on social media? With Fact Spreader you can select any passage on the page, run an AI fact-check with your own configured model, and copy the verdict straight into a reply.

Links:
• Chrome Web Store: https://chromewebstore.google.com/detail/fact-spreader/jikiecjhdofccpaejidggiiiejogemni
• Firefox Add-ons: https://addons.mozilla.org/firefox/addon/fact-spreader/
• GitHub (open source): https://github.com/caboe/fact-spreader-browser-plugin

Fact Spreader works with your own LLM endpoint (OpenAI-compatible, Anthropic, Gemini, Ollama, LM Studio and more). Setup and configuration are shown in our second video.
"""
    if args.meta_file:
        (OUT / f"{args.meta_file.stem}-en.txt").write_text(args.meta_file.read_text(encoding="utf-8"), encoding="utf-8")
    elif args.out_name == "fact-spreader-video-1-en":
        (OUT / "youtube-metadata.txt").write_text(meta, encoding="utf-8")
    print(f"Done: {mp4} ({mp4.stat().st_size / 1e6:.1f} MB, {duration:.2f}s)")


if __name__ == "__main__":
    main()
