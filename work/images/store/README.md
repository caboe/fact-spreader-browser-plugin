# Chrome Web Store Screenshots (v6.0.0)

All five screenshots are **1280 × 800 px PNG, 8-bit RGB (no alpha channel)** — ready to upload in the Chrome Web Store dashboard in the order below.

The UI parts (popup, endpoint form, endpoint cards, sampling form, privacy panel) are **real screenshots of `dist-chrome` v6.0.0** captured with Playwright. Provider requests and the demo article page are served locally or mocked — no real API keys or external calls are used. The browser frame, context-menu illustration and headlines are composed around them at 1280 × 800.

| Order | File                                   | Shows                                                                                                                                                        |
| ----- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1     | `1-fact-check-text-1280x800.png`       | Text selection via context menu (`Fact Check marked text`, `Add as Context`), popup with selected text, optional context, word-count slider, finished result |
| 2     | `2-text-image-video-1280x800.png`      | Combined text + image selection (`Will check: selected text and image`), `Fact Check this image` context menu, video fact-checking via Gemini native         |
| 3     | `3-models-endpoints-1280x800.png`      | New endpoint form with template selector, model directory dropdown and live endpoint test, plus Claude and Ollama endpoint cards                             |
| 4     | `4-roles-thinking-length-1280x800.png` | Built-in/custom roles, sampling form in Settings, `Thinking (extended reasoning)` toggle, expanded `Thinking details` and answer-length slider in popup      |
| 5     | `5-privacy-background-1280x800.png`    | Privacy panel, background streaming (`STREAMING…` badge, Cancel-only state), toolbar `…` badge explanation, five UI languages                                |

## Regenerate

```bash
npm run build
npm run store:screenshots
```

(`npm run store:screenshots` runs `node scripts/capture-store-screenshots.mjs`, which requires Playwright with the `chromium` channel installed.)
