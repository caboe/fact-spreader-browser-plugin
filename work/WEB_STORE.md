# Fact Spreader – Chrome Web Store Listing

Canonical, ready-to-paste listing texts for **version 6.0.0** and pointers to the matching store screenshots.

> **Complete upload kit:** A self-contained folder with the packaged Chrome ZIP, all 5 screenshots, EN/optional DE texts, release notes, permission justifications and a privacy-policy draft is in [`../chrome-web-store-update/`](../chrome-web-store-update/README.md). Follow its German step-by-step guide when uploading.

> **Formatting:** The detailed-description field renders **plain text only** — the text below uses plain section headings, emoji and `-` bullets (no `#` or `**`).

## Field limits & upload locations

| Dashboard field       | Limit                        | File to copy from                                                                                                                    |
| --------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Short description     | 132 characters               | `store-short-description-en.txt` (126 chars). Manifest `description` is a separate string and currently still holds the 5.0 wording. |
| Detailed description  | 16,000 characters            | `store-description-en.txt` (5416 chars) — English listing tab                                                                        |
| Screenshots (up to 5) | 1280×800 PNG (RGB, no alpha) | `images/store/*.png` — upload in numbered order 1–5 (see `images/store/README.md`)                                                   |
| Extension icon        | 128×128 PNG                  | Pulled automatically from `public/favicon-128.png` inside the package                                                                |

## Name note

Manifest `name` is currently `"Fact Spreader Browser Plugin"`, whereas the live store title is `"Fact Spreader"`. Changing packages can set the store title to the manifest name — check before submitting (see the upload kit README).

## Short description (copy into "Short description")

```text
Fact-check text, images & page regions with your AI — ChatGPT, Claude, Gemini, DeepSeek, Ollama & local models. Privacy-first.
```

## Detailed description (copy into "Detailed description")

```text
Fact-check claims, quotes and images on the web with the AI models you choose — in the cloud or on your own machine.

Fact Spreader connects any webpage directly to your own AI endpoints. Highlight a claim, pick a region on the page or type your own statement, add optional background context, and get a streamed analysis in seconds.

IMPORTANT TO KNOW
Fact Spreader does not fact-check by itself and does not run its own AI servers. It sends the content and context you select to the AI endpoints you configure. AI answers can contain errors — always verify against reputable primary sources. Cloud providers require your own API key and may charge for usage.

✨ PICK TEXT & IMAGES YOUR WAY
- Highlight text (and images) on a page and open the toolbar popup, or use "Take selection from page".
- Right-click and choose "🎯 Select content": click and drag across a paragraph, table or figure to capture a whole region with mixed text and images (up to 4 images per pick). Press Esc to cancel.
- Right-click and choose "📌 Select context": pick reference passages from elsewhere on the page and attach their text and images as background context.
- Switch between "Selection" and "Own text" in the popup to type or paste a statement yourself.
- Already working on a check? New selections offer clear choices (Replace, Append for context, or Keep) instead of silently overwriting your input.
- Context images can be combined with extra notes in the collapsible Optional Context section. Images are scaled to a maximum edge of 1600 px for models that support image input ("Can process images" per endpoint).

🔄 CLOUD OR LOCAL AI — YOUR CHOICE
- Cloud & OpenAI-compatible APIs: ChatGPT, OpenRouter, Google Gemini, DeepSeek, Mistral, Kimi, MiniMax, Qwen and any other OpenAI-compatible endpoint.
- Native APIs: Anthropic Messages API (Claude) and Google Gemini API.
- Local & private: 13 built-in templates — Ollama, LM Studio, llama.cpp, vLLM, SGLang, Splash, Strata, oMLX, LocalAI, Jan, GPT4All, KoboldCpp and Unsloth Desktop.
- Endpoint templates with one-click setup, model directory loading (pick from the models your provider actually lists), and a "Test endpoint" button with latency display.
- Built-in CORS / origin setup hints with copyable commands for local servers such as Ollama, Splash and Unsloth (e.g. OLLAMA_ORIGINS).
- Per-endpoint options: image input toggle, role placement (system message or inline), custom model directory URL and max tokens.
- Clear confirmation warning before sending API keys and page content over unencrypted http:// to non-local addresses.

🎭 ROLES, THINKING & PRECISION CONTROL
- Built-in roles: "satirist" (sharp, ironic "Acerbic Rationalist" persona) and "scientist" (objective research analyst) — both editable and resettable to default.
- Create custom roles and edit the master prompt template ({roleStyle} and {wordCount} placeholders).
- Pick the role directly in the popup, or set a default role in Settings.
- Answer-length slider right in the popup (10–200 words), plus default word count (3–500) in Settings.
- Optional "Thinking (extended reasoning)" toggle with a collapsible "Thinking details" view for models that support reasoning.
- Optional sampling parameters: temperature, top-p, frequency penalty and presence penalty (automatically adjusted to provider limits).
- Clean plain-text answers without raw Markdown clutter, with one-click Copy to clipboard. Answers follow the language of your input by default.

⚡ STREAMS LIVE — EVEN WITH THE POPUP CLOSED
- Responses stream in real time. Checks run in a background coordinator and continue even if you close the popup.
- Separate drafts and results per browser tab, plus a toolbar badge ("…") for active runs and unread results.
- Cancel a running check at any time and keep the partial answer; truncated answers due to token limits are marked with a warning.
- Helpful dialogs when another check is running in a different tab, with one-click jump to that tab or cancel.
- Five interface languages — English, Deutsch, Español, Français, Português — chosen automatically from your browser UI language or selectable in Settings. Menus, popup and status messages follow this setting.

🔒 PRIVACY FIRST
- Settings and API keys stay locally in your browser. Extension storage is restricted to trusted extension contexts and is not readable by website scripts.
- No telemetry, no analytics, and no tracking or logging of your content or API keys by this extension.
- Your selected content and context are sent only to the AI endpoints you configure — never to servers operated by the extension author.
- Cloud providers receive your selected data under their own privacy policies. Use a local model such as Ollama or LM Studio for maximum data control.

🚀 QUICK START
1. Install Fact Spreader and follow the welcome tab (or click Settings in the popup).
2. Add an endpoint: pick a template (e.g. ChatGPT, Anthropic, Gemini or Ollama), enter your API key (none needed for local servers), load models and click "Test endpoint".
3. On any article, highlight a claim or right-click → "🎯 Select content", choose a role and click Check.

Works on regular web pages (http/https and local file pages if file access is enabled). Browser-internal pages such as chrome:// and the Chrome Web Store itself cannot be read by extensions.

Source code, documentation & support: https://github.com/caboe/fact-spreader-browser-plugin
```

## Regenerate screenshots after UI changes

```bash
bun run build
bun run store:screenshots   # node scripts/capture-store-screenshots.mjs
```

The script drives the real `dist-chrome` UI with Playwright (all AI endpoints and demo pages are local or mocked). It sets `STORE_OUT_DIR` optionally to write elsewhere.
