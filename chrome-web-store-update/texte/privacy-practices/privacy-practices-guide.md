# Chrome Web Store Dashboard — "Privacy practices" Tab

These texts match version **6.0.0** and the manifest in `paket/fact-spreader-6.0.0-chrome.zip`.
Paste only the text inside the copy blocks into the dashboard form fields.

---

## 1. Single purpose description

Google asks (for extensions with broad permissions): "Describe the single purpose of your extension".

### Paste into the field:

```text
Fact Spreader checks statements and images from web pages using user-configured AI models. It lets the user select or pick page content, send it together with optional context directly to their chosen cloud or local LLM endpoint, and display and manage the returned analysis in a popup.
```

---

## 2. Permission justifications

The extension requests these permissions in its manifest: `storage`, `activeTab`, `scripting`, `clipboardWrite`, `contextMenus`, plus `host_permissions: ["<all_urls>"]` and a static content script on `<all_urls>` in all frames. The dashboard asks for a justification for each permission listed below.

### `storage` — paste into the field:

```text
Stores user-configured AI endpoints, API keys, custom roles, prompt and sampling preferences, interface language settings and per-tab drafts/results locally in the browser (chrome.storage.local and chrome.storage.session). Nothing is synced to extension-author servers.
```

### `activeTab` — paste into the field:

```text
Identifies the browser tab the user is currently viewing so page selections are read from the correct tab and fact-check results, running streams and toolbar badges are associated with that specific tab.
```

### `scripting` — paste into the field:

```text
Used exclusively to re-inject the extension's own bundled content.js file into a tab on user request when the content script is not responding (for example on tabs that were already open before the extension was installed or updated). No remotely hosted or dynamic code is ever executed.
```

### `clipboardWrite` — paste into the field:

```text
Enables the user to copy generated fact-check answers to the clipboard with one click and to copy local server CORS/Ollama setup commands from the Settings page. Clipboard contents are only written on explicit user action and are never read or transmitted by the extension.
```

### `contextMenus` — paste into the field:

```text
Adds the extension's two context menu entries ("Select content" and "Select context") that let users start picking text, images or mixed page regions for fact-checking or for attaching background context.
```

### Host permission `<all_urls>` — paste into the field:

```text
Fact-checking works on claims found on any website. <all_urls> host access is required so users can highlight text/images or right-click to pick page regions on the sites they visit, and so the browser can send those user-selected requests directly to the user-configured cloud or local AI endpoint (any domain/port, e.g. a self-hosted server on a LAN address). Page content is accessed only when the user selects it or explicitly uses the extension; it is never scraped in the background.
```

---

## 3. Remote code

**Answer: "No, I am not using remote code."**

- All executable scripts (`background.js`, `popup.js`, `options.js`, `content.js`), CSS, fonts and icons ship locally inside the uploaded ZIP.
- The extension never loads external `<script>` tags, remote modules or code via `eval()` / streamed evaluation. AI endpoint responses are pure data (text / JSON streams) rendered as plain text.

---

## 4. Data collection (data collection & data usage)

**Important note about the current live page:** It currently states "The developer has disclosed that it will not collect or use your data" (left over from version 5.0.0).

- For a bring-your-own-key (BYOK) extension that sends user-selected page content over HTTPS to cloud AI providers (ChatGPT, Claude, Gemini, etc.), declaring **"Website content"** in the data collection form is the safer and more accurate choice. Google regularly treats transmitting user content to third-party endpoints during review as data collection, and a blanket "collects no data" declaration for cloud AI calls is a common rejection reason.
- **API keys:** Stored locally in `chrome.storage.local` only, and sent solely for authentication to the specific endpoint configured by the user. If the form explicitly asks about "Authentication information", check Google's current definition: under typical interpretations, keys that stay local and are sent only to the user's own chosen API provider (never to you, the developer) are not collected by the developer.
- **Certifications at the bottom of the form — answer Yes to all three:**
  1. Data is **not sold** to third parties, outside of the approved use cases → **Yes**
  2. Data is **not used or transferred for purposes unrelated to the item's single purpose** → **Yes**
  3. Data is **not used or transferred to determine creditworthiness or for lending purposes** → **Yes**

*(The extension meets all three: there is no analytics, no tracking and no server operated by the extension author. Selected data is sent only to the endpoint the user themselves configured for the check.)*

---

## 5. Privacy policy URL

The dashboard asks for a privacy policy URL (in "Privacy practices", or "Store listing" → "Privacy policy URL"). The current live listing shows **no** privacy policy link.

1. Place the `PRIVACY.md` file from this folder into your GitHub repository `caboe/fact-spreader-browser-plugin` (repo root or `.github/`), commit it and push to `main`.
2. Paste that URL into the field, for example:
   `https://github.com/caboe/fact-spreader-browser-plugin/blob/main/PRIVACY.md`
3. If the dashboard already contains a different privacy policy URL, you can keep it as long as its content accurately describes current behavior.

---

## 6. Other dashboard fields

- **Homepage URL (optional):** `https://github.com/caboe/fact-spreader-browser-plugin`
- **Support URL / email:** You can point this to GitHub Issues:
  `https://github.com/caboe/fact-spreader-browser-plugin/issues`
  (A support email address is already set on the live listing — it can stay as is.)
- **Category:** Tools (already set on the live listing).
- **Visibility:** Public (leave unchanged).
- **Promotional video (optional):** The Store listing tab accepts a **YouTube video URL** (not an uploaded MP4 file). Two finished English promo videos are already built locally at `promo/output/fact-spreader-video-1-en.mp4` and `promo/output/fact-spreader-video-2-en.mp4`. If you upload Video 1 to YouTube, paste its URL here so the video appears directly in the gallery. Ready-made YouTube title/description metadata is in `promo/output/youtube-metadata.txt`.
