# Design (v2)

Dieses Dokument beschreibt das visuelle System, die Komponenten, die Layouts für Einstellungs-Tab und Popup, die Zustände, die Barrierefreiheit und die Design-Abnahme. Architektur und Datenmodell stehen in [01-architektur.md](01-architektur.md), der Ist-Zustand in [00-ist-zustand.md](00-ist-zustand.md).

**Quelle.** Das Design wird aus dem Fact-Checker-Server übernommen: `web/src/app.css` (562 Zeilen, die OKLCH-Werte sind maßgeblich) und `docs/Fact-Spreader_Design-Requirements.md` (Version 1.0) im Repository `/Users/caboe/project/fact-spreader-server`. Beide werden nur gelesen. Dateien, die in die Erweiterung kopiert werden, sind in Abschnitt 3 aufgeführt.

## 1. Grundsätze

| Grundsatz | Bedeutung für die Umsetzung |
| --- | --- |
| Nur hell | Kein Dunkelmodus, kein Umschalter, kein `dark`-Attribut. `theme.svelte.ts` und der alte Schlüssel `factCheckExtensionTheme` entfallen. |
| Kein reines Schwarz oder Weiß auf großen Flächen | Flächen nutzen die Blaugrau-Stufen `--canvas`, `--surface` und `--surface-raised`. |
| Tiefblau sparsam | Nur für die primäre Aktion, für Auswahl, Fokus und Fortschritt. |
| Burgunderrot nur für Warnung und Löschung | `--danger`, `--danger-hover` und `--danger-soft`; keine dekorative Verwendung. |
| Farbe ist nie das einzige Signal | Jeder Status trägt zusätzlich Text und, wo sinnvoll, ein Symbol. |
| Mobile-first | Die Basisregeln gelten für die kleinste Breite, Verbreiterungen kommen über `min-width`-Abfragen. |
| Tokens statt Einzelwerte | Farben, Radien, Schatten, Abstände und Zeiten kommen aus CSS-Variablen; Komponenten lesen nur Tokens. |
| Magazin-Anmutung | Großer Seitentitel in Noto Serif Display, ruhige Flächen, klare Karten mit 1 px Rahmen. |
| Vektor und lokal | Logo und Schriften liegen als Dateien in der Erweiterung, ohne Nachladen aus dem Netz. |

## 2. Tokens

Die Werte werden unverändert aus `web/src/app.css` des Servers übernommen. `src/app.css` der Erweiterung beginnt mit `@import 'tailwindcss';` und definiert die Variablen; Tailwind v4 bekommt zusätzlich einen `@theme`-Block, der die semantischen Tokens als Hilfsklassen verfügbar macht (Abschnitt 9.3).

### 2.1 Primitive

| Token | Wert |
| --- | --- |
| `--p-blue-900` | `oklch(0.29 0.066 255)` |
| `--p-blue-700` | `oklch(0.42 0.098 255)` |
| `--p-blue-600` | `oklch(0.49 0.108 255)` |
| `--p-blue-gray-500` | `oklch(0.72 0.018 225)` |
| `--p-blue-gray-300` | `oklch(0.86 0.012 225)` |
| `--p-blue-gray-150` | `oklch(0.93 0.008 225)` |
| `--p-blue-gray-075` | `oklch(0.968 0.006 225)` |
| `--p-blue-gray-050` | `oklch(0.982 0.004 225)` |
| `--p-ink` | `oklch(0.255 0.025 250)` |
| `--p-burgundy` | `oklch(0.39 0.095 15)` |
| `--p-rose` | `oklch(0.91 0.035 20)` |

### 2.2 Semantische Tokens

| Token | Wert | Verwendung |
| --- | --- | --- |
| `--canvas` | `var(--p-blue-gray-150)` | Seitenhintergrund |
| `--surface` | `var(--p-blue-gray-075)` | Karten und Abschnitte |
| `--surface-raised` | `var(--p-blue-gray-050)` | erhöhte Flächen, Dialoge, Eingabefelder |
| `--surface-selected` | `oklch(0.915 0.018 235)` | ausgewählter Eintrag, aktiver Tab |
| `--text` | `var(--p-ink)` | Fließtext und Überschriften |
| `--text-secondary` | `oklch(0.43 0.02 245)` | Hinweise, Quell-URL, Metadaten |
| `--accent` | `var(--p-blue-700)` | primäre Aktion, Fortschritt |
| `--accent-hover` | `var(--p-blue-900)` | Hover und gedrückter Zustand der primären Aktion |
| `--border` | `var(--p-blue-gray-300)` | Rahmen von Karten und Feldern |
| `--danger` | `var(--p-burgundy)` | Warnung, Löschung, Fehlertext |
| `--danger-hover` | `oklch(0.32 0.08 15)` | Hover der Löschaktion |
| `--danger-soft` | `var(--p-rose)` | Hintergrund von Warn- und Fehlermeldungen |
| `--focus` | `var(--p-blue-600)` | Fokusrahmen |

### 2.3 Komponenten-Tokens

| Token | Wert | Verwendung |
| --- | --- | --- |
| `--header-surface` | `oklch(0.975 0.005 225 / 0.96)` | klebender Kopfbereich |
| `--progress-track` | `var(--p-blue-gray-300)` | Spur des Fortschrittsbalkens |
| `--border-strong` | `var(--p-blue-gray-500)` | Rahmen von Eingabefeldern, Trennlinien |
| `--danger-border` | `var(--p-rose)` | Rahmen von Warnflächen |
| `--panel-shadow` | `0 10px 28px oklch(0.3 0.025 250 / 0.055)` | Schatten für Karten und Dialoge |
| `--dialog-backdrop` | `oklch(0.18 0.02 250 / 0.46)` | Hintergrund hinter Dialogen |
| `--counter-surface` | `oklch(1 0 0 / 0.15)` | Zähler auf farbigen Flächen |

Nicht übernommen werden die Bewertungsfarben des Servers (`--approved-text`, `--approved-bg`) und die veraltete Kompatibilitätsschicht (`--fs-true`, `--fs-misleading`, `--fs-false`, `--fs-contested`, `--fs-insufficient`, `--fs-warn`, `--fs-warning-soft`, `--fs-mono`). Die Erweiterung bewertet nicht selbst und zeigt nur Fehler- und Warnfarben. Zur Unterscheidung: Die Speicherschlüssel heißen ebenfalls `fs:*`, sind aber keine CSS-Variablen.

### 2.4 Layout, Typografie, Bewegung, Ebenen

| Token | Wert | Verwendung |
| --- | --- | --- |
| `--page-max` | `1920px` | größte Breite der Arbeitsfläche; ab 100 rem `2240px` |
| `--content-max` | `72rem` | Breite der Inhaltsspalte |
| `--radius-small` | `5px` | Schaltflächen, Felder, Badges |
| `--radius-panel` | `10px` | Karten, Dialoge, Abschnitte |
| `--page-gutter` | `16px` | Seitenrand; ab 40 rem `24px`, ab 80 rem `32px` |
| `--page-pad-top` | `28px` | Abstand oben; ab 40 rem `36px`, ab 80 rem `40px` |
| `--page-pad-bottom` | `48px` | Abstand unten; ab 80 rem `56px` |
| `--font-ui` | `'Noto Sans', 'Segoe UI', sans-serif` | Fließtext, Formulare, Schaltflächen |
| `--font-display` | `'Noto Serif Display', Georgia, serif` | Seitentitel, Abschnittsüberschriften |
| `--font-brand` | `'DejaVu Serif', Georgia, serif` | Wortmarke |
| `--motion-quick` | `155ms ease-out` | Übergänge |
| `--motion-toast` | `180ms ease-out` | Ein- und Ausblenden von Hinweisen |
| `--z-header` | `20` | Kopfbereich |
| `--z-menu` | `30` | Auswahllisten |
| `--z-toast` | `50` | Hinweise |
| `--z-skip` | `60` | Sprunglink |

`color-scheme: light` bleibt in `:root` gesetzt, damit Formularelemente und Bildlaufleisten hell gezeichnet werden.

## 3. Schrift und Logo

### 3.1 Schriften

Die drei Schriftdateien werden aus `web/static/fonts/` des Servers nach `public/fonts/` kopiert, dazu die drei Lizenzdateien. Die CSS-Regeln bleiben wie auf dem Server, alle mit `font-display: swap`.

| Familie | Datei | Größe | Gewicht | Verwendung |
| --- | --- | --- | --- | --- |
| Noto Sans | `noto-sans-latin.woff2` | 35 856 Byte | 100 bis 900 (variabel) | Fließtext |
| Noto Serif Display | `noto-serif-display-latin.woff2` | 76 348 Byte | 100 bis 900 (variabel), Breitenachse 62,5 bis 100 % | Seitentitel |
| DejaVu Serif | `dejavu-serif-bold-latin.woff2` | 19 036 Byte | 700 | Wortmarke |

Lizenzen: `noto-sans-OFL.txt`, `noto-serif-display-OFL.txt`, `dejavu-serif-LICENSE.txt`. Zusammen rund 130 KB.

Die Einbindung erfolgt wie auf dem Server mit wurzelrelativen Pfaden (`url('/fonts/noto-sans-latin.woff2')`), die in der Erweiterung auf `chrome-extension://<id>/fonts/…` beziehungsweise `moz-extension://<id>/fonts/…` zeigen. Phase 1 prüft am gebauten CSS, ob Vite die Pfade unverändert lässt; andernfalls werden sie relativ notiert.

### 3.2 Typografie

| Element | Größe und Gewicht | Weitere Regeln |
| --- | --- | --- |
| Fließtext | 16 px, Zeilenhöhe 1,6 | `overflow-wrap: anywhere` |
| Seitentitel | `clamp(50px, 15vw, 76px)` | Schrift Display, Laufweite `-0.055em`, Breitenachse auf 75; ab 768 px 76 px, ab 1024 px `clamp(64px, 6.2vw, 96px)` |
| Wortmarke | 22 px, 700 | Schrift Brand, Laufweite `-0.02em` |
| Abschnittsüberschrift | 24 px, 650 | Schrift Display |
| Beschriftung | 12 px, 700 | Versalien, Laufweite `0.095em`, Farbe `--text-secondary` |
| Schaltfläche | 16 px, 650 (primär) oder 600 (sekundär) | keine Versalien |
| Langer Text | 65 bis 75 Zeichen je Zeile | gilt für den Einstellungs-Tab; Ausnahme Popup (Abschnitt 5.2) |

### 3.3 Logo

- Datei: `Fact-Spreader_Logo_RGB-Haken.svg` (644 Byte) aus `web/static/brand/` des Servers, kopiert nach `public/brand/`.
- Nur Vektor, keine Rasterversion. Die vier Markenfarben (Grau `#626D74`, Rot `#A91F35`, Grün `#087443`, Blau `#173F8A`) bleiben unverändert.
- Größe: 34 px im Popup und auf kleinen Bildschirmen, 42 px ab Tablet-Breite (40 rem).
## 4. Komponenten

Alle Komponenten sind eigene Svelte-5-Komponenten. Die Basiskomponenten liegen unter `src/lib/ui/primitives/`, die Fachkomponenten unter `src/lib/ui/options/` (Einstellungs-Tab) und `src/lib/ui/popup/`. Sie lesen keine Speicher und kennen keine Nachrichten: Sie erhalten Werte über `$props()` und melden Änderungen über Rückrufe. Die Anbindung an Snapshot und Nachrichten liegt in den Ansichten (`OptionsApp.svelte`, `PopupApp.svelte`).

### 4.1 Basiskomponenten

| Komponente | Varianten | Regeln |
| --- | --- | --- |
| `Button` | primary, secondary, danger, ghost | Höhe mindestens 44 px, Radius `--radius-small`, Schriftgewicht 650 (primär) oder 600 (sekundär); deaktiviert mit `opacity: 0.48` und `aria-disabled` |
| `Input` | Text, Zahl, URL, Passwort | Höhe mindestens 44 px, Rahmen `--border-strong`, Fokusrahmen 2 px mit 3 px Abstand in `--focus` |
| `Textarea` | ein- und mehrzeilig, automatisch wachsend | wie Input; Ergebnisbereich mit `white-space: pre-wrap` |
| `Select` | einfach, mit Gruppen | wie Input; bei mehr als acht Einträgen Ersatz durch `ModelPicker` mit Filter |
| `Checkbox` | mit und ohne Beschreibung | Zielgröße mindestens 44 px |
| `Tabs` | Abschnittsnavigation | Höhe mindestens 44 px, Radius 24 px, aktiver Tab mit `--surface-selected` |
| `Dialog` | Bestätigung, Konfliktdialog | natives `<dialog>`, Breite `min(620px, calc(100% - 32px))`, Höhe höchstens `min(80dvh, 760px)`, Escape schließt, Fokusfalle, Fokus kehrt zum Auslöser zurück |
| `Toast` | Info, Warnung, Fehler | mittig unten, `role="status"` (Info) oder `role="alert"` (Fehler) |
| `Card` | Standard, ausgewählt | Radius `--radius-panel`, 1 px Rahmen in `--border`, Schatten `--panel-shadow` |
| `StatusBadge` | neutral, aktiv, Warnung, Fehler | Text und Symbol, nie nur Farbe |
| `Progress` | unbestimmt, bestimmt | Spur `--progress-track`, Füllung `--accent` |
| `EmptyState` | mit und ohne Aktion | kurzer Text und höchstens eine sekundäre Schaltfläche |

### 4.2 Fachkomponenten

| Komponente | Ort | Aufgabe |
| --- | --- | --- |
| `OptionsHeader` | Einstellungs-Tab | Logo, Wortmarke, Abschnittsnavigation, kompakter Hinweis auf einen laufenden Lauf |
| `EndpointCard` | Einstellungs-Tab | Titel, Herkunft (Vorlage), Modell, Fähigkeiten; Aktionen Bearbeiten, Testen, Löschen |
| `EndpointForm` | Einstellungs-Tab | Felder des Endpunkts, Vorlagenauswahl, Modellabruf, Schlüssel maskiert mit Anzeigen-Schalter |
| `ModelPicker` | Einstellungs-Tab | Liste aus dem Modellverzeichnis mit Filter, Ladezustand, Fehlermeldung, manueller Eingabe und Schaltfläche „Aktualisieren“ |
| `RoleEditor` | Einstellungs-Tab | Rollenliste, Editor für eine Rolle und für die Master-Vorlage, Platzhalterprüfung, „Standard wiederherstellen“ |
| `SamplingForm` | Einstellungs-Tab | Wortzahl 3 bis 500, Standardrolle, vier Parameter mit Schalter |
| `RagList` | Einstellungs-Tab | RAG-Endpunkte mit Modus und `top_k`, Duplikatprüfung |
| `PrivacyPanel` | Einstellungs-Tab | Schlüsselhinweis, Version, Links auf Dokumentation und Quelltext |
| `RunPanel` | Einstellungs-Tab und Popup | laufender Lauf mit Status, Fortschritt, Teiltext und „Abbrechen“ |
| `ResultView` | Einstellungs-Tab und Popup | Ergebnis als Klartext, Kennzeichnung unvollständiger Texte, Kopier-Schaltfläche, Herkunft (Endpunkt, Modell, Rolle, Zeit) |
| `ConflictDialog` | Einstellungs-Tab und Popup | die Konfliktfälle aus [01-architektur.md](01-architektur.md) Abschnitt 7 |
| `SourceLine` | Popup | Quell-URL und Seitentitel über dem Eingabefeld |
| `MediaPreview` | Popup | Vorschaubild oder Video-URL mit Typ, mit Entfernen-Schaltfläche |
| `PopupHeader` | Popup | Logomarke, Wortmarke, Zahnrad-Schaltfläche |

### 4.3 Regeln für alle Komponenten

- Zielgrößen mindestens 44 px in beiden Richtungen.
- Kontrast mindestens 4,5:1 für Text und mindestens 3:1 für große Schrift und Bedienelemente.
- Sichtbarer Fokus: 2 px Rahmen mit 3 px Abstand in `--focus`, nirgends unterdrückt.
- Übergänge nur für `transform` und `opacity`, 150 bis 160 ms; bei `prefers-reduced-motion` ohne Bewegung.
- Deaktivierte Elemente mit `opacity: 0.48` und `aria-disabled="true"`; ist eine Schaltfläche gesperrt, steht der Grund als Text daneben (zum Beispiel „Dieser Endpunkt unterstützt keine Videos.“).
- Kein horizontaler Überlauf bei den Abnahmebreiten aus Abschnitt 8.
## 5. Layout

### 5.1 Einstellungs-Tab (zugleich Startseite)

**Kopfbereich.** Klebrig, Fläche `--header-surface`, `backdrop-filter: blur(12px)`, 1 px Rahmen nach unten in `--border`, Ebene `--z-header`. Inhalt: Logo (34 px, ab 40 rem 42 px), Wortmarke, die Abschnittsnavigation als `Tabs` und rechts ein kompakter Hinweis auf einen laufenden Lauf. Ein Sprunglink „Zum Inhalt springen“ ist der erste fokussierbare Knoten (Ebene `--z-skip`).

**Arbeitsfläche.** Zentriert, Breite `--content-max` (72 rem), begrenzt durch `--page-max`; Seitenränder und Abstände nach `--page-gutter`, `--page-pad-top` und `--page-pad-bottom` (Werte in Abschnitt 2.4).

**Seitentitel.** „Fact Spreader“ in Schrift Display mit den Maßen aus Abschnitt 3.2, darunter ein Satz, der erklärt, was die Erweiterung tut: eigener KI-Endpunkt, keine Server der Entwickler.

**Abschnitte** (in dieser Reihenfolge, jeder mit `id` für Sprunglinks):

1. `start` – Start und Intro: Erklärung in drei Schritten, Datenschutzhinweis, laufender Lauf, Schaltflächen „Popup öffnen“ und „Endpunkt einrichten“.
2. `endpunkte` – Endpunkte: Liste als Karten, Formular, Vorlagenauswahl, Modellabruf, Test.
3. `rollen` – Rollen und System-Prompt: Rollenliste, Editor, Master-Vorlage.
4. `antwort` – Antwort und Sampling: Wortzahl, Standardrolle, vier Parameter sowie `max_tokens` und Rollenplatzierung je Endpunkt.
5. `rag` – RAG: Endpunktliste und Formular.
6. `datenschutz` – Datenschutz und Über: Hinweis zur Schlüsselspeicherung, Version, Links auf Dokumentation und Quelltext.

**Erstinstallation.** Der Hintergrund öffnet `options.html#intro` in einem neuen Tab. Im Abschnitt `start` steht dann das Intro; nach dem Schließen wird `fs:ui.hasSeenIntroduction` gesetzt. Die Startseite ist keine leere Bestätigungsseite, sondern der Ort, an dem der erste Endpunkt eingerichtet wird.

**Laufender Lauf.** Der `RunPanel` steht im Abschnitt `start`. Zusätzlich zeigt der Kopfbereich dauerhaft Status und Schaltfläche „Abbrechen“, damit der Lauf beim Blättern sichtbar bleibt.

**Responsive.** Unter 40 rem eine Spalte, Navigation als waagerecht scrollbare Tabs. Ab 64 rem Karten in zwei Spalten. Ab 80 rem Formularzeilen dreispaltig (Beschriftung, Feld, Hinweis). Ab 100 rem gilt `--page-max: 2240px`; die Inhaltsspalte bleibt 72 rem breit, damit die Zeilenlänge nicht über 75 Zeichen wächst.

### 5.2 Popup

- **Grundform:** eine Karte mit 400 px Breite (`body.popup { width: 400px }`), Fläche `--surface`, Innenabstand 16 px, kein Schatten nach außen.
- **Kopfbereich:** Logomarke 34 px, Wortmarke 22 px, rechts das Zahnrad als echte Schaltfläche mit mindestens 44 px Zielgröße und `aria-label` „Einstellungen öffnen“; sie ruft `chrome.runtime.openOptionsPage()` auf. Kein Textlink, kein Symbol ohne Beschriftung.
- **Eingabebereich:** `SourceLine` (Quell-URL und Seitentitel), `MediaPreview`, Eingabefeld mit automatisch wachsender Höhe bis 40 % der Popup-Höhe, danach Bildlauf; darunter der Kontext-Schalter mit Textfeld.
- **Aktionszeile:** primäre Schaltfläche „Prüfen“ beziehungsweise „Abbrechen“ während eines Laufs, sekundär „Zurücksetzen“.
- **Ergebnisbereich:** `ResultView` mit Klartext, Herkunft und Kopier-Schaltfläche; der Text bricht mit `white-space: pre-wrap` und `overflow-wrap: anywhere` um. Keine Markdown-Auswertung.
- **Schriftgröße:** 16 px bei Zeilenhöhe 1,6; daraus folgen etwa 40 bis 45 Zeichen je Zeile. Das ist eine bewusste Ausnahme von der 65-bis-75-Regel, weil die Breite des Popups feststeht.
- **Bildlauf:** Kopfbereich und Aktionszeile stehen fest; nur Eingabe und Ergebnis scrollen.

## 6. Zustände im Popup

| Zustand | Wird gezeigt | Primäre Aktion | Weitere Aktionen |
| --- | --- | --- | --- |
| Leer, Vorbelegung möglich | Eingabefeld leer, `SourceLine` mit Seitenhinweis, Vorschau der Auswahl | „Auswahl übernehmen“ | „Prüfen“ (gesperrt, Grund: „Kein Inhalt“) |
| Leer, keine Vorbelegung | Hinweis „Kein Text markiert. Markiere Text auf der Seite oder tippe ihn ein.“ | „Prüfen“ (gesperrt) | „Bild auf der Seite wählen“ |
| Entwurf | Text oder Medium im Eingabefeld, Herkunft sichtbar | „Prüfen“ | „Zurücksetzen“; „Auswahl auf der Seite übernehmen“, wenn eine Auswahl vorhanden ist |
| Läuft | `RunPanel` mit Status, Fortschritt und Teiltext | „Abbrechen“ | keine |
| Fertig | `ResultView` mit Text, Herkunft und Zeit | „Kopieren“ | „Neue Prüfung“ (leert den Entwurf nach Bestätigung, wenn Text vorhanden ist) |
| Unvollständig | `ResultView` mit Badge „Unvollständig“ und Grund (abgebrochen oder unterbrochen) | „Kopieren“ | „Neue Prüfung“ |
| Fehler | Meldung aus `error.<code>`, bei `HTTP_ERROR` mit Status; bei `AUTH_FAILED` und `NETWORK` zusätzlich ein Hinweis auf Schlüssel beziehungsweise lokalen Anbieter | „Erneut versuchen“ | „Einstellungen öffnen“; vorhandener Teiltext bleibt sichtbar |
| Konflikt: Lauf im selben Tab | `ConflictDialog` (Wortlaut in Abschnitt 6.1) | „Laufende Prüfung abbrechen und neu starten“ (danger) | „Laufende Prüfung ansehen“, „Abbrechen“ |
| Konflikt: Lauf in anderem Tab | Hinweis mit Tab-Titel und Status | „Zum Tab wechseln“ | „Prüfung abbrechen“ |
| Konflikt: neuer Inhalt bei Entwurf oder Ergebnis | `ConflictDialog` mit „Ersetzen“ und „Behalten“ | „Ersetzen“ | „Behalten“, „Abbrechen“ |
| Gesperrte Seite (`chrome:`, `chrome-extension:`, leere URL) | Hinweis „Auf dieser Seite ist keine Auswahl möglich.“ | „Prüfen“ (gesperrt) | Texteingabe von Hand, „Einstellungen öffnen“ |

### 6.1 Wortlaute der Dialoge

- Lauf im selben Tab: „Prüfung läuft. Soll dies abgebrochen und eine neue Prüfung gestartet werden?“ – Schaltflächen „Laufende Prüfung abbrechen und neu starten“ (danger), „Laufende Prüfung ansehen“, „Abbrechen“.
- Lauf in anderem Tab: „In einem anderen Tab läuft eine Prüfung.“ – Schaltflächen „Zum Tab wechseln“, „Prüfung abbrechen“, „Abbrechen“.
- Neuer Inhalt bei vorhandenem Entwurf oder Ergebnis: „Der aktuelle Inhalt wird ersetzt.“ – Schaltflächen „Ersetzen“ (danger, wenn ein Lauf oder ein Ergebnis betroffen ist), „Behalten“, „Abbrechen“.
- Kontextmenü „Als Kontext hinzufügen“ bei vorhandenem Kontext: „Kontext ersetzen oder anhängen?“ – Schaltflächen „Ersetzen“, „Anhängen“, „Behalten“.
- Löschen eines Endpunkts, einer Rolle oder eines RAG-Endpunkts: „Wirklich löschen?“ mit „Löschen“ (danger) und „Abbrechen“.
- „Standard wiederherstellen“ im Rollen-Editor: „Standard wiederherstellen? Die Änderung geht verloren.“ mit „Wiederherstellen“ (danger) und „Abbrechen“.

Alle Texte sind i18n-Schlüssel in fünf Sprachen (siehe [01-architektur.md](01-architektur.md) Abschnitt 5.4).
