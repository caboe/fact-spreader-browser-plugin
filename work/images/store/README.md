# Chrome Web Store Screenshots (v6.0.0)

All five screenshots are **1280 × 800 px PNG, 8-bit RGB (no alpha channel)** — ready to upload in the Chrome Web Store dashboard in the numbered order below.

UI parts (popup, region pick on the live page, endpoint form, endpoint cards, sampling form, privacy panel, language selector) are **real captures of `dist-chrome` v6.0.0** produced by `scripts/capture-store-screenshots.mjs` with Playwright. All AI endpoints and demo article pages are local or mocked — no real API keys or external AI calls are used. Browser chrome, the context menu and headlines are composed around them at 1280 × 800.

Only features reachable from the current UI are shown: context menu items are **“🎯 Select content”** and **“📌 Select context”** (on-page region picker). Video capture and per-run lightRAG toggles have no reachable UI trigger in v6.0.0 and are intentionally not advertised.

| Order | File                                          | Shows                                                                                                                                                                                                                  |
| ----- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `1-highlight-and-check-1280x800.png`          | Highlighted claim + context menu (`🎯 Select content` / `📌 Select context`), popup with page selection, optional context word count, Role dropdown (`scientist`), answer-length slider and finished plain-text result |
| 2     | `2-region-pick-images-context-1280x800.png`   | Real on-page region pick with blue extension outline, text + image selection (`Will check: selected text and image.`), context text added via `📌 Select context`, `Check` button                                      |
| 3     | `3-cloud-or-local-endpoints-1280x800.png`     | New endpoint form with template selector, model directory picker and live endpoint test (`Answered in …`), plus Claude (native Anthropic) and Ollama (local) cards                                                     |
| 4     | `4-roles-thinking-length-1280x800.png`        | Role chips (`satirist`, `scientist`, custom `Immanuel Kant`), Sampling & default role form in Settings, `Thinking (extended reasoning)` toggle, expanded `Thinking details` and custom role in popup                   |
| 5     | `5-privacy-background-languages-1280x800.png` | Privacy panel, popup mid-stream (`STREAMING…`, Cancel button), toolbar `…` badge explanation and the `Language` selector in Settings                                                                                   |

## Regenerate

```bash
bun run build
bun run store:screenshots

# Or write straight into the upload kit folder:
STORE_OUT_DIR=../chrome-web-store-update/bilder node scripts/capture-store-screenshots.mjs
```
