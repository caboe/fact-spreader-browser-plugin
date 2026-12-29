# Tests

The automated test suites run **fully offline** (except browser binary download) and need **no API keys**. Do **not** create `tests/config.ts` with real credentials — no test reads it.

## Unit Tests (Vitest)

```bash
bun run test:unit        # one-off run (vitest run)
```

- Location: `tests/unit/*.test.ts`, helpers in `tests/support/`.
- Run offline against `MemoryStorageArea` (`tests/support/MemoryStorageArea.ts`, optional `latencyMs` constructor argument) and stubbed `fetch` implementations.
- Cover coordinator run lifecycle and races, payload builders and sampling clamps, SSE stream parser (including byte-level UTF-8 splits), selection capture, schema/migrations, i18n dictionaries, prompt assembly, storage consistency, packaging filter, and the background message router (mocked `chrome` API).
- Typechecked along with `src/` via `bun run check` (`tests/**/*` is in `tsconfig.json`).

## End-to-End Tests (Playwright)

```bash
bun run test             # runs pretest ("bun run build" -> dist-chrome/) then playwright test
# or after a manual build:
bunx playwright test
```

- Location: `tests/e2e/*.spec.ts`. Playwright launches a persistent Chromium context with `dist-chrome` loaded (`headless: true`, `channel: 'chromium'`).
- All provider traffic goes to `FakeProvider` (`tests/support/FakeProvider.ts`), a local `http.createServer` instance serving canned OpenAI-compatible, Anthropic, Gemini, Ollama model-list, and RAG responses. Tests set endpoint URLs to `provider.baseUrl` — external network is never required.
- Shared helpers (`launchExtension`, `openPopup`, `send`, `saveEndpoint`, `waitForRunState`) live in `tests/e2e/helpers.ts`. Temporary browser profile directories (`fs-e2e-*` in the OS temp dir) are deleted automatically on `context.close()`.
- Specs:
  - `capture.spec.ts` — page selection, manual vs selection mode, region/image/context picking, active-run dialogs, native modal dialogs (`showModal`), image failure notices.
  - `options.spec.ts` — intro, language switch, endpoint forms/templates/models, roles, sampling, max-tokens number binding, `listModels` concurrency, unsaved form drafts.
  - `popup-states.spec.ts` — draft updates, badges, background runs, thinking toggle/reasoning, word count and role persistence, context UI.
  - `providers.spec.ts` — model directory caching/origin checks, Anthropic/Gemini streams, RAG warnings.
  - `smoke.spec.ts` — run survives closing and reopening the popup.
  - `a11y.spec.ts` — axe WCAG 2 A/AA scans of popup and options.
