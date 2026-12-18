# Gamification-Experiment: Online-Umfrage A/B

Privates Experiment: Motivieren spielerische Elemente stärker zum Ausfüllen einer Umfrage, und wie verändern sie die Antwortqualität?

| Datei | Zweck |
|---|---|
| `index.html` | Umfrage (Version A klassisch / B gamifiziert, zufällige Zuteilung 50:50) |
| `admin.html` | Auswertung mit Passwort-Login, Vergleich A/B, Bias-Analyse, CSV-/Excel-Export |
| `google-apps-script/Code.gs` | Backend: Google Sheet als Datenbank (Tabellenblätter `sessions`, `responses`, `events`) |

Kein Build-Schritt. Die Daten liegen als Tabelle im Google Sheet, daraus lässt sich jederzeit eine CSV erzeugen (*Datei → Herunterladen → CSV* oder über `admin.html`).

## Einrichtung (ca. 10 Minuten)

1. **Google Sheet anlegen**: sheets.new, z. B. „Umfrage-Daten“ nennen. Das Sheet bleibt privat und wird **nicht** freigegeben.
2. **Skript einfügen**: *Erweiterungen → Apps Script*, den Inhalt von `Code.gs` hineinkopieren, speichern.
3. **Einrichten**: Sheet neu laden. Im Menü *Umfrage → 1. Tabellenblätter einrichten* ausführen und die Google-Berechtigung bestätigen.
4. **Admin-Passwort**: *Umfrage → 2. Admin-Passwort setzen* (mind. 10 Zeichen). Gespeichert wird nur ein gesalzener Hash.
5. **Als Web-App bereitstellen**: In Apps Script *Bereitstellen → Neue Bereitstellung → Typ: Web-App*:
   - Ausführen als: **Ich**
   - Zugriff: **Jeder**

   Dann die Web-App-URL (`https://script.google.com/macros/s/…/exec`) kopieren.
6. **URL eintragen**: In `index.html` im Block `survey-config` den Platzhalter `DEINE_SCRIPT_ID`-URL durch deine URL ersetzen. Diese URL ist kein Geheimnis, denn über sie lassen sich nur Daten anhängen. Zum Lesen ist das Passwort nötig.
7. **GitHub Pages**: Repository *Settings → Pages → Source: Deploy from a branch → `main` / root*. Die Umfrage ist dann unter `https://<user>.github.io/<repo>/` erreichbar, die Auswertung unter `…/admin.html`.

**Wichtig:** Nach jeder Änderung an `Code.gs` musst du die Web-App neu bereitstellen (*Bereitstellungen verwalten → Bearbeiten → Version: Neu*). Die URL bleibt dabei gleich.

## Testen

- `…/?v=A` bzw. `…/?v=B` erzwingt eine Version. Solche Teilnahmen werden als `forced_variant = TRUE` markiert und im Adminbereich standardmäßig ausgeschlossen.
- `…/?reset=1` setzt den lokalen Fortschritt zurück, damit du erneut teilnehmen kannst.
- Testzeilen kannst du später direkt im Sheet löschen. Filtere dafür in `sessions` nach `forced_variant = true` und lösche in `responses`/`events` die Zeilen mit diesen `session_id`s.

## Bias-Frage (Q11)

„Was würdest du am ehesten gebraucht statt neu kaufen?“ Fragetext und die sechs Optionen sind in A und B identisch. In B erscheint die Frage als Minispiel „Fang deine Antwort“. Es ist **absichtlich unfair** gebaut:

| Option | Blasengröße | Tempo | Schwierigkeit |
|---|---|---|---|
| Kleidung | 1,40× | 0,45× | sehr leicht |
| Bücher & Medien | 1,20× | 0,70× | leicht |
| Möbel | 1,00× | 1,00× | mittel |
| Fahrrad & Sportgeräte | 0,85× | 1,35× | schwer |
| Elektronik | 0,68× | 1,90× | sehr schwer |
| Nichts davon | 0,62× | 2,20× | sehr schwer |

Diese Mechaniken erzeugen zusätzlich Verzerrung:
- Große Blasen liegen obenauf und verdecken kleine. Fehlgriffe landen dadurch eher auf großen Blasen.
- Nach 12 s wird automatisch die Blase gewählt, die dem Zeiger (bzw. der Mitte) am nächsten ist. Das bevorzugt große Blasen.
- Wer die Antwort korrigieren will, verliert durch „Nochmal“ 20 Punkte. Viele akzeptieren daher eine falsch gefangene Antwort.

**Zu erwartende Verzerrung:** In B sind „Kleidung“ und „Bücher & Medien“ überrepräsentiert, „Elektronik“ und „Nichts davon“ unterrepräsentiert. Das Muster folgt der Spielschwierigkeit, nicht der Meinung. Dazu kommen mehr Zufallsrauschen und längere Bearbeitungszeiten. Gemessen wird das im Adminbereich über Chi²-Test, totale Variationsdistanz und den Anteil „leichter“/„schwerer“ Optionen. Zusätzlich zeigt der Adminbereich, welcher Anteil automatisch zugewiesen wurde, sowie Fehlklicks und Wiederholungen.

Markierung im Datensatz: `responses.is_bias_question = TRUE` (in beiden Versionen). Im breiten Export heißt die Spalte `Q11_BIAS`, im Codebuch steht `bias_question = TRUE`. Im Adminbereich lässt sich die Frage per Haken aus Auswertung und Export ausschließen.

## Faire Minispiele in Version B

Neben der Bias-Frage gibt es in B neun weitere Fragen als Minispiele. Welche das sind, steht im Fragebogen unter `"game"`:

| Frage | Spiel | Bedienung |
|---|---|---|
| Q01 | `claw` Greifautomat | Greifer mit ◀ ▶ oder per Antippen über die Kapsel fahren, dann „Greifen!“ |
| Q02 | `map` Einkaufstour | Laden auf dem Stadtplan antippen, der Wagen fährt hin. Alle Läden liegen gleich weit vom Start entfernt |
| Q05 | `pay` Kasse | Zahlungsmittel antippen, es wird aufs Terminal gelegt |
| Q04, Q13 | `shelf` Regal-Wurf | Einkaufstüte ins passende Regal ziehen oder ein Regal antippen |
| Q06 | `jar` Korb füllen | Im Korb auf die Höhe tippen, alternativ gedrückt halten, mit −/+ feinjustieren |
| Q07 | `cards` Karten ausspielen | Karte antippen |
| Q12 | `cart` Einkaufswagen | Produkte in den Wagen werfen oder wieder herausnehmen |
| Q14 | `arcade` Arcade-Tasten | Taste ½ Sekunde gedrückt halten |

Diese Spiele sind **bewusst fair** gebaut:
- Alle Optionen sind gleich groß und ohne Zeitdruck erreichbar.
- Es gibt keine Voreinstellung.
- Die Antwort lässt sich kostenlos ändern.

Unterschiede zwischen A und B bei diesen Fragen zeigen damit den Effekt der spielerischen Eingabe selbst, nicht den einer manipulierten Mechanik. Die Antworten werden ganz normal in `responses` gespeichert. Die Interaktionen landen als `minigame_start`, `minigame_action` und `minigame_done` in `events`.

Ein Spiel entfernen: Den Eintrag `"game": "…"` bei der Frage löschen.
Ein Spiel hinzufügen: Bei einer passenden Frage `"game": "claw"` usw. eintragen. `claw`, `map`, `pay`, `cards` und `arcade` funktionieren für Einfachauswahl, `shelf` für 5er-Skalen, `jar` für Schieberegler, `cart` für Mehrfachauswahl.

## Datenstruktur

- **sessions**: eine Zeile pro Teilnahme. Felder: `variant`, `forced_variant`, `started_at`, `device_type`, Bildschirmbreiten-Klasse, `touch`.
- **responses**: eine Zeile bei jedem Verlassen einer Frage (Weiter/Zurück/Überspringen). Felder: `answer` (JSON), `skipped`, `time_ms` (sichtbare Zeit, kumuliert), `visits`, `changes`, `clicks`. Es zählt die letzte Zeile pro Person und Frage.
- **events**: Paradata mit `t_ms` seit Start. Typen: `consent`, `question_view`, `click`, `answer_select`, `answer_change`, `next`, `back`, `skip`, `page_hidden`/`page_visible`/`page_leave`, `resume`, `section_transition`, `complete` (inkl. Gesamtdauer), außerdem in B `points_awarded`, `badge_earned`, `badge_toast_shown`/`_click`, `badge_panel_open`/`_close`, `milestone` sowie `game_start`/`_miss`/`_catch`/`_timeout`/`_replay`.

Abbrüche sind Sessions ohne `complete`-Event. Die Abbruchstelle ist die zuletzt angezeigte Frage. Gespeichert wird laufend alle paar Sekunden. Beim Verlassen der Seite wird der Rest per `sendBeacon` gesendet, und doppelte Sendungen filtert der Server heraus.

## Umfrage ändern

Alle Fragen stehen in `index.html` im JSON-Block `survey-definition`. `admin.html` liest sie von dort mit, deshalb änderst du die Fragen nur an dieser einen Stelle.

- Text ändern: Feld `text` bzw. `l` anpassen.
- Neue Frage: ein Objekt mit neuer, eindeutiger `id` einfügen. Typen sind `single`, `multi`, `scale`, `slider` und `text`.
- Die Werte `v` bestehender Optionen nach dem Start **nicht** ändern, sonst passen ältere Daten nicht mehr dazu.
- Nach dem Start möglichst nichts mehr ändern, weil sonst die Vergleichbarkeit leidet. Erhöhe in dem Fall `appVersion`, damit sich alte und neue Daten trennen lassen.
- Danach committen und pushen, GitHub Pages aktualisiert die Seite in ca. 1 Minute.

## Datenschutz

Gespeichert werden keine Namen, E-Mails und IP-Adressen. Es gibt keine Cookies, keine Tracker und keine externen Schriften. Lokal im Browser liegen nur eine zufällige ID und der Fortschritt, damit Neuladen funktioniert. Google und GitHub verarbeiten technisch bedingt IP-Adressen, und Google kann Daten außerhalb der EU speichern. Beides steht im Hinweis vor dem Start.
