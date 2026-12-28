# Handoff — Fact Spreader v2 (working notes)

Working copy: /Users/caboe/project/browser-fact/work — synced to /Users/caboe/project/fact-check-extension-2.
Policy: danger-full-access. node_modules synced (includes vitest 2.1.9, @axe-core/playwright, tailwind v4.3.5).

## Final verified state in target repo
- bun run check → 0 errors 0 warnings
- vitest run → 9 files / 47 tests pass
- playwright test tests/e2e/ → 15 tests pass (smoke, providers, capture, options, popup-states, a11y)
- bun run build / build:firefox → ok, manifests version 6.0.0, chrome minimum 111, firefox strict_min_version 128.0
- bun run release → release-2026-12-24.zip created in repo
- bun run release:firefox → release-firefox-2026-12-24.zip + source-firefox-2026-12-24.zip created in repo (git repo needed for source script)
- axe scan: popup (draft) and options page pass wcag2a/2aa/21a/21aa

## Phases
0–5 done. Phase 6 partially: axe scans (one state each), i18n error messages for all codes and all 5 locales,
result error localized, privacy panel, 250ms throttle already in coordinator, min versions in manifests.
NOT done: screenshot acceptance at 7 widths, keyboard/import/zoom manual checks, error-class E2E breadth,
200% zoom, manual Chrome/Firefox acceptance.
Phase 7 partially: version 6.0.0, S6 min versions, CHANGELOG 6.0.0, short v2 notes prepended to README/AGENTS/tests README,
release zips + source zip. NOT done: www docs, WEB_STORE.md, full AGENTS/README rewrite (they still describe v1 below the note).
Lint/prettier not re-run after the v2 rewrite.

## Test files
tests/unit: migrate, schema (in prompt.test), stream, payload, prompt, coordinator, models, rag, video, i18n.
tests/e2e: helpers, smoke, providers, capture, options, popup-states, a11y.
Legacy tests/extension.spec.ts and rag_duplicate.spec.ts were deleted (old UI gone).

## Docs / keys
i18n for UI: src/lib/ui/i18n.ts + i18n-{en,de,es,fr,pt}.ts (new module, separate from typesafe-i18n).
Options UI: src/lib/ui/options/{OptionsApp,OptionsHeader,EndpointCard,EndpointForm,ModelPicker,RoleEditor,SamplingForm,RagList,PrivacyPanel,templates}.svelte|ts
Popup: src/lib/ui/popup/{PopupApp,SourceLine,MediaPreview,ConflictDialog}.svelte
