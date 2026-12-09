# Webseiten-Texteditor

Ein schlanker WYSIWYG-Editor für Windows, mit dem man die **Texte statischer Webseiten** direkt in der fertig gestalteten Seite ändert – ohne HTML anzufassen. Gedacht für kleine, handgeschriebene Websites, bei denen man nur ab und zu Formulierungen ändern, einen Absatz ergänzen oder einen Listenpunkt hinzufügen will.

![Screenshot](docs/screenshot.png)

## Was ihn von anderen WYSIWYG-Editoren unterscheidet

Der Editor speichert **nicht** das ganze Dokument neu. Er ersetzt in der HTML-Datei nur die Abschnitte, die tatsächlich geändert wurden. Einrückung, Kommentare, Attributreihenfolge, Skripte und alles andere bleiben Zeichen für Zeichen erhalten. Ein Diff nach dem Speichern zeigt genau die geänderten Textzeilen – nichts sonst.

Möglich wird das, weil die Datei mit [parse5](https://github.com/inikulin/parse5) samt Quelltext-Positionen eingelesen wird: Jeder bearbeitbare Bereich ist einem Zeichenbereich in der Originaldatei zugeordnet.

## Funktionen

- Seite wird mit ihrem eigenen CSS angezeigt; Texte werden direkt darin bearbeitet
- Bearbeitbare Bereiche erscheinen beim Überfahren mit gestricheltem Rahmen, geänderte mit orangem Rahmen
- **Enter** im Absatz teilt ihn in zwei Absätze, **Enter** in einer Überschrift legt einen neuen Absatz darunter an, **Umschalt+Enter** fügt einen Zeilenumbruch (`<br>`) ein
- **Enter ganz am Anfang** eines Absatzes oder einer Überschrift legt einen neuen Absatz davor an – so lassen sich auch vor Überschriften Texte einfügen, vor denen eine Liste steht
- **Enter** in einer Liste erzeugt einen neuen Listenpunkt; leere Punkte werden beim Speichern entfernt
- **Rücktaste** am Anfang eines neuen Absatzes führt ihn mit dem vorherigen zusammen; ein komplett geleerter Absatz wird beim Speichern gelöscht
- Fett, Kursiv, Link setzen/ändern/entfernen, Formatierung entfernen
- Eingefügter Text wird immer als reiner Text übernommen (keine fremden Formatierungen)
- Seitentitel (`<title>`) und Meta-Beschreibung über eigene Felder
- Steht der Cursor in einem Link, zeigt die Werkzeugleiste dessen Ziel im Linkfeld, wo es sich direkt ändern lässt; beim Überfahren eines Links erscheint das Ziel als Tooltip
- Menü **Hilfe**: Projektseite auf GitHub, Releases, installierte Version
- Strg+Klick auf einen Link öffnet die verlinkte Seite im Editor bzw. externe Links im Browser
- Vor jedem Speichern eine Sicherungskopie unter `%APPDATA%\Webseiten-Texteditor\backups`
- Warnung, wenn die Datei zwischenzeitlich außerhalb des Editors geändert wurde
- Rechtschreibprüfung (Deutsch)
- **Hochladen per SFTP**: alle HTML-Seiten des Ordners plus alle Dateien, die sie einbinden (Bilder, CSS, Skripte, auch über `url()` im CSS). Andere Dateien im Ordner (Entwürfe, Notizen) und andere Dateien auf dem Server bleiben unberührt
- Zugangsdaten lassen sich aus dem FileZilla-Servermanager übernehmen; das Passwort wird mit Windows-DPAPI verschlüsselt gespeichert

## Bedienung

| Taste | Wirkung |
|---|---|
| Strg+O | Ordner der Webseite öffnen |
| Strg+S | Speichern |
| Strg+U | Hochladen |
| F5 | Gespeicherte Seite im Standardbrowser öffnen |
| Strg+B / Strg+I | Fett / Kursiv |
| Strg+Z / Strg+Y | Rückgängig / Wiederholen |
| Strg+Plus / Strg+Minus / Strg+0 | Ansicht vergrößern / verkleinern / zurücksetzen |

Beim Start öffnet der Editor den zuletzt benutzten Ordner. Alternativ kann der Ordner als Argument übergeben werden, z. B. in einer Verknüpfung:

```
"%LOCALAPPDATA%\Programs\webseiten-texteditor\Webseiten-Texteditor.exe" "D:\MeineWebseite"
```

### Hochladen einrichten

1. In der Werkzeugleiste auf **⚙** klicken.
2. Server, Port (SFTP, meist 22), Benutzer, Passwort und Zielordner auf dem Server eintragen – oder **Aus FileZilla übernehmen** (liest `%APPDATA%\FileZilla\sitemanager.xml`; bevorzugt einen SFTP-Eintrag namens „Strato“, sonst den ersten SFTP-Eintrag).
3. **Verbindung testen** – liest nur den Zielordner, ändert nichts.
4. **Speichern**. Danach lädt **Hochladen** nach einer Bestätigung mit Dateiliste alles hoch.

Die Einstellungen gelten pro Webseiten-Ordner.

## Was bearbeitbar ist – und was nicht

Bearbeitbar ist jedes Element, das nur Text und Inline-Elemente (`a`, `b`, `strong`, `em`, `i`, `span`, `br`, `img` …) enthält, also typischerweise `p`, `h1`–`h6`, `li`, `td`, `div` mit reinem Text. Listen (`ul`/`ol`), deren Punkte nur Inline-Inhalt haben, sind als Ganzes bearbeitbar, damit man Punkte hinzufügen und löschen kann.

Bewusst nicht vorgesehen:

- Struktur ändern (Abschnitte, Tabellen, Bilder einfügen, Layout)
- Text, der direkt neben Blockelementen steht, z. B. `<li>Text<ul>…</ul></li>`
- JavaScript der Seite wird im Editor nicht ausgeführt (bleibt in der Datei unverändert)
- Dateien werden als UTF-8 gelesen und geschrieben (ein vorhandenes BOM bleibt erhalten)
- Hochladen nur per SFTP, kein FTP; auf dem Server wird nichts gelöscht

## Installation

Fertige Windows-Version: `Webseiten-Texteditor-Setup-<Version>.exe` aus den [Releases](../../releases) herunterladen und ausführen. Das Setup installiert ohne Rückfrage und ohne Administratorrechte nach `%LOCALAPPDATA%\Programs\webseiten-texteditor` und legt Verknüpfungen im Startmenü und auf dem Desktop an. Deinstallieren über Windows-Einstellungen → Apps. Ein neueres Setup aktualisiert die vorhandene Installation. Die Datei ist nicht signiert, daher kann Windows SmartScreen beim ersten Start warnen („Weitere Informationen → Trotzdem ausführen“).

## Selbst bauen

Voraussetzung: Node.js 20 oder neuer.

```
npm install
npm start            # Editor starten
npm test             # Unit-Tests (Parser, Dateisammlung für den Upload)
npm run selftest     # Ende-zu-Ende-Test: simuliert Tastatureingaben an test/fixture
npm run dist         # Installer nach dist/Webseiten-Texteditor-Setup-<Version>.exe
npm run icon         # build/icon.ico und icon.png aus build/icon.svg erzeugen
```

Bei npm ab Version 11 werden Installationsskripte von Abhängigkeiten standardmäßig nicht ausgeführt. Fehlt danach `node_modules/electron/dist/electron.exe`, einmal `node node_modules/electron/install.js` ausführen.

## Aufbau

| Datei | Aufgabe |
|---|---|
| `main.js` | Hauptprozess: Fenster, Menü, Laden/Speichern, Sicherungskopien, Upload-Ablauf |
| `lib/htmldoc.js` | Analyse der HTML-Datei mit Quelltext-Positionen; Anzeige-Version erzeugen; Änderungen in den Originaltext einsetzen |
| `lib/upload.js` | Zugehörige Dateien ermitteln, SFTP-Upload, Import aus FileZilla |
| `ui/page-preload.js` | Läuft in der angezeigten Seite: macht Bereiche editierbar, Enter/Rücktaste/Einfügen, bereinigt das HTML vor dem Speichern |
| `ui/toolbar.*` | Werkzeugleiste |
| `ui/upload.*` | Dialog für die Upload-Einstellungen |
| `test/` | Unit-Tests, Selbsttest und Beispielseite |

Ablauf: Die Seite wird über ein eigenes Protokoll (`site://`) aus dem Webseiten-Ordner geladen. Die aktuelle HTML-Datei wird dabei in einer Anzeige-Version ausgeliefert, in der jeder bearbeitbare Bereich ein `data-wte-id`-Attribut trägt und `<script>`-Elemente entfernt sind. Beim Speichern liefert die Seite für jeden geänderten Bereich das bereinigte `innerHTML` (bzw. neue Absätze), und `lib/htmldoc.js` setzt genau diese Stücke an den gemerkten Positionen in den Originaltext ein.

## Lizenz

[MIT](LICENSE)
