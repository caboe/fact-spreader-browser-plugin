# Phasen (v2)

Die Umsetzung erfolgt in acht Phasen (0 bis 7). Jede Phase endet mit einem Tor: einer Bedingung, die erfüllt sein muss, bevor die nächste Phase beginnt. Die Architektur steht in [01-architektur.md](01-architektur.md), das Design in [02-design.md](02-design.md), die Testfälle in [04-tests-und-abnahme.md](04-tests-und-abnahme.md), Risiken und offene Entscheidungen in [05-risiken-und-offene-punkte.md](05-risiken-und-offene-punkte.md).

Die drei vorbestehenden Änderungen in `public/manifest.json`, `public/manifest.firefox.json` und `src/lib/util/role.svelte.ts` bleiben erhalten und bilden die Basis. Die Manifeste stehen damit auf `5.0.1` und steigen in Phase 7 auf `6.0.0`; die weichere Vorgabe der Wortzahl aus `role.svelte.ts` geht in `src/lib/prompt/roleTemplate.ts` über. Beides wird nicht zurückgenommen.

## Übersicht

| Phase | Ergebnis                                                                   | Tor                                                              |
| ----- | -------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 0     | Spikes beantwortet, Entscheidungen festgehalten                            | alle Zeilen der Spike-Tabelle sind entschieden                   |
| 1     | Speicher, Migration, Lauf-Koordinator, Protokoll, Tokens, Basiskomponenten | Unit-Tests grün; ein Lauf übersteht das Schließen des Popups     |
| 2     | Provider-Adapter, Modellabruf, RAG-Stufe                                   | Offline-Tests gegen den gefälschten Anbieter grün                |
| 3     | Vorbelegung, ausstehende Erfassungen, Konfliktdialoge, Bild und Video      | E2E für Vorbelegung, Tabwechsel, Konflikt und Abbruch grün       |
| 4     | Einstellungs-Tab mit allen Abschnitten, fünf Sprachen                      | Konfiguration vollständig außerhalb des Popups                   |
| 5     | Popup mit allen Zuständen, Badge, Sprung zum laufenden Tab                 | alle Popup-Zustände im E2E grün                                  |
| 6     | Barrierefreiheit, Design-Abnahme, Fehlerzustände, Datenschutz              | Abnahmekriterien 8 und 10 erfüllt                                |
| 7     | Dokumentation, Version 6.0.0, beide Builds                                 | `check`, `lint`, `test:unit` und `test` grün; beide ZIPs erzeugt |

## Phase 0 – Spikes

**Ziel.** Unsichere Annahmen prüfen, bevor Code entsteht, der darauf aufbaut. Spikes laufen in einem Wegwerf-Zweig oder außerhalb des Projekts; nichts davon bleibt im Hauptstand. Die Ergebnisse werden in `05-risiken-und-offene-punkte.md` unter „Entscheidungen aus Phase 0“ eingetragen.

| Nr. | Frage                                                          | Versuch                                                                                                                                               | Entscheidungsregel                                                                                                                                        |
| --- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | Wie übergibt Gemini ein YouTube-Video und eine direkte Datei?  | mit einem echten Schlüssel `fileData` mit `mimeType` `video/*` und `video/mp4` für eine YouTube-URL sowie `inlineData` für eine Datei von 5 MB senden | funktionierendes `mimeType` festhalten; YouTube bleibt auf eine URL je Anfrage beschränkt                                                                 |
| S2  | Reicht die 15-MB-Grenze für `inlineData`?                      | eine Datei von 15 MB als Base64 senden                                                                                                                | bei Ablehnung Grenze auf 10 MB senken oder Upload über die Files API ergänzen; Abnahmekriterium 6 wird dann ausdrücklich angepasst, nicht stillschweigend |
| S3  | Schlüssel im Header oder in der Abfrage?                       | `x-goog-api-key` gegen `?key=` testen                                                                                                                 | Header verwenden, wenn er akzeptiert wird; sonst Abfrage nur für Gemini                                                                                   |
| S4  | Übersteht ein Lauf lange Pausen im Stream?                     | 60 s Stream mit Pausen von 20 s in Chrome und Firefox, Heartbeat alle 20 s nach `chrome.storage.session`                                              | reicht der Heartbeat, bleibt es dabei; sonst zusätzlich `chrome.alarms` prüfen                                                                            |
| S5  | Baut Tailwind v4 mit zwei HTML-Einstiegen?                     | `popup` und `options` in einem Vite-Durchlauf bauen                                                                                                   | bei Namenskollisionen der Chunks eigener Build `vite.options.config.ts` nach dem Muster von `vite.scripts.config.ts`                                      |
| S6  | Welche Mindestversionen fordern Tailwind v4 und die Skripte?   | Build mit den Tailwind-v4-Zielen (Chrome 111, Firefox 128) gegen die Skriptziele `chrome87` und `firefox102`                                          | `minimum_chrome_version` und Skriptziele auf die höchste nötige Version heben (Richtwert des Schwesterprojekts: 120)                                      |
| S7  | Wie verhalten sich `storage.session` und IndexedDB in Firefox? | Entwurf und Medium in einem privaten Fenster anlegen und abrufen                                                                                      | eigener Kontext je Fenster ist gewollt; fehlt die Sitzung, Ersatz durch `chrome.storage.local` mit Ablaufzeit                                             |
| S8  | Öffnet `openOptionsPage()` in Firefox einen Tab?               | Aufruf aus dem Popup                                                                                                                                  | falls die Seite eingebettet öffnet, `chrome.tabs.create` mit `options.html` verwenden                                                                     |
| S9  | Bleiben die Schriftpfade wurzelrelativ?                        | gebautes CSS prüfen                                                                                                                                   | bei Umschreiben relative Pfade verwenden                                                                                                                  |
| S10 | Schaltet `--lang` die Sprache um?                              | Chromium mit `--lang=es` starten und `chrome.i18n.getUILanguage()` prüfen                                                                             | falls ohne Wirkung, Sprache im E2E über einen Testschlüssel setzen                                                                                        |

**Ergebnis.** Eine Tabelle mit zehn Entscheidungen; keine Änderung am Hauptstand. S1 bis S3 brauchen einen echten Gemini-Schlüssel des Benutzers.

## Phase 1 – Fundament

**Ziel.** Die neue Grundlage steht: v6-Speicher, Migration, Lauf-Koordinator im Hintergrund, Nachrichtenprotokoll, Design-Tokens und Basiskomponenten. Ein Lauf überlebt das Schließen des Popups.

**Aufgaben**

1. Build: zweiter Vite-Einstieg `src/options.ts` mit `public/options.html`; `options_ui` in beiden Manifesten (`page: options.html`, `open_in_tab: true`); Tailwind v4 mit `@tailwindcss/vite`; neues `src/app.css`; Skeleton, `tailwind.config.ts`, `postcss.config.js` und `@tailwindcss/forms` entfernen (siehe [02-design.md](02-design.md) Abschnitt 9).
2. Modell und Speicher: `src/lib/model/types.ts`, `schema.ts`, `migrate.ts`; `src/lib/storage/local.ts`, `session.ts`, `media.ts` (IndexedDB `fact-spreader-media`). Schlüssel `fs:*`; sämtliche Schreibzugriffe laufen über den Hintergrund.
3. Migration 5 nach 6 beim Start des Workers: alte Schlüssel lesen (ihre Werte sind JSON-Zeichenketten), umschreiben, idempotent; die alten Schlüssel bleiben als Rückfallebene liegen.
4. Lauf: `src/lib/run/coordinator.ts`, `payload.ts`, `stream.ts`, `src/lib/messages/protocol.ts`. Ein aktiver Lauf, Snapshot der Einstellungen, Heartbeat, Zustände und Fehlercodes aus [01-architektur.md](01-architektur.md) Abschnitt 6; verwaiste Läufe werden `INTERRUPTED`.
5. Oberfläche: Tokens, Schriften, Logo und die Basiskomponenten aus [02-design.md](02-design.md) Abschnitt 4.1; vorläufige Minimalansichten für Popup und Einstellungs-Tab.
6. Tests: Vitest einrichten (Skript `test:unit`, Umgebung `node`), `MemoryStorageArea` nach dem Muster des Schwesterprojekts.

**Betroffene Dateien**

- Neu: `src/options.ts`, `public/options.html`, `src/lib/model/*`, `src/lib/storage/*`, `src/lib/run/*`, `src/lib/messages/protocol.ts`, `src/lib/ui/primitives/*`, `src/lib/ui/options/OptionsApp.svelte`, `src/lib/ui/popup/PopupApp.svelte`, `public/fonts/*`, `public/brand/*`, `tests/unit/*`.
- Geändert: `vite.config.ts`, `package.json`, beide Manifeste, `public/popup.html`, `src/app.css`, `src/main.ts`, `src/background.ts`, `src/lib/prompt/*`, `tests/extension.spec.ts`, `playwright.config.ts`.
- Entfernt: `tailwind.config.ts`, `postcss.config.js`, `src/lib/state/theme.svelte.ts`.

**Tests.** Unit: Migration (idempotent, alte Schlüssel bleiben), Schema-Validierung, Koordinator-Zustände mit gefälschtem `fetch`, Absenderprüfung, Prompt-Aufbau, Stream-Parser. E2E: die bestehende Suite wird auf die neuen Test-IDs ausgerichtet (siehe [04-tests-und-abnahme.md](04-tests-und-abnahme.md)).

**Tor.** Unit-Tests grün; ein im Popup gestarteter Lauf endet nach dem Schließen des Popups im Hintergrund, und das Ergebnis ist in der vorläufigen Ansicht sichtbar.

Die Phase ist groß. Sie kann in zwei Schritten umgesetzt werden (1a Build und Design, 1b Speicher und Lauf); das Tor gilt für beide zusammen.

## Phase 2 – Provider-Adapter und Modellabruf

**Ziel.** Alle API-Typen laufen über den Koordinator, Modelle lassen sich beim Anbieter abrufen, und die RAG-Stufe liegt vor dem Anbieteraufruf.

**Aufgaben**

1. `src/lib/run/providers/models.ts`: Modellverzeichnisse je `apiType` (OpenAI-kompatibel `GET {Basis}/models`, Ollama `GET {Ursprung}/api/tags` mit `models[].name`, Anthropic `GET {Ursprung}/v1/models`, Gemini `GET …/v1beta/models` mit `generateContent`); Herkunftsprüfung mit `ORIGIN_MISMATCH` vor jedem Aufruf; Cache 24 Stunden; Vorlagen dürfen `modelsUrl` überschreiben; Verzeichnishinweise überschreiben nie die manuelle Einstellung.
2. `payload.ts`: Header je `apiType`; `max_tokens` (Anthropic mit Standard 4096, OpenAI nur wenn gesetzt); Sampling nur, wenn aktiviert; keine Frequenz- oder Präsenzstrafe für Anthropic; jeder Aufruf mit `redirect: 'error'`, `credentials: 'omit'` und `cache: 'no-store'`.
3. Neuer Adapter `apiType: 'gemini'` (nativ): `POST …/v1beta/models/{Modell}:streamGenerateContent?alt=sse` mit `systemInstruction`, `contents[].parts[].fileData` beziehungsweise `inlineData` und `generationConfig`. `stream.ts` liest zusätzlich das native Gemini-Format.
4. `testEndpoint(endpointDraft)`: dieselbe Anfrage wie ein Lauf mit festem kurzem Text und `max_tokens` 16, Abbruch nach dem ersten Fragment; Ergebnis `{ model, latencyMs }`.
5. RAG-Stufe im Koordinator: vor dem Anbieteraufruf, nur bei Texteingabe; Fehler werden zu Warnungen im Ergebnis.
6. Einmalige Prüfung aller zwölf Vorlagen (der elf bestehenden und der neuen Gemini-nativen) gegen die echten Verzeichnisse (von Hand, mit eigenen Schlüsseln); das Ergebnis wird als Tabelle in `05-risiken-und-offene-punkte.md` festgehalten. Anbieter ohne Verzeichnis bleiben bei der manuellen Eingabe.

**Betroffene Dateien.** Neu: `src/lib/run/providers/models.ts`, `src/lib/run/rag.ts`, `tests/support/FakeProvider.ts`, `tests/unit/*.test.ts`. Geändert: `src/lib/run/payload.ts`, `src/lib/run/stream.ts`, `src/lib/run/coordinator.ts`, `src/lib/model/types.ts`, `src/lib/model/schema.ts`, `src/lib/prompt/*`, `src/i18n/*/index.ts`.

**Tests.** Unit: URL-Ableitung je `apiType`, Herkunftsprüfung, Header und Body je `apiType`, `max_tokens`-Regeln, Stream-Parser-Zweige (OpenAI, Ollama, Anthropic mit `thinking_delta`, Gemini nativ), RAG-Warnungen. E2E gegen den gefälschten Anbieter: Modellabruf, manuelle Eingabe, leeres Verzeichnis, 401, 429, 500, langsamer Stream.

**Tor.** Unit-Tests und der E2E-Lauf gegen den gefälschten Anbieter sind grün, ohne echte Schlüssel.

## Phase 3 – Erfassung

**Ziel.** Inhalte kommen sicher von der Seite in den Entwurf: Vorbelegung aus der Auswahl, ausstehende Erfassungen aus dem Kontextmenü, Bildauswahl und Video-URL. Konflikte werden bestätigt, statt stillschweigend zu überschreiben.

**Aufgaben**

1. Content-Script: `getSelectedContent` liefert Text (Fensterauswahl und Auswahl im aktiven Eingabefeld), Seiten-URL und Titel. Der Textauswahlmodus mit `enableTextSelect` und `disableTextSelect` entfällt. Die Bildauswahl sendet eine `PendingCapture` an den Hintergrund statt der Nachricht `imageSelected`. `processImage` arbeitet mit längster Kante 1600 px und JPEG-Qualität 0,85. Meldungen werden i18n-Schlüssel, Stile ein eigener Block `fs-content-…`.
2. Hintergrund: `fs:pending` je Tab mit Ablaufzeit von höchstens fünf Minuten; `resolvePending` und `applyPageSelection(tabId)`; Aufräumen beim Start, bei `chrome.tabs.onRemoved` und beim Ersetzen. Vierter Menüeintrag auf `video`. `resolveVideo` liefert auf YouTube-Seiten die Watch-URL, sonst `video.currentSrc` oder `og:video`, sofern http oder https und kein `blob:`. Direkte Dateien bis 15 MB (oder die Grenze aus S2) werden in IndexedDB geladen, YouTube bleibt eine URL.
3. Konfliktregeln aus [01-architektur.md](01-architektur.md) Abschnitt 7 im `ConflictDialog`, Wortlaute aus [02-design.md](02-design.md) Abschnitt 6.1. Vorbelegt wird nur, wenn der Tab-Platz leer ist.
4. Das vorläufige Popup erhält `SourceLine`, `MediaPreview` und `ConflictDialog`; der endgültige Umbau folgt in Phase 5.

**Betroffene Dateien.** Geändert: `src/content.ts`, `src/background.ts`, `src/TSelectedContent.ts`, `src/lib/capture/selection.ts`, `src/lib/capture/image.ts`, `src/lib/capture/video.ts`, `src/lib/messages/protocol.ts`, `src/lib/storage/session.ts`, `src/lib/storage/media.ts`, `src/i18n/*/index.ts`. Neu: `tests/e2e/capture.spec.ts`.

**Tests.** Unit: `resolveVideo` (YouTube, direkte Datei, `blob:`, fehlendes Video), Auswahl im Eingabefeld, Größengrenzen. E2E: Vorbelegung im leeren Tab, keine Vorbelegung bei vorhandenem Entwurf, Tabwechsel mit Erhalt, Schließen des Popups während des Laufs, Konfliktdialoge (Lauf im selben Tab, Lauf in anderem Tab, neuer Inhalt), Abbruch mit Teiltext, Bildauswahl, Video als YouTube-URL und als Datei, gesperrte Seite.

**Tor.** E2E für Vorbelegung, Tabwechsel, Konflikt und Abbruch ist grün.

## Phase 4 – Einstellungs-Tab

**Ziel.** Die gesamte Konfiguration liegt im Einstellungs-Tab, der zugleich die Startseite ist. Alle Texte gibt es in fünf Sprachen.

**Aufgaben**

1. `OptionsApp.svelte` mit `OptionsHeader` und den sechs Abschnitten `start`, `endpunkte`, `rollen`, `antwort`, `rag`, `datenschutz` (Layout in [02-design.md](02-design.md) Abschnitt 5.1).
2. Endpunkte: `EndpointCard` und `EndpointForm` mit Vorlagenauswahl, maskiertem Schlüssel, `ModelPicker` und Test-Schaltfläche. `canProcessImages` bleibt manuell, `canProcessVideo` ist nur für Gemini voreingestellt.
3. Rollen: `RoleEditor` für eigene Rollen, für die beiden eingebauten Rollen (Überschreibung im Speicher, Original im Code) und für die Master-Vorlage `roleTemplate`. Warnung, wenn `{roleStyle}` oder `{wordCount}` fehlt. „Standard wiederherstellen“ je Feld mit Bestätigung. Die Überschrift „IMMUTABLE“ und das Markdown-Verbot in der Vorlage werden bereinigt.
4. Antwort und Sampling: `SamplingForm` mit Wortzahl 3 bis 500, Standardrolle und vier Parametern mit Schalter; `max_tokens` und Rollenplatzierung je Endpunkt.
5. RAG: `RagList` mit Modus, `top_k` und Duplikatprüfung.
6. Datenschutz: Hinweis auf die Klartextschlüssel, Version, Verweise auf die Dokumentation.
7. Erstinstallation: Der Hintergrund öffnet `options.html#intro` in einem neuen Tab. `hasSeenIntroduction` gibt es nur noch einmal, in `fs:ui`.
8. i18n: alle neuen Texte in `en`, `de`, `es`, `fr` und `pt`; die heute fest verdrahteten Texte werden Schlüssel; die Sprache kommt einheitlich aus `chrome.i18n.getUILanguage()`, auch im Popup statt `navigator.language`.
9. Die Konfigurationsansichten des Popups werden entfernt.

**Betroffene Dateien.** Neu: `src/lib/ui/options/*`. Geändert: `src/options.ts`, `src/background.ts`, `src/lib/model/schema.ts`, `src/lib/state/L.svelte.ts`, `src/i18n/*/index.ts`, `www/`. Ersetzt: die Komponenten `Config`, `EndpointList`, `AddEndpointForm`, `EditEndpointForm`, `RoleConfig`, `RagConfig`, `RagEndpointList`, `EditRagEndpointForm`, `AdvancedParams`.

**Tests.** E2E: Einstellungs-Tab öffnet als Startseite, Intro beim ersten Start, Endpunkt anlegen, ändern, testen und löschen, Modellabruf und manuelle Eingabe, Rolle anlegen und Standard wiederherstellen, Master-Vorlage mit fehlendem Platzhalter, Sampling und Wortzahl, RAG-Duplikat (der bestehende Test `rag_duplicate.spec.ts` wird übertragen), fünf Sprachen.

**Tor.** Konfiguration, Rollen, System-Prompt, Sampling, Antwortlänge, `max_tokens`, Rollenplatzierung und RAG liegen vollständig im Einstellungs-Tab. Im Popup gibt es keine Konfigurationsansicht. Alle fünf Sprachen sind vollständig, es gibt keine fest verdrahteten Texte.

## Phase 5 – Popup-Umbau

**Ziel.** Das Popup zeigt nur noch Eingabe, Lauf und Ergebnis, in allen Zuständen aus [02-design.md](02-design.md) Abschnitt 6.

**Aufgaben**

1. `PopupApp.svelte` mit `PopupHeader` (Zahnrad als echte Schaltfläche mit `chrome.runtime.openOptionsPage()`), `SourceLine`, `MediaPreview`, Eingabefeld, Kontext-Schalter, `RunPanel`, `ResultView` und `ConflictDialog`.
2. Zustände: leer mit und ohne Vorbelegung, Entwurf, läuft, fertig, unvollständig, Fehler, die drei Konfliktfälle und die gesperrte Seite.
3. `?tabId=<id>` bestimmt den Ziel-Tab; ohne Parameter gilt der aktive Tab. Badge „…“ während eines Laufs, `1` bei ausstehender Erfassung; `setResultSeen` setzt das Badge zurück.
4. Sprung zum Tab mit dem laufenden Lauf und Abbruch von dort.
5. Entfernt werden: das `$effect` in `Popup.svelte`, die zweite `hasSeenIntroduction`, die Akkordeon-Schritte, der Regler für die Antwortlänge und die erweiterten Parameter. Ebenfalls entfernt werden der alte Zustand (`src/lib/state/`, `src/lib/util/PersistState.svelte.ts`, `src/lib/util/unifiedStorage.svelte.ts`, `src/lib/util/customRoles.svelte.ts`), `src/TSelectedContent.ts` und der unbenutzte Altbestand `src/popup.ts`.
6. Test-IDs der neuen Komponenten festlegen und die zwölf bestehenden Tests auf die neue Oberfläche ausrichten.

**Betroffene Dateien.** Neu: `src/lib/ui/popup/*`. Geändert: `src/main.ts`, `src/background.ts`, `tests/extension.spec.ts`. Entfernt: `src/lib/components/Popup.svelte`, `src/lib/components/FactCheck.svelte`, `src/lib/components/steps/*`, `src/popupState.svelte.ts`.

**Tests.** E2E: alle Zustände, Kopieren, Zurücksetzen, Zahnrad öffnet den Tab, Badge, Sprung zum Tab, Schließen und erneutes Öffnen während des Laufs.

**Tor.** Alle Popup-Zustände sind im E2E grün; die Absichten der zwölf bestehenden Tests bleiben erhalten.

## Phase 6 – Härtung

**Ziel.** Barrierefreiheit, Design und Fehlerverhalten erreichen die Abnahmekriterien.

**Aufgaben**

1. Barrierefreiheit: `@axe-core/playwright` für Popup und Einstellungs-Tab, Tastaturwege, Live-Regionen, 200 Prozent Zoom ([02-design.md](02-design.md) Abschnitt 7).
2. Design-Abnahme: Bildschirmfotos bei 375, 768, 1024, 1440, 2560, 3840 und 11600 px sowie 400 px für das Popup; Prüfpunktliste aus [02-design.md](02-design.md) Abschnitt 8; Messung der Textfarbe auf primären Schaltflächen.
3. Fehlerzustände: für jeden Fehlercode aus [01-architektur.md](01-architektur.md) Abschnitt 5.4 eine Meldung in fünf Sprachen; Hinweise für 401 und 403 (Schlüssel), 429 (Ratenlimit, kein Neuversuch), Netzwerk und CORS (lokale Anbieter, `OLLAMA_ORIGINS`), fehlerhafte Antwort und leere Liste.
4. Datenschutz: Hinweis auf der Startseite und in der Doku, dass Schlüssel im Klartext im Browser liegen. Keine Protokollierung von Schlüsseln oder Inhalten, keine Telemetrie, `detail` in Fehlern enthält nie Schlüssel oder Inhalte.
5. Streaming-Leistung: Teiltexte höchstens alle 250 ms schreiben; langer Text ohne Ruckeln; langer Ergebnisbereich mit Bildlauf.
6. Von Hand: das echte Toolbar-Popup in Chrome und Firefox, das Firefox-Privatfenster und der Worker-Neustart während eines Laufs.

**Tests.** a11y-Scan ohne Verstöße der Stufen A und AA; Bildschirmfoto-Vergleich gegen die sieben Breiten; E2E für jede Fehlerklasse gegen den gefälschten Anbieter; Leistungstest mit 200 Fragmenten.

**Tor.** Abnahmekriterien 8 und 10 sind erfüllt; keine Konsolenfehler; keine Verstöße in den a11y-Scans.

## Phase 7 – Dokumentation und Release

**Ziel.** Version 6.0.0 ist in beiden Browsern baubar, dokumentiert und veröffentlichungsfertig.

**Aufgaben**

1. `README.md`, `AGENTS.md` (Version, Stack, Architektur, Zustandsmodell, neue Schlüssel), `CHANGELOG.md` (Eintrag 6.0.0), `WEB_STORE.md` (Beschreibung, Datenschutz, neue Funktionen), `www/` (Einstellungs-Tab, Video, Datenschutz) und `tests/README.md` (Setup ohne echte Schlüssel).
2. Version 6.0.0 in beiden Manifesten; `minimum_chrome_version` aus S6; `release` und `release:firefox` erzeugen die ZIPs.
3. Namen und IDs: „Fact Spreader“ und die Firefox-ID bleiben. Die Abgrenzung zum zweiten gleichnamigen Projekt (Server-Client) wird vor der Veröffentlichung geklärt ([05-risiken-und-offene-punkte.md](05-risiken-und-offene-punkte.md)).
4. Die alten Schlüssel bleiben bis zur nächsten Hauptversion als Rückfallebene liegen.

**Tests.** `bun run check`, `bun run lint`, `bun run test:unit`, `bun run test`; Inhaltsprüfung beider ZIPs (popup.js, popup.css, options.js, options.css, content.js, background.js, manifest.json, popup.html, options.html, Schriften, Logo).

**Tor.** Alle vier Befehle sind grün, ohne Netzwerkzugriff auf echte Anbieter; beide ZIPs enthalten die erwarteten Dateien.

## Reihenfolge und Abhängigkeiten

| Phase | hängt ab von | kann parallel laufen mit |
| ----- | ------------ | ------------------------ |
| 0     | nichts       | nichts                   |
| 1     | 0            | nichts                   |
| 2     | 1            | 3, ohne die Videofälle   |
| 3     | 1            | 2                        |
| 4     | 1, 2         | 3                        |
| 5     | 3, 4         | nichts                   |
| 6     | 5            | nichts                   |
| 7     | 6            | nichts                   |

## Was in keiner Phase passiert

Nicht Teil von v2: Verlauf früherer Prüfungen, Import und Export, eigene Anfrage-Header, Markdown-Rendering der Antwort, Side Panel, Gerätetoken, Server-Endpunkt `/v1/factcheck`, kompakter Bericht mit Bewertungskarten, Dunkelmodus, automatische Neuversuche.
