# Ist-Zustand (Version 5.0.1)

Dieses Dokument fasst den heutigen Code zusammen, damit der Plan auch nach einem Verschieben des Projekts eigenständig bleibt. Grundlage ist der Stand des Arbeitsverzeichnisses vom 23. Dezember 2026. Zeilenangaben beziehen sich auf diesen Stand und können sich durch die drei nicht committeten Änderungen verschieben.

## 1. Repository und Build

- Paket `fact-check-extension`, Store-Name Fact Spreader. `package.json` führt `0.0.1`, beide Manifeste führen `5.0.1`, `AGENTS.md` nennt `4.0.6`. Die Version wird nur in den Manifesten gepflegt.
- Stack: TypeScript 5.5 strict, Svelte 5 Runes, SvelteKit 2 nur für Typen, Vite 5.4, Tailwind 3.4 mit `@tailwindcss/forms`, Skeleton UI (Theme `rocket`, Dark Mode per Klasse), typesafe-i18n 5.26 (Basis `en`, dazu `de`, `es`, `fr`, `pt`), Playwright 1.57 (Chromium, sichtbar), bun. Es gibt kein Unit-Test-Framework und kein Paket für Barrierefreiheitsprüfungen.
- Drei Vite-Durchläufe: `vite.config.ts` baut das Popup aus `src/main.ts` nach `popup.js` und `popup.css` (`publicDir` ist `public`, `cssCodeSplit: true`, Dateinamen ohne Hash); `vite.scripts.config.ts` baut mit `SCRIPT_ENTRY=content` und `SCRIPT_ENTRY=background` die Skripte als iife (`chrome87` und `firefox102`, `emptyOutDir: false`). Das Zielverzeichnis kommt aus `OUT_DIR` (`dist-chrome` oder `dist-firefox`).
- `public/popup.html` lädt `popup.css` und `popup.js` und trägt `data-theme="rocket"` am Body. `src/popup.ts` ist ein unbenutzter Altbestand.
- Manifeste: `permissions` = storage, activeTab, clipboardWrite, contextMenus; `host_permissions` = `<all_urls>`; `action.default_popup` = `popup.html`; Icons `favicon-16.png`, `favicon-48.png`, `favicon-128.png`; Content-Script `content.js` auf `<all_urls>`. Chrome nutzt `background.service_worker` (`background.js`, `type: module`), Firefox `background.scripts` mit `browser_specific_settings.gecko` (ID `fact-check-extension@example.com`, `strict_min_version` 142.0, `data_collection_permissions.required` = websiteContent). Es gibt weder `options_ui` noch `options_page`.
- Nicht committet und vom Plan nicht angefasst: `public/manifest.json`, `public/manifest.firefox.json`, `src/lib/util/role.svelte.ts`. Vor der Umsetzung mit `git diff` sichten.
- Nicht committet: `public/manifest.json`, `public/manifest.firefox.json`, `src/lib/util/role.svelte.ts`. Die Änderungen bleiben erhalten (Manifeste auf `5.0.1`, weichere Wortzahlvorgabe) und werden in v2 nicht zurückgenommen; mit `git diff` sichten.

## 2. Prozesse

### 2.1 Hintergrund (`src/background.ts`, 102 Zeilen)

- Er hat keinen `onMessage`-Listener. Er kennt nur Kontextmenüs und das Öffnen des Popups.
- Drei Menüs: `fact-check-image` (Kontext `image`), `fact-check-text` und `fact-check-text-context` (Kontext `selection`). Sie werden bei `onInstalled` und beim Modulstart nach `chrome.contextMenus.removeAll` angelegt.
- Sprache der Menütitel: `chrome.i18n.getUILanguage()` mit Präfixprüfung auf `de`, `es`, `fr`, `pt`, sonst `en`.
- Klick: schreibt `pendingContextMenuImage` (`info.srcUrl`) beziehungsweise `pendingContextMenuText` oder `pendingContextMenuContext` (`info.selectionText`) in `chrome.storage.session` (Fallback `local`) und ruft danach `chrome.action.openPopup()`. Schlägt das für ein Bild fehl, sendet er `contextMenuImageSelected` mit `src` an den Tab; für Text bleibt nur `console.warn`.
- Folgen: Die Pending-Schlüssel sind global statt pro Tab und bleiben ohne Zeitlimit liegen, wenn sich das Popup nicht öffnet.

### 2.2 Content-Script (`src/content.ts`, 165 Zeilen)

- Behandelte Aktionen: `enableImageSelect`, `disableImageSelect`, `enableTextSelect`, `getSelectedContent`, `contextMenuImageSelected`. `disableTextSelect` fehlt, obwohl `Selected.svelte` es sendet.
- Modulzustand `image` und `imageSelectActive` lebt nur im Seitenkontext und ist nicht persistiert.
- Bildauswahl: injiziert `<style id="dynamic-img-hover">` (Mauszeiger als Fadenkreuz, roter Rahmen bei `img:hover`), unterdrückt Maus-, Pointer-, Touch- und Klickereignisse, verarbeitet das geklickte Bild mit `processImage`, zeigt eine Meldung und sendet `imageSelected`. Für `imageSelected` gibt es keinen Empfänger; der Text steht als Schlüssel in den Sprachdateien, wird aber nicht verwendet.
- `getSelectedContent` liest nur `window.getSelection()`. Ein Bild hat Vorrang vor Text; ohne Auswahl kommt `undefined`. Seiten-URL, Titel und Eingabefelder fehlen.
- `enableTextSelect` setzt nur `image = null`; ein Textauswahl-Modus existiert nicht.
- Fest verdrahtete Texte: `image copied to extension` und `Failed to process image`.

### 2.3 Popup

- `Popup.svelte` (38 Zeilen): eigener Store `PersistState<boolean>(hasSeenIntroduction, false)` neben dem ungenutzten Feld in `unifiedState`. Der `$effect` in Zeile 19 bis 21 setzt `popupState` bei jeder Änderung der Endpunktliste hart auf `CONFIG` oder `DEFAULT`, auch aus `ROLE_CONFIG` und `RAG_CONFIG` heraus. Die vier Ansichten werden über `class:hidden` umgeschaltet.
- `FactCheck.svelte` (62 Zeilen): Skeleton-`Accordion` mit `Selected`, `Connection`, `Response`; Regler 3 bis 500 Wörter; RAG-Schalter nur, wenn mindestens ein RAG-Endpunkt gewählt ist; die Schaltfläche `fact-check-btn` ist ohne Inhalt oder Endpunkt gesperrt und verschwindet während der Anfrage. Es gibt keine Sperre gegen einen zweiten Start.
- `steps/Selected.svelte` (375 Zeilen): Der `$effect` in Zeile 37 bis 123 liest `pendingContextMenuContext` vor `pendingContextMenuImage` vor `pendingContextMenuText`, entfernt den Schlüssel und setzt Inhalt beziehungsweise Kontext, `result = undefined` und `state = EMPTY`. Derselbe Effekt hört auf `chrome.storage.onChanged`. Ein Kommentar in Zeile 98 hält fest, dass die automatische Textauswahl der Seite abgeschaltet ist. `isRestrictedUrl` sperrt leere URLs, `chrome:`, `chrome-extension:`, `chrome.google.com` und ungültige URLs. Die Schaltflächen für Bild- und Textauswahl senden an den Tab und schließen das Popup. Das Label `Add Context` ist hart verdrahtet. Die Kontext-Textarea trägt `data-testid="response-result-textarea"`, obwohl sie nicht die Antwort enthält.
- `steps/Connection.svelte` (198 Zeilen): Der `$effect` in Zeile 31 bis 33 spiegelt `rolePlacement` des Endpunkts in `apiRequest`. Der `$effect` in Zeile 54 bis 69 ersetzt einen nicht verfügbaren Endpunkt durch den ersten verfügbaren oder `null`; bei einem Bild filtert er nach `canProcessImages`. Die Zahnrad-Symbole setzen `popupState`.
- `steps/Response.svelte` (116 Zeilen): Die Antwort ist eine `<textarea id="selected-text">` ohne `data-testid`. Reasoning wird nur bei `STREAMING` und `THINKING` gezeigt. `Error:` ist hart verdrahtet. Kopieren über `navigator.clipboard.writeText` mit `response-copy-btn`.
- Weitere Komponenten: `Config`, `EndpointList`, `EditEndpointForm`, `RoleConfig`, `RagConfig`, `RagEndpointList`, `EditRagEndpointForm`, `Introduction`, `steps/AdvancedParams`, `icons/`.
- `checkFact` läuft im Popup-Prozess. Schließt der Nutzer das Popup, endet der Stream. Ein neuer Aufruf bricht den laufenden über `currentAbortController` still ab; `handleStreamResponse` bricht den Reader mit `Aborted by new request` ab und setzt den Zustand auf `EMPTY`.

## 3. Zustandsspeicher

Alle dauerhaften Werte liegen als JSON-Zeichenkette je Schlüssel in `chrome.storage.local` (außerhalb der Erweiterung `window.localStorage`). `PersistState` liest den Schlüssel beim Start, wirft bei `null` den Fehler `Value is not initialized`, stellt ein `ready`-Versprechen bereit und serialisiert Änderungen in einem `$effect.root`. Es gibt keinen Abgleich über `chrome.storage.onChanged`. Bei einem JSON-Fehler wird der Schlüssel gelöscht.

| Schlüssel                                                                        | Modul                                   | Wert                                                                                                                                               | Anmerkung                                                             |
| -------------------------------------------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `unifiedState`                                                                   | `src/lib/util/unifiedStorage.svelte.ts` | `selectedRole`, `hasSeenIntroduction`, `selectedContent`, `result`, `reasoning`, `contextEnabled`, `contextText`, `selectedRagEndpoints`, `useRag` | `selectedRole` ist `basicRoles[0].id` (satirist), `useRag` ist `true` |
| `endpoints`                                                                      | `src/lib/state/endpoints.svelte.ts`     | `selected`, `list`, `lastUsed`                                                                                                                     | Identität eines Endpunkts ist `title`                                 |
| `apiRequest`                                                                     | `src/lib/state/apiRequest.svelte.ts`    | `range` 50, `state`, `rolePlacement` system, `showAiHint` true                                                                                     | `state` ist der Laufzustand                                           |
| `popupState`                                                                     | `src/popupState.svelte.ts`              | `CONFIG`, `DEFAULT`, `ROLE_CONFIG` oder `RAG_CONFIG`                                                                                               | Standard `DEFAULT`                                                    |
| `modelParams`                                                                    | `src/lib/state/modelParams.svelte.ts`   | `temperature`, `top_p`, `frequency_penalty`, `presence_penalty`, je `value` und `enabled`                                                          | 0.9, 0.93, 0.5, 0.4; alle aktiv                                       |
| `customRoles`                                                                    | `src/lib/util/customRoles.svelte.ts`    | `customRoles: Role[]`                                                                                                                              | Migration `name` nach `id`                                            |
| `ragEndpoints`                                                                   | `src/lib/state/ragEndpoints.svelte.ts`  | `list: RagEndpoint[]`                                                                                                                              | Identität ist `title`                                                 |
| `factCheckExtensionTheme`                                                        | `src/lib/state/theme.svelte.ts`         | `light` oder `dark`                                                                                                                                | Anfangswert aus `prefers-color-scheme`; schaltet die Klasse `dark`    |
| `hasSeenIntroduction`                                                            | `src/lib/components/Popup.svelte`       | `boolean`                                                                                                                                          | zweite Kopie neben `unifiedState.hasSeenIntroduction`                 |
| `pendingContextMenuImage`, `pendingContextMenuText`, `pendingContextMenuContext` | `src/background.ts`                     | Bild-URL beziehungsweise Text                                                                                                                      | `chrome.storage.session` mit Fallback `local`; global statt pro Tab   |

## 4. Typen

- `Role` = `id` (string) und `role` (string). `basicRoles` und `roles` sind `[satirist, scientist]`; die Standardrolle ist damit satirist.
- `Endpoint` = `title`, `url`, `apiKey`, `model`, `canProcessImages`, optional `rolePlacement` (`system` oder `inline`) und optional `apiType` (`openai` oder `anthropic`). Es gibt weder eine stabile ID noch Modellverzeichnis, Videofähigkeit oder `max_tokens`.
- `RagEndpoint` = `title`, `url`, `apiKey`, `mode` (`local`, `global`, `hybrid`, `naive`, `mix`) und `top_k`.
- `SelectedContent` = `{ image }` oder `{ text }` oder `undefined` mit den Wächtern `isSelectedImage` und `isSelectedText`. Ein Videotyp fehlt.
- `ApiRequestState` = `EMPTY`, `LOADING`, `FETCHING_RAG`, `THINKING`, `STREAMING`, `FINISHED`, `ERROR`. Es fehlen `CANCELLED` und `INTERRUPTED`.

## 5. Rollen und Prompts

- `roleTemplate` in `src/lib/util/role.svelte.ts` beginnt mit `# Role and Core Objective (IMMUTABLE)` und enthält die Platzhalter `{roleStyle}` und `{wordCount}`. Er verlangt eine Antwort in der Sprache der Eingabe und enthält Sicherheitsregeln gegen Gefälligkeitsantworten.
- Die Vorlage verlangt ausdrücklich reinen Text ohne Markdown (`NEVER use markdown syntax`), die Texte der beiden eingebauten Rollen enthalten aber selbst Markdown (`**Thesis:**`, `###`). Dieser Widerspruch ist beim Bearbeiten der Prompts zu beachten.
- `getSystemRole(person, range)` sucht die Rolle in `basicRoles` plus eigenen Rollen und fällt bei unbekannter ID auf `basicRoles[0]` (satirist) zurück. Es hängt den englischen Block `--ADDITIONAL CONTEXT--` an, wenn der Kontextschalter aktiv und der Text nicht leer ist.
- Bei `rolePlacement: inline` steht der Prompt mit den deutschen Überschriften `DEINE AUFGABE:` und `CHECKE DIE FOLGENDE AUSSAGE:` in der Nutzernachricht. Der RAG-Block beginnt mit `ADDITIONAL CONTEXT FROM KNOWLEDGE GRAPH:` und nennt je Quelle Entities, Relationships und Chunks.
- `customRoles` wandelt alte Einträge mit `name` und ohne `id` in den neuen Eintrag mit `id = name` um. `copyRole` vergibt die ID `<id> (Copy)`.

## 6. Provider-Anbindung

- `checkFact.svelte.ts` (385 Zeilen): Ohne gewählten Endpunkt springt die Ansicht auf Schritt 1. Die Funktion wartet auf `ready` von `apiRequest`, `unifiedStorage`, `ragEndpoints` und `modelParams`. Bei leerem Inhalt setzt sie `result = No content selected` und `ERROR`. Sonst setzt sie `LOADING` und leert `result` und `reasoning`.
- OpenAI-kompatibel: `messages` aus optionaler Systemnachricht und Nutzernachricht, `stream: true`, Header `Authorization: Bearer`.
- Anthropic: `max_tokens: 4096`, `stream: true`, Header `x-api-key` und `anthropic-version: 2023-06-01`, Rolle im Feld `system`, Bild als Base64-Block `image`. `frequency_penalty` und `presence_penalty` werden nicht gesendet.
- Sampling: nur aktivierte Parameter aus `modelParams` werden mitgeschickt.
- RAG: `POST` mit `query`, `mode` und `top_k`, Header `X-API-Key`, nur bei mindestens 3 Zeichen Text, Zustand `FETCHING_RAG`. Fehler erscheinen nur in der Konsole.
- Fehler: Bei Status 403 erscheint eine feste Ollama-Meldung (`OLLAMA_ORIGINS=chrome-extension://*`), sonst `HTTP Error <Status>: <Statustext>`. Ein `AbortError` setzt den Zustand auf `EMPTY`.
- `handleStreamResponse.svelte.ts` (130 Zeilen): liest `response.body` zeilenweise, überspringt leere Zeilen, Doppelpunktzeilen und `event: `-Zeilen, ersetzt `data: ` und ignoriert `[DONE]`. Ein Feld `error` in den Daten beendet mit `ERROR`; ein JSON-Fehler wird protokolliert und übersprungen. Erkannt werden Anthropic `content_block_start` und `content_block_delta`, `thinking_delta` (Reasoning), Gemini `candidates[0].content.parts[0].text`, OpenAI `choices[0].delta.content`, Ollama `message.content` und `choices[0].delta.reasoning`. Am Ende wird bei Text `STREAMING`, sonst bei Reasoning `THINKING`, bei `done` `FINISHED` gesetzt und der KI-Hinweis angehängt. Jeder Chunk schreibt in den Dauerspeicher.
- `AddEndpointForm.svelte` (235 Zeilen): `endpointTemplateMap` mit elf Vorlagen (openRouter, mistral, kimi, lmstudio, ollama, deepSeek, gemini, miniMax, qwen, openAi, anthropic) aus `title`, `url`, `model` und optional `apiKeyUrl`. `rolePlacement` ist nur für Ollama und LM Studio `inline`. `apiType` ist nur für die Anthropic-Vorlage `anthropic`. Ein doppelter Titel löst `alert(L.endpointExists())` aus, ein fehlender Schlüssel `confirm(L.saveAnyway())`. Beim Bearbeiten wird `title` nicht vorbelegt.
- `imageProcessing.ts` verkleinert die längste Kante auf 512 px und kodiert als JPEG-Data-URL. Text in Screenshots ist damit kaum lesbar.

## 7. i18n

- `src/i18n/en/index.ts` (134 Zeilen) ist ein flaches Objekt mit wenigen parametrisierten Schlüsseln (`markedText`, `responseLength`, `copyError`, `useRags`). Die Kontextmenü-Titel enthalten Emojis. Ein Teil der Schlüssel ist ungenutzt (`apiEndpoint`, `factCheck`, `result`, `darkMode`, `defaultPerson`, `useShortRoleLabel`, `rolePlacementSystem`, `rolePlacementInline`, `selectText`, `resetSelection`, `extensionInstalled`).
- Fest verdrahtet und nicht übersetzt: `Add Context`, `Error:`, `Model`, `API Type`, `Get API Key`, `OpenAI-compatible`, `Anthropic`, `No content selected`, die Ollama-Meldung, der KI-Hinweis, der Inline-Prompt, der RAG-Block, der Kontextblock sowie die Meldungen des Content-Scripts.
- Die Sprache ist uneinheitlich: `src/lib/state/L.svelte.ts` nutzt `navigator.language`, der Hintergrund `chrome.i18n.getUILanguage()`.

## 8. Tests

- Playwright mit `testDir: ./tests`, `timeout` 60 s, `expect.timeout` 10 s, `workers: 1`, `fullyParallel: true`, `headless: false`, Reporter `list`, Projekt `chromium`. Es gibt keine Unit-Tests.
- `tests/extension.spec.ts` (647 Zeilen) startet einen dauerhaften Chromium-Kontext mit `--load-extension=dist-chrome`, liest die Erweiterungs-ID aus der Service-Worker-URL und öffnet `chrome-extension://<ID>/popup.html`. `initializeExtension()` überspringt das Intro und legt bei Bedarf einen Endpunkt mit den Werten aus `tests/config.ts` an. Die zwölf Tests heißen: Configure and Check Fact; Multiple Sequential Fact Checks; Create and Use Custom Role; Test Different Built-in Roles; Copy Response to Clipboard; Check Empty Input Handling; Verify Response Contains Relevant Content; Persistence - Endpoint Survives Page Reload; Selected Endpoint Preserved After Multiple Requests; Endpoint Selection Persists Across Page Reloads; Switching Between Endpoints Works Correctly; Selected Endpoint Not Changing Without User Interaction.
- `tests/rag_duplicate.spec.ts` (144 Zeilen) enthält den Test Prevent Duplicate RAG Endpoint Titles.
- `tests/config.ts` ist gitignoriert und enthält einen echten Schlüssel, ein Modell und eine URL (Beispiel: OpenRouter). Ohne diese Datei laufen die Tests nicht.
- Bekannte Schwächen: Die Tests erwarten die ID `connection-icon-settings`, die im Quelltext nicht vorkommt. `response-result-textarea` gehört zur Kontext-Textarea, nicht zur Antwort. Ein echtes Toolbar-Popup wird nicht bedient, nur die Seite `popup.html`.

## 9. Styling

- `src/app.css` (15 Zeilen): Tailwind-Importe und ein Body mit Arial, 10 px Innenabstand und 400 px Breite.
- `tailwind.config.ts` (60 Zeilen): `darkMode` als Klasse, Inhalte aus `src` und `public`, Plugins `@tailwindcss/forms` und Skeleton mit dem Preset `rocket`, eine `safelist` für Schalter- und Flächenklassen.
- Es gibt keine eigenen Design-Tokens; Farben, Radien und Schriften stammen aus dem Skeleton-Theme.

## 10. Test-IDs

| Komponente                   | IDs                                                                                                                                    |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `FactCheck.svelte`           | `fact-check-btn`                                                                                                                       |
| `steps/Selected.svelte`      | `selected-text-input` (zweimal), `response-result-textarea` (Kontext)                                                                  |
| `steps/Connection.svelte`    | `connection-accordion-toggle`, `endpoint-selector`, `advanced-toggle`, `role-config-btn`, `role-selector`, `rag-config-btn`            |
| `steps/Response.svelte`      | `response-copy-btn`                                                                                                                    |
| `Introduction.svelte`        | `intro-lets-go-btn`                                                                                                                    |
| `Config.svelte`              | `config-new-endpoint-btn`                                                                                                              |
| `AddEndpointForm.svelte`     | `endpoint-title-input`, `endpoint-url-input`, `endpoint-model-input`, `endpoint-apikey-input`, `endpoint-add-btn`                      |
| `RoleConfig.svelte`          | `role-config-close-btn`, `role-add-btn`, `role-name-input`, `role-description-input`, `role-save-btn`, `role-cancel-btn`               |
| `RagEndpointList.svelte`     | `rag-endpoint-add-btn`                                                                                                                 |
| `EditRagEndpointForm.svelte` | `rag-endpoint-title-input`, `rag-endpoint-url-input`, `rag-endpoint-apikey-input`, `rag-endpoint-error-msg`, `rag-endpoint-submit-btn` |

## 11. Schwächen, die v2 behebt

| Befund                                                        | Fundstelle                                        | Wirkung in v2                                      |
| ------------------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------- |
| Prüfung läuft im Popup und endet beim Schließen               | `checkFact.svelte.ts`, `FactCheck.svelte`         | Läufe im Hintergrundprozess, Popup ist nur Ansicht |
| Ein neuer Auftrag bricht den alten still ab                   | `currentAbortController`                          | Bestätigungsdialog und sichtbarer Abbruch          |
| Seitenauswahl wird nicht vorbelegt                            | `Selected.svelte` Zeile 98, `content.ts`          | Auswahl wird beim Öffnen gelesen und vorbelegt     |
| Konfiguration liegt im Popup                                  | `popupState`, `Config`, `RoleConfig`, `RagConfig` | Einstellungs-Tab                                   |
| `popupState` wird bei jeder Listenänderung hart zurückgesetzt | `Popup.svelte` Zeile 19 bis 21                    | entfällt mit dem Popup-Umbau                       |
| Zwei Kopien von `hasSeenIntroduction`                         | `Popup.svelte`, `unifiedStorage`                  | ein Feld in `fs:ui`                                |
| Endpunkt-Identität ist der Titel                              | `endpoints.svelte.ts`                             | stabile `id`                                       |
| Modell ist Freitext                                           | `AddEndpointForm.svelte`                          | Modellabruf mit manueller Eingabe                  |
| Kein Video                                                    | `TSelectedContent.ts`, `content.ts`               | Video-Eingabe über Gemini                          |
| System-Prompt und Rollentexte nicht bearbeitbar               | `role.svelte.ts`                                  | Rollen- und Prompt-Editor mit Zurücksetzen         |
| RAG-Fehler verschwinden in der Konsole                        | `checkFact.svelte.ts`                             | Warnung im Ergebnis                                |
| Jeder Chunk schreibt in den Dauerspeicher                     | `handleStreamResponse.svelte.ts`                  | gedrosselte Schreibvorgänge in die Session         |
| Bildauflösung 512 px                                          | `imageProcessing.ts`                              | 1600 px                                            |
| Viele Texte sind fest verdrahtet                              | siehe Abschnitt 7                                 | Schlüssel in fünf Sprachen                         |
| Sprache uneinheitlich                                         | `L.svelte.ts`, `background.ts`                    | einheitlich `chrome.i18n.getUILanguage()`          |
| Dark Mode über Theme-Schlüssel                                | `theme.svelte.ts`                                 | entfällt, nur Light                                |
| Tests hängen an echtem Schlüssel und veralteten Selektoren    | `tests/`                                          | Fake-Provider und neue Test-IDs                    |
