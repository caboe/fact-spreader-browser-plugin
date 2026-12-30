# Privacy Policy for Fact Spreader

*Last updated: December 30, 2026*

Fact Spreader ("the extension") is a browser extension that sends user-selected text and images to AI models configured by the user. This policy describes what data the extension handles and where that data goes.

## Summary

- The extension does **not** operate its own servers, analytics or telemetry systems.
- The author of the extension **does not receive, store or have access to** your page selections, prompts, API keys or AI responses.
- Your settings and API keys are stored **locally in your browser**.
- Your selected content is sent **only to the AI endpoint(s) you configure**, directly from your browser.

## Data stored locally on your device

Using `chrome.storage.local` and `chrome.storage.session` (restricted to trusted extension contexts where supported), the extension stores:

- Endpoint settings you enter (URL, model name, API key, capabilities and sampling preferences).
- Custom roles, master prompt template and interface preferences (such as UI language and word count).
- Drafts, context and generated results for your browser tabs (in session storage), and temporary copies of selected images (in local IndexedDB) so results and images can be displayed in the popup.

API keys are stored unencrypted in your browser's extension storage. You can remove them at any time in the extension's Settings or by uninstalling the extension, which deletes all extension storage.

## Data transmitted over the network

When you start a fact check (or test an endpoint / load a model list), the extension sends network requests **directly to the endpoint URL you configured**:

- For a fact check: the text, image(s) or context you selected or typed, together with the configured role/system prompt and sampling parameters, plus your API key in the authentication header for that provider.
- For model loading and endpoint tests: your API key (if configured) and a short test prompt to verify connectivity and latency.

When you select images on a page, those images may be loaded from their source URLs on that page so they can be resized locally before being attached to your check.

The extension makes no other external network calls: no telemetry, no usage statistics, no crash reporting and no update beacons. Fonts and brand graphics are bundled locally inside the extension package.

## Third-party AI providers

If you configure a cloud provider (for example OpenAI, Anthropic, Google Gemini, DeepSeek, Mistral, OpenRouter or another OpenAI-compatible service), that provider receives the data described above under **its own privacy policy and terms of service**. Use the respective provider's API data-usage settings and policies to understand retention and training practices.

If you want maximum data control, configure a **local model server** running on your own machine (such as Ollama or LM Studio at `http://localhost:...`). In that case, your selected content never leaves your computer.

## Your controls

- Choose which text or images to select and send; nothing is sent until you click **Check** or **Test endpoint**.
- Cancel a running request at any time.
- Edit or delete endpoints, API keys and roles in Settings, or uninstall the extension to delete all locally stored data.

## Changes to this policy

Any changes to this privacy policy will be published at this URL with an updated date.

## Contact

For questions about this privacy policy, open an issue on GitHub:
https://github.com/caboe/fact-spreader-browser-plugin/issues
