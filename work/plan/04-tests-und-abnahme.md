# Tests und Abnahme (v2)

Alle automatischen Tests laufen offline: ohne echte Schlüssel und ohne echte Anbieter. Echte Anbieter kommen nur in einer freiwilligen Live-Suite vor. Die Testfälle beziehen sich auf [01-architektur.md](01-architektur.md) und [02-design.md](02-design.md); die Phasen stehen in [03-phasen.md](03-phasen.md).

## 1. Grundsätze

- Drei Schichten: Unit-Tests (Vitest) für reine Logik, E2E-Tests (Playwright) gegen die gebaute Chrome-Erweiterung mit lokalem gefälschtem Anbieter, manuelle Abnahme für alles, was sich nicht automatisieren lässt.
- Deterministisch: Zeitverhalten steuert der gefälschte Anbieter (`tests/support/FakeProvider.ts`). Keine festen Wartezeiten außer im Fall „langsamer Stream“.
- Stabilität über Test-IDs: `data-testid` bleibt die Grundlage. Neue Komponenten erhalten neue IDs; alte IDs wie `connection-icon-settings`, die im Code nicht existieren, werden nicht mehr erwartet.
- Jeder E2E-Fall beginnt mit einem leeren Profil oder einem Profil im Migrationszustand; kein Fall hängt vom vorherigen ab (`workers: 1` bleibt, weil sich die Suite einen Browser-Kontext teilt).

## 2. Unit-Tests (Vitest)

**Einrichtung.** `vitest` als Entwicklungsabhängigkeit, `vitest.config.ts` mit `include: ['tests/unit/**/*.test.ts']` und `environment: 'node'`; Skript `test:unit` ruft `vitest run` auf. `tests/support/MemoryStorageArea.ts` implementiert die Speicherfläche `{ get, set, remove }` aus [01-architektur.md](01-architektur.md) Abschnitt 2, damit Migration und Koordinator ohne Browser laufen.

| Modul                     | Fälle                                                                                                                                                                                                                                                                                           |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `model/migrate.ts`        | liest Werte als JSON-Zeichenkette und als Objekt; alte Schlüssel bleiben unverändert; zweiter Aufruf ändert nichts; fehlende Schlüssel; `name` wird zu `id`; Themenschlüssel wird verworfen; unbekannte Felder werden verworfen; `schemaVersion` wird 6                                         |
| `model/schema.ts`         | gültige und ungültige Endpunkte, Rollen, Sampling-Werte und RAG-Einträge; Grenzen für Wortzahl (3 bis 500), `top_k` und `max_tokens`; Pflichtfelder `id` und `title`                                                                                                                            |
| `run/providers/models.ts` | URL-Ableitung je `apiType` (mit und ohne abschließenden Schrägstrich, mit `/chat/completions`, mit eigener `modelsUrl`); Herkunftsgleichheit, sonst `ORIGIN_MISMATCH`; leere Liste; Cache-Ablauf nach 24 Stunden; Verzeichnishinweise ändern die manuelle Einstellung nicht                     |
| `run/payload.ts`          | Header je `apiType` (kein `Authorization` bei leerem Schlüssel); `max_tokens` nur für Anthropic mit Standard 4096 und für OpenAI nur wenn gesetzt; Sampling nur wenn aktiviert; keine Frequenz- oder Präsenzstrafe für Anthropic; Rollenplatzierung `system` und `inline`; Bild- und Videoteile |
| `prompt/*`                | Aufbau mit Rolle, Wortzahl, RAG-Kontext und eigenem Kontext; fehlende Platzhalter werden gemeldet; Master-Vorlage mit Überschreibung und ohne                                                                                                                                                   |
| `run/stream.ts`           | Zweige für OpenAI (`delta.content`, `delta.reasoning`), Ollama (`message.content`), Anthropic (`content_block_start`, `content_block_delta`, `thinking_delta`) und Gemini nativ; unvollständige und fehlerhafte Zeilen; Endzustände `THINKING`, `STREAMING`, `FINISHED`                         |
| `run/coordinator.ts`      | Zustandsfolge mit gefälschtem `fetch`; Abbruch ergibt `CANCELLED` mit Teiltext; HTTP-Fehler ergibt Code und `detail` ohne Schlüssel und ohne Inhalt; Worker-Neustart ergibt `INTERRUPTED`; genau ein aktiver Lauf; Teiltexte höchstens alle 250 ms                                              |
| `run/rag.ts`              | RAG nur bei Texteingabe; Fehler wird zur Warnung; Erfolg hängt den Kontext an                                                                                                                                                                                                                   |
| `capture/video.ts`        | YouTube-Watch-URL; direkte Datei; `blob:` wird abgelehnt; `og:video`; fehlendes Video; Größengrenze                                                                                                                                                                                             |
| `capture/selection.ts`    | Fensterauswahl; Auswahl im aktiven Eingabefeld; leere Auswahl; Längengrenze                                                                                                                                                                                                                     |
| `messages/protocol.ts`    | Absenderprüfung (eigene Erweiterung, eigene Herkunft); unbekannte Nachricht; fehlendes `tabId`                                                                                                                                                                                                  |
| Konfliktregeln            | leere Tab-Stelle ergibt direkte Übernahme; Entwurf, Ergebnis und aktiver Lauf ergeben Bestätigung; Lauf in einem anderen Tab ergibt Hinweis                                                                                                                                                     |
| `storage/media.ts`        | Speichern, Lesen, Ersetzen und Entfernen; verwaiste Medien beim Start                                                                                                                                                                                                                           |
| i18n                      | alle fünf Sprachdateien haben dieselben Schlüssel wie `en`; kein Schlüssel ist leer                                                                                                                                                                                                             |

## 3. Gefälschter Anbieter

`tests/support/FakeProvider.ts` ist ein kleiner lokaler HTTP-Server nach dem Muster des Schwesterprojekts: `start`, `stop`, `reset`, `on`, `countRequests` und `requestsTo`. Er ersetzt `tests/config.ts` für die automatische Suite; die Datei bleibt nur für die Live-Suite nötig.

| Pfad                                                         | Verhalten                                                                                      |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `POST /v1/chat/completions`                                  | OpenAI-kompatibler SSE-Strom (`choices[].delta.content`, `delta.reasoning`, `[DONE]`)          |
| `POST /v1/messages`                                          | Anthropic-SSE (`content_block_start`, `content_block_delta`, `thinking_delta`, `message_stop`) |
| `POST /v1beta/models/{Modell}:streamGenerateContent?alt=sse` | Gemini nativ; prüft bei Video, dass `fileData.fileUri` oder `inlineData` vorhanden ist         |
| `GET /v1/models`, `GET /api/tags`, `GET /v1beta/models`      | Modellverzeichnisse der drei Typen                                                             |
| `POST /rag/query`                                            | RAG-Antwort mit Kontext; über `on` auf Fehler umstellbar                                       |
| `GET /test-page`                                             | Testseite mit markierbarem Text, einem Bild und einem `video`-Element                          |

Steuerfälle über `on(path, handler)`: langsamer Strom (Pause je Fragment), 401, 403, 429, 500, leere Liste, abgebrochene Verbindung, fehlerhafte SSE-Zeile, fehlende Berechtigung für den Bild- oder Videoteil.

## 4. E2E-Tests (Playwright)

**Einrichtung.** `bun run build` erzeugt `dist-chrome`. Playwright startet einen persistenten Chromium-Kontext mit `--disable-extensions-except` und `--load-extension` im sichtbaren Modus (`headless: false`) und liest die Erweiterungs-ID aus der Service-Worker-URL. Die Testseite und der gefälschte Anbieter laufen lokal. `tests/config.ts` wird von der automatischen Suite nicht gelesen.

**Helfer** in `tests/support/`: `launchExtension()` liefert Kontext und Erweiterungs-ID; `openExtensionPage(session, 'popup' | 'options', { tabId })`; `openTestPage(session, { text, image, video })` bereitet eine Auswahl vor und liefert die Tab-ID; `startRun(page, input)`, `waitForState(page, state)` und `readSnapshot(page)`.

**Grenzen der Automatisierung.**

- Das Popup wird als Tab geöffnet: `chrome-extension://<ID>/popup.html?tabId=<ID>`. Ohne den Parameter gilt der aktive Tab, und das ist in diesem Aufbau die Erweiterungsseite selbst (gesperrte URL, keine Vorbelegung).
- Das echte Toolbar-Popup und `chrome.action.openPopup()` nach einem Kontextmenü-Klick werden nicht automatisiert. Diese Wege gehören in die manuelle Abnahme.
- Sprachwechsel über `--lang=<Sprache>` beim Start des Kontexts; der Einfluss auf `chrome.i18n.getUILanguage()` ist Spike S10 in [03-phasen.md](03-phasen.md).
- Ein Worker-Neustart ist im E2E nur über `chrome.runtime.reload()` aus einer Erweiterungsseite auslösbar.

**Neue Fälle** (Kriterium = Nummer aus Abschnitt 7).

| Nr. | Fall                                                                                                                                                                                                            | Phase | Kriterium |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | --------- |
| E1  | Markierter Text, leerer Tab: Popup füllt das Feld vor und zeigt die Quell-URL                                                                                                                                   | 3     | 4         |
| E2  | Entwurf vorhanden: keine Vorbelegung, Schaltfläche „Auswahl auf der Seite übernehmen“                                                                                                                           | 3     | 3         |
| E3  | Neue Auswahl bei Ergebnis: Dialog „Ersetzen“ oder „Behalten“, danach passender Zustand                                                                                                                          | 3     | 3         |
| E4  | Lauf in Tab A, Popup in Tab B: Hinweis mit „Zum Tab wechseln“ und „Prüfung abbrechen“                                                                                                                           | 3     | 1, 2      |
| E5  | Popup während des Laufs schließen und erneut öffnen: Fortschritt und Ergebnis sichtbar                                                                                                                          | 3, 5  | 1         |
| E6  | Neuer Auftrag bei aktivem Lauf: Dialog mit dem festgelegten Wortlaut; „Abbrechen“ lässt den Lauf unberührt; „Laufende Prüfung abbrechen und neu starten“ bricht ab, der Teiltext bleibt unvollständig           | 3, 5  | 2         |
| E7  | Abbruch über die Schaltfläche: Zustand `CANCELLED`, Teiltext bleibt                                                                                                                                             | 5     | 2         |
| E8  | Tab schließen: Entwurf, Ergebnis und Medium werden entfernt, der Lauf wird abgebrochen                                                                                                                          | 3     | Randfall  |
| E9  | Bildauswahl auf der Seite: `PendingCapture` im Hintergrund, Übernahme im Popup                                                                                                                                  | 3     | 4         |
| E10 | Gesperrte Seite (`chrome://`): Meldung `RESTRICTED_URL`, keine Vorbelegung                                                                                                                                      | 3     | Randfall  |
| E11 | Video als YouTube-URL: Gemini-Aufruf enthält `fileData.fileUri`                                                                                                                                                 | 3     | 6         |
| E12 | Video als direkte Datei: `inlineData`; Datei über der Grenze ergibt `VIDEO_TOO_LARGE`                                                                                                                           | 3     | 6         |
| E13 | Video mit nicht fähigem Endpunkt: Schaltfläche gesperrt, Begründung sichtbar                                                                                                                                    | 3, 4  | 6         |
| E14 | Modellabruf für OpenAI, Ollama, Anthropic und Gemini; manuelle Eingabe; leere Liste; 401                                                                                                                        | 2, 4  | 5         |
| E15 | `modelsUrl` fremder Herkunft: `ORIGIN_MISMATCH`, `countRequests` bleibt 0                                                                                                                                       | 2     | 5         |
| E16 | Endpunkt testen: `testEndpoint` liefert Modell und Latenz, der Testlauf wird nach dem ersten Fragment abgebrochen                                                                                               | 2, 4  | 5         |
| E17 | Migration: Profil mit alten Schlüsseln; nach dem Start sind `fs:*` gefüllt, Endpunkte, Rollen, Parameter und RAG erhalten; zweiter Start ändert nichts                                                          | 1     | 9         |
| E18 | Einstellungs-Tab: Endpunkt anlegen, ändern, testen, löschen; Rolle anlegen; Standard wiederherstellen; Master-Vorlage ohne Platzhalter warnt; Sampling, Wortzahl, `max_tokens`, Rollenplatzierung; RAG-Duplikat | 4     | 7         |
| E19 | Erstinstallation: `options.html#intro` öffnet sich, `hasSeenIntroduction` steht einmal in `fs:ui`                                                                                                               | 4     | 7         |
| E20 | Fünf Sprachen: Startseite und Popup ohne fehlende Schlüssel                                                                                                                                                     | 4, 6  | 10        |
| E21 | Fehlerklassen: 401 und 403, 429, 500, Netzwerkabbruch, fehlerhafte Antwort, RAG-Fehler als Warnung                                                                                                              | 6     | Randfall  |
| E22 | Worker-Neustart während des Laufs: `INTERRUPTED` mit Teiltext und Meldung `WORKER_RESTARTED`                                                                                                                    | 1, 6  | Randfall  |
| E23 | Badge „…“ während des Laufs, `1` bei ausstehender Erfassung, Zurücksetzen durch `setResultSeen`                                                                                                                 | 5     | 1         |
| E24 | Kopieren des Ergebnisses, Zurücksetzen des Entwurfs, Zahnrad öffnet den Einstellungs-Tab                                                                                                                        | 5     | 7         |

**Altbestand.** Die zwölf Tests aus `tests/extension.spec.ts` und der Test `rag_duplicate.spec.ts` werden in Phase 5 auf die neue Oberfläche ausgerichtet. Sie brauchen bisher einen echten Schlüssel und erwarten Teile, die im Code nicht vorhanden sind oder in den Einstellungs-Tab wandern.

| Test                                                      | Befund heute                                                                          | Ziel in v2                                                                                      |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `Configure and Check Fact`                                | braucht einen echten Schlüssel, erwartet `connection-icon-settings` (nicht vorhanden) | Endpunkt im Einstellungs-Tab anlegen, Prüfung gegen den gefälschten Anbieter, Ergebnis im Popup |
| `Multiple Sequential Fact Checks`                         | zweiter Auftrag lief ohne Bestätigung                                                 | bleibt als zwei abgeschlossene Läufe hintereinander, ohne Konfliktdialog                        |
| `Create and Use Custom Role`                              | Rolle im Popup angelegt                                                               | Rolle im Einstellungs-Tab anlegen und im Lauf verwenden                                         |
| `Test Different Built-in Roles`                           | Rollenauswahl im Popup                                                                | Standardrolle im Einstellungs-Tab wählen, Wirkung im gefälschten Anbieter prüfen                |
| `Copy Response to Clipboard`                              | `response-copy-btn`                                                                   | Kopieren aus `ResultView`                                                                       |
| `Check Empty Input Handling`                              | fest verdrahteter Text „No content selected“                                          | `EMPTY_INPUT` als Meldung in fünf Sprachen                                                      |
| `Verify Response Contains Relevant Content`               | echte Antwort                                                                         | fester Text des gefälschten Anbieters                                                           |
| `Persistence – Endpoint Survives Page Reload`             | Endpunkt in `chrome.storage.local`                                                    | bleibt, prüft zusätzlich `fs:endpoints`                                                         |
| `Selected Endpoint Preserved After Multiple Requests`     | Auswahl im Popup                                                                      | bleibt, Auswahl im Einstellungs-Tab                                                             |
| `Endpoint Selection Persists Across Page Reloads`         | wie zuvor                                                                             | bleibt                                                                                          |
| `Switching Between Endpoints Works Correctly`             | Auswahl im Popup                                                                      | bleibt als Test im Einstellungs-Tab                                                             |
| `Selected Endpoint Not Changing Without User Interaction` | Auswahl im Popup                                                                      | bleibt                                                                                          |
| `rag_duplicate.spec.ts`                                   | `rag-endpoint-error-msg`, `li.endpoint-item`                                          | gleiche Absicht im Einstellungs-Tab mit neuen IDs                                               |

`initializeExtension()` entfällt in der bisherigen Form: Es klickt `intro-lets-go-btn` und `config-new-endpoint-btn`, die beide im Popup nicht mehr existieren. An seine Stelle tritt ein Helfer, der die Startseite einmal überspringt und bei Bedarf einen Endpunkt auf den gefälschten Anbieter anlegt.

## 5. Barrierefreiheit

Die Anforderungen stehen in [02-design.md](02-design.md) Abschnitt 7. Geprüft wird automatisch und von Hand.

- `axe`-Scan der Stufen A und AA für das Popup in den Zuständen leer, Entwurf, läuft, fertig, unvollständig, Fehler und Konflikt sowie für jeden Abschnitt des Einstellungs-Tabs. Keine Verstöße.
- Tastatur: vollständiger Durchlauf ohne Maus; Fokus bleibt beim Zustandswechsel erhalten; Dialoge halten den Fokus und schließen mit Esc; nach dem Schließen kehrt der Fokus zum Auslöser zurück.
- Live-Regionen: Streaming-Text in `aria-live="polite"`, Statuswechsel als Text, Toasts als `role="status"`, Fehler als `role="alert"`.
- Beschriftungen: jedes Feld mit sichtbarem `<label>` oder `aria-label`; Fehlermeldungen über `aria-describedby`.
- Zoom: bei 200 Prozent wird kein Text abgeschnitten; das Popup scrollt senkrecht.
- Farbe ist nie das einzige Signal; Zielgrößen ab 44 px; `prefers-reduced-motion` schaltet Übergänge ab.

## 6. Design-Abnahme

Nach [02-design.md](02-design.md) Abschnitt 8.

- Bildschirmfotos: `tests/screenshots/<breite>-<abschnitt>.png` für die sechs Abschnitte bei 375, 768, 1024, 1440, 2560, 3840 und 11600 px; `tests/screenshots/popup-<zustand>.png` bei 400 px für die Zustände leer, Entwurf, läuft, fertig, unvollständig, Fehler und Konflikt. Vergleich mit dem Playwright-Bildschirmfoto-Vergleich gegen die Referenz.
- Die sieben Prüfpunkte: Tokenwerte, geladene Schriften, sichtbarer Fokus, Zielgrößen und Kontraste, Seitenränder, gesperrte Schaltflächen mit Grund, Burgunderrot nur bei Warnung, Fehler und Löschung.
- Konsole: keine Fehler und keine Warnungen in Popup, Einstellungs-Tab und Content-Script.
- Von Hand: das echte Toolbar-Popup in Chrome und Firefox und der Einstellungs-Tab bei 200 Prozent Zoom.

## 7. Abnahmekriterien

| Nr. | Kriterium                                                                                                                                                                                                                                    | Nachweis                                                                                                                                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Ein Lauf übersteht das Schließen des Popups und den Tabwechsel; Fortschritt und Ergebnis sind im Popup und im Einstellungs-Tab sichtbar.                                                                                                     | E3, E4, E5, E23; Unit `run/coordinator.ts`                                                                                                       |
| 2   | Ein neuer Auftrag während eines aktiven Laufs zeigt den Dialog „Prüfung läuft. Soll dies abgebrochen und eine neue Prüfung gestartet werden?“. Der Abbruch bewahrt den Teiltext als unvollständig. Es gibt keinen stillschweigenden Abbruch. | E6, E7; Unit Konfliktregeln und Koordinator                                                                                                      |
| 3   | Eine neue Auswahl für einen Tab mit Ergebnis oder Entwurf braucht eine Bestätigung, für einen leeren Tab nicht.                                                                                                                              | E1, E2, E3                                                                                                                                       |
| 4   | Das Popup füllt bei markiertem Text das Feld vor und zeigt die Quell-URL.                                                                                                                                                                    | E1, E9                                                                                                                                           |
| 5   | Der Modellabruf funktioniert für die geprüften Vorlagen, die manuelle Eingabe ist möglich, und der Schlüssel verlässt den Ursprung des Endpunkts nicht.                                                                                      | E14, E15, E16; Unit `run/providers/models.ts`; Tabelle der Vorlagenprüfung in [05-risiken-und-offene-punkte.md](05-risiken-und-offene-punkte.md) |
| 6   | Video mit YouTube-URL und direkter Datei bis 15 MB läuft über Gemini; andere Endpunkte sind mit Begründung gesperrt.                                                                                                                         | E11, E12, E13; Unit `capture/video.ts`; die Grenze kann sich durch Spike S2 ändern                                                               |
| 7   | Konfiguration, Rollen, System-Prompt, Sampling, Antwortlänge, `max_tokens`, Rollenplatzierung und RAG liegen vollständig im Einstellungs-Tab, der beim ersten Start die Startseite ist.                                                      | E18, E19, E24                                                                                                                                    |
| 8   | Nur helles Design mit den Tokens des Servers, kein waagerechter Überlauf bei den sieben Breiten, sichtbarer Fokus, Ziele ab 44 px, erfüllte Kontraste, keine Konsolenfehler.                                                                 | Abschnitte 5 und 6                                                                                                                               |
| 9   | Die Migration aus v5 erhält Endpunkte, Rollen, Parameter und RAG-Konfiguration und ist wiederholbar.                                                                                                                                         | E17; Unit `model/migrate.ts`; manuelle Abnahme mit echtem v5-Profil                                                                              |
| 10  | Alle fünf Sprachen sind vollständig, es gibt keine fest verdrahteten Texte.                                                                                                                                                                  | E20; Unit i18n; Suche nach fest verdrahteten Texten                                                                                              |
| 11  | `check`, `lint`, `test:unit` und `test` sind offline grün, beide Builds erzeugen die erwarteten Dateien.                                                                                                                                     | Abschnitt 9; Inhaltsprüfung der ZIPs                                                                                                             |

## 8. Manuelle Abnahme

Diese Punkte sind nicht automatisierbar oder brauchen echte Gegenstellen.

- **Toolbar-Popup (Chrome):** Kontextmenü auf markiertem Text, Bild und Video; `chrome.action.openPopup()`; Popup schließen und erneut öffnen; Zahnrad öffnet den Einstellungs-Tab; gesperrte Seite.
- **Firefox:** `options_ui`, Hintergrundskript statt Service Worker, Privatfenster mit eigener Sitzung und eigenem IndexedDB-Kontext.
- **Video mit echtem Gemini-Schlüssel:** öffentliches YouTube-Video und direkte Datei, jeweils an der Grenze aus Spike S2.
- **Zwölf Vorlagen gegen echte Verzeichnisse:** Modellabruf mit eigenen Schlüsseln für die elf bestehenden und die neue Gemini-native Vorlage; das Ergebnis wird in [05-risiken-und-offene-punkte.md](05-risiken-und-offene-punkte.md) festgehalten.
- **Migration mit echtem v5-Profil:** Kopie eines Profils mit vorhandenen Daten starten, Endpunkte, Rollen, Parameter und RAG sichtprüfen, danach die alte Version starten, um die Rückfallebene zu prüfen.
- **Lange Antwort und langsamer Strom:** 10 000 Zeichen Ergebnis und ein Strom mit 20 Sekunden Pause (Spike S4).

## 9. Befehle

```bash
bun install
bunx playwright install --with-deps
bun run check
bun run lint
bun run test:unit
bun run build
bun run test
bun run build:firefox
```

Die Live-Suite unter `tests/live/` ist freiwillig, braucht echte Schlüssel und ist nicht Teil von `test`.
