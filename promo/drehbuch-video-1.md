# Drehbuch Video 1 – Fact Spreader: „Check the claim, spread the facts“

Stand: 29. Dezember 2026 · Entwurf zur Freigabe (noch keine Implementierung)

## 1. Eckdaten

- **Format:** Querformat 16:9, 1920 × 1080 px, 30 fps (60 fps optional bei Nachbearbeitung), MP4 (H.264 + AAC) für YouTube und Store-/Website-Einbettung.
- **Ziel-Länge:** produziert ca. **58,7 Sekunden** (1.761 Frames bei 30 fps). Ursprüngliche Schätzung 65–75 s; durch die gemessenen ElevenLabs-Sprachlängen (~49 s Sprechzeit gesamt) und die Schnittregel `Szenendauer = max(Voiceover-Dauer + Nachlauf, Mindest-Aktionsdauer)` landet der finale Cut bei 58,7 s.
- **Sprache:** Englisch (Voiceover, Plattform, Extension-UI `en`, Untertitel EN).
- **Stimme:** ElevenLabs über API aus `promo/.env` (`ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` – Free-Plan-Basisstimme wie „George“, `ELEVENLABS_MODEL_ID`). Jeder Voiceover-Block wird **separat** generiert (`promo/build/vo/01.mp3` … `08.mp3`).
- **Narrative:** Das Netz ist voller fragwürdiger Behauptungen → direkt im Feed prüfen → Antwort kopieren und öffentlich darauf antworten. Ziel ist nicht nur private Gewissheit, sondern sichtbar Fakten entgegenzusetzen.
- **Bewusster Verzicht in Video 1:** Keine Einrichtung/Konfiguration (kommt in Video 2), kein API-Key im Bild, kein Eingehen auf *Select context* / Kontextfeld, keine Rollen-Konfiguration erklärt. Standardrolle und Antwortlänge sind bereits sinnvoll voreingestellt.
- **Story-Umgebung:** Fiktive Plattform („Demo Feed“ aus dem separaten Projekt) mit dem Grönland-Post (`data-testid="target-post"`, Claim in `data-testid="target-claim"`).

## 2. Feststehende Texte auf dem Bildschirm

### Claim im Zielpost (Englisch)
> Greenland is called Greenland because it used to be completely green. So much for man-made climate change.

### Antworttext der Extension (Plaintext, ohne Markdown-Sternchen, ~51 Wörter)
> Verdict: Misleading.
>
> Erik the Red named it "Greenland" around 985 AD, according to the sagas partly to attract settlers. Most of the island has been covered by ice for hundreds of thousands of years, so it was never completely green. Today's rapid warming is driven by human CO2, not natural cycles.

Begründung dieses Textes:
- Die Extension rendert das Ergebnis als reinen Fließtext (`<article data-testid="popup-result">`), also **keine `**`-Markdown-Zeichen** verwenden.
- Er ist kurz genug, um im Popup ohne Scrollen lesbar zu sein, und kurz genug, um anschließend als Social-Media-Antwort glaubwürdig zu wirken.
- Er passt zur Standard-Antwortlänge von ca. 50 Wörtern und ist sachlich korrekt: Name von Erik dem Roten (~985 n. Chr., Sagas: teils Lockruf für Siedler), kein komplett eisfreies Grönland (Kontinentaleis über lange Zeiträume belegt durch Eisbohrkerne), heutige Erwärmung anthropogen. Er behauptet keine Live-Websuche oder erfundene URLs.
- Im Popup wird in der Ergebnis-Meta-Zeile `Endpoint-Titel · Modell · Rollenname` angezeigt. Für die Aufnahme sauber konfigurieren (z. B. Endpoint-Titel `OpenAI`, Modellname z. B. `gpt-4o-mini` – der Endpunkt selbst zeigt für den Dreh auf den lokalen Replay-Server). Rolle im Default (`Critical scientist`).

## 3. Detaildrehbuch

### Szene 1 – Hook: Der fragwürdige Feed (indikativ 0:00–0:07)

- **Bild / Ablauf:**
  - Feed steht bei `scrollY = 0` (Post 1 und 2 sichtbar). Untertitel/Kamerafahrt beginnt sofort, keine schwarze Einblendung davor.
  - Ruhiges, gleichmäßiges Scrollen nach unten über die dokumentierten Feed-Positionen hinweg, bis der Grönland-Post (`target-post`) groß in der Bildschirmmitte steht (Scroll-Offset aus README der Plattform).
  - Dezenter Text-Callout im oberen Drittel (nicht über dem Grönland-Post): **„Sound familiar?“** (erscheint ab Sekunde 1, fade-out beim Scroll-Stopp).
- **Kamera / Sound:** Leichter Ken-Burns-Zoom von 1.00 auf 1.05 über die Szene. Musik startet sofort freundlich-beschwingt, aber leise.
- **Voiceover `01-hook.mp3`:**
  > Another wild claim in your feed. Scroll past, or check it right there? Meet Fact Spreader.
- **Untertitel:** exakt dieser Text, auf 2–3 SRT-Blöcke aufgeteilt.

### Szene 2 – Rechtsklick und „Select content“ (indikativ 0:07–0:13)

- **Bild / Ablauf:**
  - Einblenden des Mauszeigers (immer als eigens gerenderter, weicher Custom-Cursor mit Verzögerung/Glättung, da Playwright-Aufnahmen keinen OS-Cursor liefern).
  - Cursor fährt in geschmeidiger Kurve auf die Mitte von `[data-testid="target-claim"]`.
  - Auslösen von `contextmenu` → **kontrolliertes Kontextmenü-Overlay** öffnet sich an der Cursorposition (Nachbau des Chrome-Kontextmenüs im hellen Systemstil). Wie im echten Chrome erscheinen die Extension-Aktionen in einer **Unterebene**: Der Oberpunkt **`Fact Spreader Browser Plugin`** trägt das Extension-Icon und rechts einen Pfeil (`›`).
  - Cursor fährt auf **`Fact Spreader Browser Plugin`** (bleibt hellblau markiert) → **Untermenü öffnet sich rechts** mit `🎯 Select content` und `📌 Select context`.
  - Cursor fährt ins Untermenü auf **`🎯 Select content`**, kurzer Klick, Hauptmenü und Untermenü schließen sich gemeinsam. (Auf Deutsch lauten die Einträge „Inhalt auswählen“ / „Kontext auswählen“; das Video zeigt die englische UI.)
- **Kamera / Sound:** Sanfter Zoom auf die Region des Zielposts (ca. Faktor 1.15), damit das Kontextmenü klar lesbar ist. Leises, dezentes Klick-Sound-Design (optional, sehr leise).
- **Voiceover `02-context-menu.mp3`:**
  > Right-click on the post and choose Select content.
- **Schnittregel:** Szene endet frühestens 0,6 s nach Ende des Voiceovers und nach Sichtbarwerden des Menü-Klicks.

### Szene 3 – Bereich auf der Seite markieren (indikativ 0:13–0:19)

- **Bild / Ablauf:**
  - Nach dem Menü-Klick läuft der **echte Region-Picker der Extension** (Content Script setzt `html.fs-content-region-picking`, Fadenkreuz-Cursor, gestrichelte Hover-Umrandung).
  - Maus bewegt sich sichtbar langsam (ca. 2,5–3 s für die gesamte Bewegung) vom Anfang von „Greenland“ zum Ende von „change.“ im Text von `target-claim`. Während der Bewegung erscheinen live die blauen Rahmen der Extension (`.fs-region-pick-hover` / `.fs-region-pick-common`).
  - Kurzes gedrückthalten / Ziehen (`mouse.down` am Textanfang, Bewegung zum Textende, `mouse.up`), sodass am Ende das gemeinsame Text-Elternelement mit `.fs-region-pick-chosen` (durchgezogener blauer Rahmen) markiert bleibt.
  - Haltepunkt von ca. 1,2 s auf der blau umrahmten Auswahl.
- **Kamera / Sound:** Zoom bleibt auf ca. 1.15, leichter Fokus auf die Auswahlbox.
- **Voiceover `03-region-pick.mp3`:**
  > Drag over the part you want to check. Fact Spreader captures the exact text.

### Szene 4 – Popup mit vorbefüllter Auswahl → „Check“ (indikativ 0:19–0:27)

- **Bild / Ablauf:**
  - Das echte Extension-Popup (`popup.html?tabId=<ID des Feed-Tabs>`) fährt als sauber gerahmte Karte oben rechts über dem Feed ein (Breite ca. 420–440 px, native Popup-UI in voller Schärfe separat mit `deviceScaleFactor: 2` aufgenommen oder in hoher Auflösung gerendert, weicher Schatten, Abrunden 12 px, Slide/Fade 300 ms).
  - Auf der Karte ist klar lesbar:
    - Karte **„Selected on page“** mit exakt unserem Claim-Text (`popup-page-text`), ohne Buttons oder Like-Zahlen.
    - Hinweiszeile „Only the selected text will be checked.“
    - Darunter kompakt sichtbar: Rollen-Auswahl (`Role`) und `Answer length` (~50 words). Kein Erklären im Text, nur im Bild als Bestätigung von „already set up“.
  - Mauszeiger gleitet auf den primären Button **`Check`** (`data-testid="popup-check-btn"`), kurze Hover-Pause, Klick. Button weicht dem Fortschrittsbalken / Status `Streaming…`.
- **Kamera / Sound:** Gesamtbild bleibt ruhig; der Feed mit der blau umrahmten Auswahl bleibt links neben dem Popup sichtbar (räumlicher Zusammenhang „Seite → Popup“).
- **Voiceover `04-popup-check.mp3`:**
  > The popup opens with your selection already loaded. Hit Check to run it on your configured model.

### Szene 5 – Ergebnis streamt und steht zur Lektüre bereit (indikativ 0:27–0:38)

- **Bild / Ablauf:**
  - Die Antwort streamt in natürlichem Tempo in das Popup (`popup-result`), bereitgestellt durch den deterministischen lokalen Replay-Endpoint (feste Textblöcke, ca. 55–70 ms pro Token-Chunk, Gesamtdauer des Streamens ca. 7 s). Klappt ein „Thinking details“-Bereich auf, bleibt er geschlossen (`open = false`).
  - Sobald das Streaming endet, wechselt das Status-Badge auf **`Finished`**.
  - Abschließend **2,5 s Lese-Pause** auf dem fertigen Text, mit einem dezenten Hervorheben der ersten Zeile `Verdict: Misleading.` (z. B. kurzes Aufleuchten eines weichen gelben Markierungsrahmens per Overlay oder leichter Zoom 1.1 auf die Ergebnisbox).
- **Kamera / Sound:** Musik läuft weiter leise im Hintergrund; keine hektischen Schnitte.
- **Voiceover `05-result.mp3`:**
  > In seconds, you get a clear verdict and the facts behind it: Viking marketing, an ice sheet hundreds of thousands of years old, and human-driven warming today.

### Szene 6 – Kopieren und in eine Antwort einfügen (indikativ 0:38–0:46)

- **Bild / Ablauf:**
  - Maus klickt im Popup auf **`Copy`** (`data-testid="result-copy-btn"`).
  - Sichtbares Feedback in der Extension: Der Button wechselt für 1,5 s auf **`✓`** (in v6 kein zusätzlicher Toast-Text beim erfolgreichen Kopieren).
  - Popup-Karte gleitet weich aus dem Bild (oder wird per kurzem Fade ausgeblendet). Der Post mit dem blauen Rahmen ist wieder unverdeckt im Bild.
  - Cursor fährt auf den Reply-Button des Grönland-Posts (`data-testid="reply-button"`), Klick → Antwort-Composer öffnet sich (`data-testid="reply-composer"`).
  - Einfügen über das echte Clipboard (Text kommt aus dem vorherigen `Copy` der Extension, nicht aus einer zweiten separaten Textdatei).
  - Haltepunkt ca. 1,5 s auf dem ausgefüllten Antwortfeld, damit man erkennt, dass exakt das Prüfergebnis eingefügt wurde.
- **Produktions-Anforderung an die Plattform:** Das Textfeld im Composer sollte beim Öffnen groß genug sein, um die ~380 Zeichen (ca. 6 Zeilen) ohne Scrollbalken vollständig zu zeigen.
- **Voiceover `06-copy-and-reply.mp3`:**
  > Copy the result and drop it straight into a reply.

### Szene 7 – Antwort steht im Feed (indikativ 0:46–0:51)

- **Bild / Ablauf:**
  - Cursor klickt auf **`Reply` / Absenden** (`data-testid="reply-submit"`).
  - Composer schließt sich, der Antwort-Post erscheint unter dem Original-Post (`data-testid="posted-reply"`).
  - Kamera rahmt **Original-Behauptung oben und sachliche Antwort unten** gemeinsam ein (Zoom auf ca. 1.05 zurück oder leichtes Herauszoomen von 1.15 auf 1.05), damit die visuelle Pointe „Falschaussage ↔ Fakten“ sofort ins Auge fällt. Kurzer ruhiger Nachhall (2 s).
  - Keine erfundenen Like-Zahlen oder „Verified by Fact Spreader“-Badges nötig – der Text selbst trägt die Szene.
- **Voiceover `07-payoff.mp3`:**
  > Now anyone reading the claim sees the facts.

### Szene 8 – Endkarte mit Links (indikativ 0:51–1:00+)

- **Bild / Ablauf:**
  - Sanfter Übergang (Crossfade 300 ms) auf eine helle, markenkonforme Endkarte (Hintergrundton passend zum Extension-UI, Logo links oder zentral oben, großer Schriftzug **Fact Spreader**).
  - Claim direkt darunter: **„Check the claim. Spread the facts.“**
  - Drei sauber ausgerichtete Link-Karten (mit Icon, Plattform-Name und kurzer lesbarer Domain):

    | Icon / Label | Kleiner Text auf der Karte | Ziel-URL (für Buttons/QR/Description) |
    | --- | --- | --- |
    | Chrome Web Store | `chromewebstore.google.com` | `https://chromewebstore.google.com/detail/fact-spreader/jikiecjhdofccpaejidggiiiejogemni` |
    | Firefox Add-ons | `addons.mozilla.org` | `https://addons.mozilla.org/firefox/addon/fact-spreader/` (siehe Hinweis unten) |
    | GitHub | `github.com/caboe/fact-spreader-browser-plugin` | `https://github.com/caboe/fact-spreader-browser-plugin` |

  - Unten dezent: **„All links in the YouTube description“**
  - Musik schwingt in den letzten 2 Sekunden aus, letzte 0,5 s halten auf dem Standbild.
- **Hinweise zur URL-Entscheidung:**
  - Du hattest für Firefox `https://addons.mozilla.org/de/firefox/addon/fact-spreader/` genannt. Für ein internationales, englischsprachiges Video ist `https://addons.mozilla.org/firefox/addon/fact-spreader/` (ohne `/de/`) sinnvoller, da Mozilla den Pfad ohne Sprachpräfix automatisch in die Sprache des Betrachters umleitet. Wenn du lieber exakt den `/de/`-Link willst, einfach austauschen – auf der Endkarte steht ohnehin nur die Domain.
  - Die Chrome-URL ist 105 Zeichen lang und würde auf einer Karte winzig und abgeschnitten wirken. Auf der Endkarte steht deshalb Domain + Store-Name; die vollständigen URLs stehen klickbar in der YouTube-Beschreibung (und optional als QR-Code neben den Karten, falls gewünscht).
- **Voiceover `08-cta.mp3`:**
  > Fact Spreader. Check the claim, spread the facts. Available for Chrome and Firefox – links in the description.

## 4. Voiceover-Komplettskript (zum Review ohne Szenen-Anweisungen)

1. Another wild claim in your feed. Scroll past, or check it right there? Meet Fact Spreader.
2. Right-click on the post and choose Select content.
3. Drag over the part you want to check. Fact Spreader captures the exact text.
4. The popup opens with your selection already loaded. Hit Check to run it on your configured model.
5. In seconds, you get a clear verdict and the facts behind it: Viking marketing, an ice sheet hundreds of thousands of years old, and human-driven warming today.
6. Copy the result and drop it straight into a reply.
7. Now anyone reading the claim sees the facts.
8. Fact Spreader. Check the claim, spread the facts. Available for Chrome and Firefox – links in the description.

Gesamtumfang: ca. 118 gesprochene Wörter. Bei einem ruhigen Erzähltempo (~140–150 WPM) entspricht das ca. 48–52 s reiner Sprache; mit den geplanten Aktions- und Lese-Pausen landen wir bei **ca. 65–72 s Gesamtdauer**.

## 5. Musik, Sound, Untertitel und Grafik-Stil

- **Musik:** Ein dezenter, moderner Instrumental-Track (ambient/marimba/leichtes Piano, keine Gesangslaute, keine dominanten Beats). Lokal als Datei in `promo/assets/` ablegen, Lizenz für YouTube (auch monetarisiert) sicherstellen – z. B. Kevin MacLeod / incompetech (CC BY 4.0, Urheber dann in die YouTube-Beschreibung) oder eine eigene lizenzfreie Datei.
- **Lautstärke / Ducking (per ffmpeg):**
  - Stimme normieren (ca. `-16 LUFS`, Peak unter `-1 dBTP`).
  - Musik ohne Stimme (erste 0,8 s und Outro): ca. `-22 LUFS`; unter der Stimme per Sidechain-Kompression oder automatisierter Lautstärke auf ca. `-30 LUFS` absenken (gut verständliche Stimme hat immer Vorrang).
  - Musik-Einblendung 0,8 s, Ausblendung am Ende 2 s.
- **Untertitel (eingebrannt):**
  - Zeitmarken pro Voiceover-Block aus ElevenLabs (`/with-timestamps`-Endpunkt mit Character-Alignment, falls für das Free-Konto/Modell freigeschaltet; Fallback: `faster-whisper` lokal für Wort-Timestamps). Kein komplettes Video mit Whisper transkribieren müssen – die Texte sind ja bekannt, Alignment reicht.
  - Stil: Sans-Serif, semibold, ca. 38 px bei 1080p, weiß auf dunkel abgerundetem Balken (`rgba(15, 23, 42, 0.80)`), maximal 2 Zeilen, Zeilenlänge ca. 40–48 Zeichen. Position: 72 px vom unteren Rand, mittig (nicht im Bereich der Endkarten-Buttons). Auf der Endkarte (Szene 8) keine Untertitel einbrennen, dort genügt der große Voiceover-synchrone Text.
- **Kamera & Zoom programmatisch:** Zooms/Pans als weiche `easeInOutCubic`-Transformationen im Nachschnitt (Ausgangsmaterial in 1920×1080 aufnehmen, Zoom-Faktor max. 1.25 für Hauptaktionen, damit der Text scharf bleibt; oder Grundaufnahme mit 1.25× Viewport bzw. 2× DPR aufnehmen und auf 1080p herunterskalieren, dann bleiben auch 1.25×-Zooms gestochen scharf). Cursor als glatt interpoliertes Overlay mit sichtbarem Click-Ripple.

## 6. Fertige YouTube-Metadaten (Entwurf)

**Titel:**
Fact Spreader – Check Dubious Social Media Claims in Seconds (Chrome & Firefox Extension)

**Beschreibung:**
```
Saw a questionable claim on social media? With Fact Spreader you can select any passage on the page, run an AI fact-check with your own configured model, and copy the verdict straight into a reply.

Links:
• Chrome Web Store: https://chromewebstore.google.com/detail/fact-spreader/jikiecjhdofccpaejidggiiiejogemni
• Firefox Add-ons: https://addons.mozilla.org/firefox/addon/fact-spreader/
• GitHub (open source): https://github.com/caboe/fact-spreader-browser-plugin

Fact Spreader works with your own LLM endpoint (OpenAI-compatible, Anthropic, Gemini, Ollama, LM Studio and more). Setup and configuration are shown in our second video.
```
(Falls Musik mit Namensnennung genutzt wird: Musik-Credit hier ergänzen.)

## 7. Produktions- und Aufnahmenotizen (für die spätere Umsetzung in `promo/`)

Diese Punkte fließen ins Aufnahme- und Schnitt-Skript ein, sobald die Pseudoplattform fertig ist:

1. **Echte Extension statt Mock, nur Browser-Chrome inszeniert:** Geladen wird der gebaute Chrome-Build aus `work/dist-chrome` in einem Playwright-Persistent-Context (`--load-extension=...`). Einstellungen werden vor Drehbeginn programmatisch gesetzt (Endpoint auf lokalen Replay-Server, `fs:ui.language = 'en'`, Antwortlänge ~50 Wörter, kein Reasoning-Modus nötig bzw. Thinking-Details eingeklappt). Das Einstellungs-Tab wird nicht geöffnet → keine Schlüssel im Bild.
2. **Kontextmenü:** Das native Kontextmenü von Chrome ist nicht Teil des DOM und kann weder per Selektor angeklickt noch im DOM-Video sauber eingefangen werden. Der Treiber blendet deshalb beim `contextmenu` das oben beschriebene HTML-Menü ein und löst beim Klick auf `🎯 Select content` aus dem Extension-Kontext die Nachricht `{ type: 'startRegionPick', role: 'input' }` an den Background aus – exakt derselbe Folgepfad wie beim echten Menüklick (`background.ts`, `case 'startRegionPick'`).
3. **Popup als Karte:** Öffnen von `chrome-extension://<id>/popup.html?tabId=<tabId-des-Feed-Tabs>` (Parameter wird von `PopupApp.svelte` nativ unterstützt). Aufnahme separat oder in einem Frame-Fenster und programmatisches Compositen rechts oben über der Seiten-Aufnahme, inklusive Einfahr- und Ausblend-Animation. Der `chrome.action.openPopup()`-Fehler im automatisierten Kontext wird vom Background bereits abgefangen und stört den Draft-Transfer nicht.
4. **Saubere Quellenangabe im Popup:** Das Popup zeigt über `SourceLine` den Host der Quell-URL an (`Source: …`). Damit dort nicht `localhost:4173` steht, Chrome mit `--host-resolver-rules="MAP pulse.example 127.0.0.1"` starten, lokalen Server für diesen Host zugänglich machen und `http://pulse.example:<port>/` aufrufen (`.example` ist reserviert und geht nie ins Internet). Hostname muss mit dem Namen der fiktiven Plattform harmonieren.
5. **Deterministisches Streaming:** Lokaler HTTP-Server stellt einen OpenAI-kompatiblen `/v1/chat/completions`-Endpunkt bereit, der unabhängig von Schlüsseln einen festen SSE-Stream mit obigem Ergebnis-Text in kleinen Chunks ausliefert. Alle Ausgaben der Extension (Draft-Befüllung, Streaming-Anzeige, `Finished`-Badge, Copy-Button, Clipboard) sind dabei echt.
6. **Echtes Clipboard:** Browser-Context mit `clipboard-read` und `clipboard-write` Permissions starten. Im Composer per Clipboard-Paste einfügen (und verifizieren, dass der eingefügte Text exakt dem Ergebnistext entspricht), bevor `reply-submit` geklickt wird.
7. **Robuster Ablauf statt fester Zeit-Waits:** Jeder Schritt wartet auf echte UI-Zustände (z. B. `html.fs-content-region-picking` vor dem Drag; `popup-page-text` mit exaktem Claim vor dem `Check`-Klick; Badge `Finished` bzw. sichtbarer `Copy`-Button vor `Copy`; `posted-reply` mit eingefügtem Text vor Ende der Reply-Szene). Für das Sichtbarmachen auf Video werden diese Wartezeiten mit Mindest-Holds kombiniert.
8. **Bildschärfe & Cursor:** Seite mit `deviceScaleFactor: 2` aufnehmen (falls Aufnahme über CDP-Screencast/OS-Screenshot-Pipeline läuft: Frames in 3840×2160 oder hochauflösenden Screenshots mit 30 fps erfassen und auf 1080p exportieren), damit die 1.1×–1.25×-Zooms kein Flimmern erzeugen. OS-Maus nicht sichtbar machen, stattdessen einen einzigen konsistent gestalteten Custom-Cursor im Schnitt/Overlay führen.
