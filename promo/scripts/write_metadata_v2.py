#!/usr/bin/env python3
"""Write YouTube title/description with exact chapter timestamps for video 2."""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    tl = json.loads((ROOT / "build" / "timeline-v2.json").read_text(encoding="utf-8"))
    labels = {
        1: "Install Fact Spreader",
        2: "Welcome & how your endpoint works",
        3: "Choose an endpoint template",
        4: "Paste your API key",
        5: "Pick a fast model",
        6: "Test & save your endpoint",
        7: "Local models (Ollama / LM Studio & CORS)",
        8: "Interface languages",
        9: "Default role & answer length",
        10: "Your first fact check",
        11: "Links",
    }
    chapter_lines = []
    for s in tl["scenes"]:
        sec = int(s["start"])
        chapter_lines.append(f"{sec // 60}:{sec % 60:02d} {labels[s['scene']]}")

    meta = f"""Title:
Fact Spreader Setup – Install & Connect Your AI Endpoint (Chrome & Firefox)

Description:
Fact Spreader connects to the AI endpoint you choose – ChatGPT/OpenAI, OpenRouter, Anthropic, Gemini, Mistral, or local models via Ollama and LM Studio. No Fact Spreader account needed: your API key is stored locally in your browser and requests go only to your configured provider.

Links:
• Chrome Web Store: https://chromewebstore.google.com/detail/fact-spreader/jikiecjhdofccpaejidggiiiejogemni
• Firefox Add-ons: https://addons.mozilla.org/firefox/addon/fact-spreader/
• GitHub (open source): https://github.com/caboe/fact-spreader-browser-plugin

Chapters:
{chr(10).join(chapter_lines)}

See it in action: watch Video 1 (your first fact check) – link it on the YouTube end screen and pin a comment once uploaded.
"""
    out = ROOT / "output" / "youtube-metadata-v2-en.txt"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(meta, encoding="utf-8")
    print(f"Wrote {out}")


if __name__ == "__main__":
    main()
