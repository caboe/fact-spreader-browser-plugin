# Architektur

Verbindliche Grundlage für die Umsetzung von Fact Spreader v2. Der Plan in [README](README.md) nennt die Entscheidungen, dieses Dokument die Module, Schemata, Protokolle und Abläufe. Der heutige Code ist in [Ist-Zustand](00-ist-zustand.md) beschrieben.

## 1. Prozesse und Verantwortlichkeiten

| Prozess                             | Besitzt                                                                                                               | Tut nicht                                                           |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Hintergrund (`src/background.ts`)   | Kontextmenüs, Migration, Lauf-Koordinator, Pending-Captures, Badge, Tab-Lebenszyklus, alleiniger Schreiber für `fs:*` | keine UI                                                            |
| Content-Script (`src/content.ts`)   | Lesen der Auswahl, Bildauswahl auf der Seite, Videoauflösung, Skalieren von Bildern                                   | kein Zustand über die Seite hinweg, kein Provider-Aufruf            |
| Popup (`src/main.ts`)               | Anzeige des Tab-Slots, Eingabe, Start und Abbruch, Konfliktdialoge                                                    | kein Fetch an Provider oder RAG, kein direktes Schreiben in `fs:*`  |
| Einstellungs-Tab (`src/options.ts`) | gesamte Konfiguration, Intro, Anzeige eines laufenden Laufs                                                           | keine Läufe starten, außer über dieselben Nachrichten wie das Popup |

Alle Schreibvorgänge laufen über den Hintergrund. So gibt es einen einzigen Schreiber, eine Reihenfolge und eine Validierung. Die Ansichten lesen ihren Zustand über `getSnapshot` und abonnieren `chrome.storage.onChanged`.

## 2. Modulstruktur

| Pfad                                                                                                           | Art      | Inhalt                                                                                                     |
| -------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| `src/background.ts`                                                                                            | geändert | Einstieg: Menüs, Nachrichten, Koordinator, Migration, Aufräumen                                            |
| `src/content.ts`                                                                                               | geändert | Auswahl, Bildauswahl, Videoauflösung, Bildskalierung                                                       |
| `src/main.ts`                                                                                                  | geändert | Popup-Einstieg, lädt `src/lib/ui/popup`                                                                    |
| `src/options.ts`                                                                                               | neu      | Einstellungs-Tab, lädt `src/lib/ui/options`                                                                |
| `src/lib/model/types.ts`                                                                                       | neu      | `Endpoint`, `Role`, `RagEndpoint`, `Input`, `Draft`, `RunResult`, `ActiveRun`, `PendingCapture`            |
| `src/lib/model/schema.ts`                                                                                      | neu      | Lesen, Prüfen und Schreiben der `fs:*`-Schlüssel                                                           |
| `src/lib/model/migrate.ts`                                                                                     | neu      | Migration der alten Schlüssel nach Schema 6                                                                |
| `src/lib/storage/local.ts`                                                                                     | neu      | dünner Wrapper um `chrome.storage.local`                                                                   |
| `src/lib/storage/session.ts`                                                                                   | neu      | dünner Wrapper um `chrome.storage.session` mit In-Memory-Spiegel                                           |
| `src/lib/storage/media.ts`                                                                                     | neu      | IndexedDB `fact-spreader-media` für Bilder und Videodateien                                                |
| `src/lib/run/coordinator.ts`                                                                                   | neu      | Zustandsautomat, ein aktiver Lauf, Herzschlag, Badge                                                       |
| `src/lib/run/payload.ts`                                                                                       | neu      | Aufbau der Anfrage je `apiType`                                                                            |
| `src/lib/run/stream.ts`                                                                                        | neu      | SSE-Parser (aus `handleStreamResponse.svelte.ts`)                                                          |
| `src/lib/run/rag.ts`                                                                                           | neu      | RAG-Stufe, Fehler werden zu Warnungen                                                                      |
| `src/lib/run/providers/models.ts`                                                                              | neu      | Modellverzeichnis je `apiType`, Ursprungsprüfung                                                           |
| `src/lib/capture/selection.ts`                                                                                 | neu      | Auswahl lesen (Fenster und Eingabefeld), URL und Titel                                                     |
| `src/lib/capture/image.ts`                                                                                     | neu      | Skalieren auf 1600 px, JPEG 0,85 (aus `imageProcessing.ts`)                                                |
| `src/lib/capture/video.ts`                                                                                     | neu      | YouTube-Erkennung, `currentSrc`, `og:video`, Größenprüfung                                                 |
| `src/lib/prompt/roleTemplate.ts`                                                                               | neu      | Vorlage und eingebaute Rollen (aus `role.svelte.ts`)                                                       |
| `src/lib/prompt/getSystemRole.ts`                                                                              | neu      | Prompt-Aufbau, Platzhalterprüfung                                                                          |
| `src/lib/messages/protocol.ts`                                                                                 | neu      | Nachrichtentypen und Fehlercodes                                                                           |
| `src/lib/ui/primitives/`                                                                                       | neu      | Button, Input, Textarea, Select, Checkbox, Tabs, Dialog, Toast, Card, StatusBadge, Progress                |
| `src/lib/ui/popup/`                                                                                            | neu      | Popup-Ansichten für alle Zustände                                                                          |
| `src/lib/ui/options/`                                                                                          | neu      | Abschnitte des Einstellungs-Tabs                                                                           |
| `src/lib/state/`, `src/lib/util/PersistState.svelte.ts`, `src/TSelectedContent.ts`, `src/popupState.svelte.ts` | ersetzt  | entfallen nach Phase 5; die alten Dateien werden erst gelöscht, wenn die Migration und die Tests grün sind |

## 3. Speicher

### 3.1 Ebenen

| Ebene                           | Zweck                                                                         | Schlüssel                                                                        |
| ------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `chrome.storage.local`          | Einstellungen, Schlüssel, Rollen                                              | `fs:meta`, `fs:endpoints`, `fs:roles`, `fs:defaults`, `fs:ragEndpoints`, `fs:ui` |
| `chrome.storage.session`        | Entwürfe, Ergebnisse, aktiver Lauf, Pending-Captures (nur Metadaten und Text) | `fs:drafts`, `fs:activeRun`, `fs:pending`                                        |
| IndexedDB `fact-spreader-media` | Bilder und Videodateien                                                       | Object Store `media`, Schlüssel `id`, Index `tabId`                              |

### 3.2 Schemata (Schema-Version 6)

```ts
type Endpoint = {
  id: string // stabil, ersetzt title als Identität
  title: string
  url: string // Chat-Endpunkt
  modelsUrl?: string // leer = aus der Chat-URL abgeleitet
  apiKey: string
  model: string
  models: { list: string[]; fetchedAt: number } | null
  modelMode: 'auto' | 'manual'
  canProcessImages: boolean
  canProcessVideo: boolean
  rolePlacement: 'system' | 'inline'
  apiType: 'openai' | 'anthropic' | 'gemini'
  maxTokens?: number
}

type RagEndpoint = {
  id: string
  title: string
  url: string
  apiKey: string
  mode: 'local' | 'global' | 'hybrid' | 'naive' | 'mix'
  top_k: number
}

type Role = { id: string; role: string }

type Sampling = {
  temperature: { value: number; enabled: boolean }
  top_p: { value: number; enabled: boolean }
  frequency_penalty: { value: number; enabled: boolean }
  presence_penalty: { value: number; enabled: boolean }
}

type Input = {
  kind: 'text' | 'image' | 'video'
  text?: string // kind text
  mediaId?: string // kind image oder video (Datei in IndexedDB)
  videoUrl?: string // kind video mit videoKind youtube
  videoKind?: 'youtube' | 'file'
  mimeType?: string
  sourceUrl?: string // Seite, aus der die Auswahl stammt
  source: 'selection' | 'contextMenu' | 'imagePick' | 'typed'
  edited: boolean
}

type RunResult = {
  runId: string
  state: 'LOADING' | 'FETCHING_RAG' | 'THINKING' | 'STREAMING' | 'FINISHED' | 'ERROR' | 'CANCELLED' | 'INTERRUPTED'
  text: string
  reasoning?: string
  error?: { code: string; detail?: string }
  endpointTitle: string
  model: string
  roleName: string
  startedAt: number
  finishedAt?: number
  partial: boolean
  seen: boolean
  warnings: string[] // i18n-Schlüssel, zum Beispiel RAG-Fehler
}

type Draft = {
  input: Input
  context: { enabled: boolean; text: string }
  result?: RunResult
  updatedAt: number
}

type PendingCapture = {
  id: string
  kind: 'text' | 'image' | 'video'
  text?: string
  mediaId?: string
  videoUrl?: string
  videoKind?: 'youtube' | 'file'
  sourceUrl?: string
  createdAt: number
  expiresAt: number // createdAt + 5 Minuten
}

type RunSnapshot = {
  endpointId: string
  endpointTitle: string
  url: string
  model: string
  apiType: Endpoint[apiType]
  rolePlacement: Endpoint[rolePlacement]
  maxTokens?: number
  roleId: string
  roleName: string
  systemPrompt: string
  wordCount: number
  sampling: Sampling
  useRag: boolean
  ragEndpoints: { url: string; apiKey: string; mode: RagEndpoint[mode]; top_k: number }[]
  input: Input
  context: { enabled: boolean; text: string }
}

type ActiveRun = {
  runId: string
  tabId: number
  state: 'LOADING' | 'FETCHING_RAG' | 'THINKING' | 'STREAMING'
  startedAt: number
  heartbeatAt: number
}

type Meta = { schemaVersion: 6; migratedFrom: number | null; migratedAt: number }

// Werte der Schlüssel
fs:meta = Meta
fs:endpoints = { selectedId: string | null; list: Endpoint[]; lastUsedId: string | null }
fs:roles = { custom: Role[]; overrides: { scientist?: string; satirist?: string }; templateOverride?: string }
fs:defaults = { roleId: string; wordCount: number; sampling: Sampling; useRag: boolean; ragEndpointIds: string[] }
fs:ragEndpoints = { list: RagEndpoint[] }
fs:ui = { hasSeenIntroduction: boolean }
fs:drafts = { [tabId: number]: Draft }
fs:pending = { [tabId: number]: PendingCapture[] }
fs:activeRun = ActiveRun | null
```

Der Snapshot ist nur im Speicher des Koordinators vorhanden und enthält bewusst keinen API-Schlüssel: Der Hintergrund liest den Schlüssel beim Start einmal aus `fs:endpoints` und schreibt ihn weder in die Session noch in das Ergebnis. `fs:activeRun` ist nur ein Zeiger auf den laufenden Lauf (Ein-Lauf-Regel, Herzschlag, Anzeige in einem anderen Tab); Fortschritt und Teiltext stehen in `Draft.result`.

### 3.3 Schreibregeln

- Schema 6 speichert einfache Objekte unter `fs:*`, keine JSON-Zeichenketten. Der Migrator nimmt für die alten Schlüssel beides an.
- Jeder Schreibvorgang läuft durch `schema.ts`. Ungültige Daten werden abgelehnt und nicht geschrieben.
- Während eines Laufs wird der Teiltext höchstens alle 250 ms geschrieben; der Endzustand wird genau einmal mit dem vollständigen Text geschrieben.
- Die Session enthält nur Text und Metadaten. Medien liegen in IndexedDB, weil die Session nur 10 MB fasst.
- Medien werden entfernt bei Ersetzen eines Entwurfs, Zurücksetzen, Schließen des Tabs (`chrome.tabs.onRemoved`) und beim Browserstart.
- Der Hintergrund hält einen In-Memory-Spiegel von `fs:drafts`, `fs:pending` und `fs:activeRun` und schreibt jeweils das ganze Objekt. Bei wenigen Tabs und 250 ms Takt ist das ausreichend; Phase 6 prüft die Schreiblast.

## 4. Migration von Schema 5 auf 6

**Auslöser.** Beim Start des Hintergrundprozesses, vor jeder anderen Arbeit. Eingehende Nachrichten werden bis zum Abschluss in eine Warteschlange gelegt.

**Ablauf.**

1. `fs:meta` lesen. Ist `schemaVersion` mindestens 6, ist nichts zu tun.
2. Die alten Schlüssel lesen: `unifiedState`, `endpoints`, `apiRequest`, `modelParams`, `customRoles`, `ragEndpoints`, `hasSeenIntroduction` (beide Kopien), dazu `popupState`, `factCheckExtensionTheme`, `pendingContextMenuImage`, `pendingContextMenuText` und `pendingContextMenuContext`. Jeder Wert ist entweder ein JSON-String (so schreibt `PersistState`) oder ein Objekt. Defektes JSON wird übersprungen und ohne Inhalte als Warnung protokolliert.
3. Die neuen Schlüssel nach der Tabelle unten aufbauen. Fehlt ein alter Schlüssel ganz (Erstinstallation), gelten die Standardwerte.
4. Alle `fs:*`-Schlüssel in einem einzigen `chrome.storage.local.set`-Aufruf schreiben. Die alten Schlüssel bleiben unverändert liegen und dienen bis zur nächsten Hauptversion als Rückfallebene.
5. `fs:meta = { schemaVersion: 6, migratedFrom: 5, migratedAt }` schreiben (bei Erstinstallation `migratedFrom: null`).

**Idempotenz.** Ein zweiter Start findet `schemaVersion: 6` und überspringt die Migration. Schlägt ein Schritt fehl, wird `fs:meta` nicht geschrieben und der nächste Start versucht es erneut.

| Alter Schlüssel                                                | Feld                                                                      | Neuer Ort                               | Regel                                                                                                                                                                                                            |
| -------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `endpoints`                                                    | `list[]`                                                                  | `fs:endpoints.list`                     | je Endpunkt eine `id` (UUID) erzeugen; fehlender `apiType` wird `openai`, fehlende `rolePlacement` wird `system`; `models: null`, `modelMode: manual`, `canProcessVideo` nur bei `gemini` wahr, `maxTokens` leer |
| `endpoints`                                                    | `selected`, `lastUsed`                                                    | `fs:endpoints.selectedId`, `lastUsedId` | Zuordnung über `title`, erster Treffer; unbekannter Titel wird `null`                                                                                                                                            |
| `unifiedState`                                                 | `selectedRole`                                                            | `fs:defaults.roleId`                    | unbekannte Rolle wird `basicRoles[0].id`                                                                                                                                                                         |
| `unifiedState`                                                 | `useRag`                                                                  | `fs:defaults.useRag`                    | unverändert                                                                                                                                                                                                      |
| `unifiedState`                                                 | `selectedRagEndpoints`                                                    | `fs:defaults.ragEndpointIds`            | Titel werden zu IDs; unbekannte Titel entfallen                                                                                                                                                                  |
| `unifiedState`                                                 | `hasSeenIntroduction` (auch die Kopie in `Popup.svelte`)                  | `fs:ui.hasSeenIntroduction`             | wahr, wenn eine der beiden Kopien wahr ist                                                                                                                                                                       |
| `unifiedState`                                                 | `selectedContent`, `result`, `reasoning`, `contextEnabled`, `contextText` | –                                       | verworfen: flüchtiger Inhalt ohne Tab-Bezug                                                                                                                                                                      |
| `apiRequest`                                                   | `range`                                                                   | `fs:defaults.wordCount`                 | auf 3 bis 500 begrenzen                                                                                                                                                                                          |
| `apiRequest`                                                   | `rolePlacement`, `showAiHint`, `state`                                    | –                                       | `rolePlacement` wird pro Endpunkt verwaltet; der KI-Hinweis bleibt immer an; `state` ist flüchtig                                                                                                                |
| `modelParams`                                                  | die vier Parameter                                                        | `fs:defaults.sampling`                  | unverändert                                                                                                                                                                                                      |
| `customRoles`                                                  | `customRoles`                                                             | `fs:roles.custom`                       | unverändert                                                                                                                                                                                                      |
| `ragEndpoints`                                                 | `list[]`                                                                  | `fs:ragEndpoints.list`                  | je Eintrag eine `id` ergänzen                                                                                                                                                                                    |
| `popupState`, `factCheckExtensionTheme`, `pendingContextMenu*` | –                                                                         | –                                       | verworfen: Ansichtszustand, Dark Mode, alte Pending-Daten                                                                                                                                                        |

Die Rolle `scientist` und `satirist` werden nicht als Text kopiert. Ihre Texte bleiben im Code; nur ein vom Nutzer geänderter Text landet in `fs:roles.overrides`.

## 5. Nachrichtenprotokoll

Alle Nachrichten sind in `src/lib/messages/protocol.ts` typisiert. Antworten sind entweder `{ ok: true, … }` oder `{ ok: false, code, detail? }`; `detail` enthält nie Schlüssel oder Inhalte.

### 5.1 UI an Hintergrund (`chrome.runtime.sendMessage`)

| Nachricht                         | Parameter                                              | Antwort bei Erfolg                                        | Fehlercodes                                                                                              |
| --------------------------------- | ------------------------------------------------------ | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `getSnapshot`                     | `tabId`                                                | `{ tabId, draft, pending, activeRun, settings, capture }` | `NO_TAB`, `STORAGE_ERROR`                                                                                |
| `startRun`                        | `tabId`                                                | `{ runId }`                                               | `EMPTY_INPUT`, `NO_ENDPOINT`, `ENDPOINT_NOT_CAPABLE`, `MEDIA_MISSING`, `RUN_ACTIVE`, `STORAGE_ERROR`     |
| `cancelRun`                       | `runId`                                                | `{ ok: true }`                                            | `RUN_NOT_FOUND`                                                                                          |
| `resolvePending`                  | `tabId`, `pendingId`, `decision` (accept oder discard) | `{ draft, pending }`                                      | `PENDING_NOT_FOUND` (auch bei Ablauf)                                                                    |
| `resetDraft`                      | `tabId`                                                | `{ draft }`                                               | `RUN_ACTIVE`                                                                                             |
| `applyPageSelection`              | `tabId`                                                | `{ draft, pending }`                                      | `NO_TAB`, `RESTRICTED_URL`, `NO_CONTENT_SCRIPT`                                                          |
| `startImagePick`, `stopImagePick` | `tabId`                                                | `{ ok: true }`                                            | `NO_TAB`, `RESTRICTED_URL`, `NO_CONTENT_SCRIPT`                                                          |
| `setResultSeen`                   | `tabId`, `runId`                                       | `{ ok: true }`                                            | `RESULT_NOT_FOUND`                                                                                       |
| `listModels`                      | `endpointDraft`                                        | `{ models, fetchedAt }`                                   | `AUTH_FAILED`, `RATE_LIMITED`, `NETWORK`, `EMPTY_LIST`, `ORIGIN_MISMATCH`, `UNSUPPORTED`, `BAD_RESPONSE` |
| `testEndpoint`                    | `endpointDraft`                                        | `{ model, latencyMs }`                                    | wie `listModels`                                                                                         |
| `saveSettings`                    | `key`, `value`                                         | `{ ok: true }` oder `{ ok: false, issues }`               | `INVALID_KEY`                                                                                            |

`settings` aus `getSnapshot` enthält `endpoints`, `roles`, `defaults`, `ragEndpoints` und `ui`. `capture` beschreibt, was auf der Seite möglich ist: `selection` (Text, URL und Titel der aktuellen Auswahl oder `null`), `canPrefill` und `canPick` (bei `chrome:`-, `chrome-extension:`- und leeren URLs falsch). `endpointDraft` ist ein Endpoint-Objekt, das auch ungespeicherte Felder enthalten darf (zum Beispiel einen neuen Schlüssel beim Bearbeiten).

Der Hintergrund nimmt Nachrichten nur von der eigenen Erweiterung an (`sender.id` ist die eigene ID, `sender.url` beginnt mit dem Erweiterungsursprung). Alles andere wird ohne Antwort verworfen.

### 5.2 Hintergrund und Content-Script

| Richtung               | Nachricht                                             | Antwort                          | Fehlercodes                            |
| ---------------------- | ----------------------------------------------------- | -------------------------------- | -------------------------------------- |
| Hintergrund an Content | `capture:getSelection`                                | `{ text, url, title }`           | `RESTRICTED_URL`, `NO_CONTENT_SCRIPT`  |
| Hintergrund an Content | `capture:startImagePick`, `capture:stopImagePick`     | `{ ok: true }`                   | –                                      |
| Hintergrund an Content | `capture:resolveVideo`                                | `{ kind, url?, pageUrl, title }` | `NO_VIDEO`                             |
| Content an Hintergrund | `capture:imagePicked { srcUrl, sourceUrl, dataUrl? }` | `{ ok: true }`                   | `IMAGE_UNAVAILABLE`, `IMAGE_TOO_LARGE` |

### 5.3 Hintergrund an UI

Der Hintergrund schreibt in die Session-Schlüssel `fs:drafts`, `fs:pending` und `fs:activeRun` sowie in die lokalen `fs:*`-Schlüssel. Popup und Einstellungs-Tab abonnieren `chrome.storage.onChanged`, lesen den geänderten Schlüssel neu und aktualisieren ihre Ansicht. Es gibt kein zusätzliches Ereignisprotokoll und keine Polling-Schleife.

### 5.4 Fehlercodes

Jeder Code hat einen i18n-Schlüssel `error.<code>` in allen fünf Sprachen. `HTTP_ERROR` trägt zusätzlich `detail` mit Status und Statustext. Die Codes `AUTH_FAILED`, `RATE_LIMITED`, `NETWORK`, `EMPTY_LIST`, `ORIGIN_MISMATCH`, `UNSUPPORTED` und `BAD_RESPONSE` gelten für `listModels`, `testEndpoint` und für Läufe; die übrigen Codes (`NO_TAB`, `STORAGE_ERROR`, `NO_CONTENT_SCRIPT`, `RESTRICTED_URL`, `EMPTY_INPUT`, `NO_ENDPOINT`, `ENDPOINT_NOT_CAPABLE`, `MEDIA_MISSING`, `RUN_ACTIVE`, `RUN_NOT_FOUND`, `RESULT_NOT_FOUND`, `PENDING_NOT_FOUND`, `INVALID_KEY`, `IMAGE_UNAVAILABLE`, `IMAGE_TOO_LARGE`, `VIDEO_TOO_LARGE`, `NO_VIDEO`, `ABORTED`, `WORKER_RESTARTED`) gelten für Capture, Läufe und Einstellungen.

## 6. Lauf-Koordinator

### 6.1 Zustände

| Von                                   | Ereignis                                                              | Nach                                                       |
| ------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------- |
| `EMPTY`                               | `startRun` mit gültigem Entwurf                                       | `LOADING`                                                  |
| `LOADING`                             | RAG wird abgefragt                                                    | `FETCHING_RAG`                                             |
| `LOADING`, `FETCHING_RAG`             | RAG fertig oder übersprungen, Anfrage gesendet                        | `LOADING`                                                  |
| `LOADING`, `FETCHING_RAG`             | erstes Reasoning-Fragment                                             | `THINKING`                                                 |
| `LOADING`, `FETCHING_RAG`, `THINKING` | erstes Antwortfragment                                                | `STREAMING`                                                |
| `THINKING`, `STREAMING`               | Stream beendet, Text vorhanden                                        | `FINISHED`                                                 |
| aktiv                                 | Stream beendet ohne Text, HTTP-Fehler oder verwertbarer Parser-Fehler | `ERROR`                                                    |
| aktiv                                 | `cancelRun`, Tab geschlossen oder Ersetzen bestätigt                  | `CANCELLED`                                                |
| aktiv                                 | Worker neu gestartet, kein Lauf im Speicher                           | `INTERRUPTED`                                              |
| Endzustand                            | `startRun`                                                            | `LOADING` (neuer Lauf, alter Datensatz wird überschrieben) |

`EMPTY` ist kein gespeicherter Zustand, sondern bedeutet: kein Ergebnis im Tab-Slot. `CANCELLED` und `INTERRUPTED` behalten den Teiltext mit `partial: true`.

### 6.2 Ablauf eines Laufs

1. `startRun(tabId)` prüft: Entwurf vorhanden, Eingabe nicht leer, Endpunkt gewählt, Endpunkt kann die Eingabeart (Bild oder Video), Medien in IndexedDB vorhanden.
2. Snapshot aufbauen: Endpunkt, Modell, Rolle mit System-Prompt, Wortzahl, Sampling, RAG-Auswahl, Eingabe und Kontext. Der Schlüssel wird einmal aus `fs:endpoints` gelesen.
3. `fs:drafts[tabId].result` mit `runId`, `state: LOADING`, leerem Text, `seen: false` und den Snapshot-Angaben (Endpunkt-Titel, Modell, Rollenname) anlegen; `fs:activeRun` setzen.
4. RAG-Stufe (nur Text-Eingabe, `useRag`, mindestens ein gewählter RAG-Endpunkt, Textlänge mindestens 3): je Endpunkt POST `{ query, mode, top_k }` mit `X-API-Key`. Fehler eines Endpunkts werden zu `warnings`; der Lauf läuft weiter.
5. Prompt bauen (Abschnitt 9), Anfrage senden, Stream lesen. Der Teiltext wird höchstens alle 250 ms geschrieben.
6. Ende: Endzustand mit vollständigem Text schreiben, `fs:activeRun` löschen, Badge zurücksetzen, wenn das Ergebnis schon gesehen wurde.
7. `setResultSeen` setzt `seen: true` und löscht das Badge.

Änderungen an den Einstellungen während eines Laufs verändern den Snapshot nicht. Das Ergebnis nennt Endpunkt, Modell und Rolle aus dem Snapshot.

### 6.3 Herzschlag und verwaiste Läufe

- Solange ein Lauf aktiv ist, schreibt der Hintergrund alle 20 Sekunden `heartbeatAt` in `fs:activeRun`.
- Beim Start des Workers gilt ein vorhandener Eintrag in `fs:activeRun` als verwaister Lauf: Das Ergebnis im Tab-Slot wird auf `INTERRUPTED` gesetzt (`partial: true`, `error.code: WORKER_RESTARTED`), der Teiltext bleibt erhalten, `fs:activeRun` wird gelöscht.
- Ob ein langer SSE-Stream den Service Worker am Leben hält, ist ein Spike der Phase 0. Fällt er negativ aus, hält der Herzschlag-Timer den Worker mit einem Aufruf von `chrome.storage.session.get` wach.
- Es gibt keinen automatischen Neuversuch. Ein unterbrochener Lauf kann nur vom Nutzer neu gestartet werden.

### 6.4 Badge

- Während eines Laufs zeigt das Badge `…`.
- Nach dem Ende bleibt `…` stehen, bis das Ergebnis gesehen wurde (`seen: true`).
- Ein wartender `PendingCapture` zeigt `1`, solange kein Lauf aktiv ist.

## 7. Konfliktregeln

„Leer" heißt: kein Entwurf oder ein Entwurf ohne Eingabetext, ohne Medien, ohne Ergebnis und ohne Kontext.

| Auslöser                                       | Tab-Slot                                | Aktiver Lauf                     | Aktion                                                                                                                                                                                            |
| ---------------------------------------------- | --------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Check-Schaltfläche                             | beliebig                                | keiner                           | Lauf starten                                                                                                                                                                                      |
| Check-Schaltfläche                             | beliebig                                | aktiv, gleicher oder anderer Tab | Dialog „Prüfung läuft. Soll dies abgebrochen und eine neue Prüfung gestartet werden?" mit „Laufende Prüfung abbrechen und neu starten" (Gefahrenstil), „Laufende Prüfung ansehen" und „Abbrechen" |
| Neue Auswahl (Kontextmenü, Bildauswahl, Video) | leer                                    | keiner                           | direkt übernehmen                                                                                                                                                                                 |
| Neue Auswahl                                   | Entwurf, Ergebnis oder laufende Prüfung | –                                | `PendingCapture` anlegen; beim Öffnen Dialog mit „Ersetzen" und „Behalten"                                                                                                                        |
| Neuer Kontext über das Kontextmenü             | leer                                    | keiner                           | als Kontext übernehmen                                                                                                                                                                            |
| Neuer Kontext über das Kontextmenü             | nicht leer                              | –                                | `PendingCapture`; Dialog mit „Ersetzen", „Anhängen" und „Behalten"                                                                                                                                |
| Vorbelegung beim Öffnen                        | leer                                    | –                                | übernehmen                                                                                                                                                                                        |
| Vorbelegung beim Öffnen                        | nicht leer                              | –                                | nicht übernehmen; Schaltfläche „Auswahl auf der Seite übernehmen"                                                                                                                                 |
| Zurücksetzen                                   | mit Inhalt                              | keiner                           | Slot leeren, Medien löschen                                                                                                                                                                       |
| Zurücksetzen                                   | mit Inhalt                              | aktiv in diesem Tab              | Dialog wie beim Start; danach abbrechen und leeren                                                                                                                                                |

„Ersetzen" bricht zuerst einen aktiven Lauf in diesem Tab ab (`CANCELLED`), löscht die alten Medien und übernimmt dann die neue Auswahl. „Behalten" verwirft den `PendingCapture` samt seinen Medien. Läuft die Prüfung in einem anderen Tab, bietet der Dialog zusätzlich „Zum Tab wechseln" an; ohne Bestätigung wird kein Lauf abgebrochen.

## 8. Capture

### 8.1 Vorbelegung aus der Seitenauswahl

- Beim Öffnen ruft das Popup `getSnapshot(tabId)` auf. Der Hintergrund fragt dafür das Content-Script nach der aktuellen Auswahl (`capture:getSelection`).
- Auswahl ist die Fenster-Auswahl oder, wenn ein Textfeld den Fokus hat, dessen markierter Bereich. Leerer Text ergibt `selection: null`.
- Ist der Tab-Slot leer, sendet das Popup `applyPageSelection(tabId)`; der Hintergrund legt den Entwurf an (`source: selection`, `sourceUrl`, `edited: false`). Ist der Slot nicht leer, bleibt die Seite unverändert und das Popup zeigt die Schaltfläche „Auswahl auf der Seite übernehmen".
- Das Popup zeigt die Quell-URL (und den Seitentitel) als kleine Zeile über dem Eingabefeld. Tippt der Nutzer, wird `edited: true` gesetzt.
- Der alte Textauswahl-Modus (`enableTextSelect`, `disableTextSelect`) entfällt; er ist heute ohne Funktion.

### 8.2 Kontextmenü und Pending-Captures

| Menü-ID                   | Kontext | Wirkung                      |
| ------------------------- | ------- | ---------------------------- |
| `fact-check-text`         | Auswahl | Eingabe ersetzen             |
| `fact-check-text-context` | Auswahl | Kontext setzen oder anhängen |
| `fact-check-image`        | Bild    | Bild als Eingabe             |
| `fact-check-video`        | Video   | Video als Eingabe            |

- Der Hintergrund entscheidet nach den Konfliktregeln (Abschnitt 7): leerer Slot → direkt anwenden; sonst `PendingCapture` mit `expiresAt` (höchstens 5 Minuten) anlegen und Badge `1` setzen.
- Danach ruft er `chrome.action.openPopup()` auf. Schlägt das fehl, bleibt der `PendingCapture` bestehen und wird beim nächsten Öffnen mit derselben Bestätigung angeboten. Die alten globalen Schlüssel `pendingContextMenu*` entfallen.
- Medien eines `PendingCapture` liegen in IndexedDB und werden bei Ablauf, Verwerfen, Ersetzen und beim Schließen des Tabs gelöscht.

### 8.3 Bildauswahl auf der Seite

- Schaltfläche „Bild auf der Seite wählen" sendet `startImagePick(tabId)`; das Content-Script zeigt den Auswahlmodus wie bisher (Hover-Rahmen, unterdrückte Klick- und Zeigerereignisse) und beendet ihn bei Escape oder `stopImagePick`.
- Klick auf ein Bild: Das Content-Script skaliert es auf 1600 px Kantenlänge (JPEG, Qualität 0.85) und sendet `capture:imagePicked`. Misslingt das (fremder Ursprung, verschmutzter Canvas), sendet es nur `srcUrl`; der Hintergrund lädt das Bild selbst und skaliert mit `createImageBitmap` und `OffscreenCanvas` (Verfügbarkeit im Firefox-Hintergrundskript in Phase 1 prüfen).
- Der Hintergrund legt den Blob in IndexedDB ab und wendet die Konfliktregeln an. Sicheres erneutes Öffnen des Popups ist danach nicht möglich; das Content-Script zeigt einen Hinweis „Bild übernommen. Öffne die Erweiterung, um die Prüfung zu starten." und der Hintergrund setzt das Badge `1`, falls ein `PendingCapture` wartet.
- Fehler: `IMAGE_UNAVAILABLE` (Quelle nicht ladbar), `IMAGE_TOO_LARGE` (Quelldatei über 20 MB).

### 8.4 Video

- Der Hintergrund fragt nach einem Klick auf `fact-check-video` das Content-Script mit `capture:resolveVideo`:
  - YouTube-Watchseite (`youtube.com/watch?v=…`, `youtu.be/…`, `youtube.com/shorts/…`): `kind: youtube` mit der kanonischen Watch-URL.
  - Sonst das erste `<video>` mit `currentSrc` als http(s) und nicht `blob:`, danach `meta[property="og:video"]`; sonst `NO_VIDEO`.
- `kind: file`: Der Hintergrund lädt die Datei, prüft `Content-Length` und zählt die gelesenen Bytes; über 15 MB bricht er mit `VIDEO_TOO_LARGE` ab (Risiko zur Inline-Grenze in [05](05-risiken-und-offene-punkte.md)). Der Blob wird mit `mimeType` aus `Content-Type` in IndexedDB abgelegt.
- `kind: youtube`: Im Entwurf steht nur die URL (`videoUrl`, `videoKind`).
- Manuell: Eine ins Eingabefeld eingefügte URL wird als Video erkannt, wenn sie dem YouTube-Muster oder einer Video-Dateiendung (`.mp4`, `.webm`, `.mov`, `.m4v`) entspricht.
- Fähigkeit: Video ist nur mit `apiType: gemini` möglich. YouTube-Videos müssen öffentlich sein, pro Anfrage ist genau eine URL erlaubt (Phase 0).

## 9. Provider-Adapter und Modellabruf

### 9.1 Gemeinsame Regeln

- Anfrage aus dem Hintergrund mit `fetch` und einem `AbortController` je Lauf. Kein Neuversuch, kein künstliches Zeitlimit.
- Alle Anfragen laufen mit `redirect: 'error'`, `credentials: 'omit'` und `cache: 'no-store'`, damit ein Schlüssel nicht über eine Weiterleitung an einen fremden Ursprung gelangt.
- Header `Content-Type: application/json` und `Accept: text/event-stream`. Schlüssel: `Authorization: Bearer` (OpenAI-kompatibel, nur wenn er nicht leer ist), `x-api-key` (Anthropic), `x-goog-api-key` (Gemini nativ).
- Sampling: nur aktivierte Parameter. `temperature` und `top_p` für alle, `frequency_penalty` und `presence_penalty` nur für OpenAI-kompatibel und Gemini.
- `max_tokens`: Feld `maxTokens` des Endpunkts; Anthropic-Standard 4096; OpenAI-kompatibel nur, wenn gesetzt; Gemini als `maxOutputTokens`.
- System-Prompt: aus `roleTemplate`, Rolle, Wortzahl und Kontext (`src/lib/prompt/`). Fehlt `{roleStyle}` oder `{wordCount}` in einer überschriebenen Vorlage, warnt der Einstellungs-Tab.
- `rolePlacement: inline`: Der Rollentext wird dem Nutzertext vorangestellt; die bisher fest verdrahteten deutschen Überschriften werden zu i18n-Schlüsseln.
- Schlüssel und Inhalte gehen ausschließlich an den Ursprung des gewählten Endpunkts. Nichts davon wird protokolliert; es gibt keine Telemetrie.

### 9.2 Anfrage je apiType

**OpenAI-kompatibel (`openai`)** an `endpoint.url`:

```ts
{
  model: string,
  messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content }],
  stream: true,
  max_tokens?: number,
  temperature?: number,
  top_p?: number,
  frequency_penalty?: number,
  presence_penalty?: number
}
```

`content` ist bei Text ein String, bei Bildern ein Array aus `{ type: 'text', text }` und `{ type: 'image_url', image_url: { url } }`. Video wird mit `ENDPOINT_NOT_CAPABLE` abgelehnt. Wie Bilder heute in diesem Zweig gesendet werden, ist in Phase 2 im Code zu prüfen.

**Anthropic (`anthropic`)** an `endpoint.url` mit den Headern `x-api-key`, `anthropic-version: 2023-06-01` und `anthropic-dangerous-direct-browser-access: true` (in Phase 2 zu prüfen):

```ts
{
  model: string,
  max_tokens: number,
  stream: true,
  system?: string,
  messages: [{ role: 'user', content: [{ type: 'text', text }, { type: 'image', source: { type: 'base64', media_type, data } }] }],
  temperature?: number,
  top_p?: number
}
```

Bei `inline` fehlt `system`, und der Rollentext steht vor dem Nutzertext. Video wird abgelehnt.

**Gemini nativ (`gemini`)** an `{Ursprung von endpoint.url}/v1beta/models/{model}:streamGenerateContent?alt=sse` (Standard-Ursprung `https://generativelanguage.googleapis.com`) mit `x-goog-api-key`:

```ts
{
  systemInstruction?: { parts: [{ text: systemPrompt }] },
  contents: [{
    role: 'user',
    parts: [{ text }, { fileData: { fileUri, mimeType } }, { inlineData: { mimeType, data } }]
  }],
  generationConfig: { temperature?, topP?, frequencyPenalty?, presencePenalty?, maxOutputTokens? }
}
```

Bilder und direkte Videodateien gehen als `inlineData` (Base64), YouTube-URLs als `fileData`. `mimeType` für YouTube, Schlüssel im Header und die 15-MB-Grenze sind Gegenstand des Spikes in Phase 0. Es gibt zwei Vorlagen: „Gemini" bleibt OpenAI-kompatibel (bestehende Endpunkte migrieren unverändert), „Gemini nativ (Video)" setzt `apiType: gemini`.

### 9.3 Modellverzeichnis

`modelsUrlFor(endpoint)` in `src/lib/run/providers/models.ts` leitet das Verzeichnis ab:

| apiType                  | Endpunkt-URL endet auf | Verzeichnis                                   | Antwort                                               |
| ------------------------ | ---------------------- | --------------------------------------------- | ----------------------------------------------------- |
| `openai`                 | `/chat/completions`    | Basis ohne `/chat/completions` plus `/models` | `data[].id`                                           |
| `openai` (Ollama)        | `/api/chat`            | `{Ursprung}/api/tags`                         | `models[].name`                                       |
| `anthropic`              | beliebig               | `{Ursprung}/v1/models`                        | `data[].id`, erste Seite                              |
| `gemini`                 | beliebig               | `{Ursprung}/v1beta/models`                    | `models[]` mit `generateContent`, Name ohne `models/` |
| `openai` (lokale Server) | `/v1/chat/completions` | `{Ursprung}/v1/models`                        | `data[].id`                                           |

- `endpoint.modelsUrl` überschreibt die Ableitung. Es muss denselben Ursprung wie `endpoint.url` haben, sonst `ORIGIN_MISMATCH` ohne Anfrage.
- Cache: `endpoint.models` gilt 24 Stunden; „Aktualisieren" lädt immer neu.
- `modelMode: auto` zeigt eine Auswahl, `manual` ein Textfeld. Eine leere Liste bei `auto` fällt auf `manual` zurück, ohne den Text zu verlieren.
- Fehler: `AUTH_FAILED` (401/403), `RATE_LIMITED`, `NETWORK` (auch CORS), `EMPTY_LIST`, `UNSUPPORTED`, `BAD_RESPONSE`.
- Phase 2 prüft alle elf bestehenden Vorlagen und die neue Gemini-Vorlage gegen echte Verzeichnisse. Vorlagen ohne Verzeichnis bleiben manuell.

### 9.4 Fähigkeiten

- `canProcessImages` bleibt manuell. `canProcessVideo` ist nur bei der nativen Gemini-Vorlage voreingestellt und sonst manuell.
- Hinweise aus dem Verzeichnis (etwa `architecture.input_modalities` bei OpenRouter) werden angezeigt, überschreiben die manuelle Einstellung aber nie.
- Passt die Eingabeart nicht zum Endpunkt, ist die Check-Schaltfläche mit Begründung deaktiviert.

## 10. Datenflüsse

- **Kontextmenü:** Klick → Hintergrund prüft den Tab-Slot → leer: anwenden (Text übernehmen, Bild oder Video laden) → `openPopup()` → Popup zeigt den Entwurf. Nicht leer: `PendingCapture` und Badge `1` → `openPopup()` → Dialog.
- **Öffnen ohne Kontextmenü:** Popup → `getSnapshot(tabId)` → leerer Slot und Auswahl vorhanden → `applyPageSelection(tabId)` → Check → `startRun` → RAG → Anfrage → Teiltext in `fs:drafts[tabId].result` → Endzustand.
- **Einstellung während eines Laufs:** Einstellungs-Tab sendet `saveSettings` → Hintergrund prüft und schreibt → der Snapshot des Laufs bleibt unverändert → das Ergebnis nennt die alten Werte.
- **Start des Workers:** Migration (falls nötig) → verwaisten Lauf als `INTERRUPTED` markieren → abgelaufene `PendingCaptures` und verwaiste Medien löschen → Kontextmenüs anlegen → Nachrichten verarbeiten.

## 11. Randfälle, Fehler und Datenschutz

| Fall                                             | Verhalten                                                                                                                                |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Popup während des Laufs geschlossen              | Lauf läuft im Hintergrund weiter; Fortschritt und Ergebnis sind im Popup und im Einstellungs-Tab sichtbar                                |
| Worker stirbt während des Laufs                  | Lauf wird beim nächsten Start `INTERRUPTED`; Teiltext bleibt erhalten und wird als unvollständig markiert; kein automatischer Neuversuch |
| Tab geschlossen                                  | Entwurf, Ergebnis und Medien werden gelöscht (`chrome.tabs.onRemoved`); ein aktiver Lauf wird `CANCELLED`                                |
| Browser neu gestartet                            | Session ist leer, Einstellungen bleiben; das Popup belegt beim Öffnen wieder vor                                                         |
| Privates Fenster in Firefox                      | eigener Session- und IndexedDB-Kontext                                                                                                   |
| 401 oder 403                                     | klare Meldung zum Schlüssel                                                                                                              |
| 429                                              | Hinweis auf Ratenlimit, kein Neuversuch                                                                                                  |
| Netzwerk oder CORS                               | Hinweis für lokale Anbieter (`OLLAMA_ORIGINS`), sonst allgemeine Meldung                                                                 |
| Bild fremder Herkunft mit verschmutztem Canvas   | der Hintergrund lädt und skaliert selbst; schlägt auch das fehl, erscheint `IMAGE_UNAVAILABLE`                                           |
| Endpunkt fällt während des Laufs aus             | Teiltext bleibt und wird als unvollständig markiert                                                                                      |
| `PendingCapture` läuft ab                        | wird beim nächsten Start oder Öffnen stillschweigend mit seinen Medien entfernt                                                          |
| Popup als Tab geöffnet (Tests, Einstellungs-Tab) | `?tabId=<id>` im Query-String wählt den Ziel-Tab; ohne Parameter gilt der aktive Tab                                                     |

Schlüssel liegen unverschlüsselt in `chrome.storage.local`. Der Einstellungs-Tab weist darauf hin; die Doku nennt die Grenzen. Inhalte und Schlüssel werden nicht protokolliert und nicht an Dritte gesendet.

## 12. Auswirkungen auf Build und Manifeste

- Zweiter Vite-Eingang `src/options.ts` mit `public/options.html`; beide Manifeste erhalten `options_ui` (`page: options.html`, `open_in_tab: true`) und Version `6.0.0`.
- `public/popup.html` verliert `data-theme="rocket"`; die 400-px-Regel gilt nur für `body.popup`.
- Berechtigungen bleiben unverändert. Details, Schritte und Risiken stehen in [03](03-phasen.md).
