# Risiken und offene Punkte (v2)

Dieses Dokument sammelt, was den Plan gefährden kann, was vor der Umsetzung entschieden werden muss und was bewusst nicht gebaut wird. Es gehört zu [01-architektur.md](01-architektur.md), [02-design.md](02-design.md), [03-phasen.md](03-phasen.md) und [04-tests-und-abnahme.md](04-tests-und-abnahme.md).

## 1. Risiken

### R1 Große Videodateien

- **Risiko:** Eine direkte Datei von 15 MB wird als Base64 übertragen und nähert sich der Grenze von 20 MB für Inline-Daten.
- **Auswirkung:** Der Aufruf schlägt bei großen Dateien ohne klare Meldung fehl.
- **Gegenmaßnahme:** Spike S2 entscheidet zwischen einer Obergrenze von 10 MB und dem Hochladen über die Files API. Die Grenze steht in 01 Abschnitt 8 und in Abnahmekriterium 6; eine Änderung wird dort ausdrücklich nachgezogen.

### R2 Lebensdauer des Service Workers

- **Risiko:** Manifest V3 beendet den Service Worker; ein langer Strom mit Denkpausen übersteht das möglicherweise nicht.
- **Auswirkung:** Der Lauf bricht ab, der Teiltext ginge verloren.
- **Gegenmaßnahme:** Herzschlag alle 20 Sekunden in `chrome.storage.session` (01 Abschnitt 6.3), Rückfallebene `chrome.alarms` (S4). Beim Neustart wird ein verwaister Lauf als `INTERRUPTED` mit Teiltext markiert.

### R3 Firefox: Sitzung und IndexedDB

- **Risiko:** In privaten Fenstern und nach einem Neustart verhalten sich Sitzungsspeicher und IndexedDB anders als in Chrome.
- **Auswirkung:** Entwürfe, Ergebnisse oder Medien fehlen oder bleiben über die Sitzung hinaus erhalten.
- **Gegenmaßnahme:** Spike S7; Rückfallebene lokaler Speicher mit Ablaufdatum; Aufräumen beim Start.

### R4 Tailwind v4 und Zielbrowser

- **Risiko:** Tailwind v4 verlangt modernere Browser (Chrome 111, Safari 16.4, Firefox 128) als die Skript-Builds (chrome87, firefox102).
- **Auswirkung:** Die Oberfläche bricht in älteren Browsern ohne brauchbare Meldung.
- **Gegenmaßnahme:** `minimum_chrome_version` in Phase 0 festlegen (S6), Skript-Ziele prüfen oder anheben. Firefox verlangt ohnehin `strict_min_version` 142.

### R5 Zwei Vite-Eingänge

- **Risiko:** Popup und Einstellungs-Tab teilen sich einen Build mit festen Dateinamen (`[name].js`).
- **Auswirkung:** Namenskonflikte bei Chunks oder Assets, doppelte CSS-Dateien.
- **Gegenmaßnahme:** Spike S5; Rückfallebene eigene Konfiguration `vite.options.config.ts`; Inhaltsprüfung beider ZIPs in Phase 7.

### R6 Modellverzeichnisse

- **Risiko:** Anbieter haben kein Verzeichnis, ein anderes Format oder ein anderes Feld; Gemini liefert Modelle ohne `generateContent`.
- **Auswirkung:** Der Abruf schlägt fehl oder zeigt unbrauchbare Einträge.
- **Gegenmaßnahme:** Die manuelle Eingabe bleibt immer möglich; Herkunftsprüfung vor jedem Aufruf; Fehler als Inline-Meldung; alle elf Vorlagen einmal gegen echte Verzeichnisse prüfen (Abschnitt 4).
- **Gegenmaßnahme:** Die manuelle Eingabe bleibt immer möglich; Herkunftsprüfung vor jedem Aufruf; Fehler als Inline-Meldung; alle zwölf Vorlagen einmal gegen echte Verzeichnisse prüfen (Abschnitt 4).

### R7 Schlüssel im Klartext

- **Risiko:** API-Schlüssel liegen im Klartext in `chrome.storage.local`.
- **Auswirkung:** Wer Zugriff auf das Profil hat, liest die Schlüssel.
- **Gegenmaßnahme:** Hinweis auf der Startseite und in der Dokumentation; der Schlüssel geht nur an die Herkunft des Endpunkts; kein Protokollieren; `detail` enthält nie Schlüssel oder Inhalte; der Einstellungs-Tab zeigt den Schlüssel maskiert.

### R8 Markdown gegen Klartext

- **Risiko:** Die Master-Vorlage verbietet Markdown, die eingebauten Rollentexte enthalten aber Markdown, und das Popup zeigt Klartext.
- **Auswirkung:** Die Antwort enthält Überschriften oder Listen, die als Zeichen sichtbar werden.
- **Gegenmaßnahme:** Kein Markdown-Renderer (entschieden). Die Rollentexte werden in Phase 4 angesehen; der Widerspruch ist eine offene Entscheidung (Abschnitt 5).

### R9 Bestehende Tests

- **Risiko:** Die zwölf Tests erwarten `connection-icon-settings` (nicht vorhanden), nutzen `response-result-textarea` (das Kontextfeld) und brauchen einen echten Schlüssel.
- **Auswirkung:** Die Suite ist vor dem Umbau nicht grün und kann den Fortschritt nicht belegen.
- **Gegenmaßnahme:** Helfer und gefälschter Anbieter in Phase 1, Ausrichtung in Phase 5 (04 Abschnitt 4).

### R10 Zwei Erweiterungen mit gleichem Namen

- **Risiko:** Diese Erweiterung heißt wie der Server-Client im Schwesterprojekt.
- **Auswirkung:** Verwechslung im Store und bei Nutzern. Doppelte IDs sind ausgeschlossen, gleiche Namen nicht.
- **Gegenmaßnahme:** Namen, IDs und Store-Eintrag vor Phase 7 klären (Abschnitt 5).

### R11 Fest verdrahtete Texte

- **Risiko:** Viele Texte stehen hart im Code, teils deutsch, teils englisch („No content selected“, „Error:“, „Add Context“, außerdem die Meldungen des Content-Scripts).
- **Auswirkung:** Die Oberfläche bleibt gemischtsprachig.
- **Gegenmaßnahme:** Schlüssel in fünf Sprachen, Test auf gleiche Schlüsselmenge, Suche nach fest verdrahteten Texten in Phase 6.

### R12 Schreiben während des Streamings

- **Risiko:** Jedes Fragment schreibt in den dauerhaften Speicher.
- **Auswirkung:** Der Strom bremst, unnötige Schreibvorgänge.
- **Gegenmaßnahme:** Teiltexte höchstens alle 250 ms in die Sitzung, der Endzustand sofort und vollständig.

### R13 Fremde Bilder

- **Risiko:** Das Content-Script lädt und skaliert Bilder fremder Herkunft; der Canvas kann verschmutzt werden oder der Abruf an CORS scheitern.
- **Auswirkung:** Die Bildauswahl schlägt ohne Meldung fehl.
- **Gegenmaßnahme:** `IMAGE_UNAVAILABLE` als Meldung; `crossOrigin` und Rückfall im Content-Script prüfen (im Code zu verifizieren). E9 nutzt ein lokales Bild, ein fremdes Bild wird von Hand geprüft.

### R14 Sitzungsspeicher von 10 MB

- **Risiko:** Bilder und Videos passen nicht in `chrome.storage.session`.
- **Auswirkung:** Medien der aktuellen Prüfung gingen verloren.
- **Gegenmaßnahme:** Medien in IndexedDB `fact-spreader-media`; in der Sitzung nur Metadaten und Text (01 Abschnitt 3).

### R15 Migration

- **Risiko:** Alte Werte sind JSON-Zeichenketten, neue sind Objekte; die Migration darf nichts überschreiben.
- **Auswirkung:** Datenverlust bei falscher Lesart.
- **Gegenmaßnahme:** Der Migrator akzeptiert beide Formen, läuft einmal und widerholbar und lässt die alten Schlüssel als Rückfallebene bis zur nächsten Hauptversion stehen. Test mit echtem v5-Profil.

### R16 Popup öffnen

- **Risiko:** `chrome.action.openPopup()` ist nicht überall verfügbar, etwa in älteren Firefox-Versionen und auf gesperrten Seiten.
- **Auswirkung:** Der Kontextmenü-Klick bliebe ohne Wirkung.
- **Gegenmaßnahme:** Die ausstehende Erfassung bleibt höchstens fünf Minuten bestehen und wird beim nächsten Öffnen mit Bestätigung übernommen (01 Abschnitt 7).

### R17 Content-Script fehlt

- **Risiko:** Auf gesperrten Seiten und auf Seiten, die vor der Installation geöffnet wurden, antwortet kein Content-Script.
- **Auswirkung:** Keine Vorbelegung, keine Bildauswahl.
- **Gegenmaßnahme:** `NO_CONTENT_SCRIPT` und `RESTRICTED_URL` als Meldungen; E2E-Fall E10.

### R18 Anthropic direkt aus dem Browser

- **Risiko:** Anthropic verlangt für Aufrufe aus dem Browser möglicherweise einen zusätzlichen Header (`anthropic-dangerous-direct-browser-access`).
- **Auswirkung:** Der Aufruf wird abgelehnt, obwohl der Schlüssel stimmt.
- **Gegenmaßnahme:** In Phase 2 gegen die echte Schnittstelle prüfen (im Code zu verifizieren).

### R19 Lokale Anbieter und CORS

- **Risiko:** Ollama und LM Studio lassen fremde Herkünfte nicht immer zu.
- **Auswirkung:** Netzwerkfehler ohne Erklärung.
- **Gegenmaßnahme:** `NETWORK` mit einem Hinweis auf `OLLAMA_ORIGINS`; von Hand mit beiden Programmen prüfen.

### R20 Leerer Schlüssel bei lokalen Anbietern

- **Risiko:** Ein Bearer-Header mit leerem Schlüssel wird von manchen Servern abgelehnt.
- **Auswirkung:** Lokale Endpunkte ohne Schlüssel funktionieren nicht.
- **Gegenmaßnahme:** `Authorization` nur senden, wenn ein Schlüssel vorhanden ist (01 Abschnitt 9).

### R21 Ollama-Verzeichnis

- **Risiko:** Die Ollama-Vorlage behält `apiType` `openai`, ihr Verzeichnis liegt aber unter `/api/tags` statt unter `{Basis}/models`.
- **Auswirkung:** Der Modellabruf liefert für Ollama nichts, obwohl der Endpunkt antwortet.
- **Gegenmaßnahme:** Die Vorlage überschreibt `modelsUrl`; die Herkunftsprüfung muss diese Überschreibung zulassen, solange die Herkunft der Chat-URL gleich bleibt.

## 2. Spikes aus Phase 0

| Nr. | Frage                                                                           | Entscheidungsregel                                                                                                                                                          |
| --- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | Wie übergibt Gemini Videos (`fileData`, `inlineData`, `mimeType`)?              | Klappt beides, bleibt es bei der YouTube-URL und bei `inlineData` für direkte Dateien. Scheitert `fileData`, wird YouTube mit Begründung gesperrt; direkte Dateien bleiben. |
| S2  | Reicht die Obergrenze von 15 MB gegen die Grenze für Inline-Daten?              | Liegt die Grenze bei 20 MB oder darunter, wird auf 10 MB gesenkt oder die Files API ergänzt; Abnahmekriterium 6 wird ausdrücklich angepasst.                                |
| S3  | Schlüssel als Header `x-goog-api-key` oder als `?key=`?                         | Header, wenn Streaming mit Header funktioniert; der Query-Parameter bleibt auf Gemini beschränkt und nur als Rückfallebene.                                                 |
| S4  | Übersteht der Service Worker einen Strom von 60 Sekunden mit 20 Sekunden Pause? | Mit Herzschlag alle 20 Sekunden bleibt es dabei; sonst `chrome.alarms` als Rückfallebene.                                                                                   |
| S5  | Ein Vite-Build mit zwei Eingängen?                                              | Ein Build, wenn `popup.js`, `options.js` und die CSS-Dateien eindeutig bleiben; sonst `vite.options.config.ts`.                                                             |
| S6  | Welche Mindestversionen der Browser gelten?                                     | `minimum_chrome_version` auf die höchste Forderung aus Tailwind v4 und Skript-Build; Skript-Ziele werden angehoben, wenn Funktionen fehlen.                                 |
| S7  | Wie verhalten sich Sitzung und IndexedDB in Firefox, auch in privaten Fenstern? | Verhalten sie sich wie in Chrome, bleibt es dabei; sonst lokaler Speicher mit Ablaufdatum.                                                                                  |
| S8  | Öffnet `openOptionsPage()` den Einstellungs-Tab in Firefox?                     | Funktioniert der Aufruf aus dem Popup, bleibt er; sonst `chrome.tabs.create`.                                                                                               |
| S9  | Überstehen wurzelrelative Schriftpfade den Build?                               | Bleiben sie erhalten, bleiben sie; sonst relative URLs.                                                                                                                     |
| S10 | Wirkt `--lang` auf `chrome.i18n.getUILanguage()`?                               | Wirkt es, wechseln die E2E-Tests darauf; sonst wird die Sprache in den Tests über einen eingesetzten Wert geprüft.                                                          |

## 3. Entscheidungen aus Phase 0

Diese Tabelle wird während der Umsetzung ausgefüllt. Bleibt eine Zeile leer, ist der Spike noch offen.

| Nr. | Entscheidung                                                                                            | Begründung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Auswirkung auf                             |
| --- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| S1  | **Offen – kein Gemini-Schlüssel**                                                                       | Ohne eigenen Schlüssel nicht prüfbar (Nutzerentscheidung). Arbeitsannahme bleibt: YouTube per `fileData.fileUri`, direkte Dateien per `inlineData`. Prüfung in der manuellen Abnahme; bis dahin bleibt Abnahmekriterium 6 unverändert.                                                                                                                                                                                                                                                                                                                                           | 01 Abschnitt 8 und 9, Abnahmekriterium 6   |
| S2  | **Offen – kein Gemini-Schlüssel**                                                                       | Ohne eigenen Schlüssel nicht prüfbar. Die Grenze 15 MB bleibt bis zur Prüfung; fällt sie auf 20 MB oder darunter, wird auf 10 MB gesenkt oder die Files API ergänzt.                                                                                                                                                                                                                                                                                                                                                                                                             | 01 Abschnitt 8, Abnahmekriterium 6         |
| S3  | **Offen – kein Gemini-Schlüssel**                                                                       | Header `x-goog-api-key` bleibt festgelegt (Streaming damit nicht prüfbar). Der Query-Parameter bleibt Gemini vorbehalten und nur dokumentierte Rückfallebene.                                                                                                                                                                                                                                                                                                                                                                                                                    | 01 Abschnitt 9                             |
| S4  | **Herzschlag alle 20 s bleibt; `chrome.alarms` als Wächter**                                            | Firefox: ohne Herzschlag bricht der Lauf nach 30 s ab (2 von 6 Chunks, Client geschlossen); mit Herzschlag alle 20 s kommen 6 von 6 Chunks über 100 s, 5 Herzschläge. Chrome (143): Stream mit 19 von 19 Chunks und Ende erreicht, kein Worker-Neustart, Heartbeat feuert. Die Chrome-Messung war durch Host-Suspend verfälscht (1,5 h Pause mitten im Lauf), belegt also nicht die 30-s-Grenze. Deshalb: Herzschlag bleibt, beim Worker-Start wird `fs:activeRun` als `INTERRUPTED`/`WORKER_RESTARTED` abgeschlossen, ein `chrome.alarms`-Wächter (30 s) stößt den Abgleich an. | 01 Abschnitt 6                             |
| S5  | **Zwei UI-Builds: `vite.config.ts` (Popup) und neues `vite.options.config.ts` (Einstellungen)**         | Ein Build mit zwei Eingängen erzeugt geteilte Chunks und eine gemeinsame CSS-Datei (`app.css`/`shared.js`), die `public/options.html` nicht referenziert; die Namen bleiben nicht eindeutig. Zwei Durchläufe mit `emptyOutDir: false` liefern sauber `popup.js`/`popup.css` und `options.js`/`options.css`. Die Skript-Builds bleiben getrennt.                                                                                                                                                                                                                                  | 01 Abschnitt 12, Skripte in `package.json` |
| S6  | **`minimum_chrome_version` 111, Firefox `strict_min_version` 128, Skript-Ziele `chrome111,firefox128`** | Tailwind v4.3 nutzt `oklch()`, `color-mix()` und `@property`; die Standardziele der v4-Dokumentation sind Chrome 111, Safari 16.4, Firefox 128. Mit den alten Zielen werden Farben heruntergestuft, die modernen Konstrukte bleiben. Die Skripte werden auf dieselben Ziele angehoben (heute chrome87/firefox102).                                                                                                                                                                                                                                                               | beide Manifeste                            |
| S7  | **Bleibt: `chrome.storage.session` + IndexedDB; private Fenster bleiben offen**                         | Firefox-Background hat `storage.session`, IndexedDB, `createImageBitmap` und `OffscreenCanvas` (auch `convertToBlob`). Schreib-/Lesezyklus über Sitzungsspeicher und IndexedDB (Blob) funktioniert. Ein privates Fenster war nicht prüfbar: Firefox verweigert die Erweiterung standardmäßig im privaten Modus („Extension does not have permission for incognito mode“). Entwürfe hängen an der Tab-ID, private Tabs haben eigene IDs; eigene Sitzung/IndexedDB bleiben Punkt der manuellen Abnahme.                                                                            | 01 Abschnitt 3                             |
| S8  | **`chrome.runtime.openOptionsPage()` bleibt, `options_ui.open_in_tab: true`**                           | Firefox 161 (Marionette): mit `open_in_tab: true` öffnet der Aufruf einen neuen Einstellungs-Tab (drei Läufe); ohne den Schalter landet man in `about:addons`. In Chrome ist der Aufruf Teil der E2E-Tests.                                                                                                                                                                                                                                                                                                                                                                      | 02 Abschnitt 5                             |
| S9  | **Wurzelrelative Schriftpfade bleiben**                                                                 | Im gebauten CSS steht `url(/fonts/…woff2)`; die Dateien liegen unter `public/fonts/` und werden mitkopiert (auch im Zwei-Build-Aufbau).                                                                                                                                                                                                                                                                                                                                                                                                                                          | 02 Abschnitt 3                             |
| S10 | **`--lang` wirkt nicht: die Sprache wird in den Tests eingesetzt**                                      | Chromium 143: `--lang=es` ändert `chrome.i18n.getUILanguage()` nicht (weiter `en-GB`, auch `navigator.language`); der Lauf endet mit `en-GB`. Die E2E-Tests prüfen die Sprache daher über einen eingesetzten Wert (z. B. `chrome.i18n.getUILanguage`-Stub oder Query-Parameter/Storage).                                                                                                                                                                                                                                                                                         | 04 Abschnitt 4                             |

## 4. Prüfung der zwölf Vorlagen (Phase 2)

Jede Vorlage wird einmal mit eigenem Schlüssel gegen das echte Verzeichnis geprüft. „Ergebnis“ trägt ein, ob der Abruf funktioniert, ob die Liste brauchbar ist und ob eine Herkunftsabweichung auftritt.

| Vorlage    | apiType   | Verzeichnis                                       | Ergebnis |
| ---------- | --------- | ------------------------------------------------- | -------- |
| OpenRouter | openai    | `{Basis}/models`                                  | offen    |
| Mistral    | openai    | `{Basis}/models`                                  | offen    |
| Kimi       | openai    | `{Basis}/models`                                  | offen    |
| LM Studio  | openai    | `{Basis}/models`                                  | offen    |
| Ollama     | openai    | `{Ursprung}/api/tags` (Überschreibung, siehe R21) | offen    |
| DeepSeek   | openai    | `{Basis}/models`                                  | offen    |
| Gemini     | gemini    | `{Ursprung}/v1beta/models`                        | offen    |
| MiniMax    | openai    | `{Basis}/models`                                  | offen    |
| Qwen       | openai    | `{Basis}/models`                                  | offen    |
| ChatGPT    | openai    | `{Basis}/models`                                  | offen    |
| Anthropic  | anthropic | `{Basis}/models`                                  | offen    |

## 5. Offene Entscheidungen

Diese Punkte gehören dem Auftraggeber. „Bis“ nennt die Phase, vor deren Ende die Entscheidung fallen muss.

| Thema                                                  | Optionen                                                                                                                      | Vorschlag                                                                                                           | Bis         |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------- |
| Name, IDs und Store-Eintrag der zweiten Erweiterung    | Namen und IDs unverändert lassen; Namen ändern; Store-Eintrag prüfen                                                          | Vor der Veröffentlichung prüfen, ob beide Erweiterungen im selben Store-Konto liegen und wie sie sich unterscheiden | vor Phase 7 |
| KI-Hinweis unter der Antwort (`apiRequest.showAiHint`) | immer anzeigen wie heute; abschaltbar machen                                                                                  | immer anzeigen; der Wert wird nicht migriert                                                                        | vor Phase 4 |
| Obergrenze für direkte Videodateien                    | 15 MB; 10 MB; Hochladen über die Files API                                                                                    | folgt aus Spike S2                                                                                                  | Phase 0     |
| Markdown-Verbot der Master-Vorlage                     | Verbot behalten und Rollentexte ohne Markdown schreiben; Verbot behalten und Rollentexte unverändert lassen; Verbot streichen | Verbot behalten und die eingebauten Rollentexte in Phase 4 von Markdown befreien, falls sie welches enthalten       | vor Phase 4 |
| Textfarbe auf primären Schaltflächen                   | messen; Rückfall `--p-blue-900`                                                                                               | in Phase 6 messen                                                                                                   | Phase 6     |
| Größe des Seitentitels bei 375 px                      | aus den Bildschirmfotos ableiten                                                                                              | in Phase 4 entscheiden                                                                                              | Phase 4     |
| Tabs oder Seitenleiste ab 80 rem                       | aus den Bildschirmfotos ableiten                                                                                              | in Phase 4 entscheiden                                                                                              | Phase 4     |

## 6. Was leicht übersehen wird

| Nr. | Punkt                                                                                                                                 | Folge im Plan                                               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 1   | Läufe gehören in den Hintergrund und brauchen ein sichtbares Abbrechen; heute bricht ein neuer Auftrag den alten stillschweigend ab.  | 01 Abschnitt 6, Abnahmekriterium 2, E6 und E7               |
| 2   | Die Vorbelegung braucht den Auswahlpfad: Der Textauswahlmodus ist funktionslos, und das Popup fragt die Auswahl nie ab.               | 01 Abschnitt 8.1, E1                                        |
| 3   | Konflikte entstehen auch über das Kontextmenü, wenn kein Popup offen ist.                                                             | ausstehende Erfassungen mit Bestätigung, 01 Abschnitt 7, E3 |
| 4   | Ergebnisse leben nur bis zum Ersetzen oder Schließen des Tabs; es gibt keine Historie.                                                | bewusst nicht gebaut (Abschnitt 8)                          |
| 5   | Video geht nur mit Gemini und nur für öffentliche YouTube-Videos oder direkte Dateien.                                                | 01 Abschnitt 8.3 und 9, E11 bis E13                         |
| 6   | API-Schlüssel liegen im Klartext im Browser.                                                                                          | R7, Datenschutz-Abschnitt im Einstellungs-Tab               |
| 7   | Viele fest verdrahtete Texte müssen in fünf Sprachen übersetzt werden.                                                                | R11, Phase 6, E20                                           |
| 8   | RAG-Fehler verschwinden heute, sie werden nur protokolliert.                                                                          | Warnungen im Ergebnis, 01 Abschnitt 6.2, E21                |
| 9   | 512 px Bildauflösung sind für Text in Bildschirmfotos zu klein.                                                                       | 1600 px und JPEG 0.85, 01 Abschnitt 8.2, E9                 |
| 10  | Das Modell antwortet mit Markdown, das Popup zeigt Klartext; Urteilskarten wie beim Server sind mit eigenen Endpunkten nicht möglich. | R8, Abschnitt 8                                             |
| 11  | Streaming schreibt heute bei jedem Fragment in den dauerhaften Speicher.                                                              | R12                                                         |
| 12  | Zwei Erweiterungen heißen gleich.                                                                                                     | R10, Abschnitt 5                                            |
| 13  | Firefox braucht `options_ui` und hat einen eigenen Sitzungs- und IndexedDB-Kontext für private Fenster.                               | R3, 01 Abschnitt 12, manuelle Abnahme                       |
| 14  | Manche Anbieter haben kein Modellverzeichnis.                                                                                         | manuelle Eingabe bleibt, R6, 01 Abschnitt 9                 |

## 7. Quellen

Die folgenden Seiten sind Fremdinhalte und dienen nur als Nachschlagewerk. Maßgeblich ist, was die Spikes S1 bis S3 gegen die echte Schnittstelle zeigen.

- Gemini mit OpenAI-kompatibler Schnittstelle: `image_url` für Blob-Daten und `input_audio` für alle Blob-Arten einschließlich Video — [Migration von OpenAI zu Gemini](https://docs.cloud.google.com/gemini/platform/models/migrate/openai)
- Native `generateContent`-Teile `text`, `inlineData` und `fileData`; YouTube-URL über `fileData` muss öffentlich oder im eigenen Besitz sein, nur eine YouTube-URL pro Anfrage, `mimeType` ist Pflicht — [Referenz zur Inferenz](https://docs.cloud.google.cn/gemini-enterprise-agent-platform/reference/models/inference)
- Modellverzeichnis `GET https://generativelanguage.googleapis.com/v1beta/models?key=$GEMINI_API_KEY` — [List models](https://aistudio.google.com/api-reference/models/list-models.md)

## 8. Nicht im Umfang

- Verlauf der Prüfungen
- Import und Export der Konfiguration
- Eigene HTTP-Header für Endpunkte
- Markdown-Renderer für Antworten
- Seitenleiste (Side Panel)
- Geräte-Token und `/v1/factcheck` des Servers
- Kompakter Bericht mit Urteilskarten
- Dunkles Design (der Schlüssel `factCheckExtensionTheme` wird nicht übernommen)
- Automatische Wiederholungen

## 9. Vor dem Start

- **Drei vorab geänderte Dateien:** `public/manifest.json`, `public/manifest.firefox.json` und `src/lib/util/role.svelte.ts` werden vom Plan nicht angefasst. Sie werden vor Phase 1 gesichert oder verworfen.
- **Drei vorab geänderte Dateien:** `public/manifest.json`, `public/manifest.firefox.json` und `src/lib/util/role.svelte.ts` bleiben erhalten und bilden die Basis (Manifeste auf `5.0.1`, weichere Wortzahlvorgabe). Die Manifeste steigen in Phase 7 auf `6.0.0`.
- **Versionsangabe:** `AGENTS.md` nennt 4.0.6, die Manifeste 5.0.1. Beides wird in Phase 7 auf 6.0.0 vereinheitlicht.
- **Im Code zu verifizieren:** die Komponentenpfade aus Phase 4 und 5 (`src/lib/components/…`, `src/popupState.svelte.ts`), der Header aus R18, `crossOrigin` beim Bildabruf (R13), Markdown in den eingebauten Rollentexten (Abschnitt 5), die `name`-zu-`id`-Migration der eigenen Rollen und die doppelte Ablage von `hasSeenIntroduction`.

Die Tabellen in den Abschnitten 3 und 4 und die Entscheidungen in Abschnitt 5 werden vor Phase 7 ausgefüllt.
