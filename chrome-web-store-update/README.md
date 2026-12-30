# Chrome Web Store Update — Fact Spreader 6.0.0

Everything you need to update the existing listing [**Fact Spreader**](https://chromewebstore.google.com/detail/fact-spreader/jikiecjhdofccpaejidggiiiejogemni) from **version 5.0.0** (live since Aug 11, 2026) to **version 6.0.0** — regenerated from the current codebase with **brand-new, real-UI screenshots**. All texts and documentation in this folder are in English.

---

## What's in this folder

| Folder / file | Purpose |
| --- | --- |
| `paket/fact-spreader-6.0.0-chrome.zip` | **Ready-to-upload Chrome package** (~320 KB) — `manifest.json` at ZIP root, version 6.0.0, `manifest.firefox.json` and `.DS_Store` excluded. |
| `bilder/1-highlight-and-check-1280x800.png` | Screenshot 1: Highlighted text, "🎯 Select content" context menu, popup with selection, role picker, word-count slider and finished answer |
| `bilder/2-region-pick-images-context-1280x800.png` | Screenshot 2: Real on-page region pick (blue highlight outline), text + image selection together, context added via "📌 Select context" |
| `bilder/3-cloud-or-local-endpoints-1280x800.png` | Screenshot 3: Endpoint form with template, model directory dropdown and latency test ("Answered in …"), plus Claude and Ollama endpoint cards |
| `bilder/4-roles-thinking-length-1280x800.png` | Screenshot 4: Roles (satirist, scientist, custom "Immanuel Kant"), sampling form in Settings, expanded Thinking details in the popup |
| `bilder/5-privacy-background-languages-1280x800.png` | Screenshot 5: Privacy panel, streaming state with Cancel button, toolbar "…" badge and the Language selector in Settings |
| `bilder/icon-128.png` | Store icon (128×128 px) — normally pulled automatically from the manifest on package upload |
| `texte/en/short-description.txt` | Short description (**126 characters**, limit 132) |
| `texte/en/detailed-description.txt` | Detailed description (**5,416 characters**, limit 16,000) — **plain text only, no Markdown syntax** |
| `texte/en/release-notes.txt` | "What's new / Release notes" for the package upload (**408 characters**) |
| `texte/privacy-practices/privacy-practices-guide.md` | Ready-to-paste English strings for **Single purpose**, **all 5 permission justifications**, the `<all_urls>` host justification, remote code, data collection and optional YouTube video |
| `texte/privacy-practices/PRIVACY.md` | Ready-to-use privacy policy draft to commit to the GitHub repo, providing a valid Privacy Policy URL |

All five screenshots are **1280 × 800 px, 8-bit RGB (no alpha channel)** — matching Chrome Web Store requirements.

---

## Step-by-step in the Developer Dashboard

Dashboard link: <https://chrome.google.com/webstore/devconsole> → select your developer account → item **Fact Spreader** (ID `jikiecjhdofccpaejidggiiiejogemni`).

### 1. Upload the package (Package tab)

1. Click **"Upload new package"**.
2. Select `paket/fact-spreader-6.0.0-chrome.zip`.
3. If the upload dialog includes a **"New in this version" / release notes** field, paste the contents of `texte/en/release-notes.txt`.
4. Confirm that the dashboard shows version **6.0.0** and Manifest V3. (Do not unzip the file — upload it as is.)

> **Important — extension name and short description come from the manifest:**
> Changing packages can update the store title to the manifest `name`. Currently `public/manifest.json` contains:
> `"name": "Fact Spreader Browser Plugin"` — while the live store title is **"Fact Spreader"**.
> - **If you want the store title to stay "Fact Spreader"**, change `"name"` in `work/public/manifest.json` to `"Fact Spreader"` before uploading and rebuild the ZIP (or ask me to do that and regenerate the package).
> - Enter the short description from `texte/en/short-description.txt` manually in the Store listing tab (otherwise Chrome may use the older `description` string from the manifest).

### 2. English store listing (Store listing tab → language **English**)

1. **Short description:** Paste `texte/en/short-description.txt`.
2. **Detailed description:** Paste `texte/en/detailed-description.txt`.
   - This field renders **plain text only**. The template intentionally uses emoji section headings and `-` bullets — no `#` or `**` markers that currently show up literally on the live page.
3. **Store icon:** `bilder/icon-128.png` (if not already populated from the uploaded package).
4. **Screenshots:** Remove the existing screenshots and upload the five new images from `bilder/` **in numbered order 1 → 5**.
   - Headline text on the left and the popup on the right are placed safely inside the frame, so nothing important is cropped.
5. **Promotional video (optional):** Paste a YouTube URL once you have uploaded one of the finished local videos from `promo/output/` to YouTube (see section 6 of `texte/privacy-practices/privacy-practices-guide.md`).
6. **Category:** `Tools` (already set). **Language:** `English`.
7. **Homepage URL (optional):** `https://github.com/caboe/fact-spreader-browser-plugin`.

### 3. Privacy practices (Privacy practices tab)

1. **Single purpose description** and **all permission justifications:** Copy the English text blocks from `texte/privacy-practices/privacy-practices-guide.md`. `<all_urls>` is a common review trigger — the justification template explains user-selected content on any site plus arbitrary user-configured cloud or local LLM endpoints.
2. **Remote code:** Select **No** ("No, I am not using remote code").
3. **Data collection:** Recommendation and rationale for declaring `Website content` (replacing the legacy "collects no data" declaration from 5.0.0) are in `privacy-practices-guide.md`, section 4. Answer **Yes** to all three certifications (no selling data, no unrelated use/transfer, no creditworthiness/lending use).
4. **Privacy policy URL:** The live listing currently has no privacy policy link. Copy `texte/privacy-practices/PRIVACY.md` into your GitHub repo `caboe/fact-spreader-browser-plugin` as `PRIVACY.md` (repo root or `.github/`), commit and push it, then paste the GitHub URL:
   `https://github.com/caboe/fact-spreader-browser-plugin/blob/main/PRIVACY.md`

### 4. Review and submit

1. Click **Save draft**, then **Submit for review**.
2. Because of the broad `<all_urls>` host permission and the major 5.0 → 6.0 jump, review can take anywhere from a few hours up to ~7 days.
3. Once published, verify on the live store page:
   - Under "Details": **Version 6.0.0** and today's update date?
   - Correct store title ("Fact Spreader" rather than "Fact Spreader Browser Plugin", if you chose to keep it) and the new short description?
   - Detailed description rendered cleanly (no literal `#` or `**`), and all five new screenshots showing in order?

---

## What changed compared to the previous listing and drafts

The live page serves **version 5.0.0** with an outdated description (literal `##` / `**` Markdown markers and the false promise "Compare responses from different LLMs side by side"). The repo already had draft 6.0.0 store texts and screenshots dated **Dec 28, 2026**, but several UI commits landed afterwards. This package reflects the current code as of **Dec 29–30, 2026**:

- **New context menu:** Instead of "Fact Check marked text" / "Fact Check this image", the extension now registers **"🎯 Select content"** and **"📌 Select context"**, launching an on-page region picker (click & drag; `Esc` cancels). Old mockups and copy showed a menu that no longer exists.
- **New popup features shown and described:** **Selection / Own text** switch, **Role dropdown right in the popup**, context images from region picks, conflict dialogs (Replace / Append / Keep), and "Take selection from page".
- **New language selector:** Settings now has its own **Language / Interface language** card (browser default or manual: EN, DE, ES, FR, PT) — featured on screenshot 5.
- **Intentionally NOT advertised — video fact-checking:** Gemini video payload handling and the "Gemini nativ (Video)" endpoint template still exist in the code, but **no UI path in v6.0.0 creates a video input** (neither a context menu entry nor a button produces `kind: 'video'`). To avoid promising unreachable functionality, the video section from the Dec 28 draft was removed. If you want to advertise video, a UI entry point needs to be wired first.
- **Still not advertised:** Side-by-side model comparison (not part of v6) and a per-check lightRAG on/off toggle (RAG backend and endpoint list exist, but the settings UI does not wire `defaults.useRag` / `ragEndpointIds` — omitted just as in the Dec 28 draft).
- **Accurate privacy wording:** Settings and API keys stored locally and hidden from page scripts (`TRUSTED_CONTEXTS`); API keys stored unencrypted in local extension storage (disclosed transparently); no telemetry; requests go directly to the user-configured AI endpoints.

## Quality checks performed on the package

Run in `work/` on the current repository state:

- `bun run check` → **0 errors, 0 warnings**
- `bun run build` → succeeded (fresh `dist-chrome`, packaged into `paket/fact-spreader-6.0.0-chrome.zip`)
- `bun run test:unit` → **135/135 tests passing**
- Playwright store screenshot run → all captures against the real extension with local/mocked AI endpoints (no real API keys, no external AI calls)
- All 5 PNGs verified: **1280×800, RGB (color type 2)**, visually reviewed for overlaps/cropping

## Regenerating the screenshots

The screenshot script in the repo has been updated and can write straight into this folder via `STORE_OUT_DIR`:

```bash
cd work
bun run build
STORE_OUT_DIR=../chrome-web-store-update/bilder node scripts/capture-store-screenshots.mjs
```

Without `STORE_OUT_DIR` it writes to the default location `work/images/store/` (which already contains the same new images).
