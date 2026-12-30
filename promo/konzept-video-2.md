# Konzept Video 2 – Fact Spreader: Installation & Einrichtung

Stand: 29. Dezember 2026 · Konzept zur Freigabe (auf Basis des aktuellen v6-Codes, keine Implementierung)
Titelarbeit: *„Fact Spreader Setup – Install and Connect Your AI in Under a Minute“*

## 1. Ziel & Einordnung

- **Thema:** Installation aus dem Browser-Store und Konfiguration des eigenen KI-Endpunkts. Der Zuschauer soll am Ende in der Lage sein, Fact Spreader **ohne Fremdhilfe in unter einer Minute einzurichten**.
- **Abgrenzung zu Video 1:**
  - Video 1 (~59 s) beantwortet **Warum und Wofür**: fragwürdige Behauptung im Feed → per Rechtsklick prüfen → Antwort kopieren und öffentlich antworten. Setup spielt dort keine Rolle.
  - Video 2 beantwortet **Wie komme ich von null auf meinen ersten Check**: Store-Installation → Willkommens-Tab → Template wählen → API-Key eintragen → Modelle laden & wählen → Verbindungstest → speichern (automatisch aktiv/„Selected“) → kurzer Blick auf die wichtigsten Einstellungen.
- **Zielgruppen:**
  1. Nutzer, die die Extension gerade installiert haben und auf den Einstellungs-Tab schauen.
  2. Interessenten auf YouTube / GitHub, die vor dem Installieren wissen wollen, welcher Aufwand hinter der Einrichtung steckt (Eigenes Modell/Konto nötig? Wie kompliziert ist das?).
- **Eckdaten:**
  - Format wie Video 1: **16:9, 1920 × 1080, 30 fps**, YouTube-tauglich, Einbettung auf Website/Doku (`www/` bzw. GitHub-README).
  - Sprache: **Englisch** (UI, Voiceover, eingebrannte Untertitel). Deutsche bzw. weitere Sprachversionen später wie gehabt über ElevenLabs-Sprachwechsel ableitbar.
  - **Ziel-Länge: ca. 80–90 Sekunden.** Einrichtung braucht etwas mehr Erklärruhe als der 59-Sekunden-Use-Case, soll aber straff bleiben. (Alternativ auf Wunsch: Hauptvideo ~85 s plus ein 25–30-s-„Quickstart-Short“ im Hochformat später.)
  - Wiedererkennbarer Serienlook: gleiche ElevenLabs-Basisstimme (aus `promo/.env`), gleiche Cursor- und Klick-Ripple-Optik, gleiche Musikstimmung mit Ducking, gleiche helle Marken-Endkarte wie Video 1.

## 2. Kernaussage & Dramaturgie

**Kernaussage:** *Fact Spreader bringt kein eigenes Konto und kein Abo mit. Du verbindest es einmal in unter einer Minute mit deinem eigenen KI-Zugang – per fertiger Vorlage – und behältst dabei die Kontrolle über deine Daten.*

**Drei Vertrauens-Anker, die das Video von generischen KI-Erweiterungen unterscheidet und die wir explizit einbauen:**
1. **Kein Anbieter-Konto nötig:** Es läuft mit dem eigenen API-Key oder einem lokalen Modell (BYO – „Bring Your Own Endpoint“).
2. **Datenschutz ehrlich & konkret:** Die Extension selbst behauptet im UI: Keys liegen lokal im Browser, Requests gehen nur an den gewählten Endpunkt, keine Telemetrie, kein Logging. (Wichtig: wahrheitsgemäß **„stored locally in your browser“** sagen, **nicht** „encrypted“ behaupten – der UI-Hinweis sagt selbst *unencrypted in local browser storage*.)
3. **Lokal & privat möglich:** Für Nutzer ohne Cloud-Key gibt es fertige Vorlagen für lokale Engines (Ollama, LM Studio, llama.cpp usw.) inklusive eingeblendeter CORS-Hilfe direkt im Formular.

**Dramaturgischer Bogen in 4 Teilen:**
- **Teil A – Installation & Versprechen (0–16 s):** Installieren → automatisch öffnet sich der Willkommenstab. Erwartung setzen: „One endpoint, about a minute, zero Fact Spreader accounts.“
- **Teil B – Kern-Einrichtung Schritt für Schritt (16–55 s):** Ein klarer, vollständiger Hauptpfad ohne Sprünge: Vorlage wählen → Key eintragen → Modelle laden → Modell wählen → Testen → Speichern. Das ist das Rückgrat des Videos, das jeder nachklicken kann.
- **Teil C – Alternativen & sinnvolle Einstellungen im Schnelldurchlauf (55–75 s):** Lokaler Weg (Ollama/LM Studio + CORS-Hilfe), Sprache, Rollen/Antwortlänge – als kurze, beschriftete Einblicke, damit niemand verloren geht, aber niemand bei Nebendetails einschläft.
- **Teil D – Von der Einrichtung zur Wirkung (75–88 s):** 5-Sekunden-Brücke zum Praxiseinsatz (Auswahl → Check → Ergebnis im Popup, nahtloser Anschluss an Video 1) → CTA-Endkarte.

## 3. Leitentscheidung: Hauptpfad Cloud statt Mischmasch

Für das Nachklicken ist **ein einziger, vollständig durchgespielter Pfad** deutlich besser als ständiges Hin und Her zwischen Cloud und Lokal.

- **Empfohlener Hauptpfad:** Die fertige Vorlage **`ChatGPT`** aus dem Feld *Choose a template*.
  - Warum: Sofort verständliche URL (`https://api.openai.com/v1/chat/completions`), klare Bezeichnung im Dropdown, vertraute Modellnamen. Zuschauer verstehen sofort das Prinzip „Vorlage füllt die Technik aus, ich trage nur meinen Key ein“.
  - Im selben Dropdown-Blick sind auch `OpenRouter`, `Anthropic`, `Mistral`, `DeepSeek`, `Gemini` usw. sichtbar – Voiceover nennt in einem Halbsatz *„or another provider like OpenRouter or Anthropic“*, ohne dort hin zu klicken.
- **Alternative falls gewünscht:** Statt `ChatGPT` auch `OpenRouter` als Hauptpfad möglich (praktisch für Nutzer, die ohne OpenAI-Konto verschiedene Modelle testen wollen). Die Dramaturgie bleibt identisch; im Skript ist nur Template-Key und Modellliste zu tauschen.
- **Lokaler Weg** wird **nicht parallel mitkonfiguriert**, sondern als kurzer 4-Sekunden-Einwurf in Teil C gezeigt (Vorlagengruppe *Local inference engines* + aufgeklappter Hilfekasten *Local server access (Origin / CORS)* mit Ollama-Startbefehl). Das ist der größte Stolperstein lokaler Installationen und genau dort im UI bereits gelöst.

## 4. Szenenübersicht (Richtzeiten)

Finale Längen entstehen wie bei Video 1 programmatisch aus den gemessenen ElevenLabs-Audiolängen je Voiceover-Block. Richtzeiten für ~85–90 s:

| Szene | Richtzeit | Inhalt | Echte UI / Ort |
| --- | --- | --- | --- |
| S1 Hook & Installation | 0–7 s | Store-Karten Chrome/Firefox („Install Fact Spreader“) → Schnitt: automatisch geöffneter Willkommenstab | `options.html#intro`, `data-testid="intro"` |
| S2 Willkommen & Prinzip | 7–17 s | *„Let's get started“* klicken, Prinzip BYO + Datenschutz-Versprechen | `data-testid="intro-start"`, Header-Tagline |
| S3 Neuer Endpoint & Vorlage | 17–29 s | Navigation zu *Endpoints*, *New endpoint*, Vorlagen-Dropdown (Gruppen Cloud/Local sichtbar), *ChatGPT* wählen → Auto-Ausfüllung | `endpoint-add`, `endpoint-template`, `endpoint-url` |
| S4 API-Key | 29–36 s | Demo-Key eingeben (maskiert), lokaler Speicher-Hinweis im Bild | `endpoint-api-key` (`type="password"`), `endpoint.keyHint` |
| S5 Modelle laden & wählen | 36–47 s | *Load models* → Ladeindikator → Modell-Liste → schnelles Modell wählen | `endpoint-load-models`, `model-picker` (`<select>`) |
| S6 Test & Speichern | 47–59 s | *Test endpoint* → „Testing…“ → Erfolgszeit mit Modellname → *Save* → Endpoint-Karte mit Badge **„Selected“** | `endpoint-test`, `endpoint-save`, `endpoint-card` |
| S7 Lokale Modelle & Extras (Montage) | 59–77 s | 3 beschriftete Kurzeinblicke: (a) Lokal-Vorlagen + CORS-Hilfe, (b) UI-Sprache (5 Sprachen), (c) Rollen & Antwortlänge + ein Satz zu weiteren Optionen | `local-access-hint`, `ui-language-select`, `Roles and prompt`, `Answer` |
| S8 Brücke zum ersten Check | 77–84 s | Kurzes echtes Zusammenspiel: Auswahl auf Seite → Prüfung im Popup (Mini-Recap aus Video 1) | Feed + Popup (wie Video 1) |
| S9 Endkarte & CTA | 84–92 s | Logo, Claim, 3 Links (neue GitHub-Adresse), Hinweis auf Video 1 / Links in der Beschreibung | Endkarte im Seriendesign |

## 5. Detailkonzept je Szene

### Szene 1 – Hook & Installation (0–7 s)
- **Bild:**
  - Kein langes Intro-Banner. Direkte Store-Karten im serientauglichen Stil (wie Endkarte Video 1): Chrome Web Store und Firefox Add-ons mit **„Install Fact Spreader“**-Hinweis. Dezenter Badge-Text: „Free · Chrome & Firefox“.
  - Bei ~2,5 s: weicher Übergang auf einen frischen Browser-Tab mit **`chrome-extension://…/options.html#intro`** – die Extension öffnet diesen Tab nach der Installation tatsächlich automatisch. Sichtbar die große Willkommenskarte **`Welcome to Fact Spreader`** mit dem Text *„Check statements, images and videos on any page with your own AI endpoint. All settings stay in your browser.“*
- **Voiceover-Inhalt (EN-Richtung):**
  > „Setting up Fact Spreader takes about a minute – and you don't need a Fact Spreader account. Install it from the Chrome Web Store or Firefox Add-ons, and this welcome tab opens automatically.“
- **Hinweis:** Kein echtes Ausfüllen von Store-Webseiten nötig (vermeidet Cookie-Dialoge, Fremd-Layout und Tracking-Consent). Native „Add to Chrome“-Bestätigung wird nicht gezeigt oder nur als 1-s-Grafik-Card angedeutet; die Store-Karten sind schneller und klarer.

### Szene 2 – Willkommen & das Prinzip (7–17 s)
- **Bild:**
  - Cursor fährt auf den primären Button **„Let's get started“** (`data-testid="intro-start"`) und klickt. Willkommensblock schließt sich, Ansicht fokussiert den Einstellungsbereich.
  - Im Kopfbereich steht Titel (`app.title` = Fact Spreader) mit Tagline *„AI-assisted fact-checking for selected statements, images and videos.“*
  - Dezenter Callout-Streifen (Stage-Overlay, rechts oder unten neben dem Inhalt): **„Bring your own endpoint · Keys stay in your browser“**.
- **Voiceover-Inhalt:**
  > „Fact Spreader connects to an AI endpoint you choose – from cloud providers to models running locally on your machine. Your API key stays stored in your browser, and requests go only to that endpoint. No telemetry, no middleman.“

### Szene 3 – Neuer Endpoint & Vorlage wählen (17–29 s)
- **Bild:**
  - Cursor nutzt die vorhandene Abschnitts-Navigation im Header (**Endpoints**-Nav-Button in `OptionsHeader.svelte`) → Seite scrollt weich zum Abschnitt `Endpoints`.
  - Klick auf **`New endpoint`** (`data-testid="endpoint-add"`) → `EndpointForm` (`data-testid="endpoint-form"`) öffnet sich.
  - Klick auf **`Choose a template`** (`data-testid="endpoint-template"`). Da es ein natives `<select>` ist (geöffnete Liste nicht im DOM-Screenshot), wird beim Öffnen ein **pixelnahes HTML-Dropdown-Overlay** für ca. 2 s eingeblendet, das die beiden echten Gruppen gut lesbar zeigt:
    - *Cloud providers*: OpenRouter, Mistral, Kimi, DeepSeek, Gemini, **ChatGPT**, Anthropic …
    - *Local inference engines*: Ollama (Local), LM Studio (Local), llama.cpp …
  - Cursor wählt **`ChatGPT`**. Nach dem Schließen des Overlays steht im Feld der echte Wert `ChatGPT` – und die zuvor leeren Felder sind **automatisch vorausgefüllt**:
    - Name: `ChatGPT`
    - URL: `https://api.openai.com/v1/chat/completions`
    - API type: OpenAI-kompatibel (`openai`)
    - Model: `gpt-5` (Template-Vorauswahl)
  - Kurzer Highlight-Ring auf den sich selbst füllenden Feldern (erfolgt in den ersten 1,5 s nach Auswahl, bevor `Load models` aufgerufen wird).
- **Voiceover-Inhalt:**
  > „Click New endpoint and pick a template. ChatGPT, OpenRouter, Anthropic, Gemini, Mistral – or a local engine like Ollama. The URL, API type, and default model are filled in for you.“

### Szene 4 – API-Key eintragen (29–36 s)
- **Bild:**
  - Cursor in das Feld **`API key`** (`data-testid="endpoint-api-key"`, `type="password"` → zeigt automatisch Sicherheitspunkte `••••••••` statt Klartext!).
  - Getippt wird ausschließlich ein offensichtlicher Demo-Platzhalter (z. B. `sk-demo-1234567890`) – er erscheint ohnehin nur als Punkte. Kein echter Key kommt je auf diese Maschine in die Konfiguration.
  - Unter dem Feld wird der echte Hinweistext gut sichtbar gehalten: *„The key is stored unencrypted in the browser.“* (Kurzer ruhiger Fokus, damit die ehrliche Aussage gelesen werden kann.)
- **Voiceover-Inhalt:**
  > „Then paste your API key. It's stored locally in your browser and only sent to the provider you configure.“

### Szene 5 – Modelle laden & wählen (36–47 s)
- **Bild:**
  - Klick auf **`Load models`** (`data-testid="endpoint-load-models"`) → kurz sichtbarer Ladehinweis (`endpoint-models-loading`), danach erscheint die Modellauswahl **`model-picker`** (`ModelPicker.svelte`, `<select>`) mit einer Liste realistischer Modelle.
  - Kurzes HTML-Dropdown-Overlay (~1,2 s) mit plausibler Liste (z. B. `gpt-5`, `gpt-5-mini`, `gpt-4.1-mini`, `gpt-4o-mini`) → Cursor wählt ein schnelles, preisgünstiges Modell (z. B. `gpt-4o-mini` bzw. `gpt-5-mini`, im Skript festgelegt).
  - Geschlossenes Select-Feld zeigt danach den gewählten Modellnamen. Kurzer Callout am Rand: *„Pick a fast model for everyday checks“*.
- **Voiceover-Inhalt:**
  > „Click Load models to fetch the models available to your key, then pick a fast one for everyday fact checks.“
- **Optional im Bild sichtbar, nicht vertieft:** Die Checkboxen *Can process images* (voraktiviert laut Template) und *Role placement* (`System message`) stehen unverändert im Bild – zeigen Tiefe ohne Erklärlast. Auf Audio/Video-Hinweise für Gemini-Video kein Wert gelegt.

### Szene 6 – Verbindungstest & Speichern (47–59 s)
- **Bild:**
  - Cursor klickt auf **„Test endpoint“** (`data-testid="endpoint-test"`) → sichtbarer Zwischenstatus **„Testing…“** → nach ca. 1,5–2 s echte Erfolgsmeldung im Extension-UI: **`Answered in {ms} ms ({model})`** (aus `endpoint.testOk`).
  - Kurzer Hold auf der Erfolgszeile (grüner/normaler Text im Formular, Highlight-Ring optional).
  - Dann Klick auf primären Button **„Save“** (`data-testid="endpoint-save"`).
  - Formular schließt sich; darunter erscheint die gespeicherte Endpoint-Karte (`data-testid="endpoint-card"`) mit Titel `ChatGPT` und direkt sichtbarem Badge **„Selected“** (`endpoint.selected`). (Verifiziert: `saveEndpoint` setzt beim ersten Endpoint `selectedId` automatisch → kein separater „Select“-Klick nötig.)
  - Kurzer Hold (~2 s) mit Callout: **„Saved and active“**.
- **Voiceover-Inhalt:**
  > „Hit Test endpoint to make sure everything works. Once you see the response, click Save. Your first endpoint becomes active right away.“

### Szene 7 – Lokale Modelle & sinnvolle Einstellungen (59–77 s, 3 Kurzbeiträge)
Drei kurze, klar beschriftete Einblicke (jeweils mit einem Titel-Tag oben links im Bild, damit es wie eine Übersicht wirkt und nicht wie ein Durcheinander-Scrollen):

1. **Tag: „Prefer local models?“ (~5–6 s)**
   - Kurzer Einwurf zurück in eine Vorlagen-Auswahl (oder geöffnetes Template-Dropdown-Overlay mit Fokus auf der Gruppe *Local inference engines*: Ollama, LM Studio, llama.cpp …) und danach auf den aufgeklappten Kasten **`Local server access (Origin / CORS)`** (`data-testid="local-access-hint"`), der konkrete Startbefehle zeigt.
   - Voiceover-Inhalt: „For private, local inference, pick Ollama or LM Studio as your template. The form shows the exact launch flags you need for local access.“
2. **Tag: „Five interface languages“ (~3–4 s)**
   - Abschnitt **Language**: `ui-language-select` wechselt einmal kurz sichtbar (z. B. Deutsch → Englisch zurück, damit man sieht, dass die komplette Oberfläche auf Deutsch umschaltet, und Video danach wieder konsistent Englisch ist).
   - Voiceover-Inhalt: „The interface comes in five languages, and follows your browser by default.“
3. **Tag: „Make it yours“ (~7–8 s)**
   - Schnelle, ruhige Panorama-Bewegung über **Roles and prompt** (eingebaute Rollen / *New role*) und **Answer** (*Approximate answer length*, *Default role*) – kein Öffnen der Master-Template-Textareas nötig.
   - Voiceover-Inhalt: „You can also choose a default role – scientist for strict checks, or a custom style – and set how long answers should be. Sampling and RAG are right here if you ever need them.“

### Szene 8 – Brücke zum ersten Check (77–84 s)
- **Bild:** Kurzer Zusammenschnitt im Stil von Video 1 (gleiche Pseudoplattform „Pulse“ und Grönland-Post): Bereich markieren → Popup zeigt „Selected on page“ → Klick **Check** → erste Zeilen des Ergebnisses streamen. Keine neue lange Erklärung, nur Bestätigung *„Und jetzt funktioniert es genau wie in Video 1.“*
- **Voiceover-Inhalt:**
  > „From now on, every questionable claim on any page is one right-click away from a fact check.“

### Szene 9 – Endkarte & CTA (84–92 s)
- **Bild:** Identisches Serienlayout wie Endkarte von Video 1 (Logo, **Fact Spreader**, **„Check the claim. Spread the facts.“**), drei Link-Karten:
  - **Chrome Web Store** – `chromewebstore.google.com`
  - **Firefox Add-ons** – `addons.mozilla.org`
  - **GitHub** – `github.com/caboe/fact-spreader-browser-plugin` (neue Adresse!)
- Zusätzlich ein dezenter Zusatz-Hinweis (kleine Zeile unter oder über den Karten): **„Watch next: Video 1 – See it in action“** (auf YouTube zusätzlich als echtes End-Screen-Element auf Video 1 verknüpfen!).
- Unten: **„All links in the description“**.
- **Voiceover-Inhalt:**
  > „Install Fact Spreader for Chrome or Firefox – all links are in the description. And watch video one to see your first fact check.“

## 6. Was bewusst NICHT im Detail gezeigt wird

Damit das Video bei ~85–90 s bleibt und ein echter Einsteiger es nachvollziehen kann:

| Thema | Entscheidung im Video | Grund |
| --- | --- | --- |
| RAG / Knowledge-Graph-Endpunkte | Nur ein Nebensatz am Ende („Sampling and RAG are right here…“) | Für Erststart völlig optional; erfordert eigenen RAG-Server – im Setup-Video verwirrend. |
| Master-Template & Platzhalter (`{roleStyle}`, `{wordCount}`) | Nicht zeigen | Fortgeschrittenen-Feature; lange Textarea-Diskussion bremst jede Einrichtung aus. |
| Sampling-Penalties (`top_p`, `frequency_penalty`, `presence_penalty`) | Nicht im Detail zeigen (nur Bereich „Answer“ im Vorbeiflug) | Für Laien Setup ohne Effekt für den ersten Check. |
| Firefox- vs. Chrome-Menüunterschiede | Keine getrennten Browser-Pfade | Einstellungsseite und Template-Formular sind identisch; Store-Name beider im Hook genannt. |
| Manuelle Modelleingabe / `modelsUrl` | Nicht zeigen (Standard `Load models` reicht) | Nur nötig, wenn ein Provider keine Modellliste liefert → eher Sache für Doku/README. |
| Toolbar-Pinning (Puzzle-Icon anheften) | Optional 1-Satz-Callout oder weglassen | Pinning ist natives Browser-Chrome, nicht DOM; für Bereichsauswahl über Rechtsklick nicht zwingend nötig. |

## 7. Technische Produktionsnotizen (Aufbau auf der Video-1-Pipeline)

1. **`options.html` direkt drehen:** Der gesamte Einrichtungsablauf ist eine normale Seite im DOM → Screenshots lassen sich direkt aus dem echten Einstellungs-Tab (`1920×1080`, hochauflösend per CDP) ziehen. Dieselbe Stage-HTML-Maschinerie aus Video 1 übernimmt Kamera-Zooms/Pans, Custom-Cursor mit Klick-Ripples, Callout-Titel-Tags, Untertitel und Endkarte. Für die Szenen ohne schwebendes Overlay reicht ein deutlich schlankeres Compositing als in Video 1 (nur ein Bild-Layer statt Feed + Popup).
2. **Keine echten API-Keys & echte Provider-URLs im Bild:**
   - Damit im URL-Feld die **echte offizielle Provider-URL** (`https://api.openai.com/v1/chat/completions`) steht UND alle Aufrufe trotzdem lokal beantwortet werden, wird im Extension-Service-Worker `globalThis.fetch` per `worker.evaluate` durch einen kontrollierten Handler ersetzt (abgefangen nach Hostname):
     - `/models` → liefert realistische Modell-ID-Liste (für `Load models`).
     - Chat-Completion für `Test endpoint` → sendet eine SSE-Stream-Antwort (`delta.content`) mit „Hello“; der eingebaute Test liest per `readStream` genau dieses Format und misst echte Millisekunden-Latenz (typisch 80–250 ms im lokalen Test).
     - Falls S8 live gestreamt wird (statt Vorgefertigten-Mini-Recap): SSE-Antwort mit unserem festen Grönland-Ergebnis.
   - Vorteil gegenüber DNS-Umleitung: keine TLS-/Zertifikatsprobleme (`https://`-Original-URLs bleiben unangetastet), keine externen Requests, komplett offline reproduzierbar.
3. **Native Browser-Dialoge vermeiden (wichtig für ungestörte Aufnahme):**
   - `EndpointForm` öffnet native blockierende `confirm()`-Dialoge bei (a) unsicheren remote `http://`-URLs (`endpoint.insecureHttpConfirm`) und (b) leerem API-Key beim Speichern (`endpoint.saveAnyway`). Durch Nutzung der `https://`-Vorlagen-URL und durch Eintragen des Demo-Keys treten beide nie auf.
   - Native `<select>`-Aufklapplisten (`endpoint-template`, `model-picker`) sind nicht Teil des DOM-Screenshots → an genau zwei Stellen mit den oben geplanten HTML-Dropdown-Overlays zeigen, der echte Wert im geschlossenen Feld wird anschließend per echter Auswahl/Synthese von `change` gesetzt und die echte `OptionsApp` speichert ihn normal.
4. **Sprachwechsel in Szene 7 (`ui-language-select`):** Die Extension speichert die Sprache über `saveSettings('ui', …)` und aktualisiert sowohl Oberfläche als auch Kontextmenü-Labels. Nach dem kurzen Deutschen-Schnappschuss sofort zurück auf `'en'` stellen und auf stabile englische Darstellung warten, bevor weitergedreht wird. (Alternativ Sprachwechsel nur im Dropdown-Overlay als sichtbare Liste von 5 Sprachen zeigen und Select-Feld auf `Auto` lassen – das vermeidet komplett Flackern durch komplette UI-Umstellung in einem Zwischenframe.)
5. **S8-Brücke effizient produzieren:** S8 kann komplett auf Material der Video-1-Pipeline aufsetzen (identische Funktionsweise, frisches Profil ohne Konfiguration oder Konfiguration aus S6 per Extension-Storage übernommen). Einfachste Variante ohne eigenes Dreh-Risiko: 5-Sekunden-Ausschnitt mit frisch gespeichertem ChatGPT-Endpunkt im selben Browserprofil aufnehmen, wobei der `fetch`-Mock direkt auf den Grönland-Ergebnistext antwortet – dann ist sichtbar, dass der im Video eingerichtete Endpunkt sofort echte Arbeit leistet (keine harte Kopie nötig). Das ist erzählerisch stark: *derselbe gerade eingerichtete Zugang funktioniert sofort*.
6. **Endkarte & Links (Serien-Standard mit neuester GitHub-Adresse):**
   - Chrome Web Store: `https://chromewebstore.google.com/detail/fact-spreader/jikiecjhdofccpaejidggiiiejogemni`
   - Firefox Add-ons: `https://addons.mozilla.org/firefox/addon/fact-spreader/` (sprachneutrales Präfix wie in Video 1 verwendet)
   - GitHub: `https://github.com/caboe/fact-spreader-browser-plugin`
   - Alle drei vollständigen URLs gehören in die YouTube-Beschreibung (`youtube-metadata` analog zu Video 1); in der YouTube-Beschreibung und ggf. als gepinnten Kommentar auch **Verweis auf Video 1**.

## 8. Vorschlag für YouTube-Metadaten (Entwurf)

- **Titel:** Fact Spreader Setup – Connect Your AI Endpoint in Under a Minute (Chrome & Firefox)
- **Beschreibung (Grundgerüst):**
  - Kurztext: Bring your own AI endpoint (OpenAI/ChatGPT, OpenRouter, Anthropic, Gemini, Mistral, Ollama, LM Studio and more). Install Fact Spreader and connect your API key or local model in about a minute – all settings stay in your browser.
  - Abschnitt *Links*: die drei oben genannten vollständigen URLs.
  - Abschnitt *Next video*: Link zum Video „Your first fact check“ (Video 1).
  - Abschnitt *In this video* mit Kapitel-Timestamps (0:00 Install, 0:07 Welcome & privacy, 0:17 Choose a template, 0:29 API key, 0:36 Load models, 0:47 Test & save, 0:59 Local models & settings, 1:17 Your first check) – werden nach der fertigen Zeitmessung automatisch aus `timeline.json` befüllt.

## 9. Offene Punkte zur Entscheidung durch dich

1. **Haupt-Vorlage:** `ChatGPT` (wie oben vorgeschlagen, maximal einsteigerfreundlich) oder lieber `OpenRouter` (ein Key für viele Modelle, beliebt bei Power-Usern)?
2. **Vorzeige-Modell nach `Load models`:** Vorschlag `gpt-4o-mini` bzw. `gpt-5-mini` als „schnelles Alltagsmodell“ – ist ein konkretes Modell dir lieber (oder neutral ohne Modellnamen im Voiceover)?
3. **Deutscher Sprachwechsel in Szene 7:** Lieber echter kurzer UI-Wechsel auf Deutsch und sofort zurück (visuell eindrücklich) oder nur 5 Sprachen im Dropdown-Overlay zeigen ohne UI-Umstellung (ruhiger)?
4. **Länge & Format:** Hauptvideo ~85–90 s in 16:9 reicht, oder zusätzlich gleich eine Hochformat-Kurzfassung (9:16, ~30 s, nur Cloud-Pfad) mitplanen? (Kann mit derselben Engine später einfach nachgerendert werden, ist aber im Stage-Layout separat zu gestalten.)


---

## Anhang: Tatsächlich umgesetzte Produktions-Entscheidungen (Video 2 EN, fertig gerendert)

- **Hauptvorlage:** `ChatGPT`, gewähltes Modell `gpt-4o-mini`.
- **Abweichung vom ursprünglichen S5-Text wegen echtem v6-Verhalten:** Die Extension lädt Modelle beim Wählen einer Vorlage automatisch (`loadModels(false, true)`). Der Voiceover sagt deshalb korrekt *„Models load automatically from your provider. Pick a fast model for everyday checks.“* statt manuelles *Load models* vorzutäuschen (der Button bleibt im Bild als manuelle Option sichtbar).
- **Sprach-Szene (S8):** Dropdown-Overlay zeigt alle 5 Sprachen + *Automatic (browser language)* ohne komplette UI-Umstellung (ruhiger, kein Sprach-Flackern). In S9 wird Default-Rolle real auf `scientist` und Antwortlänge auf `80 words` gesetzt und gespeichert – in S10 übernimmt das Popup genau diese Werte.
- **Gesamtlänge:** 94,90 s (2.847 Frames bei 30 fps). Sprachgeschwindigkeit `0.9` über ElevenLabs `voice_settings.speed`.
- **Links:** Überall die neue GitHub-Adresse `github.com/caboe/fact-spreader-browser-plugin`, Chrome- und Firefox-Store-Links wie in Video 1.
