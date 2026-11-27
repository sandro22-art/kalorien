# Kalorien

Web-App (PWA) fürs iPhone: Essen per Foto, Suche oder von Hand erfassen, Kalorien und Eiweiß im Blick behalten, Gewicht verfolgen. Alle Daten bleiben auf dem Gerät, ohne Server und ohne Konto.

## Funktionen

- **Profil:** Geschlecht, Alter, Größe, Gewicht, Alltag/Sport und Ziel (Defizit, Halten, Aufbau, jeweils mit Tempo). Die App berechnet Grundumsatz (Mifflin-St-Jeor), Gesamtverbrauch, Tagesziel für Kalorien, Eiweiß, Kohlenhydrate und Fett, die erwartete Veränderung pro Woche und Monat sowie einen Vergleich aller drei Ziele. Eigene Zielwerte sind möglich.
- **Foto:** Essen fotografieren. Claude erkennt die einzelnen Bestandteile und schätzt Menge, Kalorien, Eiweiß, Kohlenhydrate und Fett. Änderst du die Gramm, rechnet die App die Werte mit.
  - Mit eigenem Anthropic-Schlüssel geht das direkt in der App (etwa 1 Cent pro Foto).
  - Ohne Schlüssel: Anweisung kopieren, in der Claude-App mit dem Foto einfügen und die Antwort zurück in die App kopieren.
- **Suche:** 115 Grundlebensmittel mit typischen Portionen sind eingebaut. Dazu kommen „Zuletzt gegessen“, eigene Lebensmittel und eine Online-Suche nach Fertigprodukten (Open Food Facts).
- **Tag:** Ring mit den übrigen Kalorien, Balken für die Makros, Mahlzeiten mit allen Einträgen. Tippe auf einen Eintrag, um ihn zu ändern, zu verschieben, zu kopieren oder zu löschen.
- **Verlauf:** 7, 14 oder 30 Tage mit Durchschnittswerten, Diagrammen für Kalorien und Eiweiß und einer Ampel pro Tag.
- **Gewicht:** Einträge, Diagramm mit 7-Tage-Durchschnitt und Trend in kg pro Woche. Das aktuelle Gewicht fließt automatisch in die Berechnung ein.
- **Sichern:** Export als Datei oder Text, Import mit Zusammenführen ohne Doppelte.

## Veröffentlichen mit GitHub Pages

So wie bei der Training-App:

1. Auf github.com ein neues **öffentliches** Repository anlegen, zum Beispiel `kalorien`.
2. **uploading an existing file** anklicken und den **Inhalt** dieses Ordners hineinziehen: `index.html`, `style.css`, `app.js`, `lebensmittel.js`, `sw.js`, `manifest.webmanifest`, `README.md` und den Ordner `icons`.
3. **Commit changes**.
4. Unter **Settings → Pages** einstellen: Source **Deploy from a branch**, Branch **main**, Ordner **/ (root)**, dann **Save**.
5. Nach 1–2 Minuten ist die App unter `https://DEINNAME.github.io/kalorien/` erreichbar.

Spätere Änderungen: geänderte Dateien erneut hochladen und in `sw.js` die Version hochzählen, z. B. `kalorien-v2`.

## Aufs iPhone

1. Adresse in **Safari** öffnen.
2. **Teilen** → **Zum Home-Bildschirm**.
3. Die App ab jetzt über das Icon öffnen. Beim ersten Foto fragt iOS nach der Kamera.

## Gut zu wissen

- Die Werte sind Richtwerte und keine medizinische Beratung. Beobachte dein Gewicht 2–3 Wochen lang und passe die Kalorien dann um 100–200 kcal an.
- Foto-Schätzungen sind nie exakt. Prüfe besonders Öl, Soßen und die Portionsgröße. Eine Zusatzinfo wie „mit Öl gebraten“ oder „200 g Reis“ macht die Schätzung genauer.
- Safari kann Daten von Web-Apps löschen, die lange nicht benutzt wurden. Sichere deshalb ab und zu unter **Profil → Sichern und Übertragen**.
