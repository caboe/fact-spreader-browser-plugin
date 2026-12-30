# Agent Guide: Fact Spreader (Fact Check Extension)

This document describes the **current** codebase (version **6.0.0**, v2 architecture). The historical `plan/` documents describe early design phases; if anything there disagrees with this file, trust the code and this file.

## Overview

Cross-browser Manifest V3 extension (Chrome and Firefox) that fact-checks selected page text, images, and mixed text/image regions using a user-configured LLM endpoint. A background coordinator runs requests independently of the popup, streams SSE/NDJSON responses (including reasoning deltas), optionally queries LightRAG servers, and stores per-tab drafts/results in `chrome.storage.session` and media blobs in IndexedDB (`fact-spreader-media`).

- Endpoints: OpenAI-compatible (`apiType: 'openai'`), Anthropic Messages (`'anthropic'`), and Gemini native streaming (`'gemini'`).
- Built-in roles `satirist` and `scientist` (`DEFAULT_ROLE_ID = basicRoles[0].id` = `'satirist'`), plus validated custom roles.
- Optional thinking/reasoning toggle per run; OpenAI reasoning models (`gpt-5`, `o1`, `o3`, `o4`) automatically omit sampling params and use `max_completion_tokens`.
- UI languages: `en`, `de`, `es`, `fr`, `pt` (browser language by default, or overridden by `fs:ui.language`).

## Technology Stack

- **Language:** TypeScript 5 (strict; `tests/` are included in `tsconfig.json` and checked by `svelte-check`).
- **UI:** Svelte 5 with runes (`$state`, `$derived`, `$effect`, `$props`), components in `src/lib/ui/{popup,options,primitives}`. Do not use legacy `$:` or `on:click`.
- **Styling:** Tailwind CSS v4 via `@tailwindcss/vite` plus global styles in `src/app.css`.
- **Build:** Vite 5 in four passes (`vite.config.ts`, `vite.options.config.ts`, `vite.scripts.config.ts` with `SCRIPT_ENTRY=content` and `=background`).
- **Package manager:** **`bun` only** (pinned in `bun.lockb`; `package-lock.json` was removed and is gitignored). Do not run `npm install` that writes a lockfile.
- **Unit tests:** Vitest (`tests/unit`, `vitest.config.ts`).
- **E2E tests:** Playwright Chromium (`tests/e2e`) against `dist-chrome` and a local `FakeProvider` — **no real API keys or external network calls**.

## Important Commands

```bash
bun install --frozen-lockfile   # install pinned dependencies
bun run check                   # svelte-kit sync + svelte-check (src + tests)
bun run build                   # svelte-kit sync + 4 Vite passes into dist-chrome
bun run build:firefox           # svelte-kit sync + 4 Vite passes into dist-firefox
bun run test:unit               # vitest run
bun run test                    # pretest build (bun run build) + Playwright E2E
bun run lint                    # prettier --check . && eslint . (all green)
bun run lint:fix                # prettier --write . && eslint . --fix
bun run release                 # check + Chrome & Firefox zips + Mozilla source zip
bun run source:firefox          # build source-firefox-<date>.zip for Mozilla review
```

Notes:

- `build` and `build:firefox` both run `svelte-kit sync` first (`.svelte-kit/tsconfig.json` is gitignored). `tsconfig.json` extends that generated file.
- `build:firefox` copies `public/manifest.firefox.json` over `dist-firefox/manifest.json`.
- Do not hand-edit generated `src/i18n/i18n-*.ts` files. They are excluded from Prettier and ESLint and are not used at runtime by the current UI (see i18n below).

## Repository Layout

```
public/
  manifest.json              # Chrome MV3 (service_worker, minimum_chrome_version 127)
  manifest.firefox.json      # Firefox MV3 (background.scripts, gecko settings, min 128)
  popup.html, options.html   # HTML shells loading popup.js / options.js
src/
  main.ts                    # Popup entry (builds to popup.js)
  options.ts                 # Options tab entry (builds to options.js)
  background.ts              # Service worker: router, context menus, badges, pick coordination
  content.ts                 # Content script (all frames): selection, region/image pick
  app.css                    # Global styles (Tailwind v4)
  lib/
    model/                   # types.ts, schema.ts (runtime validators/defaults), migrate.ts
    storage/                 # local.ts (read/write settings), session.ts (SessionStore), media.ts (IndexedDB)
    run/
      coordinator.ts         # Run lifecycle, mutex, persistence merging, RAG fetch, draft updates
      payload.ts             # buildPayload per apiType, sampling clamping, thinking flags
      stream.ts              # SSE/NDJSON parser (parseStreamData), readStream (cancel/signal aware)
      providers/models.ts    # modelsUrlFor, fetchModelList (timeout), testEndpoint (deadline + parsed deltas)
    capture/                 # selection.ts, contentScript.ts bridge, video.ts helpers
    messages/protocol.ts     # Protocol request union, isProtocolRequest, isUiRequest, isAllowedBackgroundSender
    prompt/                  # getSystemRole.ts, roleTemplate.ts (builtin roles & master template)
    ui/
      i18n.ts, i18n-*.ts     # Single runtime UI i18n stack (5 hand-maintained dictionaries)
      primitives/            # Button, Dialog (showModal), Textarea, Input, Card, StatusBadge, Progress
      popup/                 # PopupApp.svelte, ConflictDialog.svelte, MediaPreview, SourceLine
      options/               # OptionsApp.svelte, EndpointForm, RoleEditor, SamplingForm, RagList, ...
scripts/
  source-firefox.mjs         # Mozilla review source zip (includes bun.lockb, path-based ignores, fresh zip)
tests/
  support/                   # FakeProvider.ts (local HTTP/SSE server), MemoryStorageArea.ts
  unit/                      # Vitest tests
  e2e/                       # Playwright specs (capture, options, popup-states, providers, smoke, a11y)
```

## Architecture & Data Flow

1. **Settings** live in `chrome.storage.local` under `fs:endpoints`, `fs:roles`, `fs:defaults`, `fs:ragEndpoints`, `fs:ui` (schema version in `fs:meta` = 6). `readSettings` validates each key with `schema.ts`; invalid values fall back to defaults. `writeSettingsKey` validates with `isValidSettingsValue` before writing. `storage.local` access level is set to `TRUSTED_CONTEXTS` on worker startup.
2. **Session state** (`fs:drafts`, `fs:activeRun`, `fs:pending`) is owned exclusively by `SessionStore` (`src/lib/storage/session.ts`):
   - Always `await session.load()` (or `coordinator.init()`) before reading; lazy load runs inside the write queue if a write arrives first.
   - All writes go through `SessionStore`'s serialized write queue and only mutate the mirror **after** `area.set` succeeds.
3. **Runs** are managed by `Coordinator` (`src/lib/run/coordinator.ts`):
   - `startRun` holds a synchronous start reservation (`starting` flag) before its first `await` and returns `RUN_ACTIVE` for concurrent calls.
   - `CurrentRun` owns an `AbortController` and a 20 s heartbeat timer. `writeState` / `persistProgress` merge `result` onto the latest `session.getDraft(tabId)` (never clobber concurrent draft edits or `seen: true`). `finish` always clears the heartbeat timer and cleans `this.current` in `finally`.
   - Streams: `readStream` cancels its reader on early exit or errors, aborts reads on signal abort, and throws `StreamProviderError` for provider `error` events. Coordinator treats empty bodies, HTML content types, and streams without a terminal marker as `ERROR` (`BAD_RESPONSE`), and marks `length`/`max_tokens` truncation as `FINISHED` with `partial: true` plus a warning.
4. **Message router** (`background.ts` `chrome.runtime.onMessage`):
   - Requires `sender.id === chrome.runtime.id` and `isAllowedBackgroundSender(...)`:
     - Content scripts (`sender.tab` present): only `capture:regionPicked` and `capture:imagePicked`; `tabId` is always taken from `sender.tab.id`.
     - Extension pages: only `isUiRequest(message)` and `sender.url` starting with `chrome.runtime.getURL('')`.
   - Never add an API-key-bearing settings route to content scripts.
5. **Popup & Options UIs** talk to the background via `chrome.runtime.sendMessage` and refresh on `chrome.storage.onChanged` (`PopupApp` filters/debounces logically via `refreshSeq`; `OptionsApp` listens only to local `fs:*` settings keys and uses `loadSeq`).
   - Popup text model: for page selections/images, manual text lives in `draft.manualText` and selection text stays in `draft.input.text`; `draft.activeInput` (`'selection' | 'manual'`) decides what is sent.
   - Modals use `src/lib/ui/primitives/Dialog.svelte` (`showModal()`), never bare `<dialog open>`.
   - Options forms are not wrapped in `{#key}` remounts, so unsaved drafts in sibling forms survive saves. Forms show "Saved" only when their `onsave` promise resolves to `true`.

## Conventions & Security

- **i18n:** Runtime UI, coordinator warnings, image fallback prompt, and context menus all use `src/lib/ui/i18n.ts` (`t` / `translate`) with dictionaries `src/lib/ui/i18n-{en,de,es,fr,pt}.ts`. Keep key sets identical across all 5 files (enforced by `i18n.test.ts`). Legacy `src/i18n/` files are unused at runtime; do not wire them back in.
- **Prompt assembly:** Always use function replacers (`template.replace(/.../g, () => value)`) so `$&`, `$$` etc. in role prompts stay literal. Built-in role examples must respect the plain-text (no `###` markdown) rule.
- **Sampling:** `samplingParams` clamps to provider ranges (Anthropic temperature/top_p 0–1; top_p 0–1; penalties -2..2, never sent to Anthropic) and ignores non-finite values.
- **TLS:** Cleartext `http://` endpoints outside loopback/private networks require explicit `confirm` via `isInsecureRemoteHttpUrl` (key `endpoint.insecureHttpConfirm`). Never commit API keys; there are no real keys in tests.
- **Image canvas:** Always fill white (`#ffffff`) before `drawImage` when exporting to JPEG so transparent images don't turn black.
- **Content script:** Pick handlers require `event.isTrusted`; pass `info.frameId` to content-script messages for frame-specific operations; all frames have the script (`all_frames: true`).
- **Packaging:** Release scripts delete target zips before `zip -r`. `source-firefox.mjs` uses path-segment ignores and includes `bun.lockb`.

## Testing Guidelines

- Unit tests live in `tests/unit/*.test.ts` and run offline with `MemoryStorageArea` (supports `latencyMs`) and stubbed `fetch`. Clean up coordinators with `coord.dispose()` where runs are left open.
- E2E tests use `FakeProvider` (`tests/support/FakeProvider.ts`). Default OpenAI SSE finishes with `data: [DONE]`; Gemini native default stream includes `finishReason: "STOP"`. Never accept `['FINISHED', 'ERROR']` in assertions — assert `FINISHED` and result text.
- Browser profiles (`fs-e2e-*` temp dirs) are automatically deleted when `context.close()` is called via the wrapped close in `tests/e2e/helpers.ts` and `smoke.spec.ts`.
- Run `bun run check`, `bun run test:unit`, `bun run lint`, and `bun run build && npx playwright test` before finishing non-trivial work.
