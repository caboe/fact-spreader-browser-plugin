# Fact Spreader – Promo-Video-Pipeline (Video 1, EN)

Automatisierte Produktion von Promo-Video 1:
Playwright-Aufnahme der echten Browser-Extension (`work/dist-chrome`) über der lokalen Pseudoplattform „Pulse“ (`http://localhost:4173`), ElevenLabs-Voiceover (`eleven_multilingual_v2`, Stimme aus `promo/.env`), deterministisches lokales SSE-Streaming-Replay, HTML-Bühnen-Compositing und programmatischer Schnitt per `ffmpeg` (via `imageio-ffmpeg`).

## Voraussetzungen

1. Pseudoplattform läuft auf `http://localhost:4173` (im separaten Projekt gestartet). Das Skript mappt `pulse.example` per Chromium `--host-resolver-rules` auf `127.0.0.1`, damit in der Popup-Quellenzeile `Source: pulse.example` steht.
2. Extension ist gebaut: `work/dist-chrome` (aus `work/`: `bun run build`).
3. Python-Umgebung liegt in `promo/.venv` mit `imageio-ffmpeg`, `pillow`, `numpy` (bereits angelegt).
4. `promo/.env` enthält `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `ELEVENLABS_MODEL_ID` (wird von Git ignoriert).

## Befehle (aus `promo/`)

```bash
# 1. TTS + Zeitachse + Musik/Stimm-Mix + Untertitel (TTS-Antworten werden in build/vo gecacht!)
./.venv/bin/python scripts/make_audio.py

# 2. Optional: schneller Trockenlauf mit ~14 Schlüsselbildern in build/stills (~8 Sekunden)
node scripts/record.mjs --stills

# 3. Vollaufnahme aller 30-fps-Frames nach build/frames (~2–5 Minuten)
node scripts/record.mjs

# 4. Video kodieren und mit Audio muxen → output/fact-spreader-video-1-en.mp4
./.venv/bin/python scripts/mux.py
```

## Ergebnisse in `output/`

- `fact-spreader-video-1-en.mp4` – fertiges Video (1920×1080, 30 fps, H.264 + AAC)
- `fact-spreader-video-1-en.srt` – Untertiteldatei (für optionalen YouTube-Upload; im Video sind sie bereits eingebrannt)
- `youtube-metadata.txt` – fertiger Titel und Beschreibungstext inklusive aller drei Links

## Anpassen

- **Voiceover-Text ändern:** in `voiceover.json` anpassen → `make_audio.py` generiert nur die geänderten Clips neu (Hash-Cache), berechnet neue Szenenlängen und das Audio-Mixing neu → danach `record.mjs` und `mux.py` erneut laufen lassen.
- **Antworttext / Behauptung ändern:** `RESULT` in `scripts/record.mjs` und Claim-Text im Plattform-Projekt bzw. im Skript konsistent anpassen.
- **Endkarten-Links / Texte:** in `scripts/stage.html` im Abschnitt `<div id="endcard">`.

## Wie die Aufnahme funktioniert

- **Echte Extension-Funktionen:** Region-Pick wird über dieselbe Background-Nachricht ausgelöst wie ein Klick auf das echte Kontextmenü (`startRegionPick` mit `role: 'input'`); danach laufen echte DOM-Mausereignisse (`mousedown` → `mousemove` → `mouseup`) auf dem Claim-Text. Der Draft, das `popup.html?tabId=…`, der Check-Klick, das SSE-Streaming im Popup und der Copy-Button sind die echte Extension-Implementierung.
- **Natives Kontextmenü & OS-Cursor:** Das native Chrome-Kontextmenü kann in einer Playwright-Aufnahme nicht zuverlässig als DOM eingefangen und geklickt werden; deshalb rendert die Bühne eine pixelgenaue HTML-Menü-Nachbildung und führt den Cursor samt Klick-Ripples synchron im Composite.
- **Deterministisches Streaming:** Ein lokaler OpenAI-kompatibler SSE-Server gibt Textpakete nur auf expliziten Befehl des Treibers aus. Dadurch stimmen gesprochene Textblöcke und sichtbarer Stream-Aufbau unabhängig von der realen Rendergeschwindigkeit pro Frame überein.


---

## Video 2 (Installation & Konfiguration, EN)

Zusätzliche Dateien: `voiceover-v2.json`, `konzept-video-2.md`, `scripts/stage2.html`, `scripts/record2.mjs`, `scripts/write_metadata_v2.py`.
Die `make_audio.py` und `mux.py` sind über CLI-Flags parametrisiert (Default = Video 1).

```bash
# Audio/TTS/Timeline für Video 2 (eigener Cache build/vo2, ruhigeres Tutorial-Tempo 0.9)
./.venv/bin/python scripts/make_audio.py --segments voiceover-v2.json --vo-dir build/vo2 --timeline build/timeline-v2.json --audio-out build/final-audio-v2.wav --music-seed 21 --speed 0.9

# Optional Stills-Check
node scripts/record2.mjs --stills

# Vollrender und Mux
node scripts/record2.mjs
./.venv/bin/python scripts/mux.py --frames-dir build/frames-v2 --timeline build/timeline-v2.json --audio build/final-audio-v2.wav --out-name fact-spreader-video-2-en
./.venv/bin/python scripts/write_metadata_v2.py
```

Ergebnisse in `output/`: `fact-spreader-video-2-en.mp4`, `fact-spreader-video-2-en.srt`, `youtube-metadata-v2-en.txt` (inkl. exakter Kapitel-Timestamps).
