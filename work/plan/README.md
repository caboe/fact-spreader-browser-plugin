# Implementierungsplan „Fact Spreader v2"

Stand: 23. Dezember 2026. Dieser Ordner ist der vollständige Umsetzungsplan für die nächste Hauptversion der Erweiterung in /Users/caboe/project/fact-check-extension-2 (Paket fact-check-extension, Store-Name Fact Spreader). Der Plan beschreibt, was gebaut wird; der Code bleibt unverändert, bis die Umsetzung beauftragt wird.

Die Bezeichnung „v2" steht für die zweite große Überarbeitung. Die Manifest-Version steigt von 5.0.1 auf 6.0.0.

## Kurzfassung

- **Was bleibt:** Die Erweiterung für eigene LLM-Endpunkte (OpenAI-kompatibel, Anthropic, Ollama, LM Studio, Gemini) mit RAG, eigenen Rollen und fünf Sprachen.
- **Was neu ist:** Prüfungen laufen im Hintergrund und überstehen das Schließen des Popups und jeden Tab-Wechsel; Entwürfe und Ergebnisse gelten pro Tab. Einstellungen, Rollen, System-Prompt, Modellabruf und Video liegen in einem eigenen Einstellungs-Tab, der zugleich Startseite ist.
- **Was den Nutzer schützt:** Kein stiller Abbruch mehr. Ein neuer Auftrag oder eine neue Auswahl, die einen laufenden Lauf oder ein vorhandenes Ergebnis ersetzen würde, braucht eine Bestätigung.
- **Was das Design betrifft:** Tailwind v4 mit den OKLCH-Tokens, Schriften und dem Logo des Servers; nur Light; das Popup als schmale Karte, der Einstellungs-Tab als zentrierter Arbeitsbereich.
- **Was geliefert wird:** Nach Freigabe ausschließlich Markdown-Dokumente in plan/ (Übersicht, Ist-Zustand, Architektur, Design, Phasen, Tests, Risiken), kein Code und keine Änderung an bestehenden Dateien.

## 1. Ziel

Die Erweiterung bleibt das Werkzeug für eigene LLM-Endpunkte und übernimmt das Design des Fact Checkers Server. Sie behebt die Brüche der Version 5: Prüfungen laufen heute im Popup und enden beim Schließen, die Seitenauswahl wird nicht vorbelegt, die Konfiguration liegt im Popup, Modelle sind Freitext, Video fehlt und der System-Prompt ist nicht bearbeitbar.

Erfolg ist erreicht, wenn die Abnahmekriterien in [04-tests-und-abnahme.md](04-tests-und-abnahme.md) erfüllt sind und der Chrome- und der Firefox-Build fehlerfrei durchlaufen.

## 2. Umfang

### Im Umfang

- Prüfungen im Hintergrundprozess mit genau einem aktiven Lauf, sichtbarem Abbruch und Bestätigung vor dem Ersetzen eines Laufs oder Ergebnisses
- Entwurf und Ergebnis pro Tab, die einen Tab-Wechsel und das Schließen des Popups überstehen
- Einstellungs-Tab, der zugleich Startseite bei Erstinstallation ist, mit Endpunkten, Rollen und System-Prompt, Antwort und Sampling, RAG sowie Datenschutz
- Vorbelegung des Eingabefelds aus der Textauswahl der Seite
- Bildauswahl auf der Seite mit höherer Auflösung
- Video als YouTube-URL oder direkte Datei bis vorläufig 15 MB über Gemini (die Grenze folgt aus Spike S2)
- Abruf der verfügbaren Modelle beim Provider, manuelle Eingabe bleibt möglich
- Bearbeitbare System-Prompts, Sampling-Parameter, Antwortlänge, Standardrolle, max_tokens und Rollen-Platzierung
- Design des Servers: OKLCH-Tokens, Schriften, Logo, nur Light
- Migration der Einstellungen aus Version 5, fünf Sprachen, Dokumentation und Release

### Nicht im Umfang

- Anbindung an den Fact Checker Server: kein Gerätetoken, kein /v1/factcheck, kein Kompakt-Report
- Dark Mode
- Verlauf früherer Prüfungen, Import und Export, eigene HTTP-Header
- Markdown-Auswertung der Antwort, Side Panel, Frame-Extraktion aus Videos
- Telemetrie oder Protokollierung von Schlüsseln und Inhalten

## 3. Entscheidungen

| Thema      | Entscheidung                                                                                                           |
| ---------- | ---------------------------------------------------------------------------------------------------------------------- |
| Rolle      | Nur Provider-Endpunkte (BYO). Kein Gerätetoken, kein /v1/factcheck, kein Kompakt-Report.                               |
| UI-Stack   | Tailwind v4 mit Token-CSS; Skeleton UI und Tailwind-3-Konfiguration entfallen; Svelte 5 bleibt.                        |
| Dark Mode  | Nur Light. Umschalter und `theme.svelte.ts` entfallen.                                                                 |
| Video      | Video-URL an Gemini; andere Endpunkte zeigen einen Hinweis. Keine Frame-Extraktion.                                    |
| Haupt-UI   | Popup für die Prüfung, eigener Tab für Einstellungen und Startseite.                                                   |
| Persistenz | Entwurf und Ergebnis pro Tab, genau eine laufende Prüfung; Bestätigung, wenn ein Lauf oder ein Ergebnis ersetzt würde. |
| Editierbar | System-Prompt je Rolle, Sampling-Parameter, Antwortlänge und Standardrolle, `max_tokens` und Rollen-Platzierung.       |
| Bestand    | RAG, eigene Rollen, Anthropic und lokale Provider, fünf Sprachen, Migration aus Version 5, Dokumentationsseite www.    |

Einordnung: Der Server-Client existiert bereits als fact-spreader-browser-extension (v0.1.0). Er bleibt unangetastet und dient nur als Musterquelle für Job-Koordinator, Storage-Repository und Optionsseite. Vor dem Release ist zu entscheiden, ob beide Erweiterungen unter demselben Store-Namen laufen (siehe [05-risiken-und-offene-punkte.md](05-risiken-und-offene-punkte.md)).

## 4. Annahmen

- Bildauflösung 1600 px statt 512 px als Konstante, damit Text in Screenshots lesbar bleibt; die Server-Spezifikation nennt 1500 bis 2000 px.
- Sprache weiterhin automatisch, ohne Umschalter.
- Bestehende Erweiterungs-IDs und die Firefox-gecko-ID bleiben; der Name bleibt Fact Spreader.
- Kein Verlauf, kein Import und Export, keine eigenen HTTP-Header, kein Markdown-Rendering, kein Side Panel.
- Die drei nicht committeten Dateien im Arbeitsverzeichnis (public/manifest.json, public/manifest.firefox.json, src/lib/util/role.svelte.ts) werden nicht angefasst.
- Die drei nicht committeten Dateien im Arbeitsverzeichnis (public/manifest.json, public/manifest.firefox.json, src/lib/util/role.svelte.ts) bleiben erhalten und bilden die Basis: die Manifeste stehen auf 5.0.1, die weichere Wortzahlvorgabe geht in die neue Prompt-Vorlage über.

## 5. Dokumente

| Datei                           | Inhalt                                                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| README.md                       | Ziel, Umfang, Entscheidungen, Annahmen, Phasenübersicht, Arbeitsregeln                                                    |
| 00-ist-zustand.md               | Der heutige Code mit Schlüsseln, Typen, Abläufen und Schwächen, damit der Plan nach einem Verschieben eigenständig bleibt |
| 01-architektur.md               | Prozesse, Speicher-Schema, Migration, Nachrichtenprotokoll, Zustandsautomat, Konfliktregeln, Datenflüsse                  |
| 02-design.md                    | Tokens, Schriften, Logo, Komponenten, Layout, Barrierefreiheit, Design-Abnahme                                            |
| 03-phasen.md                    | Phasen 0 bis 7 mit Aufgaben, betroffenen Dateien, Tests und Gates                                                         |
| 04-tests-und-abnahme.md         | Teststrategie, Fixtures, Fake-Provider, Abnahmekriterien                                                                  |
| 05-risiken-und-offene-punkte.md | Risiken, Spikes, offene Entscheidungen, Antworten auf „Habe ich was übersehen?"                                           |

## 6. Phasenübersicht

| Phase | Inhalt                                                                                                                                                                                                                                                                   | Ergebnis und Gate                                                         |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| 0     | Spikes: Gemini-Video mit echtem Schlüssel (YouTube und direkte Datei), Tailwind 4 mit Svelte 5 und zwei HTML-Einstiegen bauen, storage.session und IndexedDB in Firefox prüfen (auch private Fenster), Schriften und Logo aus fact-spreader-server/web/static übernehmen | Entscheidungen dokumentiert, kein Produktionscode                         |
| 1     | Fundament: Speicherlayer, Migration 5 nach 6, Run-Koordinator, Nachrichtenprotokoll, Design-Tokens und Grundkomponenten, Vitest-Setup                                                                                                                                    | Unit-Tests grün; ein Lauf übersteht das Schließen des Popups (E2E)        |
| 2     | Provider-Adapter und Modellabruf, RAG-Stufe im Koordinator, Prüfung aller Vorlagen gegen echte Modellverzeichnisse                                                                                                                                                       | Offline-Tests gegen den Fake-Provider grün                                |
| 3     | Capture: Vorbelegung, Pending-Captures, Konfliktdialoge, Bildauswahl, Video-Auflösung, viertes Kontextmenü                                                                                                                                                               | E2E für Vorbelegung, Tab-Wechsel, Konflikt, Abbruch                       |
| 4     | Einstellungs-Tab mit Intro, Endpunktverwaltung, Rollen- und Prompt-Editor, Antwort und Sampling, RAG, Datenschutz                                                                                                                                                        | Konfiguration vollständig außerhalb des Popups; fünf Sprachen vollständig |
| 5     | Popup-Neubau mit allen Zuständen, Badge, Sprung zum laufenden Tab                                                                                                                                                                                                        | E2E für alle Popup-Zustände                                               |
| 6     | Härtung: Barrierefreiheit, Design-Abnahme, Fehlerzustände, Datenschutzhinweise, Streaming-Performance                                                                                                                                                                    | Abnahmekriterien erfüllt                                                  |
| 7     | Dokumentation und Release: Chrome- und Firefox-Build, Version 6.0.0                                                                                                                                                                                                      | check, lint, `test:unit` und test grün; beide ZIPs erzeugt                |

Die Aufgaben, Dateien und Gates je Phase stehen in [03-phasen.md](03-phasen.md).

## 7. Abnahme in Kürze

Verbindlich ist die Checkliste in [04-tests-und-abnahme.md](04-tests-und-abnahme.md). Die vier wichtigsten Punkte:

1. Ein Lauf übersteht das Schließen des Popups und einen Tab-Wechsel; Fortschritt und Ergebnis sind in Popup und Einstellungs-Tab sichtbar.
2. Kein stiller Abbruch: Ein neuer Auftrag oder eine neue Auswahl, die einen Lauf oder ein Ergebnis ersetzen würde, braucht eine Bestätigung.
3. Die gesamte Konfiguration liegt im Einstellungs-Tab; das Popup zeigt nur Prüfung, Fortschritt und Ergebnis.
4. Design, Barrierefreiheit, fünf Sprachen, Migration und beide Builds sind geprüft.

## 8. Arbeitsregeln für die Umsetzung

1. Reihenfolge einhalten: Phase 0 bis 7, keine Phase überspringen, jedes Gate muss erfüllt sein.
2. Die drei nicht committeten Dateien (public/manifest.json, public/manifest.firefox.json, src/lib/util/role.svelte.ts) vor Beginn mit git diff sichten und getrennt behandeln; der Plan ändert sie nicht.
3. Konventionen des Projekts gelten weiter: Svelte 5 Runes, TypeScript strict, Prettier mit Tabs, einfachen Anführungszeichen, abschließenden Kommas, ohne Semikolons und 100 Zeichen Breite.
4. Bezeichner (Dateien, Schlüssel, Nachrichten, Typen) bleiben englisch; alle Texte der Oberfläche liegen in den fünf Sprachdateien.
5. Tests laufen offline gegen den Fake-Provider. Echte Schlüssel werden nur für die Spikes in Phase 0 und für optionale Live-Tests verwendet.
6. Schlüssel und Inhalte verlassen nur den Ursprung des gewählten Endpunkts; nichts wird protokolliert oder gemeldet.

## 9. Quellen

- Fact Checker Server, nur lesen: /Users/caboe/project/fact-spreader-server — verbindlich sind docs/Fact-Spreader_Design-Requirements.md (v1.0), web/src/app.css, web/static/fonts und web/static/brand/Fact-Spreader_Logo_RGB-Haken.svg.
- Server-Client, nur lesen: /Users/caboe/project/fact-spreader-browser-extension — Muster für Job-Koordinator, Storage-Repository und Optionsseite.
- Gemini, OpenAI-kompatible Schnittstelle: https://docs.cloud.google.com/gemini/platform/models/migrate/openai
- Gemini, native Schnittstelle und YouTube-URLs: https://docs.cloud.google.cn/gemini-enterprise-agent-platform/reference/models/inference
- Gemini, Modellverzeichnis: https://aistudio.google.com/api-reference/models/list-models.md

Die Gemini-Dokumente sind Plattform-Dokumente. Ob der AI-Studio-Endpunkt Video genauso behandelt, prüft der Spike in Phase 0.

## 10. Nächster Schritt

Nach der Beauftragung beginnt Phase 0 mit den Spikes; sie liefert nur Entscheidungen und keinen Produktionscode. Danach folgt Phase 1 mit Speicherlayer, Migration, Run-Koordinator und Design-Grundlagen.
