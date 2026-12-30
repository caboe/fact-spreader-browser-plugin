#!/usr/bin/env python3
"""ElevenLabs TTS (cached) + subtitle cues + procedural ambient music + final audio mix.

Run with promo/.venv/bin/python scripts/make_audio.py
Outputs build/timeline.json and build/final-audio.wav.
Never prints secret values.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import subprocess
import textwrap
import urllib.error
import urllib.request
import wave
from pathlib import Path

import imageio_ffmpeg
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build"
VO_DIR = BUILD / "vo"
SR = 48000


def load_env(path: Path) -> dict[str, str]:
    env: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        key, val = s.split("=", 1)
        val = val.strip().strip('"').strip("'")
        env[key.strip()] = val
    return env


def write_wav(path: Path, samples: np.ndarray, sr: int = SR) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    pcm = np.clip(samples, -1.0, 1.0)
    pcm16 = (pcm * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1 if pcm16.ndim == 1 else pcm16.shape[1])
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm16.tobytes())


def read_wav_mono(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as wf:
        n = wf.getnframes()
        ch = wf.getnchannels()
        raw = wf.readframes(n)
    arr = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if ch > 1:
        arr = arr.reshape(-1, ch).mean(axis=1)
    return arr


def generate_tts(text: str, voice_id: str, model_id: str, api_key: str, out_mp3: Path, speed: float = 1.0) -> dict:
    url = (
        f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/with-timestamps"
        "?output_format=mp3_44100_128"
    )
    payload = {
        "text": text,
        "model_id": model_id,
        "voice_settings": {
            "stability": 0.55,
            "similarity_boost": 0.75,
            "style": 0.12,
            "speed": speed,
        },
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"xi-api-key": api_key, "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=90) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", errors="replace")[:400]
        raise RuntimeError(f"ElevenLabs HTTP {e.code}: {detail}") from e

    import base64

    out_mp3.write_bytes(base64.b64decode(data["audio_base64"]))
    return {
        "alignment": data.get("alignment"),
        "normalized_alignment": data.get("normalized_alignment"),
    }


def words_from_alignment(align: dict) -> list[tuple[str, float, float]]:
    chars = align["characters"]
    starts = align["character_start_times_seconds"]
    ends = align["character_end_times_seconds"]
    words: list[tuple[str, float, float]] = []
    cur = ""
    w_start = 0.0
    w_end = 0.0
    for c, s, e in zip(chars, starts, ends):
        if c.isspace():
            if cur:
                words.append((cur, w_start, w_end))
                cur = ""
        else:
            if not cur:
                w_start = s
            cur += c
            w_end = e
    if cur:
        words.append((cur, w_start, w_end))
    return words


def build_cues(words: list[tuple[str, float, float]]) -> list[tuple[float, float, str]]:
    """Group words into readable 1-2 line subtitle cues."""
    cues: list[list] = []
    group: list[tuple[str, float, float]] = []
    group_chars = 0

    def flush() -> None:
        nonlocal group, group_chars
        if not group:
            return
        text = " ".join(w[0] for w in group)
        if len(text) <= 62:
            wrapped_text = text
        else:
            # Balanced two-line split around a space near the middle
            mid = len(text) // 2
            spaces = [i for i, ch in enumerate(text) if ch == " "]
            best = min(spaces, key=lambda i: abs(i - mid))
            l1, l2 = text[:best], text[best + 1 :]
            wrapped_text = l1 + "\n" + l2
        cues.append([group[0][1], group[-1][2], wrapped_text])
        group = []
        group_chars = 0

    for w in words:
        if group and (group_chars + 1 + len(w[0]) > 78 or (w[1] - group[0][1] > 4.2)):
            flush()
        group.append(w)
        group_chars += len(w[0]) + (1 if group_chars else 0)
        # Prefer phrase breaks after punctuation once cue is substantial
        if w[0].endswith((".", "?", ":", ",")) and group_chars >= 32:
            flush()
    flush()

    # Merge tiny trailing groups (e.g. single orphan words) into the previous cue
    merged: list[list] = []
    for c in cues:
        word_count = len(c[2].replace('\n', ' ').split())
        char_count = len(c[2].replace('\n', ' '))
        if merged and (word_count <= 2 or char_count < 15):
            prev_words = merged[-1][2].replace('\n', ' ')
            joined = prev_words + " " + c[2].replace('\n', ' ')
            mid = len(joined) // 2
            spaces = [i for i, ch in enumerate(joined) if ch == ' ']
            if len(joined) > 56 and spaces:
                best = min(spaces, key=lambda i: abs(i - mid))
                joined = joined[:best] + '\n' + joined[best + 1:]
            merged[-1][2] = joined
            merged[-1][1] = c[1]
        else:
            merged.append(c)
    cues = merged

    # Prevent overlaps and enforce a minimum display duration
    fixed: list[list] = []
    for i, (s, e, t) in enumerate(cues):
        if i > 0 and s < fixed[-1][1] + 0.04:
            s = fixed[-1][1] + 0.04
        e = max(e + 0.18, s + 0.45)
        if i + 1 < len(cues) and e > cues[i + 1][0] - 0.04:
            e = max(s + 0.25, cues[i + 1][0] - 0.04)
        fixed.append([s, e, t])
    return [(s, e, t) for s, e, t in fixed]


def synth_music(duration: float, seed: int = 7) -> np.ndarray:
    """Gentle marimba + warm pad ambient track, stereo 48kHz."""
    n = int((duration + 0.5) * SR)
    out_l = np.zeros(n, dtype=np.float64)
    out_r = np.zeros(n, dtype=np.float64)

    bpm = 96.0
    beat = 60.0 / bpm
    bar_len = 4 * beat  # 2.5 s
    # Warm progression: Cmaj9 -> Am9 -> Fmaj9 -> G6add9 (frequencies in Hz)
    chords = [
        [130.81, 164.81, 196.00, 246.94, 293.66],
        [110.00, 130.81, 164.81, 196.00, 246.94],
        [87.31, 110.00, 130.81, 164.81, 196.00],
        [98.00, 123.47, 146.83, 164.81, 220.00],
    ]
    n_bars = int(math.ceil((duration + 0.5) / bar_len)) + 1

    for bar in range(n_bars):
        t0 = bar * bar_len
        chord = chords[bar % len(chords)]
        i0 = int(t0 * SR)
        i1 = min(n, int((t0 + bar_len) * SR))
        if i1 <= i0:
            continue
        t = np.arange(i1 - i0) / SR
        env = np.minimum(1.0, t / 0.55) * np.minimum(1.0, (bar_len - t) / 0.75)
        env = np.clip(env, 0.0, 1.0) ** 1.4
        pad_l = np.zeros_like(t)
        pad_r = np.zeros_like(t)
        for k, f in enumerate(chord):
            # Higher chord tones slightly quieter for warm low-mid bed
            amp = 0.042 if k < 4 else 0.028
            pad_l += amp * (
                np.sin(2 * np.pi * f * 0.9985 * t) + 0.22 * np.sin(4 * np.pi * f * 0.9985 * t)
            )
            pad_r += amp * (
                np.sin(2 * np.pi * f * 1.0015 * t + 0.4) + 0.22 * np.sin(4 * np.pi * f * 1.0015 * t)
            )
        out_l[i0:i1] += pad_l * env
        out_r[i0:i1] += pad_r * env

    # Sparse pentatonic marimba plucks with ping-pong echo
    scale = [523.25, 587.33, 659.25, 783.99, 880.00, 1046.50]  # C5 D5 E5 G5 A5 C6
    pattern = [0, 2, 4, 3, 1, 4, 2, 5, 4, 2, 1, 3]  # scale indices per half-bar step
    rng = np.random.default_rng(seed)
    step = beat / 2.0  # eighth note = 0.3125s
    note_times: list[tuple[float, int, float]] = []
    idx = 0
    t = 0.25
    while t < duration - 1.5:
        # Play notes mainly on the 8-note phrase grid with small rests
        slot = idx % 8
        if slot in (0, 3, 4, 6) or (slot == 2 and rng.random() < 0.5):
            note = pattern[(idx // 8 + idx) % len(pattern)] % len(scale)
            vel = 0.085 if slot == 0 else 0.06
            note_times.append((t, note, vel))
        idx += 1
        t = idx * step + 0.25

    for nt, ni, vel in note_times:
        f = scale[ni]
        length = 1.3
        i0 = int(nt * SR)
        i1 = min(n, i0 + int(length * SR))
        tt = np.arange(i1 - i0) / SR
        sig = vel * (
            np.exp(-tt * 3.6) * np.sin(2 * np.pi * f * tt)
            + 0.32 * np.exp(-tt * 11.0) * np.sin(2 * np.pi * 2 * f * tt)
            + 0.10 * np.exp(-tt * 22.0) * np.sin(2 * np.pi * 3.98 * f * tt)
        )
        attack = np.minimum(1.0, tt / 0.004)
        sig *= attack
        # Main note slightly right-biased, echo to left and back to right
        for delay_s, gain, pan_l, pan_r in [
            (0.0, 1.0, 0.55, 0.45),
            (beat * 0.75, 0.34, 0.8, 0.2),
            (beat * 1.5, 0.15, 0.25, 0.75),
        ]:
            j0 = int((nt + delay_s) * SR)
            j1 = min(n, j0 + len(sig))
            if j1 <= j0:
                continue
            s_part = sig[: j1 - j0]
            out_l[j0:j1] += s_part * gain * pan_l
            out_r[j0:j1] += s_part * gain * pan_r

    music = np.stack([out_l, out_r], axis=1)
    # Normalize music to gentle background RMS (~ -24 dBFS)
    rms = float(np.sqrt(np.mean(music**2))) or 1e-9
    music *= 0.062 / rms
    # Fade in and out
    fade_in = np.minimum(1.0, np.arange(n) / (1.2 * SR))[:, None]
    fade_out = np.clip((n - np.arange(n)) / (3.0 * SR), 0.0, 1.0)[:, None]
    return music * fade_in * fade_out


def smooth_envelope(x: np.ndarray, window_samples: int) -> np.ndarray:
    if window_samples % 2 == 0:
        window_samples += 1
    half = window_samples // 2
    pad = np.pad(x, (half, half), mode="edge")
    cs = np.concatenate(([0.0], np.cumsum(pad)))
    return (cs[window_samples:] - cs[:-window_samples]) / window_samples


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--segments", type=Path, default=ROOT / "voiceover.json")
    parser.add_argument("--vo-dir", type=Path, default=BUILD / "vo")
    parser.add_argument("--timeline", type=Path, default=BUILD / "timeline.json")
    parser.add_argument("--audio-out", type=Path, default=BUILD / "final-audio.wav")
    parser.add_argument("--music-seed", type=int, default=7)
    parser.add_argument("--speed", type=float, default=1.0)
    args = parser.parse_args()

    env = load_env(ROOT / ".env")
    api_key = env.get("ELEVENLABS_API_KEY", "")
    voice_id = env.get("ELEVENLABS_VOICE_ID", "")
    model_id = env.get("ELEVENLABS_MODEL_ID", "eleven_multilingual_v2")
    if not api_key or not voice_id:
        raise SystemExit("Missing ELEVENLABS_API_KEY or ELEVENLABS_VOICE_ID in promo/.env")

    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    vo_dir = args.vo_dir
    vo_dir.mkdir(parents=True, exist_ok=True)
    segments = json.loads(args.segments.read_text(encoding="utf-8"))

    timeline_scenes = []
    all_cues: list[dict] = []
    cursor_t = 0.0
    clips: list[tuple[float, Path]] = []

    for seg in segments:
        cache_path = vo_dir / f"{seg['id']}.json"
        mp3_path = vo_dir / f"{seg['id']}.mp3"
        wav_path = vo_dir / f"{seg['id']}.wav"

        signature = hashlib.sha256(f"{seg['text']}|{voice_id}|{model_id}|{args.speed}".encode()).hexdigest()
        cached = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.exists() else None
        if cached and cached.get("signature") == signature and mp3_path.exists():
            print(f"[tts] {seg['id']}: cache hit")
            align = cached["alignment"]
        else:
            print(f"[tts] {seg['id']}: generating via ElevenLabs...")
            tts_data = generate_tts(seg["text"], voice_id, model_id, api_key, mp3_path, speed=args.speed)
            align = tts_data.get("alignment") or tts_data.get("normalized_alignment")
            if not align:
                raise RuntimeError(f"No alignment returned for {seg['id']}")
            cache_path.write_text(
                json.dumps({"signature": signature, "alignment": align}, indent=2), encoding="utf-8"
            )

        subprocess.run(
            [ffmpeg, "-y", "-loglevel", "error", "-i", str(mp3_path), "-ar", str(SR), "-ac", "1", "-c:a", "pcm_s16le", str(wav_path)],
            check=True,
        )
        with wave.open(str(wav_path), "rb") as wf:
            audio_dur = wf.getnframes() / SR

        scene_start = cursor_t
        audio_abs = scene_start + seg["audioStart"]
        scene_dur = max(audio_abs - scene_start + audio_dur + seg["tailPad"], seg["minSceneDur"])
        scene_end = scene_start + scene_dur
        cursor_t = scene_end

        timeline_scenes.append(
            {
                "id": seg["id"],
                "scene": seg["scene"],
                "start": round(scene_start, 4),
                "end": round(scene_end, 4),
                "duration": round(scene_dur, 4),
                "audioStartAbs": round(audio_abs, 4),
                "audioDuration": round(audio_dur, 4),
            }
        )
        clips.append((audio_abs, wav_path))

        words = words_from_alignment(align)
        for cs, ce, text in build_cues(words):
            abs_s = audio_abs + cs
            abs_e = min(scene_end - 0.10, audio_abs + ce)
            if abs_s < scene_end - 0.45:
                all_cues.append(
                    {
                        "start": round(abs_s, 3),
                        "end": round(max(abs_s + 0.35, abs_e), 3),
                        "text": text,
                        "scene": seg["scene"],
                    }
                )

    total_duration = round(cursor_t, 4)
    timeline = {
        "fps": 30,
        "width": 1920,
        "height": 1080,
        "totalDuration": total_duration,
        "totalFrames": math.ceil(total_duration * 30),
        "scenes": timeline_scenes,
        "subtitles": all_cues,
    }
    args.timeline.write_text(json.dumps(timeline, indent=2), encoding="utf-8")

    # Assemble voice track + background music with sidechain ducking
    n_total = int(round(total_duration * SR))
    voice = np.zeros(n_total, dtype=np.float64)
    for offset_s, wav_path in clips:
        audio = read_wav_mono(wav_path).astype(np.float64)
        peak = float(np.max(np.abs(audio))) or 1.0
        audio *= 0.86 / peak  # consistent clip peak
        i0 = int(round(offset_s * SR))
        i1 = min(n_total, i0 + len(audio))
        voice[i0:i1] += audio[: i1 - i0]

    music = synth_music(total_duration, args.music_seed)[:n_total]
    voice_st = np.stack([voice, voice], axis=1)

    # Sidechain envelope: reduce music to 38% while voice is active, smooth over 250 ms
    mono_abs = np.abs(voice)
    # Fast moving mean of squared signal
    win = 960  # 20 ms
    padded = np.pad(mono_abs**2, (win // 2, win // 2), mode="constant")
    cs = np.concatenate(([0.0], np.cumsum(padded)))
    sq_mean = (cs[win:] - cs[:-win])[:n_total] / win
    speaking = (np.sqrt(sq_mean) > 0.012).astype(np.float64)
    smooth = smooth_envelope(smooth_envelope(speaking, int(0.12 * SR)), int(0.28 * SR))
    music_gain = 1.0 - 0.62 * np.clip(smooth, 0.0, 1.0)
    music_ducked = music * music_gain[:, None]

    mix = voice_st + music_ducked * 1.25
    peak = float(np.max(np.abs(mix))) or 1.0
    if peak > 0.95:
        mix *= 0.95 / peak
    write_wav(args.audio_out, mix, SR)

    print(f"Timeline: {total_duration:.2f}s, {timeline['totalFrames']} frames, {len(all_cues)} subtitle cues")
    for s in timeline_scenes:
        print(
            f"  Scene {s['scene']}: {s['start']:.2f}s - {s['end']:.2f}s "
            f"(audio {s['audioDuration']:.2f}s @ {s['audioStartAbs']:.2f}s)"
        )


if __name__ == "__main__":
    main()
