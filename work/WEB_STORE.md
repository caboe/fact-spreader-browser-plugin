# Fact Spreader – Chrome Web Store Listing

Canonical, ready-to-paste listing texts for **version 6.0.0** and pointers to the matching store screenshots.

> **Important formatting note:** The Chrome Web Store detailed-description field renders **plain text only** — Markdown is shown literally. The previous text (and the old live listing) contained raw `#`, `###` and `**` markers that appeared verbatim on the store page. The text below therefore uses plain section headings, emoji and simple `-` bullets (no Markdown syntax inside the copy blocks).

## Field limits & upload locations

| Dashboard field       | Limit                        | File to copy from                                                                                                                                                                        |
| --------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Short description     | 132 characters               | `store-short-description-en.txt` (126 chars) — also consider updating `description` in `public/manifest.json` and `public/manifest.firefox.json` on the next build so new packages match |
| Detailed description  | 16,000 characters            | `store-description-en.txt` (4227 chars) — English listing tab (current store listing language is English)                                                                                |
| Screenshots (up to 5) | 1280×800 or 640×400 PNG/JPEG | `images/store/1-…png` through `5-…png` — all 1280×800 RGB PNG, upload in numbered order (details in `images/store/README.md`)                                                            |

## Short description (copy into "Short description")

```text
Fact-check text, images & videos on any page with your AI — ChatGPT, Claude, Gemini, DeepSeek, Ollama and more. Privacy-first.
```

## Detailed description (copy into "Detailed description")

```text
Fact-check any claim on the web with the AI models you choose — in the cloud or on your own machine.

Fact Spreader sends selected text, images or videos from a web page to your configured AI endpoints and streams back an analysis. Highlight a claim, right-click "Fact Check marked text" (or open the toolbar popup), optionally add background context, and get a clear answer in seconds.

Important: Fact Spreader itself does not fact-check and does not operate its own AI servers. The analysis comes from the AI model and endpoint you configure. AI answers can contain errors — always verify against reputable sources. Cloud providers require your own API key and may charge for usage.

✨ INSTANT TEXT CHECKS
- Highlight text on a page and use the right-click menu, or type and paste your own statement in the popup.
- Optional context field per check: add time period, location or extra facts for more precise results.
- Clean plain-text answers without raw Markdown clutter, with one-click Copy to clipboard.
- By default, answers are written in the language of your input.

🖼️ TEXT & IMAGES — TOGETHER OR SEPARATELY
- Select text and images on a page together and check them in a single request, or switch to your own text.
- Right-click any image and choose "Fact Check this image", or click "Pick image on page" to select images directly.
- Images are automatically scaled to a maximum edge of 1600 px. Works with models that support image input.

🎬 VIDEO FACT-CHECKING (VIA GEMINI NATIVE API)
- Right-click a video to fact-check it with a native Google Gemini endpoint.
- Supports YouTube URLs and direct video files up to 15 MB.
- Uses the dedicated Gemini native endpoint template ("Gemini nativ (Video)") in Settings, which enables video processing.

🔄 CLOUD OR LOCAL MODELS
- Cloud & OpenAI-compatible APIs: ChatGPT, OpenRouter, Gemini, DeepSeek, Mistral, Kimi, MiniMax, Qwen and other compatible endpoints.
- Native APIs: Anthropic Messages API (Claude) and Google Gemini API (including video).
- Local & private: Ollama, LM Studio, Splash, Strata, llama.cpp, vLLM, SGLang, oMLX, LocalAI, Jan, GPT4All, KoboldCpp and Unsloth Desktop — 13 local templates included.
- Built-in templates grouped by local/cloud, model directory loading (pick from models returned by your provider), and a one-click "Test endpoint" check with latency display.
- Built-in CORS / Origin setup hints with copyable commands for local servers such as Ollama, Splash and Unsloth.

🎭 ROLES, THINKING & PRECISION CONTROL
- Built-in roles: "satirist" (sharp, ironic "Acerbic Rationalist" persona) and "scientist" (objective research analyst) — both customizable and resettable to default.
- Create custom roles and edit the master prompt template (placeholders {roleStyle} and {wordCount}).
- Optional "Thinking (extended reasoning)" toggle with a collapsible reasoning view for models that support reasoning.
- Answer-length slider right in the popup (10–200 words), plus default word count (3–500) in Settings.
- Optional sampling parameters: temperature, top-p, frequency penalty and presence penalty.

⚡ STREAMS LIVE — EVEN WITH THE POPUP CLOSED
- Responses stream in real time. Checks run in a background coordinator and continue even if you close the popup.
- Separate drafts and results per browser tab, plus a toolbar badge ("…") for active runs and unread results.
- Cancel a running check at any time and keep the partial answer.
- Helpful dialogs when a new page selection arrives or another check is already running.
- Five interface languages (English, Deutsch, Español, Français, Português), selected automatically from your browser UI language.

🔒 PRIVACY FIRST
- Settings and API keys are stored locally in your browser (unencrypted in local extension storage).
- No telemetry, no analytics, and no logging of your content or API keys by this extension.
- Your selected content and context are sent only to the AI endpoints you configure — never to servers operated by the extension author.
- When using a cloud provider, that provider receives your selected data and processes it under its own privacy policy. Use a local model for maximum data control.

Source code & documentation: https://github.com/caboe/fact-spreader-browser-plugin
```

## Screenshots upload order

1. `images/store/1-fact-check-text-1280x800.png` — Text selection from context menu + popup with optional context and finished AI verdict
2. `images/store/2-text-image-video-1280x800.png` — Combined text & image check, image context menu, video fact-checking via Gemini native
3. `images/store/3-models-endpoints-1280x800.png` — Endpoint templates, model directory picker, live endpoint test, cloud & local endpoints
4. `images/store/4-roles-thinking-length-1280x800.png` — Built-in/custom roles, sampling, extended thinking & reasoning view, answer-length slider
5. `images/store/5-privacy-background-1280x800.png` — Privacy panel, background streaming with popup closed, toolbar badge, 5 UI languages

Regenerate screenshots after UI changes with:

```bash
npm run build
npm run store:screenshots
```

## What changed vs. the live listing (checked 2026-12-28)

The live store item still serves version **5.0.0** (updated 11 Aug 2026); the repository build is **6.0.0**. Its description matched the old `WEB_STORE.md` and its 5 screenshots were raw, zoomed crops of the previous dark popup (one 1280×800, four 640×400).

- **Removed: "Compare responses from different LLMs side by side"** — v6 runs and stores one active check/result per tab and shows conflict dialogs (cancel-and-restart or view running check); there is no side-by-side comparison view. Replaced with verified background-streaming, per-tab result and badge behavior.
- **Removed detailed lightRAG usage promises** — the old text claimed per-check RAG on/off toggling and choosing retrieval modes per check. In v6 there is no RAG toggle in the popup, and the settings UI (`RagList.svelte`, `SamplingForm.svelte`) manages `ragEndpoints.list` only — it does not set `defaults.useRag` or `defaults.ragEndpointIds`, which `coordinator.ts` uses to decide whether to query RAG. Re-add a lightRAG section once that UI wiring is fixed.
- **Updated roles wording** — built-in role IDs shown in the UI are `satirist` (Acerbic Rationalist persona) and `scientist`; both are now editable/overridable with restore-to-default, plus custom roles and an editable master prompt template.
- **Plain text instead of raw Markdown** — removed `#`/`**` markup and restored footer link.
- **Added v6 features:** video fact-checking (YouTube URL / file up to 15 MB via native Gemini API), combined text+image page selection, "Pick image on page" (1600 px scaling), optional context in popup, extended-thinking toggle with collapsible reasoning details, background coordinator (survives popup close, per-tab drafts/results, `…` badge, cancel with partial answer), model directory picker & endpoint test button, CORS/origin helper for local servers (13 local templates, Anthropic native + OpenAI-compatible cloud templates), plain-text default output, 5 UI languages and accurate privacy disclosures.
